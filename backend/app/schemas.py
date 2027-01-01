from datetime import datetime
from typing import Any, Literal
from pydantic import BaseModel, Field


class UploadedAttachment(BaseModel):
    id: str
    filename: str
    ext: str
    size_bytes: int
    char_count: int
    saved_path: str
    excerpt: str
    preview: str
    file_hash: str = ""
    chunk_count: int = 0
    milvus_indexed: bool = False
    dedup_hit: bool = False


class ResearchCreateRequest(BaseModel):
    topic: str = Field(..., min_length=2, max_length=500)
    mode: Literal["fast", "deep"] = "fast"
    include_arxiv: bool = False
    extra_requirements: str = Field(default="", max_length=1000)
    use_wiki_context: bool = True
    attachments: list[UploadedAttachment] = Field(default_factory=list, max_length=5)


class ResearchEventOut(BaseModel):
    id: int
    event_type: str
    node_id: str | None = None
    node_title: str | None = None
    node_type: str | None = None
    status: str | None = None
    elapsed_ms: int = 0
    detail: str | None = None
    created_at: datetime


class ResearchRunSummary(BaseModel):
    id: str
    topic: str
    mode: str
    include_arxiv: bool
    status: str
    audit_source_count: int
    audit_cited_count: int
    audit_verified_count: int
    audit_unverified_count: int
    audit_rate: float | None
    total_tokens: int
    latency_ms: int
    compiled_to_wiki: bool
    created_at: datetime
    finished_at: datetime | None


class ResearchRunDetail(ResearchRunSummary):
    dify_run_id: str | None
    extra_requirements: str | None
    wiki_context_slugs: list[str]
    wiki_context_preview: str | None
    research_plan: str | None
    report_markdown: str | None
    report_file_path: str | None
    audit_summary: str | None
    error_message: str | None
    events: list[ResearchEventOut] = Field(default_factory=list)


class WikiPageSummary(BaseModel):
    slug: str
    title: str
    category: str
    tags: list[str] = Field(default_factory=list)
    summary: str = ""
    word_count: int = 0
    updated_at: datetime


class WikiPageDetail(WikiPageSummary):
    file_path: str
    content: str
    outgoing_links: list[dict[str, Any]] = Field(default_factory=list)
    backlinks: list[dict[str, Any]] = Field(default_factory=list)
    git_commit: str | None = None


class WikiPageUpsertRequest(BaseModel):
    title: str = Field(..., min_length=1, max_length=255)
    category: str = Field(default="concept", max_length=64)
    tags: list[str] = Field(default_factory=list)
    summary: str = Field(default="", max_length=600)
    content: str = Field(..., min_length=1)


class WikiContextLookupResponse(BaseModel):
    matched_slugs: list[str]
    matched_titles: list[str]
    wiki_context: str
    retrieval_mode: str = "mysql_only"


class CompilePreviewRequest(BaseModel):
    run_id: str


class CompilePageDiff(BaseModel):
    slug: str
    title: str
    category: str
    tags: list[str] = Field(default_factory=list)
    summary: str = ""
    action: Literal["create", "update"]
    new_content: str
    diff: str


class CompilePreviewResponse(BaseModel):
    run_id: str
    raw_archive_path: str
    log_entry: str
    engine_mode: Literal["llm", "heuristic"]
    fallback_reason: str | None = None
    pages: list[CompilePageDiff]


class CompileApplyRequest(BaseModel):
    run_id: str
    log_entry: str
    pages: list[CompilePageDiff]


class CompileApplyResponse(BaseModel):
    run_id: str
    written_slugs: list[str]
    git_commit: str | None
    index_updated: bool


class LintFinding(BaseModel):
    kind: Literal["conflict", "stale", "broken_link", "gap"]
    severity: Literal["high", "medium", "low"]
    title: str
    pages: list[str] = Field(default_factory=list)
    detail: str
    suggested_topic: str | None = None


class LintReportOut(BaseModel):
    id: int
    run_mode: str
    page_count: int
    conflict_count: int
    stale_count: int
    broken_link_count: int
    gap_count: int
    summary: str | None
    fallback_reason: str | None = None
    findings: list[LintFinding]
    created_at: datetime


class GraphResponse(BaseModel):
    nodes: list[dict[str, Any]]
    edges: list[dict[str, Any]]
