from __future__ import annotations

import asyncio
import json
import threading
import time
import uuid
from urllib.parse import quote

from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile
from fastapi.responses import Response, StreamingResponse
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from ..config import settings
from ..database import SessionLocal, get_db
from ..models import ResearchEvent, ResearchRun, UploadedFile, utcnow_naive
from ..schemas import (
    ResearchCreateRequest,
    ResearchEventOut,
    ResearchRunDetail,
    ResearchRunSummary,
    UploadedAttachment,
)
from ..services.dify_client import DifyWorkflowClient, parse_audit_summary
from ..services.file_parser import (
    MAX_FILES_PER_REQUEST,
    merge_wiki_and_attachments_context,
    parse_and_archive_upload,
)
from ..services.milvus_service import MilvusVectorService
from ..services.vault_service import VaultService

router = APIRouter(prefix="/api/research", tags=["research"])

# 记录运行中的研究任务与 Dify task_id，支持前端主动停止或断连时及时向 Dify 下发 /stop
_ACTIVE_TASKS_LOCK = threading.Lock()
_ACTIVE_TASKS: dict[str, dict[str, object]] = {}


def _to_summary(run: ResearchRun) -> ResearchRunSummary:
    return ResearchRunSummary(
        id=run.id,
        topic=run.topic,
        mode=run.mode,
        include_arxiv=run.include_arxiv,
        status=run.status,
        audit_source_count=run.audit_source_count,
        audit_cited_count=run.audit_cited_count,
        audit_verified_count=run.audit_verified_count,
        audit_unverified_count=run.audit_unverified_count,
        audit_rate=run.audit_rate,
        total_tokens=run.total_tokens,
        latency_ms=run.latency_ms,
        compiled_to_wiki=run.compiled_to_wiki,
        created_at=run.created_at,
        finished_at=run.finished_at,
    )


def _to_detail(run: ResearchRun) -> ResearchRunDetail:
    return ResearchRunDetail(
        **_to_summary(run).model_dump(),
        dify_run_id=run.dify_run_id,
        extra_requirements=run.extra_requirements,
        wiki_context_slugs=list(run.wiki_context_slugs or []),
        wiki_context_preview=run.wiki_context_preview,
        research_plan=run.research_plan,
        report_markdown=run.report_markdown,
        report_file_path=run.report_file_path,
        audit_summary=run.audit_summary,
        error_message=run.error_message,
        events=[
            ResearchEventOut(
                id=e.id,
                event_type=e.event_type,
                node_id=e.node_id,
                node_title=e.node_title,
                node_type=e.node_type,
                status=e.status,
                elapsed_ms=e.elapsed_ms,
                detail=e.detail,
                created_at=e.created_at,
            )
            for e in (run.events or [])
        ],
    )


def _sse_pack(event_name: str, data: dict) -> str:
    return f"event: {event_name}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


@router.get("/runs", response_model=list[ResearchRunSummary])
def list_runs(limit: int = 30, db: Session = Depends(get_db)):
    safe_limit = max(1, min(limit, 100))
    rows = db.scalars(
        select(ResearchRun).order_by(ResearchRun.created_at.desc()).limit(safe_limit)
    ).all()
    return [_to_summary(r) for r in rows]


@router.get("/runs/{run_id}", response_model=ResearchRunDetail)
def get_run(run_id: str, db: Session = Depends(get_db)):
    stmt = (
        select(ResearchRun)
        .options(selectinload(ResearchRun.events))
        .where(ResearchRun.id == run_id)
    )
    run = db.scalars(stmt).first()
    if run is None:
        raise HTTPException(status_code=404, detail="研究记录不存在")
    return _to_detail(run)


@router.delete("/runs/{run_id}")
def delete_run(run_id: str, db: Session = Depends(get_db)):
    run = db.get(ResearchRun, run_id)
    if run is None:
        raise HTTPException(status_code=404, detail="研究记录不存在")
    db.delete(run)
    db.commit()
    return {"deleted": True, "id": run_id}


@router.get("/runs/{run_id}/export")
def export_run_markdown(run_id: str, db: Session = Depends(get_db)):
    run = db.get(ResearchRun, run_id)
    if run is None or not run.report_markdown:
        raise HTTPException(status_code=404, detail="未找到可导出的研报内容")
    filename = quote(f"研报-{run.topic[:32]}.md")
    return Response(
        content=run.report_markdown.encode("utf-8"),
        media_type="text/markdown; charset=utf-8",
        headers={"Content-Disposition": f"attachment; filename*=UTF-8''{filename}"},
    )


