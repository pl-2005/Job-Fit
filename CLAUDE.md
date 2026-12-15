# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 项目概览

Job-Fit 是面向个人的本机求职工作台，已覆盖完整求职链路：

- 「我的资料」：个人信息与资料板块、文件/粘贴文字导入、候选核对、个人照片。
- 「公司与职位」：公司/职位管理、JD 修订。
- 「简历工作台」：语言分支与展示配置、JD 分析、证据匹配与补查、中英文初稿、手工编辑、多会话改稿对话（含压缩与修改建议采纳）、Word 定稿、PDF 排版与导出。
- 「投递与复盘」：投递文件独立归档、面试轮次、原始音视频/文本整理、题卡与问题汇总。
- 「模型服务」：供应商/模型配置、能力验证、任务绑定与加密存储。
- 「全局对话」：任意页面打开的小猫浮层，按需只读查询工作台数据。

README.md 是运行与环境的权威说明，`docs/3-技术抽象/` 保存架构、领域模型、数据库与接口设计，`web/AGENTS.md` 是前端交互约定。

技术栈：

- `web/`：React 19、TypeScript strict、Vite 8（rolldown）、Ant Design 6、TanStack Query 5、hash 路由。
- `backend/`：Spring Boot 4.1.1、Java 21、Spring Security（会话 + CSRF）、Spring Data JPA（`ddl-auto=validate`）、Flyway、PostgreSQL、MinIO、Apache POI/PDFBox、Playwright（PDF 渲染）。
- `agent/`：Python 3.13、FastAPI、psycopg、httpx、LangGraph/LangChain、cryptography、LangSmith，按固定工作流调用在线模型。
- `contracts/`：对外 REST、Java↔Agent RPC、Agent 工具契约三份 JSON。
- `scripts/`：PowerShell 7.2+ 本机开发入口；`db/`：建库脚本与密码处理。

## 常用命令

在仓库根目录执行（Windows / PowerShell）：

```powershell
# 首次环境
./scripts/setup.ps1            # 创建 Agent 虚拟环境、依赖与 .env
./scripts/db.ps1               # 仅首次建库：创建 jobfit_business / jobfit_agent 及同名角色
./scripts/reconfigure.ps1      # 已有库改密（验证旧口令→改密→更新 .env）

# 日常启动（每个服务独立窗口，重跑会复用窗口）
./scripts/start-backend.ps1    # http://127.0.0.1:8080/actuator/health
./scripts/start-agent.ps1      # http://127.0.0.1:8000/health
./scripts/start-web.ps1        # http://127.0.0.1:5173
./scripts/start-all.ps1        # 一次启动三项服务
./scripts/restart-backend.ps1  # 另有 restart-agent / restart-web
./scripts/stop-all.ps1
./scripts/check.ps1            # 数据库账号、Web 代理、Agent 健康

# LangSmith 追踪/回放（前两项本地，后两项需启用并授权）
./scripts/langsmith.ps1 sample > sample.json
./scripts/langsmith.ps1 replay -Responses sample.json
./scripts/langsmith.ps1 check
./scripts/langsmith.ps1 publish
```

验证：

```powershell
./backend/mvnw.cmd -f backend/pom.xml package   # Java 编译并产出 backend/target/jobfit.jar
node --test backend/src/test/profile.test.mjs   # 单个测试文件
node --test backend/src/test/*.test.mjs         # 接口测试（先 package）
npm --prefix web run build                      # tsc --noEmit + 生产构建
```

```powershell
# Agent 离线测试（在 agent/ 下运行，覆盖回放、隐私、流式、模型连接与改稿引用）
Push-Location agent
uv run --locked python -m unittest discover -s tests -v
Pop-Location

# 密码脚本单元测试（仓库根目录）
uv run --project ./agent --no-sync python -m unittest discover -s db
```

测试注意事项：

