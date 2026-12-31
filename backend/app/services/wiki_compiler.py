from __future__ import annotations

import re
from typing import Any

from sqlalchemy.orm import Session

from ..models import ResearchRun
from ..schemas import CompileApplyRequest, CompileApplyResponse, CompilePageDiff, CompilePreviewResponse
from .llm_client import OpenAICompatLLMClient
from .vault_service import VaultService, compute_unified_diff, parse_frontmatter, render_page_markdown, slugify

COMPILE_SYSTEM_PROMPT = """你是资深技术知识库维护架构师（LLM Wiki 编译器）。
你的任务是：将一篇最新的深度研究报告，增量编译进现有的本地 Markdown Wiki 知识库。

请严格输出纯 JSON（不要加多余解释），格式如下：
{
  "log_entry": "一句话总结本次编译新建/更新了哪些知识页（简体中文，60字以内）",
  "pages": [
    {
      "slug": "简洁稳定的文件名slug（优先复用已有相关页面的slug，仅含中英文/数字/连字符）",
      "title": "页面标题（简体中文）",
      "category": "concept | architecture | comparison | paper | practice",
      "tags": ["标签1", "标签2"],
      "summary": "一句话核心摘要（80字以内）",
      "content": "完整 Markdown 正文（不含 frontmatter；必须使用 [[其他页面slug|显示名]] 建立双向链接；若更新已有页面，请融合旧知识并明确标注最新演进或修正之处）"
    }
  ]
}

约束：
1. 每次编译产出 1 到 3 篇高信息密度页面，不要切得过于零碎。
2. 如果新研报与已有 Wiki 页面主题高度重合，必须复用已有 slug 做增量更新，保留有价值的历史观察并补充最新进展。
3. 严禁编造研报中未提及的外部链接；保留关键事实、对比结论与局限性。
4. 全程使用简体中文。"""


