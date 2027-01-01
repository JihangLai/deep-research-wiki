# Dify 深度研究工作流配置框架说明（41 节点）

本目录提供与 **DeepResearch Wiki** 全栈平台配套的 Dify 工作流完整蓝图 [`deep-research-agent.dsl.yml`](./deep-research-agent.dsl.yml)（DSL `v0.7.0`，已脱敏，不含任何 API Key 或账号信息）。

任何开发者均可在自己部署的 **Dify（建议 `v1.21+`）** 中一键导入该文件、替换为自己的大模型并发布，即可与本仓库前后端无缝联动，无需依赖作者本机环境。

---

## 一、工作流核心架构（41 节点 / 43 连线）

```mermaid
flowchart TD
  S["start: 5 个输入参数\n(topic / mode / include_arxiv / extra_requirements / wiki_context)"] --> V["validate_input: 输入校验与 Wiki 上下文截断"]
  V --> IFV{"if_valid: 主题是否有效"}
  IFV -- "无效（0 Token 拦截）" --> INV["invalid_msg: 返回中文提示"] --> AGGF
  IFV -- "有效" --> TIME["get_time: 获取当前日期"]
  TIME --> PLAN["planner_llm (Flash)\n专家角色 + 中英文交叉子查询 + 增量聚焦"]
  PLAN --> PPLAN["parse_plan: 鲁棒 JSON 解析"]
  PPLAN --> ITER1["iter_r1: 首轮并行迭代（并发=2，单路失败容错）\nDuckDuckGo 搜索 → 提取真实 URL → Jina 抓正文 → Flash 证据卡片"]
  ITER1 --> IFAX{"if_arxiv: 是否补查 ArXiv"}
  IFAX -- "是" --> ARX["arxiv_tool: ArXiv 论文检索（失败降级）"] --> AGGA["agg_arxiv"]
  IFAX -- "否" --> NOOP["noop_arxiv"] --> AGGA
  AGGA --> MR1["merge_r1: 汇总首轮证据池与真实 URL 白名单"]
  MR1 --> IFD{"if_deep: 是否为深度模式"}
  IFD -- "deep" --> GAP["gap_llm (Flash): 识别信息缺口生成最多 2 个追问"]
  GAP --> PGAP["parse_gap"] --> ITER2["iter_r2: 第二轮并行补查"] --> MALL["merge_all: 合并两轮证据与白名单"] --> AGGE["agg_evidence"]
  IFD -- "fast" --> AGGE
  AGGE --> WRITER["writer_llm (Pro)\n撰写结构化中文研报 + 标注 Wiki 演进"]
  WRITER --> AUDIT["citation_audit (Python 沙箱)\n剔除代码块/追踪参数 → 离线白名单核验 URL"]
  AUDIT --> AGGF["agg_final: 汇合最终输出"]
  AGGF --> END["end_node: 输出 report / audit_summary / research_plan"]
```

### 关键设计亮点
1. **模型成本质量分层**：
   - 轻量快速模型（默认配置 `mimo-v2.6-flash`）负责规划拆解（`planner_llm`）、网页证据提炼（`sum_r1` / `sum_r2`）与缺口评估（`gap_llm`）；
   - 高质量主笔模型（默认配置 `mimo-v2.6-pro`）仅用于最终报告撰写（`writer_llm`）。
2. **Wiki 增量研究上下文注入**：通过选填 `wiki_context` 承接本平台从本地 LLM Wiki 与导入文件中召回的上下文，规划阶段避开重复检索已知概念，写作阶段显式标注与旧 Wiki 的演进或观点冲突。
3. **离线确定性引用 URL 审计**：`citation_audit` 节点在 Python 沙箱中零 Token 扫描正文外链（自动忽略代码块与 `utm_*` / `fbclid` 等追踪参数），与本次真实检索到的 URL 白名单集合逐一核验，拦截模型幻觉链接并在文末输出审计区块。
4. **全链路容错**：空主题在入口 0 Token 拦截；搜索、Jina 抓正文、ArXiv 限流（HTTP 429）均配置 `error_strategy: default-value` 与迭代 `continue-on-error`，单路异常不中断主流程。

---

## 二、前置插件与模型依赖

在导入 DSL 前，请先在你的 Dify 控制台完成以下准备：

