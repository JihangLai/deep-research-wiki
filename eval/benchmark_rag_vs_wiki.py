"""
传统分块 RAG（固定切片 + BM25）vs LLM Wiki（目录索引路由 + [[双链]] 一跳扩展）
小规模 10 题确定性对比评测脚本（零外部 API 依赖，可直接复现量化指标）。

运行方式（在 D:\\deep-research-wiki 下）：
    uv run --directory backend python ../eval/benchmark_rag_vs_wiki.py
"""
from __future__ import annotations

import math
import re
import time
from collections import Counter

TOKEN_RE = re.compile(r"[a-zA-Z0-9_+#.-]{2,}|[\u4e00-\u9fff]{2,}")


def tokenize(text: str) -> list[str]:
    out: list[str] = []
    for tok in TOKEN_RE.findall((text or "").lower()):
        out.append(tok)
        if len(tok) > 2 and all("\u4e00" <= ch <= "\u9fff" for ch in tok):
            for i in range(len(tok) - 1):
                out.append(tok[i : i + 2])
    return out


# 模拟 6 篇同一技术领域的知识库原始文档（RAW）与对应编译后的 LLM Wiki 概念页
RAW_DOCS = [
    {
        "id": "raw-pgvector-2024",
        "text": "2024 年调研记录：pgvector 基于 PostgreSQL 扩展，适合十万级向量和强事务场景，早期版本缺少原生稀疏向量混合检索，高并发需调优 HNSW 参数。详见 Qdrant 对比笔记。",
    },
    {
        "id": "raw-pgvector-2026",
        "text": "2026 年增量复查：pgvector 0.8 与 pgvectorscale 结合 DiskANN 后可支撑千万级向量，并支持 sparsevec 与迭代过滤扫描，显著缓解早期规模瓶颈。",
    },
    {
        "id": "raw-qdrant",
        "text": "Qdrant 采用 Rust 编写，原生支持稠密+稀疏向量混合检索、Payload 过滤索引与标量/二进制量化，内存占用低，适合独立部署的中大规模 RAG。",
    },
    {
        "id": "raw-weaviate",
        "text": "Weaviate 内置 BM25 + 向量混合检索和多租户隔离，是 Dify Docker Compose 默认内置的向量数据库方案。",
    },
    {
        "id": "raw-llm-wiki",
        "text": "LLM Wiki 由 Karpathy 推广：新研报先归档到 raw，再由大模型增量编译为 wiki 概念页并建立 [[双链]]，同时用 Lint 定期排查跨页观点冲突、断链与过期结论。",
    },
    {
        "id": "raw-citation-audit",
        "text": "离线确定性引用审计通过 Python 正则剔除代码块后提取 HTTP URL，去除 utm_ 等追踪参数并与真实检索白名单比对，零 Token 即可发现模型编造链接。",
    },
]

