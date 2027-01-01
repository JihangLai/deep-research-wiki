from __future__ import annotations

import hashlib
import re
from typing import Any

from ..config import settings
from .embedding_client import OllamaEmbeddingClient

WIKI_COLLECTION = "wiki_section_chunks"
UPLOAD_COLLECTION = "uploaded_doc_chunks"
PAGE_MARKER_RE = re.compile(r"^\[第\s*(\d+)\s*页\]\s*$")
HEADING_RE = re.compile(r"^#{1,3}\s+(.+)$")


def split_wiki_sections(slug: str, title: str, body: str, chunk_size: int = 650, overlap: int = 80) -> list[dict[str, Any]]:
    """按 Markdown 二/三级标题与滑窗切分 Wiki 页面，保留章节标题上下文。"""
    sections: list[tuple[str, list[str]]] = []
    cur_sec = title or slug
    buf: list[str] = []
    for line in (body or "").splitlines():
        m = HEADING_RE.match(line.strip())
        if m:
            if buf:
                sections.append((cur_sec, buf))
                buf = []
            cur_sec = m.group(1).strip()[:120]
        else:
            buf.append(line)
    if buf:
        sections.append((cur_sec, buf))

    chunks: list[dict[str, Any]] = []
    idx = 0
    for sec_title, lines in sections:
        text = re.sub(r"\n{3,}", "\n\n", "\n".join(lines)).strip()
        if not text:
            continue
        start = 0
        while start < len(text):
            piece = text[start : start + chunk_size].strip()
            if piece:
                chunks.append(
                    {
                        "chunk_id": hashlib.sha1(f"wiki:{slug}:{idx}:{piece[:40]}".encode("utf-8")).hexdigest()[:32],
                        "section_title": sec_title,
                        "text": f"【{title} / {sec_title}】\n{piece}"[:1800],
                    }
                )
                idx += 1
            if start + chunk_size >= len(text):
                break
            start += max(120, chunk_size - overlap)
    if not chunks and (title or body):
        fallback = f"【{title}】\n{(body or title)[:chunk_size]}"
        chunks.append(
            {
                "chunk_id": hashlib.sha1(f"wiki:{slug}:0".encode("utf-8")).hexdigest()[:32],
                "section_title": title or slug,
                "text": fallback[:1800],
            }
        )
    return chunks


def split_uploaded_document(cleaned_text: str, chunk_size: int = 700, overlap: int = 90, max_chunks: int = 120) -> list[dict[str, Any]]:
    """按 [第 X 页] 标记与段落滑窗切分长 PDF/DOCX/MD，保留精确页码供语义召回。"""
    pages: list[tuple[int, list[str]]] = []
    cur_page = 1
    buf: list[str] = []
    for line in (cleaned_text or "").splitlines():
        m = PAGE_MARKER_RE.match(line.strip())
        if m:
            if buf:
                pages.append((cur_page, buf))
                buf = []
            cur_page = int(m.group(1))
        else:
            buf.append(line)
    if buf:
        pages.append((cur_page, buf))

    chunks: list[dict[str, Any]] = []
    idx = 0
    for page_num, lines in pages:
        page_text = re.sub(r"\n{3,}", "\n\n", "\n".join(lines)).strip()
        if not page_text:
            continue
        start = 0
        while start < len(page_text) and len(chunks) < max_chunks:
            piece = page_text[start : start + chunk_size].strip()
            if piece:
                chunks.append(
                    {
                        "page_num": page_num,
                        "chunk_index": idx,
                        "text": piece[:1800],
                    }
                )
                idx += 1
            if start + chunk_size >= len(page_text):
                break
            start += max(150, chunk_size - overlap)
        if len(chunks) >= max_chunks:
            break
    return chunks


def _escape_filter_str(value: str) -> str:
    return (value or "").replace("\\", "\\\\").replace('"', '\\"')


