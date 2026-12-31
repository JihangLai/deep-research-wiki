# DeepResearch Wiki — 深度研究 Agent + LLM Wiki 全栈知识库平台

面向持续技术研究与个人知识复利的全栈 AI 应用：将 **Dify 41 节点多源深度研究工作流**（中英文交叉规划 + DuckDuckGo/Jina/ArXiv 并行检索 + 深度缺口补查 + 离线确定性 URL 审计）与 **Karpathy 风格 LLM Wiki（入库编译式 Git/Markdown 知识库）** 融为一体，采用 **React + Vite + Tailwind + FastAPI + MySQL 8.0** 双层混合存储架构。

---

## 一、核心架构与四步闭环

```mermaid
flowchart LR
  UI["React + Vite 三栏工作台"] <-->|"REST + SSE 流式节点瀑布流"| API["FastAPI 后端"]
  API <--> DB[("MySQL 8.0\n5 张关系/全文索引表")]
  API <--> VAULT[("本地 Git/Markdown Vault\n/raw · /wiki · log.md")]
  API -->|"1. 研究前注入 wiki_context"| DIFY["Dify 深度研究工作流\n(41 节点 / 模型成本分层)"]
  DIFY -->|"2. SSE 进度 + 研报 + 离线 URL 审计"| API
  API -->|"3. Compile 预演 Git Diff / 4. Lint 巡检"| LLM["OpenAI 兼容大模型\n(默认小米 MiMo)"]
```

1. **研究前（Pre-Research Context）**：输入新课题时，后端实时读取 `vault/wiki/index.md` 与 MySQL 元数据索引，召回最相关的已有 Wiki 页面作为 `wiki_context` 注入 Dify 工作流，避免重复检索已知基础概念。
2. **研究中（Dify Streaming + Citation Audit）**：后端通过 SSE 流式代理 Dify `/v1/workflows/run`，实时推送每个节点的耗时与状态并写入 MySQL `research_events`；完成时离线校验正文全部引用 URL，自动归档原始研报至 `vault/raw/`。
3. **研究后（Compile + Git Diff 确认）**：一键生成增量编译方案，在前端右栏以标准 Git Unified Diff 展示新增/更新的 `/wiki` 概念页与 `[[双向链接]]`；用户确认后原子写入磁盘、刷新 `index.md`、追加 `log.md`、自动 `git commit` 并同步 MySQL 索引。
4. **定期体检（Hybrid Lint）**：确定性规则层扫描全库断链与孤岛页 + LLM 语义层扫描跨页观点冲突、过期结论与知识盲区，发现的盲区可一键回填研究台形成自进化闭环。

---

## 二、存储设计：文件即真相 + MySQL 8.0 关系索引

- **本地 Git 仓库（`vault/`）**：承载纯文本 Markdown 知识资产（`raw/`、`wiki/`、`log.md`），天然支持 Git 版本回溯、Diff 审阅与零厂商锁定。
- **MySQL 8.0（`deep_research_wiki`，`utf8mb4`，建表脚本见 `backend/schema.sql`）**：
  - `research_runs`：研究任务状态机、引用核验指标（信源数/引用数/核验率）、Token 与耗时统计；
  - `research_events`：Dify SSE 节点执行轨迹，支持刷新回放耗时瀑布流；
  - `wiki_pages`：Wiki 页面元数据、内容哈希与 MySQL `ngram` 全文检索索引；
  - `wiki_links`：双向链接有向边与 `is_broken` 断链标记，驱动前端知识图谱；
  - `wiki_lint_reports`：历次 Lint 体检报告与问题清单持久化。

---

## 三、本地快速启动（Windows / D 盘环境）

### 1. 准备 `.env` 配置
将根目录 `.env.example` 复制为 `.env`，填入 3 项本机凭据（切勿提交 `.env` 到 Git）：
- `MYSQL_PASSWORD`：你本机 MySQL 8.0（`127.0.0.1:3306`）的密码（启动时后端会自动创建 `deep_research_wiki` 库与 5 张表，也可手工导入 `backend/schema.sql`）；
- `DIFY_API_KEY`：在本地 Dify 控制台进入「个人深度研究 Agent」→ 左侧「访问 API」→ 创建 API 密钥；
- `LLM_API_KEY`：小米 MiMo 或任意 OpenAI 兼容接口密钥（留空时 Compile 与 Lint 会优雅降级为确定性规则模式）。

### 2. 一键启动前后端
```powershell
cd D:\deep-research-wiki
.\start-dev.ps1
```
启动后访问：**http://localhost:5173**（后端健康检查：`http://127.0.0.1:8000/api/health`）。

---

## 四、测试与对比评测

```powershell
# 1. 运行后端核心单测与接口集成测试
cd D:\deep-research-wiki\backend
uv run pytest -v

# 2. 运行前端 TypeScript 类型检查与生产构建
cd D:\deep-research-wiki\frontend
pnpm build

# 3. 运行 10 题传统分块 RAG vs LLM Wiki 检索对比评测
cd D:\deep-research-wiki
uv run --directory backend python ../eval/benchmark_rag_vs_wiki.py
```