class WikiCompilerService:
    def __init__(self, vault: VaultService, llm: OpenAICompatLLMClient | None = None):
        self.vault = vault
        self.llm = llm or OpenAICompatLLMClient()

    async def preview_compile(self, db: Session, run: ResearchRun) -> CompilePreviewResponse:
        if not (run.report_markdown or "").strip():
            raise ValueError("该研究任务尚未生成有效研报，无法编译到 Wiki")

        # 1. 确保原始研报归档到 vault/raw/
        raw_path = run.report_file_path
        if not raw_path or not (self.vault.root / raw_path).exists():
            raw_path = self.vault.save_raw_report(
                run_id=run.id,
                topic=run.topic,
                report_md=run.report_markdown or "",
                audit_summary=run.audit_summary,
            )
            run.report_file_path = raw_path
            db.commit()

        # 2. 读取当前 wiki/index.md 与相关已有页
        index_md = self.vault.read_index()
        related = self.vault.lookup_wiki_context(db, run.topic, top_k=2, max_chars=3000)

        engine_mode = "llm"
        fallback_reason: str | None = None
        plan_pages: list[dict[str, Any]] = []
        log_entry = ""

        if self.llm.is_ready():
            user_prompt = (
                f"【研究课题】\n{run.topic}\n\n"
                f"【原始归档路径】\n{raw_path}\n\n"
                f"【当前 Wiki 目录 index.md】\n{index_md[:2500]}\n\n"
                f"【高度相关的已有 Wiki 页面】\n{related.get('wiki_context') or '暂无'}\n\n"
                f"【最新深度研究报告】\n{(run.report_markdown or '')[:14000]}\n\n"
                "请输出增量编译计划 JSON。"
            )
            try:
                parsed = await self.llm.chat_json(COMPILE_SYSTEM_PROMPT, user_prompt, temperature=0.2)
                raw_pages = parsed.get("pages")
                if isinstance(raw_pages, list) and raw_pages:
                    plan_pages = [p for p in raw_pages if isinstance(p, dict)][:3]
                    log_entry = str(parsed.get("log_entry") or "").strip()
                else:
                    engine_mode = "heuristic"
                    fallback_reason = "LLM 返回内容未包含有效 pages 结构，已降级为确定性规则编译"
            except Exception as exc:
                engine_mode = "heuristic"
                fallback_reason = f"LLM 语义编译调用失败（{type(exc).__name__}: {str(exc)[:160]}），已降级为确定性规则编译"
        else:
            engine_mode = "heuristic"
            fallback_reason = "未配置 LLM_API_KEY，当前使用确定性规则编译模式"

        if not plan_pages:
            engine_mode = "heuristic"
            plan_pages, log_entry = self._build_heuristic_plan(run, raw_path, related.get("matched_slugs") or [])

        # 3. 计算每页的 Unified Diff（不落盘）
        diffs: list[CompilePageDiff] = []
        for item in plan_pages:
            title = str(item.get("title") or run.topic).strip()[:200]
            raw_slug = str(item.get("slug") or title)
            slug = slugify(raw_slug)
            if slug == "index":
                slug = f"topic-{slugify(title)[:40]}"
            category = str(item.get("category") or "concept").strip()[:60]
            tags = [str(t).strip() for t in (item.get("tags") or []) if str(t).strip()][:8]
            summary = str(item.get("summary") or f"围绕「{title}」整理的深度研究知识页").strip()[:300]
            body = str(item.get("content") or "").strip()
            if not body:
                continue

            old_raw = self.vault.read_wiki_raw(slug)
            action = "update" if old_raw is not None else "create"
            new_rendered = render_page_markdown(
                title=title,
                category=category,
                tags=tags,
                summary=summary,
                body=body,
            )
            diff_text = compute_unified_diff(old_raw or "", new_rendered, f"{slug}.md")
            diffs.append(
                CompilePageDiff(
                    slug=slug,
                    title=title,
                    category=category,
                    tags=tags,
                    summary=summary,
                    action=action,
                    new_content=new_rendered,
                    diff=diff_text,
                )
            )

        if not log_entry:
            names = "、".join(p.title for p in diffs)
            log_entry = f"从研究任务「{run.topic[:30]}」编译更新 Wiki：{names}"

        return CompilePreviewResponse(
            run_id=run.id,
            raw_archive_path=raw_path,
            log_entry=log_entry,
            engine_mode=engine_mode,
            fallback_reason=fallback_reason,
            pages=diffs,
        )

    def _build_heuristic_plan(
        self,
        run: ResearchRun,
        raw_path: str,
        related_slugs: list[str],
    ) -> tuple[list[dict[str, Any]], str]:
        """未配置 LLM_API_KEY 时的确定性编译兜底方案。"""
        slug = slugify(run.topic)[:60]
        report = (run.report_markdown or "").strip()
        # 去掉文末的引用审计区块，避免重复堆叠
        main_body = re.split(r"\n---\s*\n##\s*引用可信度审计", report, maxsplit=1)[0].strip()
        links_md = ""
        if related_slugs:
            links_md = "\n\n## 关联知识\n" + "\n".join(f"- [[{s}]]" for s in related_slugs)
        body = (
            f"# {run.topic}\n\n"
            f"> 原始研报归档：`{raw_path}` · 引用审计：{run.audit_summary or '见原报告'}\n\n"
            f"{main_body[:6000]}"
            f"{links_md}\n"
        )
        page = {
            "slug": slug,
            "title": run.topic[:80],
            "category": "comparison" if "对比" in run.topic or "vs" in run.topic.lower() else "concept",
            "tags": [run.mode, "DeepResearch"],
            "summary": f"基于深度研究任务「{run.topic[:50]}」自动归档与整理的结构化知识页。",
            "content": body,
        }
        return [page], f"（规则模式）归档并编译研报「{run.topic[:32]}」至 Wiki"

    def apply_compile(self, db: Session, req: CompileApplyRequest) -> CompileApplyResponse:
        with self.vault.write_lock():
            written_slugs: list[str] = []
            for page in req.pages:
                meta, body = parse_frontmatter(page.new_content)
                self.vault.write_wiki_page(
                    slug=page.slug,
                    title=str(meta.get("title") or page.title),
                    category=str(meta.get("category") or page.category),
                    tags=page.tags or (meta.get("tags") if isinstance(meta.get("tags"), list) else []),
                    summary=str(meta.get("summary") or page.summary),
                    content=body,
                )
                written_slugs.append(slugify(page.slug))

            self.vault.rebuild_index()
            self.vault.append_log(f"[Compile] {req.log_entry}（涉及页面：{', '.join(written_slugs)}）")
            commit_hash = self.vault.git_commit(f"docs(wiki): {req.log_entry[:72]}")
            self.vault.sync_vault_to_db(db)

            run = db.get(ResearchRun, req.run_id)
            if run is not None:
                run.compiled_to_wiki = True
                db.commit()

            return CompileApplyResponse(
                run_id=req.run_id,
                written_slugs=written_slugs,
                git_commit=commit_hash,
                index_updated=True,
            )
