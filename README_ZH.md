<div align="center">

<img src="docs/assets/hero-banner.svg" alt="DeepResearch Wiki 横幅" width="100%" />

<br />

<h3>
  <a href="README.md">English</a> &nbsp;|&nbsp; <strong>简体中文</strong>
</h3>

<p>
  <strong>把一次性的联网深度调研，沉淀为可复利、可版本回溯、引用可核验的个人 LLM Wiki 知识库。</strong>
</p>

<p>
  <a href="https://github.com/JihangLai/deep-research-wiki/stargazers"><img src="https://img.shields.io/github/stars/JihangLai/deep-research-wiki?style=flat-square&color=1E40AF" alt="Stars" /></a>
  <a href="https://github.com/JihangLai/deep-research-wiki/releases"><img src="https://img.shields.io/github/v/tag/JihangLai/deep-research-wiki?label=version&style=flat-square&color=047857" alt="Version" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue?style=flat-square" alt="License" /></a>
  <img src="https://img.shields.io/badge/Python-3.11+-3776AB?style=flat-square&logo=python&logoColor=white" alt="Python" />
  <img src="https://img.shields.io/badge/FastAPI-0.115+-009688?style=flat-square&logo=fastapi&logoColor=white" alt="FastAPI" />
  <img src="https://img.shields.io/badge/React-18%20%2B%20Vite-61DAFB?style=flat-square&logo=react&logoColor=black" alt="React" />
  <img src="https://img.shields.io/badge/MySQL-8.0%20ngram-4479A1?style=flat-square&logo=mysql&logoColor=white" alt="MySQL 8.0" />
  <img src="https://img.shields.io/badge/Milvus-2.4%20向量库-00A1EA?style=flat-square" alt="Milvus 2.4" />
  <img src="https://img.shields.io/badge/Ollama-本地%20Embedding-111827?style=flat-square" alt="Ollama Embedding" />
  <img src="https://img.shields.io/badge/Dify-v1.21%2B%20DSL-155EEF?style=flat-square" alt="Dify DSL" />
</p>

<p>
  <a href="#-为什么做-deepresearch-wiki">核心差异</a> ·
  <a href="#-系统架构与双层存储">系统架构</a> ·
  <a href="#-3-分钟快速启动">快速启动</a> ·
  <a href="dify/README.md">Dify 41 节点蓝图</a> ·
  <a href="#-实测验证与对比评测">实测数据</a> ·
  <a href="#-演进路线roadmap">演进路线</a>
</p>

</div>

---

## ✨ 项目简介

**DeepResearch Wiki** 是一个面向持续技术研究与个人知识复利的全栈 AI 应用平台，融合了两条互补的核心链路：

1. **Dify 41 节点深度研究工作流**：自动完成中英文交叉检索规划、多路并行联网搜索与正文抓取（DuckDuckGo + Jina Reader + 可选 ArXiv）、深度模式缺口评估与第二轮补查、Flash/Pro 模型成本分层，以及 **零 Token 离线确定性 URL 引用审计**。
2. **Karpathy 风格入库编译式 LLM Wiki（Git/Markdown + MySQL 8.0）**：新研报不再“看完即丢”，而是归档至 `/raw`，由模型增量编译为带 `[[双向链接]]` 的 `/wiki` 概念页，经前端 **Git Unified Diff 人工审阅确认** 后原子落盘并自动 `git commit`，同时写入 MySQL 8.0（`FULLTEXT ngram` 全文索引）并接受 **规则 + LLM 混合 Lint 巡检**。

---

## 🔥 为什么做 DeepResearch Wiki？

| 对比维度 | 传统分块 RAG | 一次性 Deep Research Agent | **DeepResearch Wiki** |
| :--- | :---: | :---: | :---: |
| **知识复利沉淀** | 静态切片，每次提问重复重算 | 研报沉底聊天记录，无法演化 | **入库增量编译 `/wiki` + `[[双链]]` 知识图谱** |
| **研究前上下文复用** | 缺乏实时联网综合 | 每次从零重查已知基础概念 | **自动注入已有 Wiki 页 + 拖拽导入本地 PDF/DOCX** |
| **引用幻觉防护** | 仅靠 Prompt 软约束 | 模型常编造或篡改链接 | **离线 Python 白名单 URL 审计（剔除代码块与 `utm_*`）** |
| **版本历史与可控性** | 向量库黑盒覆盖 | 无变更追踪 | **人工审阅 Unified Diff + 自动 Git Commit 留痕** |
| **跨时间冲突检测** | 新旧切片混杂召回 | 无 | **混合 Lint 自动发现断链、过期结论与跨页冲突** |
| **成本与流式控制** | 单一模型直调 | 中途取消后后台仍在烧额度 | **Flash/Pro 成本分层 + 真实 Dify `/stop` 停止** |

---

## 🚀 核心功能亮点