### 1. 安装 3 款官方免 Key 工具插件（Dify 左侧「插件」市场搜索安装）
| 插件 ID | 节点工具 | 是否需要 API Key | 注意事项 |
| :--- | :--- | :---: | :--- |
| `langgenius/duckduckgo` | `ddgo_search` | 免 Key | 开箱即用；默认并发已调优为 2 以降低限流概率 |
| `langgenius/jina_tool` | `jina_reader` | 免 Key（需激活） | 安装后在插件授权处填入空字符串 `""`（或直接保存空 Key）激活免 Key 模式 |
| `langgenius/arxiv` | `arxiv_search` | 免 Key | **依赖工作空间默认 LLM 模型**，见下方第 2 条 |

### 2. 配置大模型供应商并设置默认 LLM
- 进入 Dify 左侧 **「集成 → 模型供应商」**（旧版 Dify 在右上角「设置 → 模型供应商」），安装并配置任意你拥有的大模型（如 Xiaomi MiMo、DeepSeek、OpenAI、Gemini、通义千问等）。
- **必做踩坑提醒**：务必在「默认模型设置」中指定一个 **系统推理模型（LLM）**，否则开启 ArXiv 检索时 `arxiv_search` 内部做摘要会报 `Default model not found for llm`。

---

## 三、一键导入与对接本平台（5 步）

1. **导入 DSL**：进入 Dify 左侧 **「工作室」** → 点击 **「导入 DSL 文件」** → 选择本仓库的 `dify/deep-research-agent.dsl.yml`。
2. **确认或替换模型（若不使用小米 MiMo）**：
   - 若你使用其他大模型（如 DeepSeek / OpenAI / Gemini），在画布中依次点击这 **5 个 LLM 节点** 切换为你已配置的模型即可：
     - 轻量/快速层（4 个）：`planner_llm`、`sum_r1`、`gap_llm`、`sum_r2`
     - 深度主笔层（1 个）：`writer_llm`
   - 若所选模型支持思考过程分离（如 DeepSeek-R1 / MiMo），建议保持 `reasoning_format: separated`，避免 `<think>` 标签混入 JSON 或正文。
3. **草稿自检**：点击画布右上角 **「运行」**，输入一个简单课题（`mode=fast`）确认全链路无报错。
4. **发布工作流**：点击右上角 **「发布 → 发布更新」**（未发布的草稿无法通过 Service API 调用）。
5. **生成 API Key 填入本平台**：
   - 进入该应用左侧 **「访问 API」** → 右上角 **「API 密钥」** → 创建新密钥并复制；
   - 填入本仓库根目录 `.env` 的 `DIFY_BASE_URL`（本地部署通常为 `http://localhost/v1`）与 `DIFY_API_KEY`，重启后端即可打通。

---

## 四、前后端接口契约（供自定义或魔改工作流参考）

如果你希望自建或魔改 Dify 工作流，只要保持以下输入/输出变量名与规范不变，本平台的 FastAPI 后端与 React 前端即可零改动直接兼容：

### 1. Start 节点输入变量（`inputs`）
| 变量名 | 类型 | 必填 | 默认值 | 说明 |
| :--- | :--- | :---: | :---: | :--- |
| `topic` | `text-input` | 是 | `""` | 研究主题或核心问题（少于 2 字符将被 0 Token 拦截） |
| `mode` | `select` | 是 | `fast` | `fast`（单轮并行）或 `deep`（含缺口评估与第二轮补查） |
| `include_arxiv` | `select` | 是 | `false` | `"true"` / `"false"`，是否同步检索 ArXiv 学术论文 |
| `extra_requirements` | `paragraph` | 否 | `""` | 用户补充关注维度或输出要求 |
| `wiki_context` | `paragraph` | 否 | `""` | 后端自动拼装的本地 Wiki 召回片段与用户导入文件摘录（上限 6000 字） |

### 2. End 节点输出变量（`outputs`）
| 变量名 | 类型 | 说明 |
| :--- | :--- | :--- |
| `report` | `string` | 完整简体中文 Markdown 研报（文末附带「引用可信度审计」区块） |
| `audit_summary` | `string` | 审计摘要，推荐保持格式：`信源池 N 条 \| 正文引用 M 条 \| 核验通过 K 条 \| 核验率 R% \| 未证实 U 条`（供后端正则解析入 MySQL 数值列） |
| `research_plan` | `string` | 本次生成的专家角色、中英文检索子问题与研究大纲 |

### 3. 后端调用的 Dify Service API 端点
- 流式执行：`POST {DIFY_BASE_URL}/workflows/run`（`response_mode: "streaming"`），后端实时消费 `workflow_started`、`node_started`、`node_finished`、`iteration_started`、`iteration_completed`、`workflow_finished`、`error` 事件；
- 真实中止：`POST {DIFY_BASE_URL}/workflows/tasks/{task_id}/stop`（用户点击前端「中止研究」或断开连接时触发，防止后台继续消耗 Token）。
