from __future__ import annotations

import difflib
import hashlib
import re
import subprocess
import threading
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from sqlalchemy import delete, select, text
from sqlalchemy.orm import Session

from ..config import settings
from ..models import WikiLink, WikiPage, utcnow_naive
from .milvus_service import MilvusVectorService

# 进程级可重入写锁：串行化 Vault 文件写盘、Git 提交与 MySQL 双链同步，避免 .git/index.lock 竞态
_VAULT_WRITE_LOCK = threading.RLock()

WIKILINK_RE = re.compile(r"\[\[([^\]|]+?)(?:\|([^\]]+?))?\]\]")
FRONTMATTER_RE = re.compile(r"^---\s*\n([\s\S]*?)\n---\s*\n?", re.MULTILINE)
TOKEN_RE = re.compile(r"[a-zA-Z0-9_+#.-]{2,}|[\u4e00-\u9fff]{2,}")
SAFE_SLUG_RE = re.compile(r"[^a-zA-Z0-9\u4e00-\u9fff_-]+")


def slugify(text: str) -> str:
    cleaned = SAFE_SLUG_RE.sub("-", (text or "").strip().lower()).strip("-_")
    if not cleaned:
        cleaned = "untitled"
    return cleaned[:120]


def parse_frontmatter(raw: str) -> tuple[dict[str, Any], str]:
    text = raw.lstrip("\ufeff")
    match = FRONTMATTER_RE.match(text)
    if not match:
        return {}, text
    meta: dict[str, Any] = {}
    for line in match.group(1).splitlines():
        if ":" not in line:
            continue
        k, v = line.split(":", 1)
        k = k.strip()
        v = v.strip()
        if not k:
            continue
        if v.startswith("[") and v.endswith("]"):
            inner = v[1:-1].strip()
            meta[k] = [item.strip().strip("'\"") for item in inner.split(",") if item.strip()] if inner else []
        else:
            meta[k] = v.strip("'\"")
    return meta, text[match.end():]


def render_page_markdown(
    title: str,
    category: str,
    tags: list[str],
    summary: str,
    body: str,
    updated_at: str | None = None,
) -> str:
    stamp = updated_at or datetime.now(timezone.utc).strftime("%Y-%m-%d")
    clean_tags = [str(t).strip() for t in tags if str(t).strip()]
    tags_yaml = "[" + ", ".join(clean_tags) + "]"
    safe_summary = (summary or "").replace("\n", " ").strip()
    clean_body = body.strip()
    # 如果传入的正文已经带 frontmatter，先剥离避免重复
    _, stripped_body = parse_frontmatter(clean_body)
    return (
        "---\n"
        f"title: {title.strip()}\n"
        f"category: {category.strip() or 'concept'}\n"
        f"tags: {tags_yaml}\n"
        f"summary: {safe_summary}\n"
        f"updated: {stamp}\n"
        "---\n\n"
        f"{stripped_body.strip()}\n"
    )


def extract_wikilinks(markdown_text: str) -> list[tuple[str, str]]:
    """提取 Markdown 中的 [[目标]] 或 [[目标|显示名]]，返回 (target_slug, label) 去重列表。"""
    # 忽略代码块中的双链示例
    no_code = re.sub(r"```[\s\S]*?```", "", markdown_text or "")
    no_code = re.sub(r"`[^`\n]+`", "", no_code)
    seen: set[str] = set()
    result: list[tuple[str, str]] = []
    for raw_target, raw_label in WIKILINK_RE.findall(no_code):
        target_text = raw_target.strip()
        if not target_text:
            continue
        t_slug = slugify(target_text)
        label = (raw_label or target_text).strip()
        if t_slug not in seen:
            seen.add(t_slug)
            result.append((t_slug, label))
    return result


def compute_unified_diff(old_text: str, new_text: str, filename: str) -> str:
    diff_lines = difflib.unified_diff(
        old_text.splitlines(keepends=True),
        new_text.splitlines(keepends=True),
        fromfile=f"a/wiki/{filename}",
        tofile=f"b/wiki/{filename}",
        n=3,
    )
    return "".join(diff_lines)