- Node 接口测试会启动 `backend/target/jobfit.jar`，所以必须先执行 Maven package；测试文件包括 `profile`、`imports`、`resumes`、`resume-agent`、`applications`，共用 `server.mjs`/`agent.mjs`/`provider.mjs`/`documents.mjs`/`settings.mjs`/`storage.mjs` 辅助模块。
- 测试需要已配置的 `.env`、本机 PostgreSQL 18、`psql` 在 PATH；每次在业务库创建随机 `jobfit_test_*` schema，结束时删除；联调用例使用回环模拟供应商。
- `imports.test.mjs` 的扩展部分按环境开关启用：`JOBFIT_TEST_MINIO=1`、`JOBFIT_TEST_OFFICE=1`、`JOBFIT_TEST_AGENT=1`；Office/PDF fixture 先用 `src/test/ImportFixtures.java` 生成（完整命令见 README「代码与验证」）。
- 无独立 Java 单元测试或前端 lint 脚本；后端行为由 Node 接口测试覆盖，前端由 `tsc --noEmit` 检查。
- `backend/src/test/` 与 `db/test_passwords.py` 被 `.gitignore` 排除，只保留在本机，不要提交到远程仓库。

## 架构

### 运行边界与数据

三个进程 + 两个数据库：

```text
浏览器 -> Java 业务服务（唯一入口，同源 /api/v1 + SSE）
Java -> Python Agent（内部 HTTP /internal/v1/agent）
Agent -> Java（/internal/v1/business，按任务授权读取材料并复验发送范围）
Java -> PostgreSQL jobfit_business（Flyway） -> MinIO
Agent -> PostgreSQL jobfit_agent（自建 import_execution） -> 在线模型供应商 / LangSmith
```

- 浏览器只通过 Java 访问业务；文件内容也只经 Java 的 `/api/v1/files/{id}/content` 提供。
- 两个库由 `db/init.sql` 创建，角色独立、撤销公共连接权限。业务库迁移在 `backend/src/main/resources/db/migration/`（当前 V1–V11），新增表必须写 Flyway 迁移，因为 JPA 只校验不建表。Agent 库的 `import_execution` 表由 Agent 首次提交时惰性创建，承载所有类型的执行尝试（不只导入）。
- Java 与 Python 之间的内部 RPC 无需身份认证，仅在本机回环或受信任的内网使用。浏览器会话、CSRF、用户确认、材料范围校验和供应商认证照常执行。
- 开发时 Vite 代理 `/api/v1` 到 Java 且 `changeOrigin: false`（保留 Host，供 Java 校验同源）；构建使用相对路径 `base: './'`，Docker 中由 Java 托管前端静态资源。

### 配置与启动

- 根目录 `.env` 是唯一配置来源。两个后端都不自己读 `.env`：`scripts/start-*.ps1` 解析并注入进程环境变量，IDE 启动需手动关联；Java 用 `application.properties` 的 `${KEY:默认值}`，Agent 用 `agent/config.py` 的同名默认值。进程环境变量优先于 `.env` 文件。
- `application.properties` 使用 `BUSINESS_PASSWORD`，`SPRING_DATASOURCE_PASSWORD` 优先；`spring.jackson.deserialization.fail-on-unknown-properties=true`，新增请求字段要同步 DTO，否则 400。
- 未绑定业务的上传默认 24 小时过期并由定时任务清理；单文件上限 20 MB，粘贴文本 1–100000 字符；照片单张最多 2400 万像素。
- 模型密钥不入 `.env`：在前端「模型服务」配置，由 Agent 用 AES-256-GCM 加密存入 Agent 库；库外主密钥位于 `agent/.secrets/master-v1.key`（Compose 为 `agent-secrets` 卷），切勿提交。
- 可选追踪环境变量：`LANGSMITH_TRACING`、`LANGSMITH_TRACE_LEVEL`（`metadata`/`sanitized`/`full`）、`LANGSMITH_API_KEY`、`LANGSMITH_ENDPOINT`、`LANGSMITH_PROJECT`、`LANGSMITH_WORKSPACE_ID`。

### 后端分层（`backend/src/main/java/dev/jobfit/`）

