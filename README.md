# Job-Fit

面向个人的本机求职工作台，规划支持资料整理、按职位撰写简历、投递记录和面试复盘。当前提供开发工作空间、服务健康检查与[接口契约](contracts/)。业务页面、模型调用和文件读写尚未实现。

## Windows 本机开发

项目文件以仓库根目录为基准。开发脚本自动定位自身目录，可从父目录运行 `./Job-Fit/dev.ps1 check`。前端构建产物使用相对资源路径，API 使用同源地址。新建的 Agent 虚拟环境支持在同一台机器上随目录移动。换机器后请重新运行 `./dev.ps1 setup` 安装依赖。

使用 PowerShell 7.2+，将 Git、Node.js 24（含 npm）、JDK 21、uv 和 PostgreSQL 18 的 `bin` 目录加入 PATH。准备好监听 `127.0.0.1:5432` 的 PostgreSQL 18 服务。Maven Wrapper 固定 Maven 3.9.9，uv 为 Agent 选择 Python 3.13。

在仓库根目录执行以下命令。首次运行 `setup` 且没有 `.env` 时，脚本先询问密码方式。输入 `1` 依次为 Docker 管理员、业务账号和 Agent 账号设置密码，输入 `2` 为每个账号独立生成随机密码，输入 `Q` 取消。自定义密码隐藏输入并要求再次确认。再次运行 `setup` 会保留已有的 `.env`。

```powershell
./dev.ps1 setup
./dev.ps1 db
```

`db` 仅在首次建库时执行。psql 提示时输入本机管理员密码，管理员名可通过 `./dev.ps1 db -Admin 用户名` 指定。脚本也支持 libpq 的密码文件或被 Git 忽略的 `.local/pgpass.conf`。管理员密码无需写入项目的 `.env`，其中的 POSTGRES_PASSWORD 仅用于可选的容器数据库。

[初始化 SQL](db/init.sql) 创建 jobfit_business 和 jobfit_agent 两个库及各自的同名角色，撤销这两个库的公共连接权限。若发现同名库或角色，初始化会退出。已有工作空间请沿用对应的应用口令，跳过建库。脚本不会启停系统数据库服务。

### 已有数据库改密

保留当前 `.env`，在项目根目录运行 `./dev.ps1 reconfigure`，按提示选择自定义或随机密码。脚本用已有口令验证两个应用账号，分别修改并验证新密码，再替换 `.env`。失败时会尝试恢复旧密码。若提示恢复失败，请保留 `.env` 和 `.env.pending` 供本机排查，不要上传。

此操作保留所有业务数据，不更改本机或 Docker 的管理员密码。只更新本机 5432 上的应用账号，已有容器数据卷中的角色密码不会随之更新。完成后重启 backend 和 agent，再运行 `./dev.ps1 check`。无需再次执行建库命令。

### 启动和检查

在三个终端分别运行以下命令。每个终端可用 Ctrl+C 停止对应服务。

| 命令 | 本机地址 | 作用 |
| --- | --- | --- |
| `./dev.ps1 backend` | http://127.0.0.1:8080/actuator/health | Spring Boot 4.1，连接业务库 |
| `./dev.ps1 agent` | http://127.0.0.1:8000/health | FastAPI 与 psycopg，连接 Agent 库 |
| `./dev.ps1 web` | http://127.0.0.1:5173 | React、Ant Design 和 TanStack Query，Vite 同源代理到 Java |

运行 `./dev.ps1 check` 检查两组应用账号的连接权限、Web 到 Java 的代理和 Agent 健康状态。运行 `npm --prefix web run build` 进行 TypeScript 检查和生产构建。前端只通过 Java 访问业务，预留的 `/api/v1`、`/internal/v1` 和工具协议分别见 contracts 下的三份 JSON。

在含中文等非 ASCII 字符的 Windows 路径下，Node.js 24.9 在清理已有构建目录时可能异常退出。此时 Vite 会保留旧的哈希资源。需要分发纯净产物时，可用 `npm --prefix web run build -- --outDir dist/release-1` 指定一个尚不存在的输出目录。

## 可选 Docker 配置

日常开发无需启动 Docker。准备好 `.env` 后可执行 `docker compose config --quiet` 校验配置。需要完整容器环境时，先停止占用 8080 的本机 Java 服务，再执行 `docker compose up --build`。Java 同源提供前端，唯一宿主机入口为 http://127.0.0.1:8080 。Agent 与 PostgreSQL 仅在 Compose 网络内访问。容器使用独立数据卷，首次启动时执行相同的建库脚本，不会使用本机 5432 的数据。

独立 MinIO 由用户控制，后续由 Java 经私网 HTTPS 对接。开发检查无需 MinIO 或模型密钥。请勿提交个人简历、媒体、凭据或本地数据库。原始需求、原型和团队资料保留在本地 docs 目录。
