# DeepResearch Wiki — 深度研究 Agent + LLM Wiki 全栈知识库平台

面向持续技术研究与个人知识复利的全栈 AI 应用：将 **Dify 41 节点多源深度研究工作流**（中英文交叉规划 + DuckDuckGo/Jina/ArXiv 并行检索 + 深度缺口补查 + 离线确定性 URL 审计）与 **入库编译式 Git/Markdown LLM Wiki** 融为一体，采用 **React + Vite + Tailwind + FastAPI + MySQL 8.0** 双层混合存储架构。

---

## 一、核心架构与四步闭环

```mermaid
flowchart LR
  UI["React + Vite 三栏工作台"] <-->|"REST + SSE 流式节点瀑布流 + /stop 中止"| API["FastAPI 后端"]
  API <--> DB[("MySQL 8.0\n5 张关系/ngram 全文索引表")]
  API <--> VAULT[("本地 Git/Markdown Vault\n/raw · /wiki · log.md")]
  API -->|"1. 研究前注入 Wiki + 本地文件上下文"| DIFY["Dify 深度研究工作流\n(41 节点 / 模型成本分层)"]
  DIFY -->|"2. SSE 进度 + 研报 + 离线 URL 审计"| API
  API -->|"3. Compile 预演 Git Diff / 4. Lint 巡检"| LLM["OpenAI 兼容大模型\n(默认适配小米 MiMo)"]
```

1. **研究前（Wiki 两阶段召回 + 本地参考文件导入）**：输入课题时，后端通过 MySQL 8.0 `FULLTEXT ngram` 全文索引粗排 + 标题/标签/摘要加权精排召回相关 Wiki 页面，并支持拖拽导入本地 `.pdf` / `.docx` / `.md` / `.txt` / `.csv` / 代码文件（归档至 `vault/raw/uploads/`），按预算合并注入 Dify `wiki_context`。
2. **研究中（Dify SSE 代理 + 真实 `/stop` 中止 + 离线引用审计）**：后端流式转发 Dify 节点耗时轨迹并持久化到 MySQL `research_events`；支持点击「中止研究」向 Dify `/workflows/tasks/{task_id}/stop` 发送真实停止指令防空烧 Token；研报完成后自动解析离线引用核验率并归档至 `vault/raw/`。
3. **研究后（Compile Diff 预演 + 原子写入 + Git Commit）**：一键生成增量编译方案，在前端右栏逐文件审阅标准 Unified Diff；确认后受进程级互斥锁保护原子写入 `/wiki`、刷新 `index.md`、追加 `log.md`、自动 `git commit` 并同步 MySQL 索引。
4. **定期体检（Hybrid Lint）**：确定性规则层扫描全库断链与孤岛页 + LLM 语义层识别跨页观点冲突、过期结论与知识盲区（模型不可用时显式透出降级原因）；发现的知识盲区可一键回填研究台形成自进化闭环。

---

## 二、安全与存储设计

- **双层混合存储**：
  - **本地 Git 仓库（`vault/`）**：承载纯文本 Markdown 知识资产（`raw/`、`wiki/`、`log.md`），天然支持 Git 版本回溯、Diff 审阅与零厂商锁定；
  - **MySQL 8.0（`deep_research_wiki`，`utf8mb4`，详见 `backend/schema.sql`）**：`research_runs`、`research_events`、`wiki_pages`（含 `ft_wiki_search` `ngram` 全文索引）、`wiki_links`、`wiki_lint_reports`。
- **关键工程防护**：
  - 前端研报与 Wiki 渲染接入 `DOMPurify` 清洗，抵御公网爬取内容携带的 Markdown XSS；
  - 文件上传校验扩展名白名单、10 MB 大小上限与路径穿越防护；
  - Vault 写入、Git 提交与 MySQL 双链同步统一受可重入互斥锁保护。

---

## 三、本地快速启动

### 1. 准备 `.env` 配置
将项目根目录 `.env.example` 复制为 `.env`，填入 3 项凭据（`.env` 已在 `.gitignore` 中忽略，切勿提交）：
- `MYSQL_HOST` / `MYSQL_PORT` / `MYSQL_USER` / `MYSQL_PASSWORD`：本地或远程 MySQL 8.0 连接信息（后端启动时会自动建库建表并同步初始 Wiki 页面）；
- `DIFY_BASE_URL` / `DIFY_API_KEY`：Dify 工作流的 Service API 地址与密钥；
- `LLM_BASE_URL` / `LLM_API_KEY` / `LLM_MODEL`：OpenAI 兼容接口密钥（留空时 Compile 与 Lint 会显式降级为确定性规则模式）。

### 2. 启动前后端
```powershell
# Windows 一键并行启动（自动拉起后端 8000 与前端 5173）
.\start-dev.ps1

# 或手动分别启动
cd backend && uv run uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
cd frontend && pnpm dev
```
启动后访问：**http://localhost:5173**（后端健康检查：`http://127.0.0.1:8000/api/health`）。

---

## 四、测试与对比评测

```powershell
# 1. 后端核心单测与接口集成测试
cd backend && uv run pytest -v

# 2. 前端 TypeScript 类型检查与生产构建
cd frontend && pnpm build

# 3. 10 题传统分块 RAG vs LLM Wiki 检索对比评测
uv run --directory backend python ../eval/benchmark_rag_vs_wiki.py
```