- `profile`：`ProfileController` 只做 HTTP 映射；`ProfileService` 管事务、版本、校验、修订与展示默认值；`ProfileRepository` 是 JPA/JDBC 访问；`ProfileImports` 是导入模块写入正式资料的唯一接缝；`ResumeMaterials` 供简历选取资料；`PhotoService`/`PhotoController` 管照片。
- `imports`：`ImportService` 管批次/来源/单元/候选的核对操作；`ImportTasks` 是异步任务状态机与调度器；`Candidates`、`LocalReview` 处理候选生成与应用；`DocumentReader` 解析 DOC/DOCX/PPT/PPTX/XLS/XLSX/PDF/MD/TXT。
- `jobs`：公司与职位（含 JD 修订）的增删查改，删除前校验关联项。
- `resumes`：简历配置与语言分支（`ResumeService`）、JD 分析与证据匹配（`AnalysisService`、`EvidenceTools`、`EvidenceContinuation`）、初稿生成（`GenerationService`）、草稿修订（`RevisionService`）、改稿/全局/PDF 对话（`TurnService`、`Chat`、`ChatContext`、`ChatTools`）、异步任务（`ResumeTasks`、`ResumeTaskStore`、`ResumeDispatcher`、`ResumeScope`）、定稿与 PDF 版本（`DocumentService`、`DocumentRenders`、`Documents`、`PdfRevisions`）。
- `documents`：Word/PDF 渲染（`DocumentRenderer`、`WordRenderer`、`PdfRenderer`），只读取冻结的修订与个人信息快照。模板在 `resources/templates/` 下，新增或变更模板需使用新资源路径和版本，并通过新 Flyway 迁移登记 SHA-256。
- `applications`：投递归档（复制到 MinIO 并校验长度/SHA-256，失败可重试/放弃）、面试轮次、题卡与问题汇总（`ApplicationService`、`InterviewService`、`QuestionService`、`Records`）以及面试素材整理任务（`ReviewTasks`、`ApplicationDispatcher`、`ApplicationTask`）。
- `files`：`FileService` + `ObjectStore` 统一上传、用途绑定（含 `application_external`、`interview`）、MinIO 读写与过期清理；`UploadPolicy`/`AttachmentPolicy`/`ArchiveCopies` 做类型/内容检查与归档复制；`StartupProbe` 做 MinIO 启动探测退避重试。
- `settings`：`SettingsController` + `SettingsGateway` 转发到 Agent 模型设置端点。
- `tasks`：`TaskController` 统一承接 `/api/v1/tasks`、`/api/v1/confirmations` 与 `/internal/v1/business/*`，按 `purpose` 分发到 `ImportTasks` / `ResumeTasks` / `ReviewTasks`；`TaskEvents` 提供任务 SSE。
- `session`：`SessionController` 同时定义 SecurityFilterChain。
- `shared`：`api`（`ApiError` 统一错误响应）、`command`（`CommandLog` 事务内幂等）、`agent`（`AgentGateway` 封装 Java→Agent 调用）。

关键约定：

- **本机会话**：只允许 `Host` 为 localhost/127.0.0.1、`Origin` 同源、非 `Sec-Fetch-Site: cross-site` 且会话有效的请求；`/api/v1/session` 返回 CSRF token。
- **写请求必须带 `Idempotency-Key`**（`CommandLog` 以 `(operation, key)` 唯一插入；同 key 同入参返回已存结果，同 key 不同入参返回 409 `IDEMPOTENCY_CONFLICT`）。新增写操作应走 `CommandLog.execute`，不要直接写库。
- **乐观并发**：资料整体用 `profile.version`；资料条目用 `expectedRevisionId`；导入批次/单元/候选、简历/分析/任务等各有 `version`。冲突返回 409 和当前标识，前端保留表单供核对。
- **修订只追加**：编辑生成新 revision，移除是归档（`archived_at`），不物理删除。`identity`、`summary` 是单例板块，由数据库部分唯一索引保证；手动改写正文会移除原段落的事实引用。
- `identity` 的编辑会影响 `displayDefaults` 的 contact/link 选择；被移除的引用不得自动替换成其他值。
- 定稿按语言与格式分别编号；PDF 正文有独立修订链并复用段落/引用模型；重复确认不产生重复版本，预览过期或存在阻断问题时不能确认。

