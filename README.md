# Job-Fit

面向个人的本机求职工作台，规划支持资料整理、按职位撰写简历、投递记录和面试复盘。当前提供开发工作空间、服务健康检查与[接口契约](contracts/)。业务页面、模型调用和文件读写尚未实现。

## Windows 本机开发

项目文件以仓库根目录为基准。开发脚本自动定位自身目录，可从父目录运行 `./Job-Fit/scripts/check.ps1`。前端构建产物使用相对资源路径，API 使用同源地址。新建的 Agent 虚拟环境支持在同一台机器上随目录移动。换机器后请重新运行 `./scripts/setup.ps1` 安装依赖。

使用 PowerShell 7.2+，将 Git、Node.js 24（含 npm）、JDK 21、uv 和 PostgreSQL 18 的 `bin` 目录加入 PATH。准备好监听 `127.0.0.1:5432` 的 PostgreSQL 18 服务。Maven Wrapper 固定 Maven 3.9.9，uv 为 Agent 选择 Python 3.13。

在仓库根目录执行以下命令。首次运行 `setup` 且没有 `.env` 时，脚本先询问密码方式。输入 `1` 依次为 Docker 管理员、业务账号和 Agent 账号设置密码，输入 `2` 为每个账号独立生成随机密码，输入 `Q` 取消。自定义密码隐藏输入并要求再次确认。再次运行 `setup` 会保留已有的 `.env`。

```powershell
./scripts/setup.ps1
./scripts/db.ps1
```

`db` 仅在首次建库时执行。按提示输入管理员名（回车使用 `postgres`），随后按 psql 提示输入本机管理员密码。脚本也支持 libpq 的密码文件或被 Git 忽略的 `.local/pgpass.conf`。管理员密码无需写入项目的 `.env`，其中的 POSTGRES_PASSWORD 仅用于可选的容器数据库。

[初始化 SQL](db/init.sql) 创建 jobfit_business 和 jobfit_agent 两个库及各自的同名角色，撤销这两个库的公共连接权限。若发现同名库或角色，初始化会退出。已有工作空间请沿用对应的应用口令，跳过建库。脚本不会启停系统数据库服务。

### 环境变量

根目录的 [`.env.example`](.env.example) 列出本机开发默认值。修改本机 `.env` 后重启相应服务。已有的三密码配置仍可使用，不需要重新建库。

| 设置 | 本机环境变量 |
| --- | --- |
| Java 监听地址和端口、Vite 代理目标 | `BACKEND_HOST`、`BACKEND_PORT` |
| 前端和 Agent 的本机端口 | `WEB_PORT`、`AGENT_PORT` |
| PostgreSQL 地址和端口 | `DB_HOST`、`DB_PORT` |
| Java 业务库 | `BUSINESS_DB`、`BUSINESS_USER`、`BUSINESS_PASSWORD` |
| Python Agent 库 | `AGENT_DB`、`AGENT_USER`、`AGENT_PASSWORD` |
| 容器数据库管理员 | `POSTGRES_PASSWORD`（仅 Compose 使用） |

Java 的映射见 [application.properties](backend/src/main/resources/application.properties)。直接运行 `agent/main.py` 也会读取根目录 `.env`。进程环境变量优先于文件。前端代理只使用地址和端口，不要把密码放进 `VITE_*` 变量。

更改数据库名或用户名只影响连接目标。建库和改密脚本仅管理本机两个标准库及同名角色。Compose 使用独立的容器网络和标准库名，宿主机入口端口由 `BACKEND_PORT` 指定。

### 已有数据库改密

保留当前 `.env`，在项目根目录运行 `./scripts/reconfigure.ps1`，按提示选择自定义或随机密码。脚本用已有口令验证两个应用账号，分别修改并验证新密码，再替换 `.env`。失败时会尝试恢复旧密码。若提示恢复失败，请保留 `.env` 和 `.env.pending` 供本机排查，不要上传。

此操作保留所有业务数据，不更改本机或 Docker 的管理员密码。只更新本机 `DB_PORT` 对应实例上的应用账号，已有容器数据卷中的角色密码不会随之更新。完成后分别运行 `./scripts/restart-backend.ps1` 和 `./scripts/restart-agent.ps1`，再运行 `./scripts/check.ps1`。无需再次执行建库命令。

### 启动、重启和停止

在 IntelliJ IDEA 中可直接运行 `dev.jobfit.JobFitApplication`，工作目录选仓库根目录或 `backend/`。后端 `application.properties` 使用 `BUSINESS_PASSWORD` 配置数据源密码，默认从仓库根目录的 `.env` 读取。环境变量 `SPRING_DATASOURCE_PASSWORD` 优先。无需把密码复制到 IDEA 配置中。IDEA 和脚本启动的后端使用相同端口，同时只运行一个实例。

[`scripts/`](scripts/) 下有 11 个独立入口。各服务的启动命令都在对应的 `start-*.ps1` 中，重启时复用同一个启动入口。`lib/JobFit.psm1` 仅提供公共函数和配置，无需单独执行。

使用 PowerShell 7.2+。以下脚本无需命令行参数，可在项目根目录运行，也可进入 `scripts/` 后直接运行对应的 `.ps1` 文件。每个服务在独立的 PowerShell 窗口运行，启动和运行日志实时显示在对应窗口。启动脚本等待本机 HTTP 检查通过后返回。

| 服务 | 启动 | 重启 | 本机地址 |
| --- | --- | --- | --- |
| Java 业务后端 | `./scripts/start-backend.ps1` | `./scripts/restart-backend.ps1` | http://127.0.0.1:8080/actuator/health |
| Python Agent | `./scripts/start-agent.ps1` | `./scripts/restart-agent.ps1` | http://127.0.0.1:8000/health |
| Web 前端 | `./scripts/start-web.ps1` | `./scripts/restart-web.ps1` | http://127.0.0.1:5173 |

重复启动会复用已打开的服务窗口。重启会关闭原窗口，再打开新窗口。可在对应窗口按 `Ctrl+C` 停止服务，或运行 `./scripts/stop-all.ps1` 停止本项目脚本启动的三个服务及其子进程。若端口由 IDE 或其他项目占用，请从对应程序停止。

运行 `./scripts/check.ps1` 检查两组应用账号的连接权限、Web 到 Java 的代理和 Agent 健康状态。运行 `npm --prefix web run build` 进行 TypeScript 检查和生产构建。前端只通过 Java 访问业务，预留的 `/api/v1`、`/internal/v1` 和工具协议分别见 contracts 下的三份 JSON。

在含中文等非 ASCII 字符的 Windows 路径下，Node.js 24.9 在清理已有构建目录时可能异常退出。此时 Vite 会保留旧的哈希资源。需要分发纯净产物时，可用 `npm --prefix web run build -- --outDir dist/release-1` 指定一个尚不存在的输出目录。

## 可选 Docker 配置

日常开发无需启动 Docker。准备好 `.env` 后可执行 `docker compose config --quiet` 校验配置。需要完整容器环境时，先停止占用 8080 的本机 Java 服务，再执行 `docker compose up --build`。Java 同源提供前端，唯一宿主机入口为 http://127.0.0.1:8080 。Agent 与 PostgreSQL 仅在 Compose 网络内访问。容器使用独立数据卷，首次启动时执行相同的建库脚本，不会使用本机 5432 的数据。

独立 MinIO 由用户控制，后续由 Java 经私网 HTTPS 对接。开发检查无需 MinIO 或模型密钥。请勿提交个人简历、媒体、凭据或本地数据库。原始需求、原型和团队资料保留在本地 docs 目录。
