# Job-Fit

面向个人的本机求职工作台，覆盖从整理资料到投递复盘的全链路：

- **我的资料**：个人信息与资料板块、文件/粘贴文字导入、候选核对、个人照片。
- **公司职位与简历工作台**：公司与职位管理、JD 历史、语言分支与展示配置、JD 分析、证据匹配与补查、中英文初稿、手工编辑、多会话改稿对话、Word 定稿、PDF 排版与视觉检查。
- **投递与复盘**：投递文件独立归档、面试轮次、原始音视频/文本整理、题卡与问题汇总。
- **模型服务**：供应商与模型配置、能力验证、按任务绑定、加密存储。
- **全局对话**：任意页面打开的小猫浮层，按需只读查询工作台数据。

## 目录

- [快速开始](#快速开始)
  - [环境要求](#环境要求)
  - [首次初始化](#首次初始化)
  - [启动与访问](#启动与访问)
  - [停止与重启](#停止与重启)
  - [运行检查](#运行检查)
- [功能指南](#功能指南)
  - [我的资料](#我的资料)
  - [导入、核对与照片](#导入核对与照片)
  - [简历工作台](#简历工作台)
  - [草稿编辑与改稿对话](#草稿编辑与改稿对话)
  - [生成中的实时预览](#生成中的实时预览)
  - [定稿与导出](#定稿与导出)
  - [PDF 视觉检查](#pdf-视觉检查)
  - [投递与复盘](#投递与复盘)
  - [全局对话和按需查询](#全局对话和按需查询)
  - [模型服务](#模型服务)
- [配置说明](#配置说明)
  - [环境变量](#环境变量)
  - [可选服务配置](#可选服务配置)
  - [已有数据库改密](#已有数据库改密)
  - [LangSmith 追踪与回放](#langsmith-追踪与回放)
- [开发与验证](#开发与验证)
  - [架构与代码地图](#架构与代码地图)
  - [接口契约](#接口契约)
  - [验证与测试](#验证与测试)
  - [Windows 本机开发注意](#windows-本机开发注意)
  - [可选 Docker 配置](#可选-docker-配置)

---

## 快速开始

### 环境要求

使用 PowerShell 7.2+，将 Git、Node.js 24（含 npm）、JDK 21、uv 和 PostgreSQL 18 的 `bin` 目录加入 PATH。准备好监听 `127.0.0.1:5432` 的 PostgreSQL 18 服务。Maven Wrapper 固定 Maven 3.9.9，uv 为 Agent 选择 Python 3.13。

PDF 渲染还需要 Chromium/Chrome 和中英文字体，可用环境变量 `JOBFIT_CHROMIUM` 指定可执行文件；面试音视频检查需要 FFmpeg 的 `ffprobe`。

项目文件以仓库根目录为基准。开发脚本自动定位自身目录，可从父目录运行 `./Job-Fit/scripts/check.ps1`。前端构建产物使用相对资源路径，API 使用同源地址。新建的 Agent 虚拟环境支持在同一台机器上随目录移动；换机器后请重新运行 `./scripts/setup.ps1` 安装依赖。

### 首次初始化

在仓库根目录执行以下命令。首次运行 `setup` 且没有 `.env` 时，脚本先询问密码方式：输入 `1` 依次为 Docker 管理员、业务账号和 Agent 账号设置密码，输入 `2` 为每个账号独立生成随机密码，输入 `Q` 取消。自定义密码隐藏输入并要求再次确认。再次运行 `setup` 会保留已有的 `.env`。

```powershell
./scripts/setup.ps1
./scripts/db.ps1
```

`db` 仅在首次建库时执行。按提示输入管理员名（回车使用 `postgres`），随后按 psql 提示输入本机管理员密码。脚本也支持 libpq 的密码文件或被 Git 忽略的 `.local/pgpass.conf`。管理员密码无需写入项目的 `.env`，其中的 `POSTGRES_PASSWORD` 仅用于可选的容器数据库。

[初始化 SQL](db/init.sql) 创建 `jobfit_business` 和 `jobfit_agent` 两个库及各自的同名角色，撤销这两个库的公共连接权限。若发现同名库或角色，初始化会退出。已有工作空间请沿用对应的应用口令，跳过建库。脚本不会启停系统数据库服务。

升级已有开发环境时重启后端，Flyway 自动应用[业务库迁移](backend/src/main/resources/db/migration/)（当前 V1–V13）。

### 启动与访问

每个服务在独立的 PowerShell 窗口运行，启动和运行日志实时显示在对应窗口。启动脚本等待本机 HTTP 检查通过后返回。

| 服务 | 启动 | 重启 | 本机地址 |
| --- | --- | --- | --- |
| Java 业务后端 | `./scripts/start-backend.ps1` | `./scripts/restart-backend.ps1` | http://127.0.0.1:8080/actuator/health |
| Python Agent | `./scripts/start-agent.ps1` | `./scripts/restart-agent.ps1` | http://127.0.0.1:8000/health |
| Web 前端 | `./scripts/start-web.ps1` | `./scripts/restart-web.ps1` | http://127.0.0.1:5173 |

也可运行 `./scripts/start-all.ps1` 一次启动三项服务。

手工录入和粘贴文字的本地核对无需启动 Agent、MinIO 或配置模型；在线分析、初稿、对话、PDF 调整与导入整理需要 Agent 和已绑定的模型。

在 IntelliJ IDEA 中，为 `dev.jobfit.JobFitApplication` 的运行配置关联仓库根目录的 `.env` 文件。使用 `scripts/start-backend.ps1` 时，由脚本注入后端所需的环境变量。Java 后端不自行读取 `.env`，Agent 同样只读进程环境变量；直接运行 `uvicorn` 或 `main.py` 前需先导出变量或使用 `scripts/start-agent.ps1`。`application.properties` 使用 `BUSINESS_PASSWORD` 配置数据源密码，环境变量 `SPRING_DATASOURCE_PASSWORD` 优先。IDEA 和脚本启动的后端使用相同端口，同时只运行一个实例。

### 停止与重启

重复启动会复用已打开的服务窗口。重启会关闭原窗口，再打开新窗口。可在对应窗口按 `Ctrl+C` 停止服务，或运行 `./scripts/stop-all.ps1` 停止本项目脚本启动的三个服务及其子进程。若端口由 IDE 或其他项目占用，请从对应程序停止。

[`scripts/`](scripts/) 下有 13 个独立入口：`setup`、`db`、`reconfigure`、`check`、`langsmith`、`start-all`、`start-backend`、`start-agent`、`start-web`、`restart-backend`、`restart-agent`、`restart-web`、`stop-all`。以下脚本无需命令行参数，可在项目根目录运行，也可进入 `scripts/` 后直接运行对应的 `.ps1` 文件。各服务的启动命令都在对应的 `start-*.ps1` 中，重启时复用同一个启动入口。`lib/JobFit.psm1` 仅提供公共函数和配置，无需单独执行。

### 运行检查

运行 `./scripts/check.ps1` 检查两组应用账号的连接权限、Web 到 Java 的代理和 Agent 健康状态。运行 `npm --prefix web run build` 进行 TypeScript 检查和生产构建。前端只通过 Java 访问业务，预留的 `/api/v1`、`/internal/v1` 和工具协议分别见 [contracts](contracts/) 下的 JSON 文件。

---

## 功能指南

### 我的资料

已有本机开发环境和业务库时，在仓库根目录运行 `./scripts/start-backend.ps1` 和 `./scripts/start-web.ps1`，访问 http://127.0.0.1:5173 。

1. 打开「个人信息」，填写姓名并添加联系方式。首次建立个人信息时默认展示联系方式，作品链接默认隐藏，可在「简历展示默认值」调整。
2. 点击「工作与实习」等卡片录入内容。已有条目的板块可继续新增或逐条编辑。移除会归档条目并保留历史修订。
3. 刷新页面确认资料仍在。两个窗口编辑同一条记录时，后保存的旧版本会提示冲突，保留表单输入供核对。

### 导入、核对与照片

1. 点击「导入资料」，选择文件或粘贴文字。支持 DOC、DOCX、PPT、PPTX、XLS、XLSX、PDF、MD、TXT，可混合导入。文本使用 UTF-8 或带 BOM 的 UTF-16。单文件最大 20 MB。每份文件解析后可按原文位置校正、跳过或重试失败单元。
2. 可先粘贴「技能：Java、SQL」试用「本地分行核对」。本地规则只识别常用标签，未标记的行按简介处理。复杂履历可选择「在线整理文字」。扫描页可点击「识别扫描页」执行 OCR，识别结果可修改后再发起文字整理。两项操作旁分别显示实际绑定的模型。
3. 在核对页点击出处查看冻结原文。校正候选或暂存决定不会更新正式资料。勾选后应用，补充仅填空或追加列表项，替换只写入选定字段。批量冲突会回滚。原资料变化后可校正并保存以重新匹配。返回来源会保留批次，修改或移除来源会使相关待核对项失效。
4. 点击侧栏头像或「个人照片」管理多张 JPG、PNG、WebP 照片。单张最多 2400 万像素。对比预览后可设为头像，移除当前头像会同时清空头像选择。图片归档不物理删除历史文件。

### 简历工作台

#### 公司与职位、新建简历

1. 进入「简历工作台 → 公司与职位」。可在同一公司下新增多个职位，独立维护地点、链接、进度、备注和 JD。修改 JD 会保留历史修订。
2. 从职位点击「为此职位新建简历」，缺少 JD 时可直接补录。也可从工作台点击「新建简历」，不关联职位即可创建通用简历。
3. 选择中文、英文或中英文，核对经历、姓名、联系方式、作品链接及照片。保存后可从工作台重新打开修改。职位关联和语言分支在创建时确定，展示选择仅影响当前简历。
4. 创建只保存本机配置，随后进入「分析与改稿」。在线处理前启动 Agent，在「模型服务」中验证并绑定文本模型。分析和生成需要文本与结构化输出，匹配证据还需要工具调用能力。

#### JD 分析与证据匹配

5. 点击「分析 JD」后直接发送 JD 原文，按钮所在页面显示目标模型。核对分类、存疑项、原文位置和建议投递语言。「匹配证据」将岗位要求和已选经历用于检索，每轮最多查询三次，可查看补查记录与证据修订原文。
6. 遇到资料缺口时可以跳过，也可填写说明后直接发送补查。勾选保存项目会同时写入个人资料并选入该简历。未保存为事实的说明只供本轮补查。JD 变动后重新分析，所选经历变动后重新匹配。

#### 初稿生成

7. 点击单语言或双语初稿按钮，直接将已选资料发送给页面显示的模型。通用简历可直接起草。姓名、联系方式、简历照片留在本机，经历正文或 JD 中自行填写的个人信息仍会出现在预览里。两个语言分支独立保存，已成功的初稿不能被再次生成覆盖。结果未知时先查询原尝试，再决定是否重新发送。

### 草稿编辑与改稿对话

8. 在草稿中手动编辑、增删段落或调整顺序，保存时生成新修订。同一语言的会话共享当前稿，历史按会话隔离。点击「新对话」只在本机新建会话。输入要求后可限定段落、引用消息或按原文关键词查找本会话最近五条匹配。左侧编辑草稿，右侧对话栏随页面滚动吸顶。点击「发送」会提交当前稿目录、要求和会话上下文，模型按需查询正文和已选资料。每条回复标注本轮使用的模型名。
9. 修改建议不在对话消息中展开；生成期间入口显示加载状态，完成后在弹窗中左右对照修改前后内容，采纳后才更新正文。旧基线建议可拒绝或基于当前稿重新发起。撤回会保留其他段落的文字修改，若目标字段已变化或结构调整与后续排序冲突则停止。手工改写过的正文会移除原段落的事实引用。
10. 对话改稿使用「模型服务」的 resume_revise 绑定，压缩使用 chat_compress，未单独绑定时使用默认文本模型。发送预算按 UTF-8 字节保守估计，未配置上限时按 32768 估算。简历对话历史过长时会先自动压缩，压缩后仍能翻阅原消息。未发送的文字暂存在当前浏览器标签页。

### 生成中的实时预览

简历和 PDF 对话会逐步显示回复与修改建议预览，PDF 预览还会显示建议的排版参数。初稿分语言展示段落，JD 分析逐项展示要求，复盘和导入会显示正在生成的问题与候选资料。证据匹配按实际检索进度更新，OCR 每完成一页就更新预览。上下文压缩和模型能力验证只显示状态。

实时内容暂存在单个 Agent 进程中，页面通过任务 SSE 接收。刷新页面可重新获取运行中任务的最新预览。完整结果通过校验后才保存并开放采纳或编辑。兼容服务若仍返回普通 JSON，页面会在生成结束后展示结果。

### 定稿与导出

1. 配置私有 MinIO。确认和渲染文件在业务服务本地完成，无需向模型发送资料。生成 PDF 还需要 Chromium 和中英文字体。本机可将环境变量 `JOBFIT_CHROMIUM` 指向 Chromium 或 Chrome 可执行文件。Windows 默认尝试系统安装的 Chrome，其他环境使用与 Playwright Java 1.56.0 匹配的浏览器。容器使用对应的 Playwright 镜像并安装 Noto CJK。
2. 在语言草稿下选择「确认 Word 定稿」。系统固定当前正文、模板、展示姓名、联系方式、链接和照片，保存可编辑的 DOCX。定稿按语言和格式分别编号。生成失败可以从原快照重试。中英文 Word 均已生成时，在「定稿与版本」选择两个版本下载 ZIP。
3. 在 Word 版本旁选择「PDF 排版」。可继续已有排版或新建独立草稿。中文支持简洁单栏与双栏技能版，英文支持英文单栏。支持 9–16 pt 正文字号、0–32 pt 段距、10–32 mm 页边距、110–220% 行高、90–180% 小节标题缩放和 120–300% 姓名字号比例。手动更改后选择「保存并重新预览」。也可以在本稿专属会话里通过「调整 PDF」模型绑定调整顶栏、添加或更换照片、切换模板、排版、正文和段落顺序。整稿对话会提交当前顶栏、段落目录、模板、版式和相关消息，模型按需查询正文与个人资料。例如「在求职意向旁加上我的电话和邮箱」。预览核对后采纳，可撤回。每个 PDF 修订独立保存顶栏，个人资料库、Word 和既有定稿保持原样。
4. 逐页核对生成的 PDF。姓名空缺、待补资料等提醒不阻止定稿。预览过期、文件不完整或存在阻断问题时不能确认。确认后下载的文件与该预览使用同一个存储对象，重复确认不会产生重复版本。浏览器关闭内置 PDF 阅读器时可使用「新窗口查看」。

渲染逻辑位于 [documents](backend/src/main/java/dev/jobfit/documents/)，业务事务和修订归属位于 [resumes](backend/src/main/java/dev/jobfit/resumes/)。Word 与 PDF 共用定稿历史，PDF 正文按独立修订链复用段落和引用模型。渲染任务只访问冻结的修订和个人信息快照。模板在 [templates](backend/src/main/resources/templates/) 下，新增或变更模板时使用新的资源路径和版本，通过新的 Flyway 迁移登记 SHA-256，保留已发布模板。

### PDF 视觉检查

在「模型服务」验证文本、结构化输出、视觉识别 / OCR，再在「按任务配置」将「调整 PDF 排版」绑定到通过这三项验证的多模态模型。未单独绑定时使用默认文本模型。供应商还需支持一次发送多张 PNG 和文字并返回 JSON，单图 OCR 验证不能保证这些能力。

在 PDF 对话中直接发送要求，例如“检查第 3 页底部留白，保留正文，调整段距”。助手按需查看页图，提出版式变更时自动对比原稿与候选稿。纯文字任务无需发送图片。页图包含正式导出时可见的姓名、联系方式、照片及其他正文，可能多次发送给所示模型。模型未通过视觉验证、限定段落或重新起草全文时使用文字模式。

1. `read_preview` 按本轮基准修订渲染 PDF。默认取首页、第 2 页、末页并去重。要求中写明“第 3 页”等阿拉伯数字页码时，用指定页替换第 2 页。长文档仅对抽取页做视觉判断。
2. `measure_layout` 整理各页正文高度、可用高度和底部留白率，附所选页面的元素位置。模型结合页图提出排版或正文修改。
3. `render_preview` 将正文修改和排版参数应用到临时副本，沿用正式 PDF 渲染器。`compare_preview` 将原稿和候选页图交给模型复核。可再调整一次版式并重新渲染、复核。复核拒绝或仍有阻断问题时保留原稿。两项测量和对比操作在 Agent 内完成，不额外请求业务数据。
4. 在待采纳建议中点击「对比排版效果」逐页查看。此操作在业务后端临时渲染，不调用模型。采纳后才生成新修订，可拒绝或撤回。过期建议不能继续预览或采纳。

### 投递与复盘

1. 在「投递与复盘」按公司、进度筛选职位。打开职位可修改进度、查看历史和记录实际投递。只填日期和渠道也可登记。首次登记仅将「未投递」自动推进为「已投递」，再次投递请新增记录。
   在「公司与职位」或「投递与复盘」选择公司后，公司卡片右下角可删除当前公司，职位卡片和职位详情的右下角可删除职位。悬停或聚焦禁用的删除按钮，可查看需要清理的关联项数量。先清理关联简历、投递记录和面试轮次，并完成或放弃归档任务，再删除职位。职位的 JD 历史会一并删除。公司下所有职位移除后才能删除公司。
2. 可以同时选择中英文 Word、PDF 定稿或添加外部 DOC、DOCX、PDF。文件复制到私有 MinIO 并通过长度和 SHA-256 校验后，整条投递才会发布。更正时勾选要保留的旧归档，再添加新文件。复制失败可重试或放弃，原记录仍然可读。删除源简历不影响归档。删除投递会释放该次归档，进度保持不变。
3. 新增轮次，选择一种或多种面试类型，也可以输入自定义类型。编辑轮次可更改顺序，记录结果、反馈、表现好的地方、待练问题和下一步行动。可以直接手动维护问题和追问。
4. 进入「本轮复盘」粘贴文字或上传附件。文件沿用单个 20 MB 上限。支持 UTF-8 TXT、MD、WAV、MP3、M4A、带音轨的 MP4、MOV、WebM 和图片。图片仅作附件。上传音视频前需确保后端可执行 FFmpeg 的 `ffprobe`，容器镜像已配置安装。该工具只检查文件和音轨，原件不转码。
5. 选中素材后点击「整理所选素材」。系统直接整理所选文件和文字，页面分别显示文字和音视频模型。文本使用「整理面试文本」或默认文本模型。媒体需显式绑定「分析面试音视频」，整理时发送完整原件。失败可单项重试或补录文字。结果未知时先查询原尝试，重新发送可能重复计费。
6. 题卡分别保存本人回答摘要、评价与建议回答。合并时首题作为主问题，其余并入追问。点击「查看原文」定位到提取时的文字。编辑文本或移除附件会撤销进行中的整理，已保存的题卡保留。职位问题汇总按题干合并空白并忽略英文大小写，可跳回原轮次。

### 全局对话和按需查询

升级时重启业务后端和 Agent，后端自动执行包括 V13 在内的数据库迁移。点击任意页面的小猫卡片可打开「全局对话」，点「新对话」开始提问。无需先创建简历。小猫卡片仿照 ALGORITHM 项目的悬浮按钮：悬停时展开「全局对话」文案并旋转图标，按住拖动可改变位置并自动保存，点击或按 Enter/空格打开。全局对话抽屉较宽，左侧为可收起的对话记录侧边栏并以亮底标识当前对话，支持编辑会话标题；收起后纵向显示新对话与展开按钮，右侧为当前对话；悬停消息显示引用、复制与编辑图标，编辑用户消息并重新发送会丢弃该消息之后的会话历史。

全局对话使用 global_chat 绑定，未绑定时使用默认文本模型。三种对话均可引用消息、切换会话、压缩历史和查看最近一轮查询记录。模型使用结构化 JSON 选择只读工具，每次执行最多查询 8 次，每页最多 10 条，受输入容量限制。多次查询可能产生多次模型调用。历史压缩只读取当前会话。导入、岗位分析、简历生成和面试复盘使用各自受限的 read_context 补查入口。

| 工具 | 用途 |
| --- | --- |
| list_photos | 全局对话、简历改稿和 PDF 排版均可按需列出照片及使用情况，无需另行授权 |
| read_photo | 支持视觉的模型按需读取选中的原图，列表查询不发送原图 |
| set_pdf_photo | 在当前 PDF 修改建议中添加、更换、移除照片或恢复 Word 原照，采纳后生效 |
| search_history | 查本会话已完成的历史消息，含压缩前的原文，排除压缩回执 |
| read_draft | 简历和 PDF 按本轮基线修订、段落范围、关键词或段落 ID 读取正文；全局对话用 revisionId 读取指定稿件修订 |
| selected_facts | 简历改稿和 PDF 调整读取本轮已选资料及可引用字段路径 |
| search_workspace | 查求职概览、资料和导入进度、公司与职位、JD 与岗位分析、简历选用资料与版本正文、投递、面试反馈、题卡和面试素材，按本轮权限提供来源 |

查询结果会随后续请求发送给绑定模型。工作台按本机单用户设计，跨模块检索读取查询时的业务记录，其他会话的消息不开放。search_workspace 支持 overview、imports、identity、profile、companies、jobs、jd、analyses、requirements、resumes、resume_items、versions、sections、applications、rounds、questions、interview_text、interview_materials、profile_history、archives、layouts、tasks、settings 来源；多个关键词可用空格分隔并需同时命中。identity 可查询中英文姓名、求职意向、所在地、联系方式和个人链接，profile 还包含推荐人等有效资料。服务端按 [读取权限配置](contracts/7.4-agent-read-policy.json) 限定可用来源、对象和版本。全局对话只回答问题，简历和 PDF 的修改仍需采纳。启用 LangSmith full 时，送入模型的个人资料也可能出现在 Trace 中。

### 模型服务

升级后运行 `uv sync --locked --project agent` 安装加密依赖，并重启 Agent 和 Java 服务。供应商、模型、协议和 API Key 统一在左侧菜单「模型服务」配置。旧版模型环境变量不再读取，已有用户需在页面重新录入。保存并启用后无需重启。

1. 点击「添加供应商」，输入名称、协议、API 基础地址和密钥。地址通常以 `/v1` 结尾，省略下表的请求路径。仅本机环回地址允许 HTTP。粘贴 API Key 或离开密钥输入框后自动请求 `GET /models`，编辑已有供应商或点击「添加模型」也会读取列表。地址或协议改变时需要重新输入密钥。
2. 按名称或标识搜索并多选模型，点击「保存到草稿」批量加入。刷新列表保留已选项。供应商未开放列表或缺少模型时，点击「手动添加模型」，输入调用时使用的模型名称或别名，点击「加入选择」。显示名称自动生成，供应商提供的最大输入 Token 数会自动填入，两者可编辑。无需另填上游模型 ID。
3. 点击模型旁的「验证能力」，选择能力后点击「验证能力」。每项向指定供应商发送一个项目样例，可能计费，不使用简历内容。验证标识可在 30 分钟内用于启用。
4. 选择默认文本模型（文本、结构化输出）和默认视觉模型（OCR）。两项可独立配置，也可共用通过相应验证的模型。展开「按任务配置」可覆盖默认值。补查证据还需要工具调用能力，面试媒体需单独验证音频和视频能力并指定绑定。测试样本为合成语音和带同一音轨的纯色视频。只有能正确返回音轨中数字的模型才能启用。兼容端点的多模态扩展、支持的格式和上传限额可能不同，样本通过后仍可能拒收实际文件。
5. 点击「保存并启用」提交整个草稿。验证或版本校验失败时保留原生效版本。更换地址或协议需重新录入密钥。修改连接、密钥或输入上限后需重新验证相关模型。

| 协议 | 请求路径 | 可验证输入 |
| --- | --- | --- |
| OpenAI Responses | `/responses` | 文本、图像 |
| OpenAI Chat Completions | `/chat/completions` | 文本、图像 |
| Anthropic Messages | `/messages` | 文本、图像 |

浏览器只在编辑时暂存新密钥，读取配置时仅返回是否已配置。Agent 用 AES-256-GCM 加密后存入 Agent 库，库外主密钥首次初始化时自动生成。本机文件为 `agent/.secrets/master-v1.key`，Compose 使用 `agent-secrets` 持久卷。请将主密钥与数据库分开安全备份，恢复时必须匹配，切勿提交到版本库。不要将模型密钥写入前端环境变量。

首次解析在创建或追加来源时执行，解析重试、OCR 和在线提取使用后台任务。发送前复验生效配置修订，配置变更时刷新目标模型，用户可以按更新后的目标重新发送。在线结果不明时不自动再次发送。

---

## 配置说明

### 环境变量

根目录的 [`.env.example`](.env.example) 列出本机开发默认值。修改本机 `.env` 后重启相应服务。已有的三密码配置仍可使用，不需要重新建库。将 `.env.example` 中需要的变量填入本机 `.env`，不要提交密钥。使用脚本启动时重启对应服务，IDE 单独启动时同步注入环境变量。

| 设置 | 本机环境变量 |
| --- | --- |
| Java 监听地址和端口、Vite 代理目标 | `BACKEND_HOST`、`BACKEND_PORT` |
| 前端和 Agent 的本机端口 | `WEB_PORT`、`AGENT_PORT` |
| PostgreSQL 地址和端口 | `DB_HOST`、`DB_PORT` |
| Java 业务库 | `BUSINESS_DB`、`BUSINESS_USER`、`BUSINESS_PASSWORD` |
| Python Agent 库 | `AGENT_DB`、`AGENT_USER`、`AGENT_PASSWORD` |
| 容器数据库管理员 | `POSTGRES_PASSWORD`（仅 Compose 使用） |
| PDF 渲染使用的浏览器 | `JOBFIT_CHROMIUM`（可选） |
| LangSmith 追踪 | `LANGSMITH_TRACING`、`LANGSMITH_TRACE_LEVEL`、`LANGSMITH_API_KEY`、`LANGSMITH_ENDPOINT`、`LANGSMITH_PROJECT`、`LANGSMITH_WORKSPACE_ID` |
| 文件与照片（MinIO） | `MINIO_ENDPOINT`、`MINIO_BUCKET`、`MINIO_ACCESS_KEY`、`MINIO_SECRET_KEY` |

Java 的映射见 [application.properties](backend/src/main/resources/application.properties)，Agent 用 `agent/config.py` 中的同名默认值。两个后端都不自行读取 `.env`：`scripts/start-*.ps1` 解析根目录 `.env` 并注入进程环境变量，直接运行 Agent 时需先自行导出变量。进程环境变量优先于 `.env` 文件。前端代理只使用地址和端口，不要把密码放进 `VITE_*` 变量。

更改数据库名或用户名只影响连接目标。建库和改密脚本仅管理本机两个标准库及同名角色。Compose 使用独立的容器网络和标准库名，宿主机入口端口由 `BACKEND_PORT` 指定。

### 可选服务配置

| 用途 | 配置 |
| --- | --- |
| 文件与照片 | Java 使用 `MINIO_ENDPOINT`、`MINIO_BUCKET`、`MINIO_ACCESS_KEY`、`MINIO_SECRET_KEY`。上传前检查目标桶，缺失时创建私有桶。凭据需要桶检查及对象读写和删除权限，自动建桶还需要建桶权限。私网使用 HTTPS，仅本机环回测试支持 HTTP。未绑定上传默认 24 小时后回收 |
| Java 与 Agent | 运行 `./scripts/start-agent.ps1`。两个服务通过本机回环或 Compose 内网通信，双向 RPC 均无需身份认证。请勿向不受信任的网络开放内部接口。材料范围、发送授权和模型供应商密钥仍由服务端校验 |

### 已有数据库改密

保留当前 `.env`，在项目根目录运行 `./scripts/reconfigure.ps1`，按提示选择自定义或随机密码。脚本用已有口令验证两个应用账号，分别修改并验证新密码，再替换 `.env`。失败时会尝试恢复旧密码。若提示恢复失败，请保留 `.env` 和 `.env.pending` 供本机排查，不要上传。

此操作保留所有业务数据，不更改本机或 Docker 的管理员密码。只更新本机 `DB_PORT` 对应实例上的应用账号，已有容器数据卷中的角色密码不会随之更新。完成后分别运行 `./scripts/restart-backend.ps1` 和 `./scripts/restart-agent.ps1`，再运行 `./scripts/check.ps1`。无需再次执行建库命令。

### LangSmith 追踪与回放

追踪默认关闭。需要时在根目录 `.env` 设置下列变量，运行 `./scripts/restart-agent.ps1`，或用 `docker compose up -d --build agent` 重建 Agent。模型供应商、协议与密钥仍在「模型服务」配置。

| 变量 | 用途 |
|---|---|
| `LANGSMITH_TRACING` | 设为 `true` 启用。设为 `false` 并重启 Agent 可停用 |
| `LANGSMITH_TRACE_LEVEL` | `metadata`（默认）、`sanitized`、`full`。无效值回退到 `metadata` |
| `LANGSMITH_API_KEY` | 仅供 Agent 与评测命令使用。保存在本机，勿提交 |
| `LANGSMITH_ENDPOINT` | 使用工作区所在区域的 API 地址，默认 `https://api.smith.langchain.com`。HTTP 只允许本机回环 |
| `LANGSMITH_PROJECT` | Tracing Project 名称，例如 `job-fit-dev`。不同环境建议分开 |
| `LANGSMITH_WORKSPACE_ID` | 可留空以使用密钥默认工作区。多工作区时填写工作区 UUID |

项目页面地址中的 `/o/<workspace-id>/projects/p/<project-id>` 包含两个 ID。第一个属于工作区，第二个用来定位项目。打开项目后将显示名称填入 `LANGSMITH_PROJECT`。遇到 403 时核对区域、工作区及密钥权限。

**选择追踪级别**

| 级别 | LangSmith 可见内容 |
|---|---|
| `metadata` | 任务标识、节点关系、模型名、提示词指纹、耗时、Token 和错误类别。输入输出为空 |
| `sanitized` | 同时显示输入输出结构、计数与布尔值。自由文本替换为占位符，JSON 字符串按结构处理，错误只保留类别 |
| `full` | 同时显示任务输入与结果、读取材料、原生 LangGraph 节点状态、工具参数与返回、模型请求体（含 Prompt）、原始响应和错误详情 |

开发调试时在根目录 `.env` 设置 `LANGSMITH_TRACING=true` 和 `LANGSMITH_TRACE_LEVEL=full`，重启 Agent。在 Tracing 中展开业务任务即可查看材料读取、模型调用、业务工具与结果校验。简历相关任务的步骤还会出现在 `LangGraph` 节点下。OCR 按页展开，对话和上下文补查按模型决策与工具调用的实际顺序展开，PDF 视觉复核按候选稿展开。模型返回解析失败时，可在模型子记录中查看原始响应，在失败的校验节点中查看 Error。失败前尚未产生的输出可能为空。

**隐私范围**　`full` 会把已读取的 JD、简历、联系方式、对话、面试文本及异常详情发送到配置的 LangSmith 工作区。请只在允许上传这些资料的环境中使用。图片、音视频的二进制和 Base64 内容用占位符或字节数表示。各级别均排除请求头、运行时环境和供应商连接配置，过滤当前调用密钥、认证字段及常见凭据格式。自由文本中未标明用途的任意秘密无法保证自动识别，请勿粘贴密钥。切换级别只影响新任务，历史记录无法补录或自动清除。

从仓库根目录执行以下命令。前两项使用本地数据，后两项需要启用 LangSmith 并授予相应读写权限。

```powershell
./scripts/langsmith.ps1 sample > sample.json
./scripts/langsmith.ps1 replay -Responses sample.json
./scripts/langsmith.ps1 check
./scripts/langsmith.ps1 publish
```

- `check` 在目标项目写入一条合成 JD 链路，用模拟模型经过实际 LangGraph 和协议适配器，回读原生图的父子关系、当前级别的输入输出与 3 个模拟 Token。命令独立启动追踪组件，不需要连接业务库。容器中可运行 `docker compose exec agent .venv/bin/python -m observability.check`。
- `replay` 和 `publish` 均可用 `-Responses` 提供固定合成案例对应的模型响应。默认回放内置样本，任何一项未达标时返回非零退出码。样本要求 JD 中 Python 必需、SQL 优先，授权事实仅有 Python。严格比较抽取、证据、缺口、双语引用和正文，适合回归测试，无法衡量真实模型的语义质量。
- `publish` 在当前工作区复用 `job-fit-synthetic-v1` 数据集，每次创建独立实验，便于对比提示词版本和 8 项指标。只上传内置合成题目、预期分数、提示词摘要和评分。自备响应留在本地。容器中可运行 `docker compose exec agent .venv/bin/python evaluate.py --publish`。
- Agent 完成一次尝试后异步发送追踪。可按 `task_id`、`unit_id` 和 `attempt_id` 关联业务任务、重试及补充资料后的续接。模型能力测试使用独立的 `model_probe`。模型名称、协议、阶段、耗时、错误类别和供应商返回的 Token 用量可见，缺失用量留空。自定义模型的费用需要在 LangSmith 配置匹配的价格。
- [追踪模块](agent/observability/) 接收 LangGraph 原生追踪和 HTTP 适配层记录，在进入异步队列前统一执行级别策略及凭据过滤。队列满、上报失败或强制关闭进程时可能丢失诊断记录，业务状态以本地数据库为准。关闭追踪不会删除已上传记录。
- 在 `agent/` 下运行 `uv run --locked python -m unittest discover -s tests -v` 验证离线回放、隐私和故障隔离。

---

## 开发与验证

### 架构与代码地图

三个进程 + 两个数据库：

```text
浏览器 -> Java 业务服务（唯一入口，同源 /api/v1 + SSE）
Java -> Python Agent（内部 HTTP /internal/v1/agent）
Agent -> Java（/internal/v1/business，按任务授权读取材料并复验发送范围）
Java -> PostgreSQL jobfit_business（Flyway） -> MinIO
Agent -> PostgreSQL jobfit_agent（自建 import_execution） -> 在线模型供应商 / LangSmith
```

- [模型设置页面](web/src/settings/) 管理编辑草稿、验证和任务绑定。[Java 设置网关](backend/src/main/java/dev/jobfit/settings/) 提供同源接口，[Agent 模型模块](agent/model_settings/) 负责协议适配、设置事务与加密存储。联调测试使用环回模拟供应商覆盖三种协议、模型切换与过期预览。
- [Web](web/src/) 的 `app` 管理路由、布局和主题，`profile/imports`、`profile/photos` 使用独立的懒加载页面。共享请求、上传与任务订阅位于 `shared`。浏览器本地存储主题、侧栏偏好和上次导入批次 ID。
- [文件服务](backend/src/main/java/dev/jobfit/files/) 处理上传、用途绑定和私有对象读写。[导入模块](backend/src/main/java/dev/jobfit/imports/) 负责解析、候选与任务，正式资料通过 `ProfileImports` 写入。[执行服务](agent/executions.py) 按确认范围读取材料并在发送前复验授权。
- [简历页面](web/src/resumes/agent/) 通过任务 ID 恢复进度。[Java 简历模块](backend/src/main/java/dev/jobfit/resumes/) 负责资料版本、补查额度、证据与稿件持久化。[简历 Agent](agent/resume_agent/) 使用 LangGraph 编排分析、工具选择与起草，LangChain 转换工具定义，Pydantic 校验模型输出。
- [Java](backend/src/main/java/dev/jobfit/) 的 `profile` 包封装 REST 入口、事务、字段规则、修订和 JPA 访问。`session` 负责本机会话与同源校验，`shared` 提供错误响应和事务内的幂等登记。接口遵循 [OpenAPI](contracts/7.1-openapi.json) 中的会话及资料条目定义。
- 更完整的架构、领域模型、数据库与接口设计见 [docs/3-技术抽象/](docs/3-技术抽象/)。

### 接口契约

前端只通过 Java 访问业务。`contracts/` 下的四份 JSON：

| 文件 | 内容 |
| --- | --- |
| [7.1-openapi.json](contracts/7.1-openapi.json) | 浏览器/对外 REST 接口 |
| [7.2-agent-rpc.openapi.json](contracts/7.2-agent-rpc.openapi.json) | Java ↔ Agent 内部 RPC |
| [7.3-tool-contracts.json](contracts/7.3-tool-contracts.json) | Agent 工具契约 |
| [7.4-agent-read-policy.json](contracts/7.4-agent-read-policy.json) | Agent 读取权限配置 |

### 验证与测试

执行以下命令验证。接口测试使用本机业务库的随机独立 schema 和临时端口，结束后关闭测试服务并移除该 schema。需要已配置的 `.env`、PostgreSQL、psql、Java 21 和 Node.js 24。

```powershell
./backend/mvnw.cmd -f backend/pom.xml package
node --test backend/src/test/*.test.mjs
npm --prefix web run build
```

Agent 离线测试（在 `agent/` 下运行）：

```powershell
Push-Location agent
uv run --locked python -m unittest discover -s tests -v
Pop-Location
```

扩展联调需要本机 `minio` 和已安装依赖的 Agent。测试使用独立的临时 MinIO 实例，由 Java 服务在上传时建桶，并使用独立的数据库 schema 和环回模拟供应商。在单独的 PowerShell 会话中执行以下命令。

```powershell
Push-Location backend
./mvnw.cmd package dependency:build-classpath "-Dmdep.outputFile=target/import-cp.txt"
java -cp (Get-Content target/import-cp.txt -Raw) src/test/ImportFixtures.java target/fixtures
Pop-Location
$env:JOBFIT_TEST_MINIO = '1'
$env:JOBFIT_TEST_OFFICE = '1'
$env:JOBFIT_TEST_AGENT = '1'
node --test backend/src/test/*.test.mjs
```

仓库按 `.gitignore` 约定将 `backend/src/test/` 保留在本机。简历联调用例覆盖直接命中、读取详情、三次未命中、补充后续接、跳过、双语部分成功与单语言重试，以及预览后资料变动。投递与复盘联调用例还覆盖独立副本、发布中断重启、混合素材按项重试、轮次隔离和 Unicode 定位。模拟模型用于验证调用流程和结果校验，实际文案仍需本人核对。

### Windows 本机开发注意

- 依赖：PowerShell 7.2+、Git、Node.js 24、JDK 21、uv、PostgreSQL 18（`psql` 在 PATH）、FFmpeg 的 `ffprobe`、Chromium/Chrome（可用 `JOBFIT_CHROMIUM` 指定，Windows 默认尝试系统 Chrome）。
- 在含中文等非 ASCII 字符的 Windows 路径下，Node.js 24.9 在清理已有构建目录时可能异常退出。此时 Vite 会保留旧的哈希资源。需要分发纯净产物时，可用 `npm --prefix web run build -- --outDir dist/release-1` 指定一个尚不存在的输出目录。
- 不要提交 `.env`、个人简历/媒体、凭据、`agent/.secrets/` 或本地数据库文件。

### 可选 Docker 配置

日常开发无需启动 Docker。准备好 `.env` 后可执行 `docker compose config --quiet` 校验配置。需要完整容器环境时，先停止占用 8080 的本机 Java 服务，再执行 `docker compose up --build`。Java 同源提供前端，唯一宿主机入口为 http://127.0.0.1:8080 。Agent 与 PostgreSQL 仅在 Compose 网络内访问。容器使用独立数据卷，首次启动时执行相同的建库脚本，不会使用本机 5432 的数据。

独立 MinIO 由用户控制，Java 经私网 HTTPS 对接。基础健康检查无需 MinIO 或模型密钥。请勿提交个人简历、媒体、凭据或本地数据库。原始需求、原型和团队资料保留在本地 docs 目录。