### 导入与在线任务

数据链：`import_batch` → `import_source`（文件资产或粘贴文本）→ `import_unit`（原文定位 + 文本修订）→ `import_candidate`（提取/本地规则结果）。修改或移除来源会使相关单元与候选失效；应用候选是原子的，`add/supplement/replace/skip` 任一冲突则整批回滚。

在线流程分两阶段确认：

```text
createTask -> awaiting_confirmation -> （用户 confirm） -> queued -> running -> completed / failed / unknown / skipped
```

- 各类任务由各自的 `@Scheduled` 调度器在短事务内领取单元、网络调用不持锁：`ImportTasks`（fixedDelay 1200ms）、`ResumeDispatcher`（fixedDelay 1000ms）等。任务 ID 同时作为 Agent 的 attempt ID；领取后设为 `running`，结果校验通过才落库。
- Agent 发送前通过 Java 的内部端点复核 `confirmationId`、`inputHash`、材料 SHA-256 和路由；任何变化都按冲突处理。结果不明（`unknown`）时不自动重发，由用户决定。证据匹配每轮最多查询 3 次；全局/改稿/PDF 对话每轮最多 8 次查询、每页 10 条。
- 生成中的实时预览暂存在单个 Agent 进程（`live.py`），页面通过任务 SSE 读取，刷新可重取；完整结果校验后才保存。兼容服务返回普通 JSON 时在结束后展示。
- 模型服务在前端设置。Java 转发，Python 的 `model_settings` 包管理供应商、能力验证（文本/图像/工具/音频/视频）、加密存储（`vault.py`）和任务绑定。两类模型均支持 OpenAI Responses、OpenAI Chat Completions、Anthropic Messages。任务绑定（`purpose`）有：`ocr`、`import_extract`、`job_analyze`、`evidence_lookup`、`resume_generate`、`resume_revise`、`global_chat`、`pdf_adjust`、`chat_compress`、`interview_text`、`interview_media`；未单独绑定时使用默认文本/视觉模型。密钥只在设置请求中提交，不得出现在响应、日志或浏览器持久化存储中。

### Agent 模块（`agent/`）

- `main.py`：FastAPI 内部服务，挂载 `/internal/v1/agent` 与模型设置路由，以及 `/health`。
- `executions.py`：统一执行传输与 `import_execution` 表惰性初始化；`Purpose` 联合类型对应上述任务绑定；`Submit`/`get`/`poll`/`cleanup` 等端点。
- `import_tasks.py`：导入提取与 OCR；`interview.py`：面试文本/音视频整理（音视频原样发送，不转码）；`live.py`：实时预览缓存；`resume_agent/`：LangGraph 编排 JD 分析、证据匹配、初稿与改稿/压缩（`revision.py`、`chat_tools.py`）。
- `model_settings/`：`protocols.py`（三种协议适配）、`registry.py`（路由解析）、`catalog.py`（供应商模型列表）、`streaming.py`、`vault.py`、`schema.sql`。
- `observability/`：LangSmith 追踪（级别策略、隐私过滤、导出与用量）；`evaluate.py`：合成案例评测与发布。

### 全局对话

- 后端迁移 V11 建 `global_chat` 绑定；`ChatTools` 与 Agent 的 `chat_tools.py` 以结构化 JSON 选择只读工具：`search_history`、`read_draft`、`selected_facts`、`search_workspace`，按对话类型注册可用工具；全局对话的 `read_draft` 需传 `revisionId`。`search_workspace` 来源覆盖概览、导入进度、资料、公司职位、JD/分析、简历/选用资料/版本正文、投递、面试与题卡；结果统一遮盖身份、联系方式、链接与常见敏感文本。
- 查询结果随后续请求发给绑定模型；工具排除身份字段、推荐人、照片、文件原件、密钥及未核对导入原文，并对常见邮箱/手机号/链接做文本遮盖。仅开放本会话历史与其他模块业务记录。
- 三种对话（改稿、PDF 调整、全局）均可引用消息、切换会话、压缩历史、查看查询记录；压缩、初稿与证据匹配不开放这些工具。改稿/PDF 修改以建议形式呈现，采纳后才更新正文。