def _extract_tokens(text: str) -> set[str]:
    tokens: set[str] = set()
    for tok in TOKEN_RE.findall((text or "").lower()):
        tokens.add(tok)
        # 对较长中文词补充 2-gram 切分，提升研究课题与 Wiki 标题的召回率
        if len(tok) > 2 and all("\u4e00" <= ch <= "\u9fff" for ch in tok):
            for i in range(len(tok) - 1):
                tokens.add(tok[i : i + 2])
    return tokens


def rrf_fuse(mysql_slugs: list[str], milvus_slugs: list[str], k: int = 60) -> list[str]:
    """倒数排名融合（Reciprocal Rank Fusion）：将 MySQL 词法排序与 Milvus 语义排序无量纲融合。"""
    scores: dict[str, float] = {}
    for rank, slug in enumerate(mysql_slugs, start=1):
        scores[slug] = scores.get(slug, 0.0) + 1.0 / (k + rank)
    for rank, slug in enumerate(milvus_slugs, start=1):
        scores[slug] = scores.get(slug, 0.0) + 1.0 / (k + rank)
    return [slug for slug, _ in sorted(scores.items(), key=lambda x: x[1], reverse=True)]


class VaultService:
    def __init__(self, root_dir: str | Path | None = None):
        self.root = Path(root_dir or settings.vault_dir).resolve()
        self.raw_dir = self.root / "raw"
        self.wiki_dir = self.root / "wiki"
        self.index_path = self.wiki_dir / "index.md"
        self.log_path = self.root / "log.md"

    @contextmanager
    def write_lock(self):
        with _VAULT_WRITE_LOCK:
            yield

    def ensure_initialized(self) -> None:
        with self.write_lock():
            self._ensure_initialized_locked()

    def _ensure_initialized_locked(self) -> None:
        self.raw_dir.mkdir(parents=True, exist_ok=True)
        self.wiki_dir.mkdir(parents=True, exist_ok=True)

        if not (self.root / ".git").exists():
            self._run_git(["init"])
            self._run_git(["config", "user.name", "DeepResearch Wiki Bot"])
            self._run_git(["config", "user.email", "wiki-bot@local.dev"])

        if not self.log_path.exists():
            self.log_path.write_text(
                "# LLM Wiki 变更与巡检日志\n\n"
                f"- `{datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')}` 初始化本地 Git/Markdown 知识库。\n",
                encoding="utf-8",
            )

        # 首次初始化时写入 2 篇高质量中文示范页，确保开箱即可体验双链图谱、Wiki 上下文注入与 Lint 巡检
        existing_pages = [p for p in self.wiki_dir.glob("*.md") if p.name != "index.md"]
        if not existing_pages:
            self._seed_initial_pages()
            self.rebuild_index()
            self.git_commit("chore(vault): 初始化 LLM Wiki 示例知识页与目录索引")
        elif not self.index_path.exists():
            self.rebuild_index()

    def _seed_initial_pages(self) -> None:
        seed1 = render_page_markdown(
            title="向量数据库选型",
            category="architecture",
            tags=["RAG", "Qdrant", "pgvector", "Weaviate"],
            summary="个人与中小规模 AI 应用中 Qdrant、pgvector 与 Weaviate 的核心权衡与历史观察。",
            body=(
                "# 向量数据库选型\n\n"
                "## 核心结论\n"
                "- **pgvector**：复用现有 PostgreSQL 栈、事务一致性强；2024 年早期观察认为其仅适合十万级以下规模且缺乏原生稀疏向量混合检索（待结合 2025–2026 年最新进展复核）。\n"
                "- **Qdrant**：Rust 编写、内存占用低、原生支持标量量化与过滤检索，适合独立部署的中大规模向量检索。\n"
                "- **Weaviate**：开箱即用混合检索与模块化生态，适合多租户知识库（Dify 默认内置选项）。\n\n"
                "## 关联知识\n"
                "- 在个人持续研究场景中，可与 [[llm-wiki-知识编译架构|LLM Wiki 知识编译架构]] 对比阅读。\n"
                "- 评测方法参考 [[rag-评估指标体系|RAG 评估指标体系]]（待研究补充）。\n"
            ),
            updated_at="2026-01-15",
        )
        seed2 = render_page_markdown(
            title="LLM Wiki 知识编译架构",
            category="concept",
            tags=["LLM-Wiki", "Agent", "知识管理", "Git"],
            summary="受 Karpathy 启发的入库编译式 Markdown 知识库范式：raw 原始归档、wiki 增量编译与 Lint 矛盾巡检。",
            body=(
                "# LLM Wiki 知识编译架构\n\n"
                "## 核心思想\n"
                "与传统 RAG「每次提问临时切片重算」不同，LLM Wiki 在新资料入库时由大模型增量编译为结构化、带双向链接的 Markdown 页面，并用 Git 记录完整演进历史。\n\n"
                "## 三大核心流水线\n"
                "1. **研究前检索（Pre-Research Context）**：读取 `wiki/index.md` 与 MySQL 元数据索引，将已有结论注入深度研究 Agent，避免重复调研。\n"
                "2. **研究后编译（Compile & Diff）**：原始研报归档至 `/raw`，大模型增量生成概念页 Diff，人工确认后原子写入 `/wiki` 并自动 Git Commit。\n"
                "3. **定期巡检（Lint）**：规则层检测断链与孤岛页，语义层排查跨页观点冲突、过期结论与知识盲区。\n\n"
                "## 关联知识\n"
                "- 与传统检索方案的关系见 [[向量数据库选型]]。\n"
            ),
            updated_at="2026-12-31",
        )
        self._safe_wiki_path("向量数据库选型").write_text(seed1, encoding="utf-8")
        self._safe_wiki_path("llm-wiki-知识编译架构").write_text(seed2, encoding="utf-8")

    def _safe_wiki_path(self, slug: str) -> Path:
        clean_slug = slugify(slug)
        if clean_slug == "index":
            raise ValueError("slug 不能为保留名称 index")
        target = (self.wiki_dir / f"{clean_slug}.md").resolve()
        if target.parent != self.wiki_dir.resolve():
            raise ValueError("检测到非法文件路径")
        return target

    def save_raw_report(self, run_id: str, topic: str, report_md: str, audit_summary: str | None = None) -> str:
        self.raw_dir.mkdir(parents=True, exist_ok=True)
        stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M")
        filename = f"{stamp}-{slugify(topic)[:48]}-{run_id[:8]}.md"
        path = (self.raw_dir / filename).resolve()
        if path.parent != self.raw_dir.resolve():
            raise ValueError("检测到非法归档路径")
        header = (
            "---\n"
            f"run_id: {run_id}\n"
            f"topic: {topic.replace(chr(10), ' ')}\n"
            f"archived_at: {datetime.now(timezone.utc).isoformat()}\n"
            f"audit_summary: {(audit_summary or '').replace(chr(10), ' ')}\n"
            "---\n\n"
        )
        path.write_text(header + (report_md or "").strip() + "\n", encoding="utf-8")
        return f"raw/{filename}"

    def read_wiki_raw(self, slug: str) -> str | None:
        path = self._safe_wiki_path(slug)
        if not path.exists():
            return None
        return path.read_text(encoding="utf-8")

    def write_wiki_page(
        self,
        slug: str,
        title: str,
        category: str,
        tags: list[str],
        summary: str,
        content: str,
    ) -> Path:
        with self.write_lock():
            path = self._safe_wiki_path(slug)
            rendered = render_page_markdown(
                title=title,
                category=category,
                tags=tags,
                summary=summary,
                body=content,
            )
            path.write_text(rendered, encoding="utf-8")
            return path

    def delete_wiki_page(self, slug: str) -> bool:
        with self.write_lock():
            path = self._safe_wiki_path(slug)
            if not path.exists():
                return False
            path.unlink()
            return True

    def append_log(self, entry: str) -> None:
        with self.write_lock():
            stamp = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
            line = f"- `{stamp}` {entry.strip()}\n"
            with self.log_path.open("a", encoding="utf-8") as f:
                f.write(line)

    def read_index(self) -> str:
        if not self.index_path.exists():
            self.rebuild_index()
        return self.index_path.read_text(encoding="utf-8")

    def rebuild_index(self) -> str:
        pages: list[dict[str, Any]] = []
        for md_file in sorted(self.wiki_dir.glob("*.md")):
            if md_file.name == "index.md":
                continue
            raw = md_file.read_text(encoding="utf-8")
            meta, body = parse_frontmatter(raw)
            slug = md_file.stem
            title = str(meta.get("title") or slug)
            category = str(meta.get("category") or "concept")
            summary = str(meta.get("summary") or "").strip()
            if not summary:
                first_para = next((ln.strip() for ln in body.splitlines() if ln.strip() and not ln.startswith("#")), "")
                summary = first_para[:120]
            pages.append({"slug": slug, "title": title, "category": category, "summary": summary})

        lines = [
            "# LLM Wiki 目录索引（自动维护）",
            "",
            f"> 共收录 **{len(pages)}** 篇知识页 · 最近刷新：`{datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')}`",
            "",
        ]
        by_cat: dict[str, list[dict[str, Any]]] = {}
        for p in pages:
            by_cat.setdefault(p["category"], []).append(p)

        for cat in sorted(by_cat.keys()):
            lines.append(f"## {cat}")
            for p in by_cat[cat]:
                lines.append(f"- [[{p['slug']}|{p['title']}]]：{p['summary']}")
            lines.append("")

        content = "\n".join(lines).strip() + "\n"
        self.index_path.write_text(content, encoding="utf-8")
        return content

    def _run_git(self, args: list[str]) -> tuple[int, str]:
        try:
            proc = subprocess.run(
                ["git", "-C", str(self.root), *args],
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                encoding="utf-8",
                errors="replace",
                timeout=15,
            )
            return proc.returncode, (proc.stdout or proc.stderr).strip()
        except Exception as exc:
            return 1, str(exc)

    def git_commit(self, message: str) -> str | None:
        with self.write_lock():
            self._run_git(["add", "-A"])
            rc, _ = self._run_git(["commit", "-m", message])
            if rc != 0:
                _, head = self._run_git(["rev-parse", "--short", "HEAD"])
                return head if head and "fatal" not in head.lower() else None
            _, head = self._run_git(["rev-parse", "--short", "HEAD"])
            return head or None

    def get_git_log(self, limit: int = 15) -> list[dict[str, str]]:
        rc, out = self._run_git(["log", f"-n{limit}", "--pretty=format:%h|%ad|%s", "--date=short"])
        if rc != 0 or not out:
            return []
        items: list[dict[str, str]] = []
        for line in out.splitlines():
            parts = line.split("|", 2)
            if len(parts) == 3:
                items.append({"hash": parts[0], "date": parts[1], "message": parts[2]})
        return items

    def sync_vault_to_db(self, db: Session) -> dict[str, int]:
        """将本地 vault/wiki/*.md 与 MySQL wiki_pages、wiki_links 双向索引同步（互斥锁保护）。"""
        with self.write_lock():
            return self._sync_vault_to_db_locked(db)

    def _sync_vault_to_db_locked(self, db: Session) -> dict[str, int]:
        self._ensure_initialized_locked()
        _, latest_commit = self._run_git(["rev-parse", "--short", "HEAD"])
        commit_hash = latest_commit if latest_commit and "fatal" not in latest_commit.lower() else None

        disk_pages: dict[str, dict[str, Any]] = {}
        all_edges: list[tuple[str, str, str]] = []

        for md_file in sorted(self.wiki_dir.glob("*.md")):
            if md_file.name == "index.md":
                continue
            raw = md_file.read_text(encoding="utf-8")
            meta, body = parse_frontmatter(raw)
            slug = md_file.stem
            title = str(meta.get("title") or slug).strip()
            category = str(meta.get("category") or "concept").strip()
            tags = meta.get("tags") if isinstance(meta.get("tags"), list) else []
            summary = str(meta.get("summary") or "").strip()
            if not summary:
                summary = next(
                    (ln.strip() for ln in body.splitlines() if ln.strip() and not ln.startswith("#")),
                    "",
                )[:200]
            content_hash = hashlib.sha256(raw.encode("utf-8")).hexdigest()
            disk_pages[slug] = {
                "slug": slug,
                "title": title,
                "category": category,
                "tags": tags,
                "summary": summary,
                "file_path": f"wiki/{md_file.name}",
                "content_preview": body[:4000],
                "content_hash": content_hash,
                "word_count": len(body.strip()),
                "git_commit": commit_hash,
            }
            for target_slug, label in extract_wikilinks(body):
                if target_slug != slug:
                    all_edges.append((slug, target_slug, label))

        # 同步 wiki_pages，并记录变更与删除清单用于增量同步 Milvus（保证三端强一致）
        existing_rows = {row.slug: row for row in db.scalars(select(WikiPage)).all()}
        changed_for_milvus: list[dict[str, Any]] = []
        for slug, info in disk_pages.items():
            row = existing_rows.get(slug)
            if row is None:
                db.add(
                    WikiPage(
                        slug=slug,
                        title=info["title"],
                        category=info["category"],
                        tags_json=info["tags"],
                        summary=info["summary"],
                        file_path=info["file_path"],
                        content_preview=info["content_preview"],
                        content_hash=info["content_hash"],
                        word_count=info["word_count"],
                        git_commit=info["git_commit"],
                    )
                )
                changed_for_milvus.append(info)
            elif row.content_hash != info["content_hash"]:
                row.title = info["title"]
                row.category = info["category"]
                row.tags_json = info["tags"]
                row.summary = info["summary"]
                row.file_path = info["file_path"]
                row.content_preview = info["content_preview"]
                row.content_hash = info["content_hash"]
                row.word_count = info["word_count"]
                row.git_commit = info["git_commit"]
                row.updated_at = utcnow_naive()
                changed_for_milvus.append(info)

        # 删除磁盘上已不存在的旧记录
        stale_slugs = list(set(existing_rows.keys()) - set(disk_pages.keys()))
        for stale_slug in stale_slugs:
            db.delete(existing_rows[stale_slug])

        # 重建有向双链边表并精准标记断链
        db.execute(delete(WikiLink))
        existing_slugs = set(disk_pages.keys())
        # 同时建立 title -> slug 映射，支持用中文标题写 [[向量数据库选型]]
        title_to_slug = {slugify(v["title"]): k for k, v in disk_pages.items()}
        dedup_edges: set[tuple[str, str]] = set()
        broken_count = 0
        for src, tgt, label in all_edges:
            resolved_tgt = tgt if tgt in existing_slugs else title_to_slug.get(tgt, tgt)
            if (src, resolved_tgt) in dedup_edges:
                continue
            dedup_edges.add((src, resolved_tgt))
            is_broken = resolved_tgt not in existing_slugs
            if is_broken:
                broken_count += 1
            db.add(
                WikiLink(
                    source_slug=src,
                    target_slug=resolved_tgt,
                    target_label=label,
                    is_broken=is_broken,
                )
            )
        db.commit()

        # 增量同步变更/删除的 Wiki 向量到 Milvus（服务未启动时安全跳过，不阻塞主链路）
        milvus_synced = 0
        if settings.milvus_uri.strip():
            try:
                mv = MilvusVectorService()
                ok, _ = mv.check_health()
                if ok:
                    # 若 Milvus 集合尚为空，则全量补齐所有磁盘页
                    targets = changed_for_milvus
                    if not targets and disk_pages:
                        probe = mv.search_wiki_slugs("知识", top_k=1)
                        if not probe:
                            targets = list(disk_pages.values())
                    for info in targets:
                        raw_txt = self.read_wiki_raw(info["slug"]) or ""
                        _, body_txt = parse_frontmatter(raw_txt)
                        mv.upsert_wiki_page(
                            slug=info["slug"],
                            title=info["title"],
                            category=info["category"],
                            content_hash=info["content_hash"],
                            body=body_txt,
                        )
                        milvus_synced += 1
                    for stale_slug in stale_slugs:
                        mv.delete_wiki_page(stale_slug)
            except Exception:
                pass

        return {
            "pages": len(disk_pages),
            "links": len(dedup_edges),
            "broken_links": broken_count,
            "milvus_synced": milvus_synced,
        }

    def _fetch_candidate_pages(self, db: Session, topic: str, limit: int = 20) -> list[WikiPage]:
        """两阶段召回粗排：MySQL 8.0 优先命中 FULLTEXT ngram 索引，SQLite/未命中时限量回退。"""
        dialect_name = db.bind.dialect.name if db.bind is not None else ""
        clean_q = (topic or "").strip()

        if dialect_name == "mysql" and len(clean_q) >= 2:
            try:
                slug_rows = db.execute(
                    text(
                        "SELECT slug FROM wiki_pages "
                        "WHERE MATCH(title, summary, content_preview) AGAINST(:q IN NATURAL LANGUAGE MODE) "
                        "ORDER BY MATCH(title, summary, content_preview) AGAINST(:q IN NATURAL LANGUAGE MODE) DESC "
                        "LIMIT :lim"
                    ),
                    {"q": clean_q, "lim": limit},
                ).fetchall()
                slugs = [r[0] for r in slug_rows]
                if slugs:
                    rows = db.scalars(select(WikiPage).where(WikiPage.slug.in_(slugs))).all()
                    by_slug = {r.slug: r for r in rows}
                    return [by_slug[s] for s in slugs if s in by_slug]
            except Exception:
                # 若索引缺失或查询语法异常，降级为最近更新的有限集合
                db.rollback()

        return list(db.scalars(select(WikiPage).order_by(WikiPage.updated_at.desc()).limit(max(limit, 30))).all())

    def lookup_wiki_context(self, db: Session, topic: str, top_k: int = 3, max_chars: int = 5600) -> dict[str, Any]:
        """研究前多路混合召回：MySQL FULLTEXT ngram 词法路 + Milvus 语义向量路 -> RRF 倒数排名融合。"""
        query_tokens = _extract_tokens(topic)
        if not query_tokens:
            return {"matched_slugs": [], "matched_titles": [], "wiki_context": "", "retrieval_mode": "none"}

        # 路 1：MySQL 精确词法粗排 + 标题/标签/摘要加权精排
        pages = self._fetch_candidate_pages(db, topic, limit=20)
        scored: list[tuple[float, WikiPage]] = []
        for page in pages:
            title_tokens = _extract_tokens(page.title)
            tag_tokens = _extract_tokens(" ".join(page.tags_json or []))
            summary_tokens = _extract_tokens(page.summary or "")
            body_tokens = _extract_tokens((page.content_preview or "")[:1500])

            score = (
                len(query_tokens & title_tokens) * 5.0
                + len(query_tokens & tag_tokens) * 3.5
                + len(query_tokens & summary_tokens) * 2.0
                + len(query_tokens & body_tokens) * 0.6
            )
            if score > 0:
                scored.append((score, page))

        scored.sort(key=lambda item: item[0], reverse=True)
        mysql_slugs = [p.slug for _, p in scored[:10]]

        # 路 2：Milvus 语义向量召回（解决跨词同义检索盲区）
        milvus_slugs: list[str] = []
        if settings.milvus_uri.strip():
            try:
                mv = MilvusVectorService()
                hits = mv.search_wiki_slugs(topic, top_k=10)
                # 仅保留余弦相似度达到基本相关阈值的候选
                milvus_slugs = [h["slug"] for h in hits if h.get("score", 0.0) >= 0.30]
            except Exception:
                milvus_slugs = []

        if mysql_slugs and milvus_slugs:
            retrieval_mode = "hybrid_rrf"
            fused_slugs = rrf_fuse(mysql_slugs, milvus_slugs, k=60)[:top_k]
        elif milvus_slugs:
            retrieval_mode = "milvus_only"
            fused_slugs = milvus_slugs[:top_k]
        elif mysql_slugs:
            retrieval_mode = "mysql_only"
            fused_slugs = mysql_slugs[:top_k]
        else:
            return {"matched_slugs": [], "matched_titles": [], "wiki_context": "", "retrieval_mode": "none"}

        page_rows = db.scalars(select(WikiPage).where(WikiPage.slug.in_(fused_slugs))).all()
        by_slug = {p.slug: p for p in page_rows}
        selected = [by_slug[s] for s in fused_slugs if s in by_slug]
        if not selected:
            return {"matched_slugs": [], "matched_titles": [], "wiki_context": "", "retrieval_mode": "none"}

        blocks: list[str] = []
        used_slugs: list[str] = []
        used_titles: list[str] = []
        total_len = 0
        for page in selected:
            raw = self.read_wiki_raw(page.slug) or ""
            _, body = parse_frontmatter(raw)
            snippet = (
                f"【已有 Wiki：{page.title}（slug: {page.slug}，分类: {page.category}）】\n"
                f"摘要：{page.summary or '无'}\n"
                f"{body.strip()[:1700]}"
            )
            if total_len + len(snippet) > max_chars and blocks:
                break
            blocks.append(snippet)
            used_slugs.append(page.slug)
            used_titles.append(page.title)
            total_len += len(snippet) + 10

        return {
            "matched_slugs": used_slugs,
            "matched_titles": used_titles,
            "wiki_context": "\n\n---\n\n".join(blocks)[:max_chars],
            "retrieval_mode": retrieval_mode,
        }