class MilvusVectorService:
    """封装本机 Docker Milvus Standalone 的双集合管理（wiki_section_chunks & uploaded_doc_chunks）。"""

    def __init__(self, uri: str | None = None, embedder: OllamaEmbeddingClient | None = None):
        self.uri = (uri if uri is not None else settings.milvus_uri).strip()
        self.embedder = embedder or OllamaEmbeddingClient()
        self.dim = int(settings.embedding_dim or 1024)
        self._client = None

    def _get_client(self):
        if not self.uri:
            raise RuntimeError("未配置 MILVUS_URI")
        if self._client is None:
            from pymilvus import MilvusClient

            self._client = MilvusClient(uri=self.uri, timeout=5.0)
        return self._client

    def _ensure_collections(self) -> None:
        from pymilvus import DataType

        client = self._get_client()

        if not client.has_collection(WIKI_COLLECTION):
            schema = client.create_schema(auto_id=False, enable_dynamic_field=False)
            schema.add_field("chunk_id", DataType.VARCHAR, is_primary=True, max_length=64)
            schema.add_field("slug", DataType.VARCHAR, max_length=160)
            schema.add_field("title", DataType.VARCHAR, max_length=255)
            schema.add_field("section_title", DataType.VARCHAR, max_length=255)
            schema.add_field("category", DataType.VARCHAR, max_length=64)
            schema.add_field("content_hash", DataType.VARCHAR, max_length=64)
            schema.add_field("text", DataType.VARCHAR, max_length=2048)
            schema.add_field("vector", DataType.FLOAT_VECTOR, dim=self.dim)
            index_params = client.prepare_index_params()
            index_params.add_index(field_name="vector", index_type="AUTOINDEX", metric_type="COSINE")
            client.create_collection(collection_name=WIKI_COLLECTION, schema=schema, index_params=index_params)

        if not client.has_collection(UPLOAD_COLLECTION):
            schema = client.create_schema(auto_id=False, enable_dynamic_field=False)
            schema.add_field("chunk_id", DataType.VARCHAR, is_primary=True, max_length=64)
            schema.add_field("file_hash", DataType.VARCHAR, max_length=64)
            schema.add_field("filename", DataType.VARCHAR, max_length=255)
            schema.add_field("page_num", DataType.INT64)
            schema.add_field("chunk_index", DataType.INT64)
            schema.add_field("text", DataType.VARCHAR, max_length=2048)
            schema.add_field("vector", DataType.FLOAT_VECTOR, dim=self.dim)
            index_params = client.prepare_index_params()
            index_params.add_index(field_name="vector", index_type="AUTOINDEX", metric_type="COSINE")
            client.create_collection(collection_name=UPLOAD_COLLECTION, schema=schema, index_params=index_params)

    def check_health(self) -> tuple[bool, str]:
        if not self.uri:
            return False, "未配置 MILVUS_URI"
        try:
            client = self._get_client()
            cols = client.list_collections()
            return True, f"connected ({len(cols)} collections)"
        except Exception as exc:
            self._client = None
            return False, f"Milvus 未连接：{exc}"

    def upsert_wiki_page(self, slug: str, title: str, category: str, content_hash: str, body: str) -> int:
        """幂等覆盖单篇 Wiki 页面的向量切片（先删旧 slug 向量，再写新切片，防幽灵召回）。"""
        self._ensure_collections()
        client = self._get_client()

        chunks = split_wiki_sections(slug=slug, title=title, body=body)
        vectors = self.embedder.embed_texts([c["text"] for c in chunks])
        if len(vectors) != len(chunks):
            raise RuntimeError("Wiki 切片向量化数量不一致")

        safe_slug = _escape_filter_str(slug)
        client.delete(collection_name=WIKI_COLLECTION, filter=f'slug == "{safe_slug}"')

        rows = []
        for c, vec in zip(chunks, vectors):
            rows.append(
                {
                    "chunk_id": c["chunk_id"],
                    "slug": slug[:160],
                    "title": title[:255],
                    "section_title": c["section_title"][:255],
                    "category": category[:64],
                    "content_hash": content_hash[:64],
                    "text": c["text"][:2048],
                    "vector": vec,
                }
            )
        if rows:
            client.insert(collection_name=WIKI_COLLECTION, data=rows)
        return len(rows)

    def delete_wiki_page(self, slug: str) -> None:
        client = self._get_client()
        if not client.has_collection(WIKI_COLLECTION):
            return
        safe_slug = _escape_filter_str(slug)
        client.delete(collection_name=WIKI_COLLECTION, filter=f'slug == "{safe_slug}"')

    def search_wiki_slugs(self, query: str, top_k: int = 12) -> list[dict[str, Any]]:
        """语义检索 Wiki 章节块，按 slug 去重聚合最高相似度得分。"""
        client = self._get_client()
        if not client.has_collection(WIKI_COLLECTION):
            return []
        q_vec = self.embedder.embed_one(query)
        raw = client.search(
            collection_name=WIKI_COLLECTION,
            data=[q_vec],
            limit=top_k,
            output_fields=["slug", "title", "section_title", "text"],
        )
        hits = raw[0] if raw else []
        by_slug: dict[str, dict[str, Any]] = {}
        for h in hits:
            entity = h.get("entity") or {}
            slug = str(entity.get("slug") or "")
            score = float(h.get("distance") or 0.0)
            if not slug:
                continue
            if slug not in by_slug or score > by_slug[slug]["score"]:
                by_slug[slug] = {
                    "slug": slug,
                    "title": str(entity.get("title") or slug),
                    "section_title": str(entity.get("section_title") or ""),
                    "score": score,
                }
        ranked = sorted(by_slug.values(), key=lambda x: x["score"], reverse=True)
        return ranked

    def index_uploaded_document(self, file_hash: str, filename: str, cleaned_text: str) -> int:
        """将上传的长文档按页切片并写入 Milvus uploaded_doc_chunks（同 file_hash 幂等覆盖）。"""
        self._ensure_collections()
        client = self._get_client()
        chunks = split_uploaded_document(cleaned_text)
        if not chunks:
            return 0
        vectors = self.embedder.embed_texts([c["text"] for c in chunks])
        safe_hash = _escape_filter_str(file_hash)
        client.delete(collection_name=UPLOAD_COLLECTION, filter=f'file_hash == "{safe_hash}"')

        rows = []
        for c, vec in zip(chunks, vectors):
            cid = hashlib.sha1(f"up:{file_hash}:{c['chunk_index']}".encode("utf-8")).hexdigest()[:32]
            rows.append(
                {
                    "chunk_id": cid,
                    "file_hash": file_hash[:64],
                    "filename": filename[:255],
                    "page_num": int(c["page_num"]),
                    "chunk_index": int(c["chunk_index"]),
                    "text": c["text"][:2048],
                    "vector": vec,
                }
            )
        client.insert(collection_name=UPLOAD_COLLECTION, data=rows)
        return len(rows)

    def search_uploaded_chunks(self, query: str, file_hashes: list[str], top_k: int = 6) -> list[dict[str, Any]]:
        """在指定已上传文件范围内（标量过滤 file_hash in [...]）语义召回与课题最相关的段落。"""
        clean_hashes = [_escape_filter_str(h) for h in file_hashes if h]
        if not clean_hashes:
            return []
        client = self._get_client()
        if not client.has_collection(UPLOAD_COLLECTION):
            return []
        q_vec = self.embedder.embed_one(query)
        expr = "file_hash in [" + ", ".join(f'"{h}"' for h in clean_hashes) + "]"
        raw = client.search(
            collection_name=UPLOAD_COLLECTION,
            data=[q_vec],
            filter=expr,
            limit=top_k,
            output_fields=["file_hash", "filename", "page_num", "chunk_index", "text"],
        )
        hits = raw[0] if raw else []
        results: list[dict[str, Any]] = []
        for h in hits:
            entity = h.get("entity") or {}
            results.append(
                {
                    "file_hash": str(entity.get("file_hash") or ""),
                    "filename": str(entity.get("filename") or ""),
                    "page_num": int(entity.get("page_num") or 1),
                    "chunk_index": int(entity.get("chunk_index") or 0),
                    "score": float(h.get("distance") or 0.0),
                    "text": str(entity.get("text") or ""),
                }
            )
        return results
