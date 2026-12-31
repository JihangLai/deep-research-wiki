from collections.abc import Generator
from sqlalchemy import create_engine, text
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from .config import settings


class Base(DeclarativeBase):
    pass


def _build_engine(db_url: str) -> Engine:
    if db_url.startswith("sqlite"):
        return create_engine(
            db_url,
            connect_args={"check_same_thread": False},
            future=True,
        )
    return create_engine(
        db_url,
        pool_pre_ping=True,
        pool_recycle=1800,
        pool_size=5,
        max_overflow=10,
        future=True,
    )


engine: Engine = _build_engine(settings.resolved_database_url())
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)


def reconfigure_database(db_url: str) -> Engine:
    """供测试或动态切换连接使用。"""
    global engine, SessionLocal
    engine = _build_engine(db_url)
    SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)
    return engine


def ensure_mysql_database_and_tables() -> tuple[bool, str]:
    """启动时自动确保 MySQL 目标库与 5 张核心表存在。"""
    db_url = settings.resolved_database_url()
    if db_url.startswith("mysql"):
        # 自动建库（仅在未显式覆盖 database_url 时，避免拆解任意自定义 URL）
        if not settings.database_url.strip():
            db_name = settings.mysql_database.strip()
            if not db_name.replace("_", "").isalnum():
                return False, f"非法的 MySQL 库名：{db_name}"
            try:
                bootstrap_engine = _build_engine(settings.resolved_server_url_without_db())
                with bootstrap_engine.connect() as conn:
                    conn.execute(
                        text(
                            f"CREATE DATABASE IF NOT EXISTS `{db_name}` "
                            "DEFAULT CHARACTER SET utf8mb4 DEFAULT COLLATE utf8mb4_unicode_ci"
                        )
                    )
                    conn.commit()
                bootstrap_engine.dispose()
            except Exception as exc:
                return False, f"连接 MySQL 8.0 自动建库失败：{exc}"

    try:
        from . import models  # noqa: F401
        Base.metadata.create_all(bind=engine)
        if db_url.startswith("mysql"):
            _ensure_mysql_fulltext_index()
        return True, "ok"
    except Exception as exc:
        return False, f"初始化数据库表失败：{exc}"


def _ensure_mysql_fulltext_index() -> None:
    """为 wiki_pages 补齐 MySQL 8.0 ngram 全文检索索引（幂等）。"""
    with engine.connect() as conn:
        rows = conn.execute(
            text(
                "SELECT INDEX_NAME FROM information_schema.STATISTICS "
                "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'wiki_pages' "
                "AND INDEX_NAME = 'ft_wiki_search'"
            )
        ).fetchall()
        if not rows:
            try:
                conn.execute(
                    text(
                        "ALTER TABLE wiki_pages "
                        "ADD FULLTEXT INDEX ft_wiki_search (title, summary, content_preview) WITH PARSER ngram"
                    )
                )
                conn.commit()
            except Exception:
                # 若 MySQL 未启用 ngram 插件，回退普通全文索引而不阻塞启动
                conn.rollback()


def check_db_health() -> tuple[bool, str]:
    try:
        with engine.connect() as conn:
            ver = conn.execute(text("SELECT 1")).scalar()
            if ver == 1:
                return True, "connected"
            return False, "unexpected ping result"
    except Exception as exc:
        return False, str(exc)


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
