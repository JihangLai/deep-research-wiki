from __future__ import annotations

import asyncio
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app import config as app_config
from app import database as app_db
from app.models import ResearchRun
from app.services.dify_client import parse_audit_summary
from app.services.vault_service import VaultService, extract_wikilinks, slugify
from app.services.wiki_compiler import WikiCompilerService
from app.services.wiki_linter import WikiLinterService


@pytest.fixture()
def isolated_env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    vault_dir = tmp_path / "vault"
    db_file = tmp_path / "test_wiki.db"
    monkeypatch.setattr(app_config.settings, "vault_dir", str(vault_dir))
    monkeypatch.setattr(app_config.settings, "database_url", f"sqlite:///{db_file.as_posix()}")
    monkeypatch.setattr(app_config.settings, "llm_api_key", "")
    monkeypatch.setattr(app_config.settings, "dify_api_key", "")
    monkeypatch.setattr(app_config.settings, "milvus_uri", "")

    app_db.reconfigure_database(f"sqlite:///{db_file.as_posix()}")
    ok, msg = app_db.ensure_mysql_database_and_tables()
    assert ok, msg
    yield vault_dir


def test_parse_audit_summary_and_wikilinks():
    parsed = parse_audit_summary("信源池 12 条 | 正文引用 10 条 | 核验通过 9 条 | 核验率 90.0% | 未证实 1 条")
    assert parsed["audit_source_count"] == 12
    assert parsed["audit_cited_count"] == 10
    assert parsed["audit_verified_count"] == 9
    assert parsed["audit_unverified_count"] == 1
    assert parsed["audit_rate"] == 90.0

    md = "正文参考 [[向量数据库选型]] 和 [[llm-wiki-架构|LLM Wiki]]，忽略代码块 `[[fake-link]]`"
    links = extract_wikilinks(md)
    assert [slug for slug, _ in links] == [slugify("向量数据库选型"), slugify("llm-wiki-架构")]


def test_vault_sync_lookup_and_path_safety(isolated_env: Path):
    vault = VaultService(isolated_env)
    vault.ensure_initialized()

    with pytest.raises(ValueError):
        vault.write_wiki_page("index", "非法索引", "concept", [], "", "body")

    db = app_db.SessionLocal()
    try:
        stats = vault.sync_vault_to_db(db)
        assert stats["pages"] == 2
        assert stats["broken_links"] == 1  # 种子页包含 1 个故意保留的待补充断链

        ctx = vault.lookup_wiki_context(db, "对比 Qdrant 和 pgvector 向量数据库选型")
        assert "向量数据库选型" in ctx["matched_slugs"]
        assert "pgvector" in ctx["wiki_context"]
    finally:
        db.close()


def test_compile_preview_apply_and_lint_flow(isolated_env: Path):
    vault = VaultService(isolated_env)
    vault.ensure_initialized()
    db = app_db.SessionLocal()
    try:
        vault.sync_vault_to_db(db)
        run = ResearchRun(
            id="run-test-001",
            topic="RAG 评估指标体系",
            mode="fast",
            include_arxiv=False,
            status="succeeded",
            report_markdown="# RAG 评估指标体系\n\n忠实度、相关性与上下文召回率是核心指标。\n",
            audit_summary="信源池 5 条 | 正文引用 3 条 | 核验通过 3 条 | 核验率 100.0% | 未证实 0 条",
        )
        db.add(run)
        db.commit()

        compiler = WikiCompilerService(vault)
        preview = asyncio.run(compiler.preview_compile(db, run))
        assert preview.engine_mode == "heuristic"
        assert preview.fallback_reason and "LLM_API_KEY" in preview.fallback_reason
        assert len(preview.pages) == 1
        assert preview.pages[0].diff.startswith("--- a/wiki/")
        assert (isolated_env / preview.raw_archive_path).exists()

        from app.schemas import CompileApplyRequest

        applied = compiler.apply_compile(
            db,
            CompileApplyRequest(run_id=run.id, log_entry=preview.log_entry, pages=preview.pages),
        )
        assert applied.index_updated is True
        assert applied.git_commit is not None
        assert len(applied.written_slugs) == 1

        linter = WikiLinterService(vault)
        lint_out = asyncio.run(linter.run_lint(db))
        assert lint_out.page_count == 3
        assert lint_out.broken_link_count == 0  # 新建页面正好修补了种子页的断链！
        assert lint_out.fallback_reason and "LLM_API_KEY" in lint_out.fallback_reason
    finally:
        db.close()