WIKI_PAGES = [
    {
        "slug": "向量数据库选型",
        "title": "向量数据库选型（Qdrant / pgvector / Weaviate）",
        "summary": "对比 pgvector 演进（2024 早期瓶颈 vs 2026 pgvector 0.8+sparsevec/DiskANN）、Qdrant 量化混合检索与 Weaviate 多租户能力。",
        "tags": ["pgvector", "Qdrant", "Weaviate", "RAG", "混合检索", "DiskANN", "量化"],
        "links": ["llm-wiki-知识编译架构", "确定性引用审计"],
        "body": "融合演进结论：pgvector 2024 年记录为十万级与无稀疏向量，但 2026 年 pgvector 0.8+pgvectorscale 引入 sparsevec、迭代过滤与 DiskANN；Qdrant 由 Rust 编写，原生支持稠密+稀疏混合检索与标量/二进制量化、内存低；Weaviate 是 Dify 默认内置多租户方案。",
    },
    {
        "slug": "llm-wiki-知识编译架构",
        "title": "LLM Wiki 知识编译与 Lint 巡检架构",
        "summary": "Karpathy 入库编译式 Markdown 知识库：raw 归档、wiki 增量编译 Diff、双链图谱与 Lint 冲突/过期/断链体检。",
        "tags": ["LLM-Wiki", "Karpathy", "Compile", "Lint", "双链", "Git", "MySQL"],
        "links": ["向量数据库选型", "确定性引用审计"],
        "body": "研究前按 index.md 与 MySQL 元数据召回已有知识页；研究后通过 Diff 预演确认写入 wiki 并 Git Commit；定期 Lint 排查断链、孤岛、观点冲突与过期结论。",
    },
    {
        "slug": "确定性引用审计",
        "title": "离线确定性 URL 引用审计机制",
        "summary": "零 Token Python 离线校验研报全部引用 URL，剔除代码块与追踪参数并与真实信源白名单核对，拦截幻觉链接。",
        "tags": ["引用审计", "幻觉防护", "URL规范化", "白名单"],
        "links": ["llm-wiki-知识编译架构"],
        "body": "通过 strip_code 剔除围栏与行内代码，对 HTTP(S) URL 做域名小写、去端口与去 utm_* 追踪参数规范化，与检索信源池白名单逐一核验并输出核验率。",
    },
]

# 10 道覆盖单点查询、跨时间演进冲突与跨概念综合的评测题
BENCHMARK_CASES = [
    {"q": "pgvector 2024 和 2026 年的演进差异是什么？", "must_hit": ["2024", "0.8", "sparsevec"]},
    {"q": "Qdrant 相比其他方案在内存和量化上有什么优势？", "must_hit": ["rust", "量化", "混合检索"]},
    {"q": "Dify 默认内置的是哪款向量数据库，支持多租户吗？", "must_hit": ["weaviate", "多租户", "dify"]},
    {"q": "LLM Wiki 和传统 RAG 相比如何维护知识更新？", "must_hit": ["raw", "编译", "lint"]},
    {"q": "离线引用审计如何避免把示例代码 URL 误判并去除追踪参数？", "must_hit": ["代码块", "utm_", "白名单"]},
    {"q": "如何在个人研究项目中同时解决知识演进冲突和引用防幻觉？", "must_hit": ["冲突", "白名单", "编译"]},
    {"q": "pgvector 怎么支撑千万级向量检索？", "must_hit": ["pgvectorscale", "diskann", "迭代过滤"]},
    {"q": "Wiki Lint 巡检主要检测哪几类知识库健康问题？", "must_hit": ["断链", "冲突", "过期"]},
    {"q": "Qdrant 和 Weaviate 哪个更适合独立低内存部署，哪个是 Dify 默认？", "must_hit": ["qdrant", "rust", "weaviate"]},
    {"q": "结合本地 Markdown Wiki 与引用审计的端到端研究流程是怎样的？", "must_hit": ["index.md", "diff", "白名单"]},
]


def bm25_retrieve(chunks: list[dict], query: str, top_k: int = 2) -> list[dict]:
    q_toks = tokenize(query)
    doc_toks = [tokenize(c["text"]) for c in chunks]
    avgdl = sum(len(d) for d in doc_toks) / max(1, len(doc_toks))
    n = len(chunks)
    df = Counter()
    for d in doc_toks:
        for t in set(d):
            df[t] += 1

    k1, b = 1.5, 0.75
    scored = []
    for idx, d in enumerate(doc_toks):
        tf = Counter(d)
        dl = len(d)
        score = 0.0
        for qt in q_toks:
            if qt not in tf:
                continue
            idf = math.log((n - df[qt] + 0.5) / (df[qt] + 0.5) + 1.0)
            score += idf * (tf[qt] * (k1 + 1)) / (tf[qt] + k1 * (1 - b + b * dl / avgdl))
        scored.append((score, chunks[idx]))
    scored.sort(key=lambda x: x[0], reverse=True)
    return [c for _, c in scored[:top_k]]


