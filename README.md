<div align="center">

<img src="docs/assets/hero-banner.svg" alt="DeepResearch Wiki Banner" width="100%" />

<br />

<h3>
  <strong>English</strong> &nbsp;|&nbsp; <a href="README_ZH.md">简体中文</a>
</h3>

<p>
  <strong>Turn ephemeral web research into a compounding, version-controlled, citation-verified personal knowledge base.</strong>
</p>

<p>
  <a href="https://github.com/JihangLai/deep-research-wiki/stargazers"><img src="https://img.shields.io/github/stars/JihangLai/deep-research-wiki?style=flat-square&color=1E40AF" alt="Stars" /></a>
  <a href="https://github.com/JihangLai/deep-research-wiki/releases"><img src="https://img.shields.io/github/v/tag/JihangLai/deep-research-wiki?label=version&style=flat-square&color=047857" alt="Version" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue?style=flat-square" alt="License" /></a>
  <img src="https://img.shields.io/badge/Python-3.11+-3776AB?style=flat-square&logo=python&logoColor=white" alt="Python" />
  <img src="https://img.shields.io/badge/FastAPI-0.115+-009688?style=flat-square&logo=fastapi&logoColor=white" alt="FastAPI" />
  <img src="https://img.shields.io/badge/React-18%20%2B%20Vite-61DAFB?style=flat-square&logo=react&logoColor=black" alt="React" />
  <img src="https://img.shields.io/badge/MySQL-8.0%20ngram-4479A1?style=flat-square&logo=mysql&logoColor=white" alt="MySQL 8.0" />
  <img src="https://img.shields.io/badge/Milvus-2.4%20Vector-00A1EA?style=flat-square" alt="Milvus 2.4" />
  <img src="https://img.shields.io/badge/Ollama-Local%20Embedding-111827?style=flat-square" alt="Ollama Embedding" />
  <img src="https://img.shields.io/badge/Dify-v1.21%2B%20DSL-155EEF?style=flat-square" alt="Dify DSL" />
</p>

<p>
  <a href="#-why-deepresearch-wiki">Why It Matters</a> ·
  <a href="#-system-architecture">Architecture</a> ·
  <a href="#-quick-start">Quick Start</a> ·
  <a href="dify/README.md">Dify 41-Node DSL</a> ·
  <a href="#-benchmarks--verification">Benchmarks</a> ·
  <a href="#-roadmap">Roadmap</a>
</p>

</div>

---

## ✨ What Is DeepResearch Wiki?

**DeepResearch Wiki** is an open-source full-stack AI research workstation that combines:

1. **A 41-Node Autonomous Deep Research Workflow (Dify)** — cross-lingual query planning, parallel multi-source retrieval (DuckDuckGo + Jina Reader + optional ArXiv), deep-mode gap analysis & follow-up search, tiered Flash/Pro model routing, and **zero-token deterministic offline URL citation auditing**.
2. **A Karpathy-Style Compounding LLM Wiki (Git/Markdown + MySQL 8.0)** — instead of discarding research reports after one chat, every report is archived in `/raw`, incrementally compiled into interconnected `/wiki` concept pages with `[[wikilinks]]` after human **Unified Diff review**, versioned via Git commits, indexed in MySQL 8.0 (`FULLTEXT ngram`), and continuously audited by a **Hybrid Rule + LLM Linter**.

---

## 🔥 Why DeepResearch Wiki?

| Dimension | Traditional Chunk RAG | One-Off Deep Research Agent | **DeepResearch Wiki** |
| :--- | :---: | :---: | :---: |
| **Knowledge Compounding** | Static chunks re-retrieved per query | Reports lost in chat history | **Incremental `/wiki` compilation + `[[wikilinks]]` graph** |
| **Pre-Research Context** | No live web synthesis | Re-researches known basics every run | **Auto-injects relevant Wiki pages + local PDF/DOCX uploads** |
| **Citation Hallucination Defense** | Relies purely on prompt compliance | Often fabricates or mutates URLs | **Offline Python whitelist URL audit (strips code blocks & `utm_*`)** |
| **Version Control & Transparency** | Opaque vector DB mutations | No diff or audit trail | **Human-in-the-loop Unified Diff + automatic Git commits** |
| **Cross-Time Conflict Detection** | Returns conflicting old & new chunks | None | **Hybrid Lint detects broken links, stale claims & contradictions** |
| **Cost & Stream Control** | Single-model calls | Hard to cancel mid-flight | **Flash/Pro model tiering + real Dify `/stop` cancellation** |

---

## 🚀 Key Features