def test_fastapi_routes_integration(isolated_env: Path):
    from app.main import app

    with TestClient(app) as client:
        h = client.get("/api/health")
        assert h.status_code == 200
        assert h.json()["database"]["ok"] is True

        pages = client.get("/api/wiki/pages")
        assert pages.status_code == 200
        assert len(pages.json()) >= 2

        graph = client.get("/api/wiki/graph")
        assert graph.status_code == 200
        assert len(graph.json()["edges"]) >= 2

        lookup = client.post("/api/wiki/context/lookup", params={"topic": "pgvector 混合检索"})
        assert lookup.status_code == 200
        assert len(lookup.json()["matched_slugs"]) >= 1

        # 测试本地文件上传解析（Markdown + 合成 DOCX + 拦截非法后缀）
        import io
        import zipfile

        docx_buf = io.BytesIO()
        with zipfile.ZipFile(docx_buf, "w") as zf:
            zf.writestr(
                "word/document.xml",
                '<?xml version="1.0" encoding="UTF-8"?>'
                '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
                '<w:body><w:p><w:r><w:t>本地架构评审会议纪要：建议优先对比 MySQL 与 pgvector。</w:t></w:r></w:p></w:body>'
                "</w:document>",
            )

        up_resp = client.post(
            "/api/research/attachments/parse",
            files=[
                ("files", ("notes.md", "# 调研笔记\n关键指标 QPS 12000".encode("utf-8"), "text/markdown")),
                ("files", ("review.docx", docx_buf.getvalue(), "application/vnd.openxmlformats-officedocument.wordprocessingml.document")),
            ],
        )
        assert up_resp.status_code == 200
        items = up_resp.json()
        assert len(items) == 2
        assert "QPS 12000" in items[0]["excerpt"]
        assert "架构评审会议纪要" in items[1]["excerpt"]
        assert (isolated_env / items[0]["saved_path"]).exists()

        bad_resp = client.post(
            "/api/research/attachments/parse",
            files=[("files", ("malware.exe", b"MZ...", "application/octet-stream"))],
        )
        assert bad_resp.status_code == 400

        # 测试中止研究接口（校验状态更新为 cancelled 且调用 Dify stop）
        from app.routers import research as research_router

        db = app_db.SessionLocal()
        try:
            db.add(ResearchRun(id="run-stop-001", topic="待中止课题", mode="fast", include_arxiv=False, status="running"))
            db.commit()
        finally:
            db.close()

        with research_router._ACTIVE_TASKS_LOCK:
            research_router._ACTIVE_TASKS["run-stop-001"] = {"task_id": "dify-task-xyz", "cancelled": False}
        try:
            stop_resp = client.post("/api/research/runs/run-stop-001/stop")
            assert stop_resp.status_code == 200
            assert stop_resp.json()["stopped"] is True
            run_detail = client.get("/api/research/runs/run-stop-001").json()
            assert run_detail["status"] == "cancelled"
        finally:
            with research_router._ACTIVE_TASKS_LOCK:
                research_router._ACTIVE_TASKS.pop("run-stop-001", None)


def test_chunking_rrf_and_milvus_context_merge():
    from app.services.file_parser import merge_wiki_and_attachments_context
    from app.services.milvus_service import split_uploaded_document, split_wiki_sections
    from app.services.vault_service import rrf_fuse

    # 验证 RRF 倒数排名融合：两路都排靠前的 slug 应居首位
    fused = rrf_fuse(["page-a", "page-b", "page-c"], ["page-b", "page-d", "page-a"])
    assert fused[0] in ("page-a", "page-b")
    assert set(fused) == {"page-a", "page-b", "page-c", "page-d"}

    # 验证长文档切片保留页码
    doc_text = "[第 1 页]\n封面与目录说明。\n\n[第 12 页]\n实验数据表明 pgvectorscale 配合 DiskANN 可达 471 QPS。"
    chunks = split_uploaded_document(doc_text, chunk_size=200)
    assert len(chunks) == 2
    assert chunks[0]["page_num"] == 1
    assert chunks[1]["page_num"] == 12
    assert "DiskANN" in chunks[1]["text"]

    # 验证 Wiki 章节切分保留章节标题
    wchunks = split_wiki_sections("vec", "向量数据库选型", "## 核心对比\nQdrant 使用标量量化。\n## 局限性\n内存受限。")
    assert len(wchunks) >= 2
    assert any("核心对比" in c["section_title"] for c in wchunks)

    # 验证有 Milvus 语义召回块时优先注入带页码段落
    merged = merge_wiki_and_attachments_context(
        "已有 Wiki 背景",
        [{"filename": "paper.pdf", "excerpt": "封面废话"}],
        milvus_chunks=[{"filename": "paper.pdf", "page_num": 12, "score": 0.86, "text": "核心实验吞吐量 471 QPS"}],
    )
    assert "第 12 页" in merged
    assert "471 QPS" in merged
    assert "封面废话" not in merged

    # 验证 JSON 字符串内嵌 ```mermaid 代码块时不会被错误截断
    from app.services.llm_client import strip_thinking_and_extract_json

    nested = '```json\n{"log_entry": "更新", "pages": [{"slug": "a", "content": "图:\\n```mermaid\\ngraph TD;A-->B;\\n```\\n完"}]}\n```'
    parsed = strip_thinking_and_extract_json(nested)
    assert parsed.get("log_entry") == "更新"
    assert len(parsed.get("pages") or []) == 1
    assert "mermaid" in parsed["pages"][0]["content"]