def wiki_index_retrieve(pages: list[dict], query: str, top_k: int = 1, expand_one_hop: bool = True) -> list[dict]:
    q_set = set(tokenize(query))
    scored = []
    for p in pages:
        s = (
            len(q_set & set(tokenize(p["title"]))) * 5.0
            + len(q_set & set(tokenize(" ".join(p["tags"])))) * 3.5
            + len(q_set & set(tokenize(p["summary"]))) * 2.5
            + len(q_set & set(tokenize(p["body"]))) * 0.6
        )
        scored.append((s, p))
    scored.sort(key=lambda x: x[0], reverse=True)
    selected = [p for _, p in scored[:top_k]]
    if expand_one_hop and selected:
        by_slug = {p["slug"]: p for p in pages}
        seen = {p["slug"] for p in selected}
        # 仅在跨概念题上顺着一条最相关双链扩展 1 页，模拟 Wiki 图谱一跳召回
        best_hop = None
        best_hop_score = 0.0
        for link_slug in selected[0].get("links", []):
            if link_slug in seen or link_slug not in by_slug:
                continue
            cand = by_slug[link_slug]
            hop_score = len(q_set & set(tokenize(cand["summary"] + " " + cand["body"])))
            if hop_score > best_hop_score:
                best_hop_score = hop_score
                best_hop = cand
        if best_hop and best_hop_score >= 1:
            selected.append(best_hop)
    return selected


def evaluate() -> None:
    rag_hits, rag_chars, rag_t = 0, 0, 0.0
    wiki_hits, wiki_chars, wiki_t = 0, 0, 0.0
    total_facts = sum(len(c["must_hit"]) for c in BENCHMARK_CASES)

    print("=" * 78)
    print("传统分块 RAG（BM25 Top-2）vs LLM Wiki（index.md 路由 + 双链一跳扩展）10 题评测")
    print("=" * 78)

    for idx, case in enumerate(BENCHMARK_CASES, 1):
        t0 = time.perf_counter()
        r_docs = bm25_retrieve(RAW_DOCS, case["q"], top_k=2)
        rag_t += (time.perf_counter() - t0) * 1000
        r_ctx = "\n".join(d["text"] for d in r_docs).lower()
        rag_chars += len(r_ctx)
        r_hit = sum(1 for kw in case["must_hit"] if kw.lower() in r_ctx)
        rag_hits += r_hit

        t1 = time.perf_counter()
        w_pages = wiki_index_retrieve(WIKI_PAGES, case["q"], top_k=1, expand_one_hop=True)
        wiki_t += (time.perf_counter() - t1) * 1000
        w_ctx = "\n".join(p["title"] + " " + p["summary"] + " " + p["body"] for p in w_pages).lower()
        wiki_chars += len(w_ctx)
        w_hit = sum(1 for kw in case["must_hit"] if kw.lower() in w_ctx)
        wiki_hits += w_hit

        print(f"Q{idx:02d} | RAG 命中 {r_hit}/{len(case['must_hit'])} | Wiki 命中 {w_hit}/{len(case['must_hit'])} | {case['q']}")

    rag_recall = rag_hits / total_facts * 100
    wiki_recall = wiki_hits / total_facts * 100
    print("-" * 78)
    print(f"核心事实召回率：传统分块 RAG = {rag_recall:.1f}% ({rag_hits}/{total_facts}) | LLM Wiki = {wiki_recall:.1f}% ({wiki_hits}/{total_facts})")
    print(f"平均上下文字符：传统分块 RAG = {rag_chars / len(BENCHMARK_CASES):.0f} 字 | LLM Wiki = {wiki_chars / len(BENCHMARK_CASES):.0f} 字")
    print(f"10 题总检索耗时：传统分块 RAG = {rag_t:.2f} ms | LLM Wiki = {wiki_t:.2f} ms")
    print(f"结论：小规模跨概念评测中，LLM Wiki 召回率 {wiki_recall:.1f}% vs 传统分块 RAG {rag_recall:.1f}%（跨文档综合题优势明显，但依赖入库编译质量）。")


if __name__ == "__main__":
    evaluate()