- **🧠 Hybrid RRF Pre-Research Retrieval**: Combines **MySQL 8.0 `FULLTEXT ngram`** (exact lexical matching) and **Milvus 2.4 + local Ollama Embedding** (semantic matching) via **Reciprocal Rank Fusion (RRF)** to inject relevant Wiki pages into the Dify planner and writer.
- **📎 Long-Document Vector Ingestion**: Drag-and-drop `.pdf`, `.docx`, `.md`, `.txt`, `.csv`, `.json`, and code files (up to 5 files, ≤ 10 MB each); SHA-256 deduplicated in MySQL `uploaded_files`, chunked with page numbers into Milvus `uploaded_doc_chunks`, and semantically retrieved per research topic.
- **⚡ Real-Time SSE Waterfall & True Cancellation**: Streams every Dify node execution step to the UI and persists traces to MySQL `research_events`; clicking **Abort** invokes Dify `POST /v1/workflows/tasks/{task_id}/stop` to stop burning tokens immediately.
- **🛡️ Offline Deterministic Citation Audit**: Verifies every external URL in the generated report against the ground-truth retrieved URL pool (0 extra LLM tokens) and renders trust scorecards in the right inspector.
- **🔀 Compile-to-Wiki with Git Unified Diff**: Generates incremental page updates/creations, previews colored Unified Diffs before writing, updates `wiki/index.md` & `log.md`, runs `git commit`, and syncs MySQL under a reentrant write lock.
- **🩺 Hybrid Wiki Linter & Graph View**: Combines deterministic rules (broken `[[links]]`, orphan pages, stale dates) with LLM semantic inspection (contradictions & knowledge gaps) — one click turns any gap into a new research task.
- **🔒 Production-Minded Security**: `DOMPurify` HTML sanitization against indirect prompt-injection Markdown XSS, upload extension whitelisting, path traversal guards, and explicit LLM fallback diagnostics.

---

## 🏗️ System Architecture

```mermaid
flowchart LR
  UI["React 18 + Vite 3-Pane Workbench\n(Research / Wiki / SVG Graph)"] <-->|"REST + SSE Waterfall + /stop"| API["FastAPI Backend\n(SQLAlchemy 2.0 + Write Lock)"]
  API <--> DB[("MySQL 8.0\n6 Tables + ngram FULLTEXT")]
  API <--> MV[("Milvus 2.4 Standalone\nWiki & Uploaded Doc Vectors")]
  MV <--> OLL["Local Ollama Embedding\n(acge_text_embedding 1024d)"]
  API <--> VAULT[("Local Git/Markdown Vault\n/raw · /wiki · log.md")]
  API -->|"1. Inject wiki_context + uploaded docs"| DIFY["Dify 41-Node Workflow\n(DDG + Jina + ArXiv + Audit)"]
  DIFY -->|"2. Streaming Nodes + Verified Report"| API
  API -->|"3. Diff Compile & 4. Hybrid Lint"| LLM["OpenAI-Compatible LLM\n(Xiaomi MiMo / DeepSeek / OpenAI)"]
```

### 3-Tier Heterogeneous Storage ("Git Truth + MySQL State + Milvus Semantics")
- **Local Git Repository (`vault/`)**: Pure Markdown files (`raw/`, `wiki/`, `wiki/index.md`, `log.md`) — portable, readable in Obsidian/VS Code, and versioned by Git.
- **MySQL 8.0 (`deep_research_wiki`, `utf8mb4`)**: 6 normalized tables in [`backend/schema.sql`](backend/schema.sql) — `research_runs`, `research_events`, `wiki_pages` (`ft_wiki_search` `ngram` index), `wiki_links`, `wiki_lint_reports`, and `uploaded_files` (SHA-256 deduplication).
- **Milvus 2.4 Standalone + Local Ollama Embedding ([`docker/milvus/docker-compose.yml`](docker/milvus/docker-compose.yml))**: 2 vector collections (`wiki_section_chunks` for RRF hybrid recall & `uploaded_doc_chunks` for long-PDF semantic selection with `file_hash` scalar filtering), powered by local zero-cost Ollama embeddings.

---

## 📦 Quick Start

### Step 1: Import & Publish the 41-Node Dify Workflow (3 min)
This repository ships a **sanitized, ready-to-import Dify Workflow blueprint** at [`dify/deep-research-agent.dsl.yml`](dify/deep-research-agent.dsl.yml) (no author secrets included).

1. In your own Dify instance (`v1.21+`), install 3 free official plugins from the Marketplace: `langgenius/duckduckgo`, `langgenius/jina_tool` (activate with empty API key `""`), and `langgenius/arxiv`.
2. Configure any LLM provider (Xiaomi MiMo, DeepSeek, OpenAI, Gemini, etc.) and **set a workspace Default LLM** (required by `arxiv_search`).
3. Go to **Studio → Import DSL File** and upload `dify/deep-research-agent.dsl.yml`. Swap the 5 LLM nodes to your model if not using MiMo.
4. Click **Publish**, then open **API Access** to generate your `DIFY_API_KEY`.

