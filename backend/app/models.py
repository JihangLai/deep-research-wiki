from datetime import datetime, timezone
from sqlalchemy import (
    BigInteger,
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    JSON,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.dialects.mysql import LONGTEXT, MEDIUMTEXT
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .database import Base


def utcnow_naive() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


MediumTextType = Text().with_variant(MEDIUMTEXT(), "mysql")
LongTextType = Text().with_variant(LONGTEXT(), "mysql")
AutoBigInt = BigInteger().with_variant(Integer(), "sqlite")


class ResearchRun(Base):
    __tablename__ = "research_runs"
    __table_args__ = (
        Index("idx_research_created", "created_at"),
        Index("idx_research_status", "status"),
        {"mysql_engine": "InnoDB", "mysql_charset": "utf8mb4"},
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    topic: Mapped[str] = mapped_column(String(500), nullable=False)
    mode: Mapped[str] = mapped_column(String(16), default="fast", nullable=False)
    include_arxiv: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    extra_requirements: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(String(24), default="pending", nullable=False)
    dify_run_id: Mapped[str | None] = mapped_column(String(64), nullable=True)

    wiki_context_slugs: Mapped[list | None] = mapped_column(JSON, nullable=True)
    wiki_context_preview: Mapped[str | None] = mapped_column(Text, nullable=True)

    research_plan: Mapped[str | None] = mapped_column(MediumTextType, nullable=True)
    report_markdown: Mapped[str | None] = mapped_column(LongTextType, nullable=True)
    report_file_path: Mapped[str | None] = mapped_column(String(500), nullable=True)

    audit_summary: Mapped[str | None] = mapped_column(Text, nullable=True)
    audit_source_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    audit_cited_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    audit_verified_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    audit_unverified_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    audit_rate: Mapped[float | None] = mapped_column(Float, nullable=True)

    total_tokens: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    latency_ms: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    compiled_to_wiki: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)

    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow_naive, nullable=False)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)

    events: Mapped[list["ResearchEvent"]] = relationship(
        back_populates="run",
        cascade="all, delete-orphan",
        order_by="ResearchEvent.id",
    )


class ResearchEvent(Base):
    __tablename__ = "research_events"
    __table_args__ = (
        Index("idx_events_run_id", "run_id", "id"),
        {"mysql_engine": "InnoDB", "mysql_charset": "utf8mb4"},
    )

    id: Mapped[int] = mapped_column(AutoBigInt, primary_key=True, autoincrement=True)
    run_id: Mapped[str] = mapped_column(String(36), ForeignKey("research_runs.id", ondelete="CASCADE"), nullable=False)
    event_type: Mapped[str] = mapped_column(String(40), nullable=False)
    node_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    node_title: Mapped[str | None] = mapped_column(String(160), nullable=True)
    node_type: Mapped[str | None] = mapped_column(String(40), nullable=True)
    status: Mapped[str | None] = mapped_column(String(24), nullable=True)
    elapsed_ms: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    detail: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow_naive, nullable=False)

    run: Mapped["ResearchRun"] = relationship(back_populates="events")


class WikiPage(Base):
    __tablename__ = "wiki_pages"
    __table_args__ = (
        Index("idx_wiki_category", "category"),
        Index("idx_wiki_updated", "updated_at"),
        {"mysql_engine": "InnoDB", "mysql_charset": "utf8mb4"},
    )

    slug: Mapped[str] = mapped_column(String(160), primary_key=True)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    category: Mapped[str] = mapped_column(String(64), default="concept", nullable=False)
    tags_json: Mapped[list | None] = mapped_column(JSON, nullable=True)
    summary: Mapped[str | None] = mapped_column(Text, nullable=True)
    file_path: Mapped[str] = mapped_column(String(500), nullable=False)
    content_preview: Mapped[str | None] = mapped_column(MediumTextType, nullable=True)
    content_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    word_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    git_commit: Mapped[str | None] = mapped_column(String(64), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow_naive, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow_naive, onupdate=utcnow_naive, nullable=False)


class WikiLink(Base):
    __tablename__ = "wiki_links"
    __table_args__ = (
        UniqueConstraint("source_slug", "target_slug", name="uq_wiki_edge"),
        Index("idx_wiki_target", "target_slug"),
        Index("idx_wiki_broken", "is_broken"),
        {"mysql_engine": "InnoDB", "mysql_charset": "utf8mb4"},
    )

    id: Mapped[int] = mapped_column(AutoBigInt, primary_key=True, autoincrement=True)
    source_slug: Mapped[str] = mapped_column(String(160), nullable=False)
    target_slug: Mapped[str] = mapped_column(String(160), nullable=False)
    target_label: Mapped[str] = mapped_column(String(255), nullable=False)
    is_broken: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)


class WikiLintReport(Base):
    __tablename__ = "wiki_lint_reports"
    __table_args__ = (
        Index("idx_lint_created", "created_at"),
        {"mysql_engine": "InnoDB", "mysql_charset": "utf8mb4"},
    )

    id: Mapped[int] = mapped_column(AutoBigInt, primary_key=True, autoincrement=True)
    run_mode: Mapped[str] = mapped_column(String(24), default="hybrid", nullable=False)
    page_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    conflict_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    stale_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    broken_link_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    gap_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    findings_json: Mapped[str] = mapped_column(LongTextType, nullable=False)
    summary: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow_naive, nullable=False)


class UploadedFile(Base):
    __tablename__ = "uploaded_files"
    __table_args__ = (
        Index("idx_uploaded_created", "created_at"),
        {"mysql_engine": "InnoDB", "mysql_charset": "utf8mb4"},
    )

    file_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    filename: Mapped[str] = mapped_column(String(255), nullable=False)
    ext: Mapped[str] = mapped_column(String(24), nullable=False)
    size_bytes: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    char_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    saved_path: Mapped[str] = mapped_column(String(500), nullable=False)
    chunk_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    milvus_indexed: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow_naive, nullable=False)
