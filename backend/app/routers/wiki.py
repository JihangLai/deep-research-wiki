from __future__ import annotations

import json

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import or_, select, text
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import ResearchRun, WikiLink, WikiLintReport, WikiPage
from ..schemas import (
    CompileApplyRequest,
    CompileApplyResponse,
    CompilePreviewRequest,
    CompilePreviewResponse,
    GraphResponse,
    LintFinding,
    LintReportOut,
    WikiContextLookupResponse,
    WikiPageDetail,
    WikiPageSummary,
    WikiPageUpsertRequest,
)
from ..services.vault_service import VaultService, parse_frontmatter, slugify
from ..services.wiki_compiler import WikiCompilerService
from ..services.wiki_linter import WikiLinterService

router = APIRouter(prefix="/api/wiki", tags=["wiki"])


def _page_to_summary(row: WikiPage) -> WikiPageSummary:
    return WikiPageSummary(
        slug=row.slug,
        title=row.title,
        category=row.category,
        tags=list(row.tags_json or []),
        summary=row.summary or "",
        word_count=row.word_count,
        updated_at=row.updated_at,
    )


@router.get("/pages", response_model=list[WikiPageSummary])
def list_wiki_pages(q: str = Query(default=""), db: Session = Depends(get_db)):
    kw = q.strip()
    if not kw:
        rows = db.scalars(select(WikiPage).order_by(WikiPage.updated_at.desc())).all()
        return [_page_to_summary(r) for r in rows]

    dialect_name = db.bind.dialect.name if db.bind is not None else ""
    if dialect_name == "mysql" and len(kw) >= 2:
        try:
            # 优先命中 MySQL 8.0 FULLTEXT ngram 索引（ft_wiki_search）按相关度排序
            slug_rows = db.execute(
                text(
                    "SELECT slug FROM wiki_pages "
                    "WHERE MATCH(title, summary, content_preview) AGAINST(:q IN NATURAL LANGUAGE MODE) "
                    "ORDER BY MATCH(title, summary, content_preview) AGAINST(:q IN NATURAL LANGUAGE MODE) DESC "
                    "LIMIT 50"
                ),
                {"q": kw},
            ).fetchall()
            slugs = [r[0] for r in slug_rows]
            if slugs:
                rows = db.scalars(select(WikiPage).where(WikiPage.slug.in_(slugs))).all()
                by_slug = {r.slug: r for r in rows}
                return [_page_to_summary(by_slug[s]) for s in slugs if s in by_slug]
        except Exception:
            db.rollback()

    like_pat = f"%{kw}%"
    stmt = (
        select(WikiPage)
        .where(
            or_(
                WikiPage.title.like(like_pat),
                WikiPage.summary.like(like_pat),
                WikiPage.content_preview.like(like_pat),
                WikiPage.slug.like(like_pat),
            )
        )
        .order_by(WikiPage.updated_at.desc())
    )
    rows = db.scalars(stmt).all()
    return [_page_to_summary(r) for r in rows]


@router.get("/pages/{slug}", response_model=WikiPageDetail)
def get_wiki_page(slug: str, db: Session = Depends(get_db)):
    clean = slugify(slug)
    row = db.get(WikiPage, clean)
    if row is None:
        raise HTTPException(status_code=404, detail=f"Wiki 页面 {clean} 不存在")

    vault = VaultService()
    raw = vault.read_wiki_raw(clean)
    if raw is None:
        raise HTTPException(status_code=404, detail="磁盘上未找到对应 Markdown 文件")
    _, body = parse_frontmatter(raw)

    outgoing = db.scalars(select(WikiLink).where(WikiLink.source_slug == clean)).all()
    incoming = db.scalars(select(WikiLink).where(WikiLink.target_slug == clean)).all()

    title_map = {p.slug: p.title for p in db.scalars(select(WikiPage)).all()}

    return WikiPageDetail(
        **_page_to_summary(row).model_dump(),
        file_path=row.file_path,
        content=body.strip(),
        git_commit=row.git_commit,
        outgoing_links=[
            {
                "target_slug": e.target_slug,
                "label": e.target_label,
                "target_title": title_map.get(e.target_slug, e.target_label),
                "is_broken": e.is_broken,
            }
            for e in outgoing
        ],
        backlinks=[
            {
                "source_slug": e.source_slug,
                "source_title": title_map.get(e.source_slug, e.source_slug),
            }
            for e in incoming
        ],
    )