> Full 41-node architecture, node table, and Input/Output API contract: see [`dify/README.md`](dify/README.md).

### Step 2: Configure Environment Variables
```bash
git clone https://github.com/JihangLai/deep-research-wiki.git
cd deep-research-wiki
cp .env.example .env
```
Fill in your local/cloud credentials in `.env` (`.env` is gitignored):
- `MYSQL_HOST`, `MYSQL_PORT`, `MYSQL_USER`, `MYSQL_PASSWORD` — tables & `ngram` fulltext index are auto-created on first boot.
- `DIFY_BASE_URL`, `DIFY_API_KEY` — from Step 1.
- `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL` — any OpenAI-compatible endpoint for Wiki Compile & Lint (if omitted, gracefully falls back to deterministic rule mode with explicit UI notice).

### Step 3: Launch Frontend & Backend
```powershell
# Windows one-click launcher (starts Backend :8000 + Frontend :5173)
.\start-dev.ps1
```

<details>
<summary><strong>Manual start commands (macOS / Linux / Windows)</strong></summary>

```bash
# Terminal 1: FastAPI Backend (http://127.0.0.1:8000)
cd backend
uv sync --extra dev
uv run uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload

# Terminal 2: React + Vite Frontend (http://localhost:5173)
cd frontend
pnpm install
pnpm dev
```

</details>

Open **http://localhost:5173** and check the top-right status pills (`MySQL`, `Dify API`, `Wiki LLM`).

---

## 📊 Benchmarks & Verification

| Check / Benchmark | Result | How to Reproduce |
| :--- | :--- | :--- |
| **MySQL 8.0 Full-Text Index (`EXPLAIN`)** | `type: fulltext`, `key: ft_wiki_search`, `Ft_hints: sorted` | Live `EXPLAIN` on `wiki_pages` |
| **Backend Unit & API Integration Tests** | **5 / 5 passed** (Vault, Wikilinks, File Upload, Chunking, RRF, Compile, Lint, Stop) | `cd backend && uv run pytest -v` |
| **Frontend Strict TypeScript + Build** | **0 errors** (`tsc -b && vite build`) | `cd frontend && pnpm build` |
| **10-Case RAG vs LLM Wiki Retrieval Eval** | **LLM Wiki 100.0% (30/30)** vs BM25 Chunk RAG 93.3% (28/30) | `uv run --directory backend python ../eval/benchmark_rag_vs_wiki.py` |

<details>
<summary><strong>Project Directory Structure</strong></summary>

```text
deep-research-wiki/
├── dify/                           # Sanitized 41-node Dify Workflow DSL & setup blueprint
│   ├── deep-research-agent.dsl.yml
│   └── README.md
├── backend/                        # FastAPI + SQLAlchemy 2.0 + MySQL 8.0 + Git Vault
│   ├── schema.sql                  # Standalone MySQL 8.0 DDL (utf8mb4 + ngram FULLTEXT)
│   ├── app/
│   │   ├── routers/                # SSE research proxy, /stop, file upload, Wiki CRUD, Lint
│   │   └── services/               # Vault + Git, Dify client, file parser, compiler, linter
│   └── tests/                      # Automated pytest suite
├── frontend/                       # React 18 + Vite + Tailwind CSS v4 3-pane workbench
├── eval/                           # Reproducible RAG vs LLM Wiki retrieval benchmark
├── docs/assets/                    # Vector banner & documentation assets
├── .env.example
└── start-dev.ps1
```

</details>

---

## 🗺️ Roadmap

- [x] 41-node Dify Deep Research Workflow with tiered models & offline URL citation audit
- [x] Full-stack React + FastAPI + MySQL 8.0 (`ngram` index) + Git/Markdown LLM Wiki
- [x] Drag-and-drop local document import (PDF / DOCX / Markdown / Code) archived to `/raw/uploads`
- [x] True mid-flight cancellation via Dify `/workflows/tasks/{task_id}/stop` & `DOMPurify` XSS defense
- [x] Milvus 2.4 Standalone + local Ollama Embedding for long-PDF semantic chunk retrieval & MySQL+Milvus RRF hybrid recall
- [ ] Inline verified/unverified URL badges directly inside rendered Markdown reports
- [ ] Dynamic lazy-loading for Mermaid diagrams to cut initial frontend bundle size by >65%
- [ ] Large-scale real-report benchmark suite with LLM-as-a-Judge faithfulness scoring

---

## 📄 License

Released under the [MIT License](LICENSE). Contributions, issues, and feature suggestions are warmly welcome!