- **🧠 研究前 MySQL + Milvus RRF 双路混合召回**：融合 **MySQL 8.0 `FULLTEXT ngram`**（精确词法/版本号匹配）与 **Milvus 2.4 + 本机 Ollama Embedding**（跨词语义匹配），经 **RRF（倒数排名融合）** 精准注入 `wiki_context`。
- **📎 长文档 Milvus 切片与语义选段**：拖拽导入 `.pdf`、`.docx`、`.md`、`.txt`、`.csv`、`.json` 及代码文件（≤ 10 MB），经 MySQL `uploaded_files` SHA-256 去重后按页切分入 Milvus `uploaded_doc_chunks`，发起研究时按课题语义召回最相关段落（带页码），彻底摆脱硬截断。
- **⚡ 实时 SSE 节点瀑布流与真实中止**：逐节点实时推送 Dify 执行耗时并持久化到 MySQL `research_events`；点击「中止研究」时立即向 Dify `POST /v1/workflows/tasks/{task_id}/stop` 下发中止指令，防止空烧 Token。
- **🛡️ 确定性离线引用可信度审计**：零额外 Token 核验研报全部外部链接是否来自真实信源池，右栏可视化展示信源数、核验通过率与未证实链接警示。
- **🔀 Wiki 增量编译 + Diff 审阅写入**：先预演绿增红删的 Unified Diff，确认后在进程级互斥锁保护下原子写入 `/wiki`、重建 `index.md`、追加 `log.md`、自动 `git commit` 并同步 MySQL 索引。
- **🩺 规则 + LLM 混合 Lint 体检与图谱**：规则层零误报检出断链与孤岛页，语义层排查跨页观点冲突、过期风险与知识盲区（模型不可用时显式透出降级原因）；发现的盲区可一键回填研究台形成自进化闭环。
- **🔒 工程级安全防护**：前端接入 `DOMPurify` 清洗 Markdown 渲染，防御公网爬取内容携带的间接 Prompt Injection / XSS；后端严格执行上传白名单、路径穿越防护与并发写锁。

---

## 🏗️ 系统架构与双层存储

```mermaid
flowchart LR
  UI["React 18 + Vite 三栏工作台\n(深度研究 / Wiki 知识页 / 双链图谱)"] <-->|"REST + SSE 节点瀑布流 + /stop 中止"| API["FastAPI 后端\n(SQLAlchemy 2.0 + 写锁保护)"]
  API <--> DB[("MySQL 8.0\n6 张关系表 + ngram 全文索引")]
  API <--> MV[("Milvus 2.4 Standalone\nWiki 与长文档向量集合")]
  MV <--> OLL["本机 Ollama Embedding\n(acge_text_embedding 1024维)"]
  API <--> VAULT[("本地 Git/Markdown Vault\n/raw · /wiki · log.md")]
  API -->|"1. 注入 Wiki 上下文 + 本地导入文件"| DIFY["Dify 41 节点工作流\n(DDG + Jina + ArXiv + 离线审计)"]
  DIFY -->|"2. SSE 进度 + 研报 + 审计摘要"| API
  API -->|"3. Compile Diff 预演 / 4. 混合 Lint"| LLM["OpenAI 兼容大模型\n(默认适配小米 MiMo / DeepSeek / OpenAI)"]
```

### 「Git 原文 + MySQL 关系/词法 + Milvus 语义向量」三层异构混合存储
- **本地 Git 仓库（`vault/`）**：纯文本 Markdown 资产（`raw/`、`wiki/`、`wiki/index.md`、`log.md`），可直接用 Obsidian / VS Code 打开，天然具备 Git 版本回溯能力。
- **MySQL 8.0（`deep_research_wiki`，`utf8mb4`，建表脚本见 [`backend/schema.sql`](backend/schema.sql)）**：6 张核心表——`research_runs`、`research_events`、`wiki_pages`（含 `ft_wiki_search` `ngram` 索引）、`wiki_links`、`wiki_lint_reports`、`uploaded_files`（SHA-256 文件防重）。
- **Milvus 2.4 Standalone + 本机 Ollama Embedding（[`docker/milvus/docker-compose.yml`](docker/milvus/docker-compose.yml)）**：2 个向量集合——`wiki_section_chunks`（与 MySQL 组成 RRF 混合召回）与 `uploaded_doc_chunks`（按 `file_hash` 标量过滤实现长 PDF 按页语义选段），零外部 Embedding API 费用。

---

## 📦 3 分钟快速启动

### 第 1 步：一键导入并发布 Dify 41 节点工作流
本仓库**不暴露作者本机密钥**，而是提供已脱敏的完整工作流蓝图 [`dify/deep-research-agent.dsl.yml`](dify/deep-research-agent.dsl.yml)，任何人都可在自己的 Dify（建议 `v1.21+`）中一键复现：

1. 在你的 Dify 插件市场安装 3 个官方免 Key 插件：`langgenius/duckduckgo`、`langgenius/jina_tool`（授权填 `""` 激活免 Key 模式）、`langgenius/arxiv`；
2. 配置任意大模型供应商（小米 MiMo、DeepSeek、OpenAI、Gemini 等），并**务必设置工作空间默认 LLM 模型**（ArXiv 插件内部摘要依赖）；
3. 进入 Dify **工作室 → 导入 DSL 文件**，选择 `dify/deep-research-agent.dsl.yml`（如不使用 MiMo，将 5 个 LLM 节点切换为你自己的模型）；
4. 点击 **发布**，随后在左侧 **访问 API** 生成你的 `DIFY_API_KEY`。

