from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import WikiLink, WikiLintReport, WikiPage
from ..schemas import LintFinding, LintReportOut
from .llm_client import OpenAICompatLLMClient
from .vault_service import VaultService

LINT_SYSTEM_PROMPT = """你是严格的知识库质量审计专家（LLM Wiki Linter）。
请审阅以下本地 Wiki 全部页面的元数据与正文摘录，识别高价值的维护问题，并严格输出纯 JSON：
{
  "summary": "一句简明体检结论（简体中文，80字内）",
  "findings": [
    {
      "kind": "conflict | stale | gap",
      "severity": "high | medium | low",
      "title": "问题简明标题（25字内）",
      "pages": ["相关slug1", "相关slug2"],
      "detail": "具体说明哪里存在观点冲突、过时结论或知识盲区（120字内）",
      "suggested_topic": "如果建议用深度研究 Agent 补查，给出一个可直接提交的研究主题；否则为 null"
    }
  ]
}

注意：
1. conflict：不同页面之间存在互相矛盾的结论、指标或前提假设。
2. stale：页面中明确标注了较早年份（如 2023/2024）或“待复核”的结论，可能已随技术演进过时。
3. gap：被反复提及但尚未建页、或体系中明显缺失的关键主题（给出具体可执行的 suggested_topic）。
4. 最多输出 6 条最值得人工处理的问题，宁缺毋滥，不要胡编不存在的页面 slug。"""