@router.post("/attachments/parse", response_model=list[UploadedAttachment])
async def parse_attachments(files: list[UploadFile] = File(...), db: Session = Depends(get_db)):
    """解析上传的本地文档、按 file_hash 幂等防重并自动切片向量化写入 Milvus（服务离线时优雅降级为摘录模式）。"""
    if not files:
        raise HTTPException(status_code=400, detail="请至少选择一个文件")
    if len(files) > MAX_FILES_PER_REQUEST:
        raise HTTPException(status_code=400, detail=f"单次最多上传 {MAX_FILES_PER_REQUEST} 个文件")

    vault = VaultService()
    mv = MilvusVectorService() if settings.milvus_uri.strip() else None
    parsed_items: list[UploadedAttachment] = []

    for f in files:
        raw = await f.read()
        try:
            item = parse_and_archive_upload(vault, f.filename or "untitled.txt", raw)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

        full_text = str(item.pop("full_text", ""))
        file_hash = str(item.get("file_hash") or "")
        existing = db.get(UploadedFile, file_hash) if file_hash else None
        dedup_hit = False
        chunk_count = 0
        milvus_indexed = False

        if existing is not None and existing.milvus_indexed and existing.chunk_count > 0:
            dedup_hit = True
            chunk_count = existing.chunk_count
            milvus_indexed = True
        else:
            if mv is not None and full_text:
                try:
                    chunk_count = mv.index_uploaded_document(
                        file_hash=file_hash,
                        filename=str(item["filename"]),
                        cleaned_text=full_text,
                    )
                    milvus_indexed = chunk_count > 0
                except Exception:
                    milvus_indexed = False
                    chunk_count = 0

            if file_hash:
                if existing is None:
                    db.add(
                        UploadedFile(
                            file_hash=file_hash,
                            filename=str(item["filename"]),
                            ext=str(item["ext"]),
                            size_bytes=int(item["size_bytes"]),
                            char_count=int(item["char_count"]),
                            saved_path=str(item["saved_path"]),
                            chunk_count=chunk_count,
                            milvus_indexed=milvus_indexed,
                        )
                    )
                else:
                    existing.chunk_count = chunk_count
                    existing.milvus_indexed = milvus_indexed
                db.commit()

        item["chunk_count"] = chunk_count
        item["milvus_indexed"] = milvus_indexed
        item["dedup_hit"] = dedup_hit
        parsed_items.append(UploadedAttachment(**item))

    return parsed_items


@router.post("/runs/{run_id}/stop")
async def stop_research_run(run_id: str, db: Session = Depends(get_db)):
    """中止指定研究任务，并向 Dify /workflows/tasks/{task_id}/stop 下发停止请求防止继续烧 Token。"""
    with _ACTIVE_TASKS_LOCK:
        state = _ACTIVE_TASKS.get(run_id)
        task_id = str(state.get("task_id") or "") if state else ""
        if state is not None:
            state["cancelled"] = True

    dify_stopped = False
    detail = "任务已标记中止"
    if task_id:
        dify_stopped, detail = await DifyWorkflowClient().stop_workflow(task_id)

    run = db.get(ResearchRun, run_id)
    if run is None:
        raise HTTPException(status_code=404, detail="研究记录不存在")
    if run.status in ("pending", "running"):
        run.status = "cancelled"
        run.error_message = "用户已手动中止研究"
        run.finished_at = utcnow_naive()
        db.commit()

    return {"stopped": True, "run_id": run_id, "dify_stopped": dify_stopped, "detail": detail}