> 完整 41 节点拓扑图、模型替换清单与前后端输入/输出接口契约详见：[`dify/README.md`](dify/README.md)。

### 第 2 步：配置环境变量 `.env`
```bash
git clone https://github.com/JihangLai/deep-research-wiki.git
cd deep-research-wiki
cp .env.example .env
```
编辑 `.env`（已被 `.gitignore` 严格忽略），填入你的 3 项凭据：
- `MYSQL_HOST` / `MYSQL_PORT` / `MYSQL_USER` / `MYSQL_PASSWORD`：本地或云端 MySQL 8.0 账号（后端首次启动自动建库、建表并初始化 `ngram` 全文索引）；
- `DIFY_BASE_URL` / `DIFY_API_KEY`：第 1 步生成的 Dify Service API 地址与密钥；
- `LLM_BASE_URL` / `LLM_API_KEY` / `LLM_MODEL`：用于 Wiki 编译与巡检的 OpenAI 兼容模型（留空时自动降级为确定性规则模式并在前端显式提示）。

### 第 3 步：启动前后端
```powershell
# Windows 一键并行启动（拉起后端 8000 与前端 5173）
.\start-dev.ps1
```

<details>
<summary><strong>查看跨平台手动启动指令（Windows / macOS / Linux）</strong></summary>

```bash
# 终端 1：启动 FastAPI 后端（http://127.0.0.1:8000）
cd backend
uv sync --extra dev
uv run uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload

# 终端 2：启动 React + Vite 前端（http://localhost:5173）
cd frontend
pnpm install
pnpm dev
```

</details>

浏览器访问 **http://localhost:5173**，确认右上角 `MySQL`、`Dify API`、`Wiki LLM` 状态灯就绪即可体验全链路。

---

## 📊 实测验证与对比评测

| 验证 / 评测项 | 实测结果 | 复现方式 |
| :--- | :--- | :--- |
| **MySQL 8.0 全文索引（`EXPLAIN`）** | `type: fulltext` · `key: ft_wiki_search` · `Ft_hints: sorted` | 云端 MySQL 8.0 实测验证 |
| **后端单元与接口集成测试** | **5 / 5 通过**（Vault、双链、文件解析、切片、RRF、Compile、Lint、Stop） | `cd backend && uv run pytest -v` |
| **前端严格类型检查与生产构建** | **0 错误通过**（`tsc -b && vite build`） | `cd frontend && pnpm build` |
| **10 题 RAG vs LLM Wiki 对比评测** | **LLM Wiki 100.0%（30/30）** vs 分块 BM25 RAG 93.3%（28/30） | `uv run --directory backend python ../eval/benchmark_rag_vs_wiki.py` |

<details>
<summary><strong>查看完整项目目录结构</strong></summary>

```text
deep-research-wiki/
├── dify/                           # 可一键导入的 41 节点脱敏 DSL 与 Dify 配置说明
│   ├── deep-research-agent.dsl.yml
│   └── README.md
├── backend/                        # FastAPI + SQLAlchemy 2.0 + MySQL 8.0 + 本地 Git Vault
│   ├── schema.sql                  # MySQL 8.0 5 表 DDL（utf8mb4 + ngram 全文索引）
│   ├── app/
│   │   ├── routers/                # SSE 代理、/stop 中止、文件解析上传、Wiki CRUD、Lint
│   │   └── services/               # Vault + Git、Dify 客户端、文件解析、编译器、巡检器
│   └── tests/                      # 后端自动化 pytest 套件
├── frontend/                       # React 18 + Vite + Tailwind CSS v4 三栏全栈工作台
├── eval/                           # 传统分块 RAG vs LLM Wiki 对比评测脚本
├── docs/assets/                    # 原创矢量横幅与文档资源
├── .env.example
└── start-dev.ps1
```

</details>

---

## 🗺️ 演进路线（Roadmap）

- [x] Dify 41 节点深度研究工作流（模型成本分层 + 离线确定性引用 URL 审计）
- [x] React + FastAPI + MySQL 8.0（`ngram` 全文索引）+ 本地 Git/Markdown LLM Wiki 全栈闭环
- [x] 新建研究支持本地 PDF / DOCX / Markdown / 代码拖拽导入与 `/raw/uploads` 归档
- [x] 接入 Dify `/workflows/tasks/{task_id}/stop` 真实中止与 `DOMPurify` XSS 防护
- [x] 接入本机 Docker Milvus 2.4 + 本机 Ollama Embedding，实现长 PDF 按页语义召回与 MySQL+Milvus RRF 混合检索
- [ ] 研报正文外链行内展示「已核验 / 未证实」可信度徽章
- [ ] Mermaid 图表引擎动态懒加载（预计首屏 JS 体积降低 65%+）
- [ ] 基于真实研报语料扩充评测集并接入 LLM-as-a-Judge 忠实度打分

---

## 📄 开源协议

本项目基于 [MIT License](LICENSE) 开源，欢迎提 Issue、PR 或基于本架构二次开发。
