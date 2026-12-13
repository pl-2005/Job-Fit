# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 项目概览

Job-Fit 是面向个人的本机求职工作台。当前已实现「我的资料」：个人信息与各资料板块、文件/粘贴文字导入、候选核对、个人照片；简历生成导出、投递与面试复盘尚未接入。README.md 是运行与环境的权威说明，`docs/3-技术抽象/` 保存架构、领域模型、数据库与接口设计，`web/AGENTS.md` 是前端交互约定。

技术栈：

- `web/`：React 19、TypeScript strict、Vite 8（rolldown）、Ant Design 6、TanStack Query 5、hash 路由。
- `backend/`：Spring Boot 4.1.1、Java 21、Spring Security（会话 + CSRF）、Spring Data JPA（`ddl-auto=validate`）、Flyway、PostgreSQL、MinIO、Apache POI/PDFBox。
- `agent/`：Python 3.13、FastAPI、psycopg、httpx，按固定工作流调用在线模型。
- `contracts/`：对外 REST、Java↔Agent RPC、Agent 工具契约三份 JSON。
- `scripts/`：PowerShell 7.2+ 本机开发入口；`db/`：建库脚本与密码处理。

## 常用命令

在仓库根目录执行（Windows / PowerShell）：

```powershell
# 首次环境
./scripts/setup.ps1            # 创建 Agent 虚拟环境、依赖与 .env
./scripts/db.ps1               # 仅首次建库：创建 jobfit_business / jobfit_agent 及同名角色

# 日常启动（每个服务独立窗口，重跑会复用窗口）
./scripts/start-backend.ps1    # http://127.0.0.1:8080/actuator/health
./scripts/start-agent.ps1      # http://127.0.0.1:8000/health
./scripts/start-web.ps1        # http://127.0.0.1:5173
./scripts/restart-backend.ps1  # 另有 restart-agent / restart-web
./scripts/stop-all.ps1
./scripts/check.ps1            # 数据库账号、Web 代理、Agent 健康
```

验证：

```powershell
./backend/mvnw.cmd -f backend/pom.xml package   # Java 编译并产出 backend/target/jobfit.jar
node --test backend/src/test/profile.test.mjs   # 单个测试文件
node --test backend/src/test/*.test.mjs         # 接口测试（先 package）
npm --prefix web run build                      # tsc --noEmit + 生产构建
```

测试注意事项：

- Node 接口测试会启动 `backend/target/jobfit.jar`，所以必须先执行 Maven package。
- 测试需要已配置的 `.env`、本机 PostgreSQL 18、`psql` 在 PATH；每次在业务库创建随机 `jobfit_test_*` schema，结束时删除。
- `imports.test.mjs` 的扩展部分按环境开关启用：`JOBFIT_TEST_MINIO=1`、`JOBFIT_TEST_OFFICE=1`、`JOBFIT_TEST_AGENT=1`；Office/PDF fixture 先用 `src/test/ImportFixtures.java` 生成（完整命令见 README「代码与验证」）。
- 密码脚本单元测试：在根目录执行 `uv run --project ./agent --no-sync python -m unittest discover -s db`。
- 无独立 Java 单元测试或前端 lint 脚本；后端行为由 Node 接口测试覆盖，前端由 `tsc --noEmit` 检查。

## 架构

### 运行边界与数据

三个进程 + 两个数据库：

```text
浏览器 -> Java 业务服务（唯一入口，同源 /api/v1 + SSE）
Java -> Python Agent（内部 HTTP /internal/v1/agent）
Agent -> Java（/internal/v1/business，按任务授权读取材料并复验发送范围）
Java -> PostgreSQL jobfit_business（Flyway） -> MinIO
Agent -> PostgreSQL jobfit_agent（自建 import_execution） -> 在线模型供应商
```

- 浏览器只通过 Java 访问业务；文件内容也只经 Java 的 `/api/v1/files/{id}/content` 提供。
- 两个库由 `db/init.sql` 创建，角色独立、撤销公共连接权限。业务库迁移在 `backend/src/main/resources/db/migration/`，新增表必须写 Flyway 迁移，因为 JPA 只校验不建表。Agent 库的 `import_execution` 表由 Agent 首次提交时惰性创建。
- Java 与 Python 之间的内部 RPC 无需身份认证，仅在本机回环或受信任的内网使用。浏览器会话、CSRF、用户确认、材料范围校验和供应商认证照常执行。
- 开发时 Vite 代理 `/api/v1` 到 Java 且 `changeOrigin: false`（保留 Host，供 Java 校验同源）；构建使用相对路径 `base: './'`，Docker 中由 Java 托管前端静态资源。

### 配置与启动

- 根目录 `.env` 是唯一配置来源。两个后端都不自己读 `.env`：`scripts/start-*.ps1` 解析并注入进程环境变量，IDE 启动需手动关联；Java 用 `application.properties` 的 `${KEY:默认值}`，Agent 用 `agent/config.py` 的同名默认值。进程环境变量优先于 `.env` 文件。
- `application.properties` 使用 `BUSINESS_PASSWORD`，`SPRING_DATASOURCE_PASSWORD` 优先；`spring.jackson.deserialization.fail-on-unknown-properties=true`，新增请求字段要同步 DTO，否则 400。
- 未绑定业务的上传默认 24 小时过期并由定时任务清理；单文件上限 20 MB，粘贴文本 1–100000 字符。

### 后端分层（`backend/src/main/java/dev/jobfit/`）