@router.post("/stream")
async def stream_research(req: ResearchCreateRequest, request: Request):
    """研究前自动召回本地 Wiki 上下文并融合导入的本地文件 -> SSE 流式代理 Dify 工作流 -> 落库 MySQL 与归档 /raw。"""
    vault = VaultService()
    dify = DifyWorkflowClient()

    async def event_generator():
        db = SessionLocal()
        run_id = str(uuid.uuid4())
        started_at = time.monotonic()
        with _ACTIVE_TASKS_LOCK:
            _ACTIVE_TASKS[run_id] = {"task_id": "", "cancelled": False}
        dify_task_id = ""
        cancelled = False
        try:
            vault.ensure_initialized()
            matched = (
                vault.lookup_wiki_context(db, req.topic, top_k=3)
                if req.use_wiki_context
                else {"matched_slugs": [], "matched_titles": [], "wiki_context": ""}
            )
            att_dicts = [a.model_dump() for a in req.attachments]
            # 若导入的长文档已入 Milvus，按当前研究课题语义召回最相关段落（带页码），避免硬截断丢信息
            milvus_doc_chunks: list[dict] = []
            indexed_hashes = [a.file_hash for a in req.attachments if a.milvus_indexed and a.file_hash]
            if indexed_hashes and settings.milvus_uri.strip():
                try:
                    milvus_doc_chunks = MilvusVectorService().search_uploaded_chunks(
                        query=req.topic.strip(),
                        file_hashes=indexed_hashes,
                        top_k=6,
                    )
                except Exception:
                    milvus_doc_chunks = []

            wiki_context = merge_wiki_and_attachments_context(
                matched["wiki_context"],
                att_dicts,
                milvus_chunks=milvus_doc_chunks,
            )
            matched_slugs = matched["matched_slugs"]
            matched_titles = matched["matched_titles"]
            attachment_names = [a.filename for a in req.attachments]

            run = ResearchRun(
                id=run_id,
                topic=req.topic.strip(),
                mode=req.mode,
                include_arxiv=req.include_arxiv,
                extra_requirements=req.extra_requirements.strip(),
                status="running",
                wiki_context_slugs=matched_slugs,
                wiki_context_preview=wiki_context[:2000] if wiki_context else "",
            )
            db.add(run)
            db.commit()

            yield _sse_pack(
                "run_created",
                {
                    "run_id": run_id,
                    "topic": run.topic,
                    "mode": run.mode,
                    "include_arxiv": run.include_arxiv,
                    "matched_slugs": matched_slugs,
                    "matched_titles": matched_titles,
                    "attachment_names": attachment_names,
                    "wiki_context_chars": len(wiki_context),
                },
            )

            final_outputs: dict = {}
            dify_run_id: str | None = None
            total_tokens = 0
            stream_failed: str | None = None

            async for evt in dify.stream_workflow(
                topic=run.topic,
                mode=run.mode,
                include_arxiv=run.include_arxiv,
                extra_requirements=run.extra_requirements or "",
                wiki_context=wiki_context,
            ):
                if evt.get("task_id"):
                    dify_task_id = str(evt.get("task_id"))
                    with _ACTIVE_TASKS_LOCK:
                        if run_id in _ACTIVE_TASKS:
                            _ACTIVE_TASKS[run_id]["task_id"] = dify_task_id

                with _ACTIVE_TASKS_LOCK:
                    is_marked_cancelled = bool(_ACTIVE_TASKS.get(run_id, {}).get("cancelled"))
                if is_marked_cancelled or await request.is_disconnected():
                    cancelled = True
                    if dify_task_id:
                        await dify.stop_workflow(dify_task_id)
                    break

                etype = str(evt.get("event") or "")
                data = evt.get("data") if isinstance(evt.get("data"), dict) else {}

                if etype == "workflow_started":
                    dify_run_id = str(evt.get("workflow_run_id") or data.get("id") or "")
                    run.dify_run_id = dify_run_id or None
                    db.commit()
                    yield _sse_pack("workflow_started", {"run_id": run_id, "dify_run_id": dify_run_id, "task_id": dify_task_id})

                elif etype in ("node_started", "node_finished", "iteration_started", "iteration_completed"):
                    node_id = str(data.get("node_id") or "")
                    node_title = str(data.get("title") or node_id)
                    node_type = str(data.get("node_type") or "")
                    status = str(data.get("status") or ("running" if "started" in etype else "succeeded"))
                    elapsed_ms = int(float(data.get("elapsed_time") or 0) * 1000)
                    err_txt = str(data.get("error") or "")[:400]

                    ev_row = ResearchEvent(
                        run_id=run_id,
                        event_type=etype,
                        node_id=node_id,
                        node_title=node_title,
                        node_type=node_type,
                        status=status,
                        elapsed_ms=elapsed_ms,
                        detail=err_txt or None,
                    )
                    db.add(ev_row)
                    db.commit()

                    yield _sse_pack(
                        "node_event",
                        {
                            "id": ev_row.id,
                            "event_type": etype,
                            "node_id": node_id,
                            "node_title": node_title,
                            "node_type": node_type,
                            "status": status,
                            "elapsed_ms": elapsed_ms,
                            "detail": err_txt or None,
                        },
                    )

                elif etype == "workflow_finished":
                    dify_run_id = dify_run_id or str(evt.get("workflow_run_id") or data.get("id") or "")
                    final_outputs = data.get("outputs") if isinstance(data.get("outputs"), dict) else {}
                    total_tokens = int(data.get("total_tokens") or 0)
                    wf_status = str(data.get("status") or "succeeded")
                    if wf_status != "succeeded":
                        stream_failed = str(data.get("error") or f"Dify 工作流返回状态：{wf_status}")

                elif etype == "error":
                    stream_failed = str(evt.get("message") or data.get("message") or "Dify 流式执行出错")

            latency_ms = int((time.monotonic() - started_at) * 1000)

            if cancelled:
                run.status = "cancelled"
                run.error_message = "用户已手动中止研究"
                run.latency_ms = latency_ms
                run.finished_at = utcnow_naive()
                db.commit()
                yield _sse_pack("run_cancelled", {"run_id": run_id, "dify_task_id": dify_task_id})
                return

            if stream_failed:
                run.status = "failed"
                run.error_message = stream_failed
                run.latency_ms = latency_ms
                run.finished_at = utcnow_naive()
                db.commit()
                yield _sse_pack("run_error", {"run_id": run_id, "error": stream_failed})
                return

            report_md = str(final_outputs.get("report") or "").strip()
            audit_summary = str(final_outputs.get("audit_summary") or "").strip()
            research_plan = str(final_outputs.get("research_plan") or "").strip()
            parsed_audit = parse_audit_summary(audit_summary)

            raw_rel_path = None
            if report_md:
                raw_rel_path = vault.save_raw_report(
                    run_id=run_id,
                    topic=run.topic,
                    report_md=report_md,
                    audit_summary=audit_summary,
                )

            run.status = "succeeded"
            run.dify_run_id = dify_run_id or run.dify_run_id
            run.research_plan = research_plan
            run.report_markdown = report_md
            run.report_file_path = raw_rel_path
            run.audit_summary = audit_summary
            run.audit_source_count = parsed_audit["audit_source_count"]
            run.audit_cited_count = parsed_audit["audit_cited_count"]
            run.audit_verified_count = parsed_audit["audit_verified_count"]
            run.audit_unverified_count = parsed_audit["audit_unverified_count"]
            run.audit_rate = parsed_audit["audit_rate"]
            run.total_tokens = total_tokens
            run.latency_ms = latency_ms
            run.finished_at = utcnow_naive()
            db.commit()

            yield _sse_pack(
                "run_completed",
                {
                    "run_id": run_id,
                    "status": "succeeded",
                    "report_file_path": raw_rel_path,
                    "audit_summary": audit_summary,
                    "audit_rate": run.audit_rate,
                    "total_tokens": total_tokens,
                    "latency_ms": latency_ms,
                },
            )
        except asyncio.CancelledError:
            latency_ms = int((time.monotonic() - started_at) * 1000)
            if dify_task_id:
                await dify.stop_workflow(dify_task_id)
            try:
                run_row = db.get(ResearchRun, run_id)
                if run_row is not None and run_row.status in ("pending", "running"):
                    run_row.status = "cancelled"
                    run_row.error_message = "客户端断开，已通知 Dify 中止任务"
                    run_row.latency_ms = latency_ms
                    run_row.finished_at = utcnow_naive()
                    db.commit()
            except Exception:
                db.rollback()
            raise
        except Exception as exc:
            latency_ms = int((time.monotonic() - started_at) * 1000)
            try:
                run_row = db.get(ResearchRun, run_id)
                if run_row is not None:
                    run_row.status = "failed"
                    run_row.error_message = str(exc)
                    run_row.latency_ms = latency_ms
                    run_row.finished_at = utcnow_naive()
                    db.commit()
            except Exception:
                db.rollback()
            yield _sse_pack("run_error", {"run_id": run_id, "error": str(exc)})
        finally:
            with _ACTIVE_TASKS_LOCK:
                _ACTIVE_TASKS.pop(run_id, None)
            db.close()

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
