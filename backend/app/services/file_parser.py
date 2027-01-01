from __future__ import annotations

import hashlib
import io
import re
import uuid
import xml.etree.ElementTree as ET
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from pypdf import PdfReader

from .vault_service import VaultService, slugify

MAX_FILE_BYTES = 10 * 1024 * 1024  # 单文件最大 10 MB
MAX_FILES_PER_REQUEST = 5
MAX_EXCERPT_CHARS = 3500

TEXT_EXTENSIONS = {
    ".md", ".markdown", ".txt", ".csv", ".tsv", ".json", ".yaml", ".yml",
    ".py", ".ts", ".tsx", ".js", ".jsx", ".java", ".go", ".rs", ".sql",
    ".html", ".htm", ".xml", ".log", ".ini", ".toml",
}
ALLOWED_EXTENSIONS = TEXT_EXTENSIONS | {".pdf", ".docx"}


def _decode_text_bytes(raw: bytes) -> str:
    for enc in ("utf-8-sig", "utf-8", "gb18030", "latin-1"):
        try:
            return raw.decode(enc)
        except UnicodeDecodeError:
            continue
    return raw.decode("utf-8", errors="replace")


def _extract_pdf_text(raw: bytes) -> str:
    reader = PdfReader(io.BytesIO(raw))
    chunks: list[str] = []
    # 支持最多 120 页 PDF 完整提取供 Milvus 分块向量化，避免硬截断丢失核心章节
    for idx, page in enumerate(reader.pages[:120]):
        txt = (page.extract_text() or "").strip()
        if txt:
            chunks.append(f"[第 {idx + 1} 页]\n{txt}")
    return "\n\n".join(chunks)


def _extract_docx_text(raw: bytes) -> str:
    """使用标准库解析 Word (.docx) 段落与表格文本，零额外重量级依赖。"""
    with zipfile.ZipFile(io.BytesIO(raw)) as zf:
        if "word/document.xml" not in zf.namelist():
            return ""
        xml_bytes = zf.read("word/document.xml")
    root = ET.fromstring(xml_bytes)
    ns_w = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
    paragraphs: list[str] = []
    for p in root.iter(f"{ns_w}p"):
        texts = [t.text for t in p.iter(f"{ns_w}t") if t.text]
        line = "".join(texts).strip()
        if line:
            paragraphs.append(line)
    return "\n".join(paragraphs)


def _clean_extracted_text(text: str) -> str:
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def parse_and_archive_upload(vault: VaultService, filename: str, raw_bytes: bytes) -> dict[str, Any]:
    """校验、解析并把用户导入的本地文件归档至 vault/raw/uploads/。"""
    orig_name = Path(filename or "untitled.txt").name.strip() or "untitled.txt"
    ext = Path(orig_name).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise ValueError(
            f"不支持的文件类型「{ext or '无后缀'}」。支持：PDF、DOCX、Markdown、TXT、CSV、JSON、YAML 及常见代码文件。"
        )
    if len(raw_bytes) == 0:
        raise ValueError(f"文件「{orig_name}」内容为空")
    if len(raw_bytes) > MAX_FILE_BYTES:
        raise ValueError(f"文件「{orig_name}」超过 10 MB 大小限制")

    if ext == ".pdf":
        extracted = _extract_pdf_text(raw_bytes)
    elif ext == ".docx":
        extracted = _extract_docx_text(raw_bytes)
    else:
        extracted = _decode_text_bytes(raw_bytes)

    cleaned = _clean_extracted_text(extracted)
    if not cleaned:
        raise ValueError(f"未能从「{orig_name}」提取到可读文本（若为纯图片扫描版 PDF，请先 OCR 转为文字）")

    # 归档原始文件到 vault/raw/uploads/（严格防路径穿越）
    vault.ensure_initialized()
    uploads_dir = (vault.raw_dir / "uploads").resolve()
    uploads_dir.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
    stem_safe = slugify(Path(orig_name).stem)[:48]
    uid = uuid.uuid4().hex[:6]
    stored_name = f"{stamp}-{stem_safe}-{uid}{ext}"
    stored_path = (uploads_dir / stored_name).resolve()
    if stored_path.parent != uploads_dir:
        raise ValueError("检测到非法归档文件名")
    stored_path.write_bytes(raw_bytes)

    rel_path = f"raw/uploads/{stored_name}"
    excerpt = cleaned[:MAX_EXCERPT_CHARS]
    file_hash = hashlib.sha256(raw_bytes).hexdigest()
    return {
        "id": uid,
        "filename": orig_name,
        "ext": ext,
        "size_bytes": len(raw_bytes),
        "char_count": len(cleaned),
        "saved_path": rel_path,
        "excerpt": excerpt,
        "preview": excerpt[:180].replace("\n", " "),
        "file_hash": file_hash,
        "full_text": cleaned,
    }


def merge_wiki_and_attachments_context(
    wiki_context: str,
    attachments: list[dict[str, Any]],
    max_total_chars: int = 5900,
    milvus_chunks: list[dict[str, Any]] | None = None,
) -> str:
    """将用户导入文档（优先采用 Milvus 按课题语义召回的段落）与本地 Wiki 上下文按预算合并。"""
    clean_wiki = (wiki_context or "").strip()
    valid_chunks = [c for c in (milvus_chunks or []) if (c.get("text") or "").strip()]
    valid_atts = [a for a in (attachments or []) if (a.get("excerpt") or "").strip()]

    if not valid_chunks and not valid_atts:
        return clean_wiki[:max_total_chars]

    att_budget = 4200 if clean_wiki else max_total_chars
    att_blocks: list[str] = []

    if valid_chunks:
        used = 0
        for ch in valid_chunks:
            fname = str(ch.get("filename") or "本地文件")
            page_num = int(ch.get("page_num") or 1)
            score = float(ch.get("score") or 0.0)
            piece = str(ch.get("text") or "").strip()[:850]
            block = f"【本地文件语义召回：{fname} · 第 {page_num} 页（相似度 {score:.2f}）】\n{piece}"
            if used + len(block) > att_budget and att_blocks:
                break
            att_blocks.append(block)
            used += len(block) + 8
    else:
        per_file_budget = max(700, att_budget // len(valid_atts))
        for att in valid_atts:
            fname = str(att.get("filename") or "本地文件")
            saved = str(att.get("saved_path") or "")
            body = str(att.get("excerpt") or "").strip()[:per_file_budget]
            header = f"【用户导入本地参考文件：{fname}" + (f"（已归档：{saved}）" if saved else "") + "】"
            att_blocks.append(f"{header}\n{body}")

    att_section = "\n\n---\n\n".join(att_blocks)
    if not clean_wiki:
        return att_section[:max_total_chars]

    remain = max_total_chars - len(att_section) - 24
    if remain <= 300:
        return att_section[:max_total_chars]
    return f"{att_section}\n\n=== 本地 Wiki 已有知识 ===\n\n{clean_wiki[:remain]}"