- `profile`：`ProfileController` 只做 HTTP 映射；`ProfileService` 管事务、版本、校验、修订与展示默认值；`ProfileRepository` 是 JPA/JDBC 访问；`ProfileImports` 是导入模块写入正式资料的唯一接缝。
- `imports`：`ImportService` 管批次/来源/单元/候选的核对操作；`ImportTasks` 是异步任务状态机与调度器；`AgentGateway` 封装 Java→Agent 调用；`Candidates`、`LocalReview` 处理候选生成与应用；`DocumentReader` 解析 DOC/DOCX/PPT/PPTX/XLS/XLSX/PDF/MD/TXT。
- `files`：`FileService` + `ObjectStore` 统一上传、用途绑定、MinIO 读写与过期清理；`UploadPolicy` 做类型/内容检查。
- `session`：`SessionController` 同时定义 SecurityFilterChain。
- `shared`：`ApiError` 统一错误响应；`CommandLog` 提供事务内幂等。

关键约定：

- **本机会话**：只允许 `Host` 为 localhost/127.0.0.1、`Origin` 同源、非 `Sec-Fetch-Site: cross-site` 且会话有效的请求；`/api/v1/session` 返回 CSRF token。
- **写请求必须带 `Idempotency-Key`**（`CommandLog` 以 `(operation, key)` 唯一插入；同 key 同入参返回已存结果，同 key 不同入参返回 409 `IDEMPOTENCY_CONFLICT`）。新增写操作应走 `CommandLog.execute`，不要直接写库。
- **乐观并发**：资料整体用 `profile.version`；资料条目用 `expectedRevisionId`；导入批次/单元/候选各有 `version`。冲突返回 409 和当前标识，前端保留表单供核对。
- **修订只追加**：编辑生成新 revision，移除是归档（`archived_at`），不物理删除。`identity`、`summary` 是单例板块，由数据库部分唯一索引保证。
- `identity` 的编辑会影响 `displayDefaults` 的 contact/link 选择；被移除的引用不得自动替换成其他值。

### 导入与在线任务

数据链：`import_batch` → `import_source`（文件资产或粘贴文本）→ `import_unit`（原文定位 + 文本修订）→ `import_candidate`（提取/本地规则结果）。修改或移除来源会使相关单元与候选失效；应用候选是原子的，`add/supplement/replace/skip` 任一冲突则整批回滚。

在线流程分两阶段确认：

```text
createTask -> awaiting_confirmation -> （用户 confirm） -> queued -> running -> completed / failed / unknown / skipped
```

- `ImportTasks` 用 `@Scheduled(fixedDelay=1200)` 派发任务：提交给 Agent、轮询 `phase`、接纳结果、清理载荷；任务 ID 同时作为 Agent 的 attempt ID。
- Agent 发送前通过 Java 的内部端点复核 `confirmationId`、`inputHash`、材料 SHA-256 和路由；任何变化都按冲突处理。结果不明（`unknown`）时不自动重发，由用户决定。
- 模型服务在前端设置。Java 转发，Python 的 model_settings 包管理供应商、能力验证、加密存储和任务绑定。两类模型均支持 OpenAI Responses、OpenAI Chat Completions、Anthropic Messages。密钥只在设置请求中提交，不得出现在响应、日志或浏览器持久化存储中。

### 前端（`web/src/`）

- `app/routes.tsx` 基于 `location.hash` 手工路由：`#/`、`#/imports`、`#/imports/{id}`、`#/imports/{id}/review`、`#/photos`；页面按路由懒加载。`app/Workspace.tsx` 管布局、Ant Design 主题、侧栏/主题偏好（localStorage `jobfit.*`）。
- `shared/api.ts` 是所有请求的入口：自动获取/刷新 CSRF、`writer()` 为每个打开的表单生成并复用 `Idempotency-Key`（响应丢失重试仍幂等）、`readPages()` 处理游标分页。新接口应复用它，而不是直接 `fetch`。
- `profile/queries.ts` 是资料查询/变更的主缓存（`['profile']`）；导入和照片各有独立 queries。`shared/useTask.ts` 在 queued/running 时每 4 秒轮询，并用 SSE 仅触发缓存失效（兼容会缓冲 SSE 的代理）。
- 交互约定见 `web/AGENTS.md`：可见交互优先 Ant Design 组件，表单布局用 `Flex`/`Row`/`Col`；路由级懒加载为主，普通业务组件静态导入。

### 契约

`contracts/7.1-openapi.json`（浏览器/对外 REST）、`7.2-agent-rpc.openapi.json`（Java↔Agent）、`7.3-tool-contracts.json`（Agent 工具）。契约包含未来功能（简历、投递、面试等），当前实现范围仅 profile/imports/files/photos/settings 与相关任务、确认端点；改动这些接口时同步更新契约。

## Windows 本机注意事项

- 依赖：PowerShell 7.2+、Java 21、Node.js 24、uv（Agent 固定 Python 3.13）、PostgreSQL 18（`psql` 在 PATH）。Maven Wrapper 固定 Maven 3.9.9。
- 仓库路径含中文时，Node.js 24.9 清理旧 `dist` 可能异常；需要干净产物时用 `npm --prefix web run build -- --outDir dist/release-1`（目录需尚不存在）。
- Docker 仅是可选项：`docker compose up --build`，宿主机只有 `BACKEND_PORT`（默认 8080）入口，Agent/PostgreSQL 留在容器网络；容器使用独立数据卷，不碰本机 5432 数据。
- 不要提交 `.env`、个人简历/媒体、凭据或本地数据库文件。