@router.put("/pages/{slug}", response_model=WikiPageDetail)
def upsert_wiki_page(slug: str, req: WikiPageUpsertRequest, db: Session = Depends(get_db)):
    clean = slugify(slug)
    vault = VaultService()
    with vault.write_lock():
        try:
            vault.write_wiki_page(
                slug=clean,
                title=req.title,
                category=req.category,
                tags=req.tags,
                summary=req.summary,
                content=req.content,
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

        vault.rebuild_index()
        vault.append_log(f"[Manual] 更新 Wiki 页面 [[{clean}|{req.title}]]")
        vault.git_commit(f"docs(wiki): 手动更新页面 {req.title[:50]}")
        vault.sync_vault_to_db(db)
    return get_wiki_page(clean, db)


@router.delete("/pages/{slug}")
def delete_wiki_page(slug: str, db: Session = Depends(get_db)):
    clean = slugify(slug)
    vault = VaultService()
    with vault.write_lock():
        try:
            removed = vault.delete_wiki_page(clean)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        if not removed:
            raise HTTPException(status_code=404, detail="Wiki 页面不存在")
        vault.rebuild_index()
        vault.append_log(f"[Manual] 删除 Wiki 页面 {clean}")
        vault.git_commit(f"docs(wiki): 删除页面 {clean}")
        vault.sync_vault_to_db(db)
    return {"deleted": True, "slug": clean}


@router.post("/context/lookup", response_model=WikiContextLookupResponse)
def lookup_context(topic: str = Query(..., min_length=1), db: Session = Depends(get_db)):
    vault = VaultService()
    res = vault.lookup_wiki_context(db, topic, top_k=3)
    return WikiContextLookupResponse(**res)


@router.get("/graph", response_model=GraphResponse)
def get_wiki_graph(db: Session = Depends(get_db)):
    pages = db.scalars(select(WikiPage)).all()
    links = db.scalars(select(WikiLink)).all()

    nodes: list[dict] = [
        {
            "id": p.slug,
            "label": p.title,
            "category": p.category,
            "exists": True,
            "word_count": p.word_count,
        }
        for p in pages
    ]
    existing_ids = {p.slug for p in pages}
    broken_ids: set[str] = set()
    edges: list[dict] = []

    for e in links:
        edges.append(
            {
                "source": e.source_slug,
                "target": e.target_slug,
                "label": e.target_label,
                "is_broken": e.is_broken,
            }
        )
        if e.is_broken and e.target_slug not in existing_ids and e.target_slug not in broken_ids:
            broken_ids.add(e.target_slug)
            nodes.append(
                {
                    "id": e.target_slug,
                    "label": e.target_label,
                    "category": "missing",
                    "exists": False,
                    "word_count": 0,
                }
            )

    return GraphResponse(nodes=nodes, edges=edges)


@router.get("/git-log")
def get_git_log(limit: int = 15):
    vault = VaultService()
    return {"commits": vault.get_git_log(limit=max(1, min(limit, 50)))}


@router.post("/sync")
def sync_vault(db: Session = Depends(get_db)):
    vault = VaultService()
    vault.rebuild_index()
    stats = vault.sync_vault_to_db(db)
    return {"synced": True, **stats}


@router.post("/compile/preview", response_model=CompilePreviewResponse)
async def preview_compile(req: CompilePreviewRequest, db: Session = Depends(get_db)):
    run = db.get(ResearchRun, req.run_id)
    if run is None:
        raise HTTPException(status_code=404, detail="未找到指定研究任务")
    compiler = WikiCompilerService(VaultService())
    try:
        return await compiler.preview_compile(db, run)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/compile/apply", response_model=CompileApplyResponse)
def apply_compile(req: CompileApplyRequest, db: Session = Depends(get_db)):
    if not req.pages:
        raise HTTPException(status_code=400, detail="待写入的 Wiki 页面列表不能为空")
    compiler = WikiCompilerService(VaultService())
    try:
        return compiler.apply_compile(db, req)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/lint", response_model=LintReportOut)
async def run_wiki_lint(db: Session = Depends(get_db)):
    linter = WikiLinterService(VaultService())
    return await linter.run_lint(db)


@router.get("/lint/latest", response_model=LintReportOut | None)
def get_latest_lint(db: Session = Depends(get_db)):
    row = db.scalars(select(WikiLintReport).order_by(WikiLintReport.id.desc()).limit(1)).first()
    if row is None:
        return None
    raw_list = json.loads(row.findings_json or "[]")
    findings = [LintFinding(**item) for item in raw_list if isinstance(item, dict)]
    return LintReportOut(
        id=row.id,
        run_mode=row.run_mode,
        page_count=row.page_count,
        conflict_count=row.conflict_count,
        stale_count=row.stale_count,
        broken_link_count=row.broken_link_count,
        gap_count=row.gap_count,
        summary=row.summary,
        findings=findings,
        created_at=row.created_at,
    )