### 前端（`web/src/`）

- `app/routes.tsx` 基于 `location.hash` 手工路由：`#/`、`#/imports`、`#/imports/{id}`、`#/imports/{id}/review`、`#/photos`、`#/settings/models`、`#/resumes`、`#/resumes/jobs`、`#/resumes/new`、`#/resumes/{id}`、`#/resumes/{id}/work`、`#/resumes/{id}/finals`、`#/resumes/{id}/finals/{pdfId}`、`#/applications`、`#/applications/{jobId}`、`#/applications/{jobId}/rounds/{roundId}`；页面按路由懒加载。
- `app/Workspace.tsx` 管布局、Ant Design 主题、侧栏/主题偏好与任务通知；`app/GlobalChat.tsx` 是全局小猫浮层（仿 ALGORITHM 方形悬浮卡片：悬停展开文案、拖动保存位置、点击或键盘打开）。
- `shared/api.ts` 是所有请求的入口：自动获取/刷新 CSRF、`writer()` 为每个打开的表单生成并复用 `Idempotency-Key`（响应丢失重试仍幂等）、`readPages()` 处理游标分页、`upload()` 处理 multipart 上传。新接口应复用它，而不是直接 `fetch`。
- 资料查询/变更主缓存在 `profile/queries.ts`（`['profile']`）；导入、照片、设置各自有 queries；`shared/useTask.ts` 在 queued/running 时每 4 秒轮询，并用 SSE 只触发缓存失效、`shared/LivePreview.tsx` 展示运行中预览。
- 业务模块：`resumes/agent/`（分析/证据/初稿/任务状态）、`resumes/chat/`（草稿编辑、会话栏、修改建议弹窗）、`resumes/documents/`（定稿历史、PDF 编辑与预览）、`applications/`（投递与面试）、`jobs/`（公司与职位）。
- 交互约定见 `web/AGENTS.md`：可见交互优先 Ant Design 组件，表单布局用 `Flex`/`Row`/`Col`；路由级懒加载为主，普通业务组件静态导入。

### 契约

`contracts/7.1-openapi.json`（浏览器/对外 REST）、`7.2-agent-rpc.openapi.json`（Java↔Agent）、`7.3-tool-contracts.json`（Agent 工具）。当前实现覆盖 profile/imports/files/photos/settings/jobs/resumes/documents/applications/tasks/confirmations/global chat；改动这些接口时同步更新契约。

## Windows 本机注意事项

- 依赖：PowerShell 7.2+、Java 21、Node.js 24、uv（Agent 固定 Python 3.13）、PostgreSQL 18（`psql` 在 PATH）、FFmpeg 的 `ffprobe`（面试音视频检查）、Chromium/Chrome（PDF 渲染，可用 `JOBFIT_CHROMIUM` 指定；Windows 默认尝试系统 Chrome）。Maven Wrapper 固定 Maven 3.9.9。
- 仓库路径含中文时，Node.js 24.9 清理旧 `dist` 可能异常；需要干净产物时用 `npm --prefix web run build -- --outDir dist/release-1`（目录需尚不存在）。
- Docker 仅是可选项：`docker compose up --build`，宿主机只有 `127.0.0.1:${BACKEND_PORT}` 入口，Agent/PostgreSQL 留在容器网络；容器使用独立数据卷，不碰本机 5432 数据。升级后运行 `uv sync --locked --project agent` 安装加密依赖并重启 Agent 与 Java。
- 不要提交 `.env`、个人简历/媒体、凭据、`agent/.secrets/` 或本地数据库文件。