class WikiLinterService:
    def __init__(self, vault: VaultService, llm: OpenAICompatLLMClient | None = None):
        self.vault = vault
        self.llm = llm or OpenAICompatLLMClient()

    async def run_lint(self, db: Session) -> LintReportOut:
        self.vault.sync_vault_to_db(db)
        pages = db.scalars(select(WikiPage).order_by(WikiPage.updated_at.desc())).all()
        links = db.scalars(select(WikiLink)).all()

        findings: list[LintFinding] = []

        # 1. 确定性规则层：断链检测
        broken_by_target: dict[str, list[str]] = {}
        in_degree: dict[str, int] = {p.slug: 0 for p in pages}
        out_degree: dict[str, int] = {p.slug: 0 for p in pages}

        for edge in links:
            if edge.source_slug in out_degree:
                out_degree[edge.source_slug] += 1
            if edge.is_broken:
                broken_by_target.setdefault(edge.target_slug, []).append(edge.source_slug)
            elif edge.target_slug in in_degree:
                in_degree[edge.target_slug] += 1

        for target_slug, sources in broken_by_target.items():
            findings.append(
                LintFinding(
                    kind="broken_link",
                    severity="high",
                    title=f"断链：[[{target_slug}]] 尚未建页",
                    pages=sorted(set(sources)),
                    detail=f"页面 {', '.join(sorted(set(sources)))} 引用了 [[{target_slug}]]，但对应知识页尚不存在。",
                    suggested_topic=f"深入研究 {target_slug.replace('-', ' ')} 的核心原理与工程实践",
                )
            )

        # 2. 确定性规则层：孤岛页面与超期提示
        cutoff = datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(days=180)
        if len(pages) > 1:
            for p in pages:
                if in_degree.get(p.slug, 0) == 0 and out_degree.get(p.slug, 0) == 0:
                    findings.append(
                        LintFinding(
                            kind="gap",
                            severity="low",
                            title=f"孤岛页面：{p.title}",
                            pages=[p.slug],
                            detail="该页面与其他 Wiki 页面没有任何双向链接关联，建议在相关概念页补充 [[双链]]。",
                            suggested_topic=None,
                        )
                    )
                if p.updated_at and p.updated_at < cutoff:
                    findings.append(
                        LintFinding(
                            kind="stale",
                            severity="medium",
                            title=f"长期未更新：{p.title}",
                            pages=[p.slug],
                            detail="该页面已超过 180 天未刷新，建议结合最新进展复核结论。",
                            suggested_topic=f"{p.title} 最新进展与架构演进",
                        )
                    )

        # 3. LLM 语义层：跨页观点冲突、潜在过期结论与知识盲区
        run_mode = "rule_only"
        llm_summary = ""
        fallback_reason: str | None = None
        if self.llm.is_ready() and pages:
            digest_blocks = []
            for p in pages[:18]:
                digest_blocks.append(
                    f"### [{p.slug}] {p.title} (category={p.category}, updated={p.updated_at.strftime('%Y-%m-%d')})\n"
                    f"摘要：{p.summary or '无'}\n"
                    f"节选：{(p.content_preview or '')[:900]}"
                )
            user_prompt = (
                f"当前日期：{datetime.now(timezone.utc).strftime('%Y-%m-%d')}\n"
                f"Wiki 页面总数：{len(pages)}\n\n"
                + "\n\n---\n\n".join(digest_blocks)
            )
            try:
                parsed = await self.llm.chat_json(LINT_SYSTEM_PROMPT, user_prompt, temperature=0.2)
                if not parsed:
                    fallback_reason = "LLM 巡检返回非预期 JSON，已仅保留确定性规则检测结果"
                else:
                    run_mode = "hybrid"
                    llm_summary = str(parsed.get("summary") or "").strip()
                    raw_findings = parsed.get("findings")
                    if isinstance(raw_findings, list):
                        for item in raw_findings[:6]:
                            if not isinstance(item, dict):
                                continue
                            kind = str(item.get("kind") or "gap").strip()
                            if kind not in ("conflict", "stale", "gap"):
                                kind = "gap"
                            sev = str(item.get("severity") or "medium").strip()
                            if sev not in ("high", "medium", "low"):
                                sev = "medium"
                            findings.append(
                                LintFinding(
                                    kind=kind,  # type: ignore[arg-type]
                                    severity=sev,  # type: ignore[arg-type]
                                    title=str(item.get("title") or "待核查问题")[:100],
                                    pages=[str(x) for x in (item.get("pages") or []) if str(x).strip()],
                                    detail=str(item.get("detail") or "").strip()[:400],
                                    suggested_topic=(str(item.get("suggested_topic")).strip() if item.get("suggested_topic") else None),
                                )
                            )
            except Exception as exc:
                run_mode = "rule_only"
                fallback_reason = f"LLM 语义巡检调用失败（{type(exc).__name__}: {str(exc)[:160]}），已降级为规则检测"
        elif not self.llm.is_ready():
            fallback_reason = "未配置 LLM_API_KEY，当前仅执行确定性规则检测（断链/孤岛/超期）"

        conflict_cnt = sum(1 for f in findings if f.kind == "conflict")
        stale_cnt = sum(1 for f in findings if f.kind == "stale")
        broken_cnt = sum(1 for f in findings if f.kind == "broken_link")
        gap_cnt = sum(1 for f in findings if f.kind == "gap")

        summary = llm_summary or (
            f"共巡检 {len(pages)} 篇 Wiki 页面：发现断链 {broken_cnt} 处、观点冲突 {conflict_cnt} 处、"
            f"过期风险 {stale_cnt} 处、知识盲区 {gap_cnt} 处。"
        )

        record = WikiLintReport(
            run_mode=run_mode,
            page_count=len(pages),
            conflict_count=conflict_cnt,
            stale_count=stale_cnt,
            broken_link_count=broken_cnt,
            gap_count=gap_cnt,
            findings_json=json.dumps([f.model_dump() for f in findings], ensure_ascii=False),
            summary=summary,
        )
        db.add(record)
        db.commit()
        db.refresh(record)

        self.vault.append_log(f"[Lint/{run_mode}] {summary}")
        self.vault.git_commit(f"chore(wiki-lint): 完成知识库体检（问题 {len(findings)} 项）")

        return LintReportOut(
            id=record.id,
            run_mode=record.run_mode,
            page_count=record.page_count,
            conflict_count=record.conflict_count,
            stale_count=record.stale_count,
            broken_link_count=record.broken_link_count,
            gap_count=record.gap_count,
            summary=record.summary,
            fallback_reason=fallback_reason,
            findings=findings,
            created_at=record.created_at,
        )
