from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .config import settings
from .database import SessionLocal, check_db_health, ensure_mysql_database_and_tables
from .routers import research, wiki
from .services.embedding_client import OllamaEmbeddingClient
from .services.milvus_service import MilvusVectorService
from .services.vault_service import VaultService

_startup_db_error: str | None = None


@asynccontextmanager
async def lifespan(_app: FastAPI):
    global _startup_db_error
    vault = VaultService()
    vault.ensure_initialized()

    ok, detail = ensure_mysql_database_and_tables()
    if ok:
        _startup_db_error = None
        db = SessionLocal()
        try:
            vault.sync_vault_to_db(db)
        finally:
            db.close()
    else:
        _startup_db_error = detail
    yield


app = FastAPI(
    title="Deep Research + LLM Wiki API",
    version="0.1.0",
    description="基于 Dify 深度研究工作流、MySQL 8.0 与本地 Git/Markdown LLM Wiki 的全栈研究知识库后端",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list(),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(research.router)
app.include_router(wiki.router)


@app.get("/api/health")
def health():
    db_ok, db_detail = check_db_health()
    mv_ok, mv_detail = MilvusVectorService().check_health()
    emb_ok, emb_detail = OllamaEmbeddingClient().check_health()
    return {
        "status": "ok" if db_ok else "degraded",
        "database": {
            "ok": db_ok,
            "target": f"{settings.mysql_host}:{settings.mysql_port}/{settings.mysql_database}",
            "detail": db_detail if db_ok else (_startup_db_error or db_detail),
        },
        "milvus": {
            "ok": mv_ok,
            "uri": settings.milvus_uri,
            "detail": mv_detail,
        },
        "embedding": {
            "ok": emb_ok,
            "base_url": settings.ollama_base_url,
            "model": settings.embedding_model,
            "dim": settings.embedding_dim,
            "detail": emb_detail,
        },
        "dify": {
            "configured": settings.is_dify_configured(),
            "base_url": settings.dify_base_url,
        },
        "llm": {
            "configured": settings.is_llm_configured(),
            "base_url": settings.llm_base_url,
            "model": settings.llm_model,
        },
        "vault_dir": settings.vault_dir,
    }
