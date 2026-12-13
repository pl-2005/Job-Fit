# Job-Fit 数据库设计

首版在同一本机 PostgreSQL 18 实例上使用独立的业务库与 Agent 库。Java 持有业务库和私有 MinIO 的访问权限。Python 持有 Agent 库权限，经 Java 提供的内部接口读取授权材料。下文的表名、字段、枚举和索引是首版实施约定，Flyway 脚本随代码实现落地。

[需求 v1.0](../1-需求分析/Job-Fit%20项目需求文档%20v1.0.docx) · [Ant v3 原型](../2-交互抽象/v3-Ant主题/README.md) · [领域模型](4-Job-Fit%20领域模型.md) · [业务规则](5-Job-Fit%20业务规则与流程设计.md) · [软件架构](2-Job-Fit%20软件架构设计.md) · [接口文档](7.1-Job-Fit%20接口文档.md)

## 1. 概念数据模型

本节使用简化 Chen 记法。矩形表示业务实体，菱形表示联系，椭圆表示属性。实体与联系、属性之间用无向线连接。主属性加下划线，多值属性用双线椭圆，派生属性用虚线椭圆。联系自身的属性接到菱形，例如「证据匹配」的「匹配说明」。

连线两端的数字表示实体参与联系的数量范围。例如「公司—包含—职位」在公司端标 `1`、在职位端标 `0..n`，表示一个职位恰属一家公司，一家公司可有零到多个职位。两端均允许多个实例时为多对多。双矩形用于依赖所属实体才能识别的弱实体。本设计中的草稿修订、面试轮次和执行尝试都有独立业务标识，采用单矩形。各图中的同名实体指同一业务对象。图中只列有助于解释业务的属性，完整字段见 §3 和 §5。

### 1.1 个人资料与导入

![Chen 式 ER 图，个人资料、资料项修订、导入批次与候选来源](图/6.1-个人资料与导入.svg)

### 1.2 职位分析与证据

![Chen 式 ER 图，职位与简历、岗位分析及证据匹配](图/6.2-职位分析与证据.svg)

### 1.3 语言草稿与会话

![Chen 式 ER 图，语言稿、草稿修订、改稿会话与建议](图/6.3-语言草稿与会话.svg)

每个会话属于一个语言稿或一份 PDF 草稿，二者择一。草稿是否出现来源变更，由引用的资料项修订与资料现状比较得出。

### 1.4 定稿与预览

![Chen 式 ER 图，Word 定稿派生 PDF 草稿，PDF 预览经确认成为定稿](图/6.4-定稿与预览.svg)

### 1.5 投递与面试复盘

![Chen 式 ER 图，职位的投递归档与面试轮次](图/6.5-投递与面试复盘.svg)

### 1.6 任务与执行授权

![Chen 式 ER 图，任务单元、执行尝试、补查轮次及发送确认](图/6.6-任务与执行授权.svg)

本机执行允许缺少发送确认。在线尝试须关联一条有效的发送确认。

- 资料项身份稳定，内容随修订变化。导入候选与复盘提取结果先进入各自工作区，正式资料由本人确认写入。稿件和岗位分析引用具体事实修订。
- 岗位稿关联职位与冻结的 JD 修订。通用稿没有职位。中文和英文共享分析，各自维护当前草稿、会话和定稿。PDF 有独立的稿件修订和预览链。
- 实际投递文件归投递记录所有。面试轮次归职位所有，可关联多个类型。已整理问题、准备事项和原媒体各有自己的生命周期。
- 业务任务按文件、页、语言、对话或面试素材分单元。业务库保存用户确认、进度和正式结果。Agent 库保存模型配置、执行状态与补查检查点。

## 2. 逻辑数据模型

| 聚合或关系 | 主键、外键与约束 |
| --- | --- |
| 单人资料 | `profile` 限一行。照片归资料所有。条目删除保留身份和历史修订。条目的当前修订必须属于本条目 |
| 导入 | 来源至少有一个文件或一段文本。候选到来源单元为多对多。候选的可选冲突目标固定到单一条目修订。应用时按目标的当前修订校验 |
| 公司与职位 | 公司以 ID 标识，名称去除首尾空白后必须唯一。岗位分析的 JD 修订须来自简历所关联的职位 |
| 简历与语言 | `(resume_id, language)` 唯一。修订号在各语言内独立递增。已有稿再生成得到建议，可用系统创建的同语言会话承载 |
| 事实引用 | 草稿修订与资料项修订为多对多，允许记录被使用的字段路径。岗位要求与证据为多对多。对比资料项当前修订或删除标记可计算来源变更 |
| 会话与建议 | 会话归语言稿，轮次归会话，消息按会话顺序追加。摘要覆盖本会话连续消息区间。建议绑定轮次、基线和处理后的修订。PDF 会话由同一机制单独绑定 PDF 草稿 |
| 定稿与预览 | Word 固定草稿、模板和本机合成字段。PDF 修订固定文案、模板、版式。预览属于确切修订，定稿只接受当前可交付的预览 |
| 投递与面试 | 投递可以只登记事实。所选附件全部归档成功后，才发布投递。每个职位的面试顺序唯一，轮次 ID 不随顺序变化。问题原文定位可多处引用，用原文修订 ID 和偏移定位 |
| 任务 | 单元保存建任务时的归属和基线。尝试归单元，在线尝试必须关联已经确认的发送范围。补查轮次归任务，确认补充时在原任务开新轮 |
| 跨库 | 业务尝试、Agent 执行均使用相同 `attempt_id`。通过 RPC 校验关联和状态，没有跨库外键。Agent 检查点由 Agent 服务独立迁移 |
| 删除简历 | 业务库 `agent_cleanup_job` 与 Agent 库 `agent_retirement` 以尝试 ID 对账。两侧记录都可独立于原尝试存在，避免级联删除丢失清理进度 |

## 3. 物理数据模型

### 3.1 列与约束记法

以下表清单同时给出物理列与字段字典。未注明主键的表采用 `id uuid PK`。除列名后的 `?` 外均为 `NOT NULL`。类型缩写 `u` 为 `uuid`，`s(n)` 为 `varchar(n)`，`i` 为 `integer`，`l` 为 `bigint`，`ts` 为 `timestamptz`，`j` 为 `jsonb`，`b` 为 `boolean`。时间由服务端写入，接口以 UTC RFC 3339 输出。业务日期用 `date`。ID 由服务生成，跨服务用 UUID 字符串。修订和排序号从 1 开始，字节数、计数及持续时间大于等于 0。

`→` 表示外键。对同时保存父 ID 与修订 ID 的关系，给被引用表建立 `UNIQUE(parent_id,id)`，再用组合外键约束同一所有者。首次写入时当前修订可暂为 NULL，在同一事务插入修订并设置指针。可并发编辑的记录保存 `version i DEFAULT 1`，每次业务写入递增。

### 3.2 业务库 jobfit_business

| 表 | 物理列与字段含义 | 唯一约束或查询索引 |
| --- | --- | --- |
| `profile` | `singleton b DEFAULT true` 固定为 true，`avatar_photo_id? u→profile_photo` 当前头像，`display_defaults j` 展示默认值，`version i` | `UNIQUE(singleton)` |
| `file_asset` | `storage_key s(512)` 对象键，`name s(255)` 文件名，`mime_type s(127)`，`byte_size l`，`sha256 char(64)`，`state s(24)` 文件状态，`purpose s(24)` 使用场景，`expires_at? ts` 暂存回收时间，`created_at ts` | `UNIQUE(storage_key)`，`(state,created_at)`，`(expires_at,id) WHERE expires_at IS NOT NULL` |
| `profile_photo` | `profile_id u→profile`，`asset_id u→file_asset`，`label s(120)`，`archived_at? ts` | `(profile_id,archived_at)` |
| `profile_item` | `profile_id u→profile`，`kind s(32)` 资料种类，`current_revision_id? u→profile_item_revision`，`archived_at? ts` | 有效条目部分索引 `(profile_id,kind,id) WHERE archived_at IS NULL` |
| `profile_item_revision` | `item_id u→profile_item`，`revision_no i`，`schema_version i`，`data j` 已确认事实，`search_text text` 本地检索文本，`source_kind s(24)`，`created_at ts` | `UNIQUE(item_id,revision_no)` |
| `import_batch` | `profile_id u→profile`，`state s(24)`，`created_at ts`，`version i` | `(profile_id,created_at DESC,id)` |
| `import_source` | `batch_id u→import_batch`，`asset_id? u→file_asset` 原件，`pasted_text? text` 粘贴原文，`position i`，`state s(16)`，`error_code? s(64)`，`removed_at? ts` | `UNIQUE(batch_id,position)`，原件与原文恰有其一 |
| `import_unit` | `source_id u→import_source`，`position i`，`locator j` 原文位置，`state s(24)`，`current_text_revision_id? u→import_text_revision` 当前提取或补录文字，`derived_asset_id? u→file_asset` 扫描页，`origin s(24)`，`error_code? s(64)`，`version i` | `UNIQUE(source_id,position)` |
| `import_text_revision` | `unit_id u→import_unit`，`revision_no i`，`body text` 冻结正文，`origin s(24)`，`created_at ts` | `UNIQUE(unit_id,revision_no)` |
| `import_candidate` | `batch_id u→import_batch`，`kind s(32)`，`extracted j` 提取值，`corrected? j` 校正值，`conflict_revision_id? u→profile_item_revision` 冲突旧值，`decision? s(16)`，`decision_field_paths j` 本次补充或替换范围，`disposition s(16) DEFAULT 'pending'`，`applied_revision_id? u→profile_item_revision`，`version i` | `(batch_id,id)` |
| `import_candidate_source` | `candidate_id u→import_candidate`，`unit_id u→import_unit`，`text_revision_id u→import_text_revision` 提取时的冻结文字，`position i`，`locator j` 候选在原文的位置 | `PK(candidate_id,position)`，`(unit_id)` |
| `company` | `name s(160)` 保存去除首尾空白后的非空名称，`notes? text`，`version i` | `UNIQUE(name)` |
| `job` | `company_id u→company`，`title s(160)`，`location? s(160)`，`url? s(2048)`，`status s(24)`，`notes? text`，`current_jd_revision_id? u→job_jd_revision`，`updated_at ts`，`version i` | `(company_id,status,updated_at DESC,id)`，全局进度筛选用 `(status,updated_at DESC,id)` |
| `job_jd_revision` | `job_id u→job`，`revision_no i`，`body text` JD 正文，`created_at ts` | `UNIQUE(job_id,revision_no)` |
| `resume` | `job_id? u→job`，`title s(160)`，`photo_id? u→profile_photo`，`display_options j`，`current_analysis_id? u→job_analysis`，`updated_at ts`，`version i` | `(job_id)`，`(updated_at DESC,id)` |
| `resume_item_selection` | `resume_id u→resume`，`item_id u→profile_item`，`position i` | `PK(resume_id,item_id)`，`UNIQUE(resume_id,position)` |
| `job_analysis` | `resume_id u→resume`，`jd_revision_id u→job_jd_revision`，`analysis_no i`，`language_hint? s(8)`，`scope j` 使用的资料修订范围，`created_at ts` | `UNIQUE(resume_id,analysis_no)` |
| `job_requirement` | `analysis_id u→job_analysis`，`position i`，`category s(16)`，`quote text` JD 原文，`locator j`，`needs_review b`，`gap? text` | `UNIQUE(analysis_id,position)` |
| `requirement_evidence` | `requirement_id u→job_requirement`，`fact_revision_id u→profile_item_revision`，`field_paths j`，`explanation text` | `PK(requirement_id,fact_revision_id)` |
| `resume_language` | `resume_id u→resume`，`language s(8)`，`current_revision_id? u→draft_revision` | `UNIQUE(resume_id,language)` |
| `draft_revision` | `language_id u→resume_language`，`revision_no i`，`origin s(24)`，`body j` 稳定 ID 的段落及文本，`gaps j` 当前待补材料，`created_at ts` | `UNIQUE(language_id,revision_no)` |
| `draft_fact_ref` | `draft_revision_id u→draft_revision`，`fact_revision_id u→profile_item_revision`，`references j` 段落与字段引用 | `PK(draft_revision_id,fact_revision_id)`，`(fact_revision_id,draft_revision_id)` |
| `resume_session` | `language_id? u→resume_language`，`pdf_draft_id? u→pdf_draft`，`title s(160)`，`last_read_seq? l` 已读消息位置，`created_at ts`，`updated_at ts` | 两种归属恰有其一，分别按归属、`updated_at DESC,id` 索引 |
| `chat_turn` | `session_id u→resume_session`，`turn_no i`，`base_draft_revision_id? u→draft_revision`，`base_pdf_revision_id? u→pdf_revision`，`intent s(24)` 改稿、重生成或压缩，`task_id u→task`，`context_meta j` 输入预算与历史选择，`gaps j` 本轮未解决的材料，`created_at ts` | `UNIQUE(session_id,turn_no)`，两种基线恰有其一且与会话归属匹配 |
| `chat_message` | `session_id u→resume_session`，`turn_id u→chat_turn`，`seq l`，`role s(16)`，`body text`，`created_at ts` | `UNIQUE(session_id,seq)`，轮次与消息同会话 |
| `chat_summary` | `session_id u→resume_session`，`from_seq l`，`to_seq l`，`body text`，`attempt_id u→task_attempt`，`created_at ts` | `UNIQUE(attempt_id)`，`(session_id,to_seq DESC)`，区间同会话且始端不大于末端 |
| `suggestion` | `turn_id u→chat_turn`，`attempt_id u→task_attempt`，`position i`，`patch j` 修改前后与目标，`fact_refs j` 拟新增及保留的事实引用，`decision s(16)`，`applied_draft_id? u→draft_revision`，`applied_pdf_id? u→pdf_revision`，`decided_at? ts` | `UNIQUE(attempt_id,position)`，`(turn_id,decision)`，采纳修订与轮次基线同稿种 |
| `pdf_fact_ref` | `pdf_revision_id u→pdf_revision`，`fact_revision_id u→profile_item_revision`，`references j` PDF 段落与字段引用 | `PK(pdf_revision_id,fact_revision_id)` |
| `document_template` | `template_key s(80)`，`version_no i`，`format s(8)`，`language s(8)`，`resource_key s(255)` 发布包内资源引用，`sha256 char(64)` | `UNIQUE(template_key,version_no,language,format)` |
| `word_final` | `language_id u→resume_language`，`draft_revision_id u→draft_revision`，`version_no i`，`template_id u→document_template`，`personal_fields j` 本机填入字段快照，`asset_id? u→file_asset`，`render_task_id u→task`，`state s(24)`，`confirmed_at ts` | `UNIQUE(language_id,version_no)`，模板格式及语言与稿件一致 |
| `pdf_draft` | `word_final_id u→word_final`，`current_revision_id? u→pdf_revision`，`created_at ts` | `(word_final_id,created_at DESC,id)` |
| `pdf_revision` | `pdf_draft_id u→pdf_draft`，`revision_no i`，`template_id u→document_template`，`body j`，`layout j` 版式值，`created_at ts` | `UNIQUE(pdf_draft_id,revision_no)`，模板须与 Word 语言兼容 |
| `pdf_preview` | `pdf_revision_id u→pdf_revision`，`attempt_id u→task_attempt`，`asset_id? u→file_asset`，`state s(24)`，`page_count? i`，`issues j` 版式提示，`created_at ts` | `UNIQUE(attempt_id)`，`(pdf_revision_id,created_at DESC)` |
| `pdf_final` | `language_id u→resume_language`，`preview_id u→pdf_preview`，`version_no i`，`asset_id u→file_asset` 确认时的预览字节，`confirmed_at ts` | `UNIQUE(preview_id)`，`UNIQUE(language_id,version_no)` |
| `application` | `job_id u→job`，`applied_on date`，`channel s(120)`，`notes? text`，`deleted_at? ts`，`version i` | `(job_id,applied_on DESC,id) WHERE deleted_at IS NULL` |
| `application_file` | `application_id u→application`，`asset_id u→file_asset` 独立归档对象，`source_kind s(12)`，`source_final_id? u` 来源定稿历史标识，`source_upload_id? u` 原上传标识，`source_version_no? i`，`language? s(8)`，`format s(8)` | 对定稿和上传分别按 `(application_id,source_*_id)` 去重。定稿来源须有版本号，外部来源可无语言。来源标识保留且无外键 |
| `interview_round` | `job_id u→job`，`position? i`，`interviewed_on date`，`deleted_at? ts`，`mode s(16)`，`result s(24)`，`feedback? text`，`preparation j`，`version i` | `UNIQUE(job_id,position) DEFERRABLE` 支持事务内重排。活跃轮次顺序必填，删除时置空 |
| `interview_round_type` | `round_id u→interview_round`，`type_code s(16)`，`label s(80)` 显示名 | `PK(round_id,type_code,label)` |
| `interview_material` | `round_id u→interview_round`，`kind s(8)`，`title s(255)`，`asset_id? u→file_asset`，`current_revision_id? u→interview_text_revision`，`removed_at? ts`，`version i` | `(round_id,removed_at,id)`，有效音视频和图片须有对象，文本须有当前原文版本。上传的文本还可提供原件 |
| `interview_text_revision` | `material_id u→interview_material`，`revision_no i`，`body text`，`created_at ts` | `UNIQUE(material_id,revision_no)` |
| `review_question` | `round_id u→interview_round`，`attempt_id? u→task_attempt`，`result_pos? i`，`topic? s(160)`，`question text`，`follow_ups j`，`answer_summary? text`，`evaluation? text`，`suggested_answer? text`，`version i` | `UNIQUE(attempt_id,result_pos)`，`(round_id,id)` |
| `review_question_source` | `question_id u→review_question`，`text_revision_id u→interview_text_revision`，`start_offset i`，`end_offset i`，`follow_up_index? i` 指定追问，NULL 表示主问题 | 按 `question_id` 索引，同题同定位去重，区间校验见 §5 |
| `task` | `purpose s(32)`，`state s(24)`，`version i`，`created_at ts`，`updated_at ts` | `(state,updated_at,id)` |
| `task_unit` | `task_id u→task`，`purpose s(32)` 单元执行用途，`kind s(24)`，`target j` 发起归属及基线，`input j` 本机处理参数或在线步骤意图，`pause? j` 暂停问题及续接引用，`state s(24)`，`position i`，`result_refs? j` | `UNIQUE(task_id,position)`，服务校验目标同归属、存在且有效 |
| `task_unit_dependency` | `unit_id u→task_unit`，`depends_on_unit_id u→task_unit` | `PK(unit_id,depends_on_unit_id)`。同任务且无环 |
| `send_confirmation` | `unit_id u→task_unit`，`route j`，`manifest j`，`input_hash char(64)`，`version i`，`state s(16)`，`created_at ts`，`decided_at? ts` | `(unit_id,created_at DESC)`，每单元至多一条当前待核对或生效确认 |
| `task_attempt` | `unit_id u→task_unit`，`confirmation_id? u→send_confirmation`，`attempt_no i`，`input_hash char(64)`，`input_snapshot j` 冻结请求或可核对引用，`state s(24)`，`error_code? s(64)`，`available_at ts`，`lease_until? ts`，`lease_epoch i DEFAULT 0`，`agent_seq l DEFAULT 0`，`started_at? ts`，`finished_at? ts` | `UNIQUE(unit_id,attempt_no)`，至多一个活跃尝试，`(available_at,id) WHERE state='queued'`，`(lease_until) WHERE state='running'` |
| `evidence_round` | `task_id u→task`，`round_no i`，`call_count i DEFAULT 0`，`open_requirements j`，`evidence j`，`stop_reason? s(32)` | `UNIQUE(task_id,round_no)`，计数 0–3 |
| `tool_invocation` | `round_id u→evidence_round`，`attempt_id u→task_attempt`，`call_id u`，`tool_name s(80)`，`request_hash char(64)`，`slot? i`，`outcome s(24)`，`summary? j` 脱敏结果摘要，`result? j` 授权期间可重放结果，`created_at ts` | `UNIQUE(attempt_id,call_id)`，`UNIQUE(round_id,slot)`，已预留额度 1–3，拒绝请求的 slot 为 NULL |
| `task_event` | `task_id u→task`，`seq l`，`unit_id? u→task_unit`，`attempt_id? u→task_attempt`，`type s(32)`，`payload j` 阶段、结果引用或安全错误，`created_at ts` | `PK(task_id,seq)` |
| `task_run_entry` | `task_id u→task`，`seq l`，`unit_id? u→task_unit`，`attempt_id? u→task_attempt`，`agent_step_seq? l`，`phase s(32)`，`stage? s(64)`，`elapsed_ms? l`，`tool_name? s(80)`，`call_count? i`，`stop_reason? s(64)`，`error_code? s(64)`，`summary s(2000)`，`created_at ts` | `PK(task_id,seq)`，`UNIQUE(attempt_id,agent_step_seq)` 去重内部步骤 |
| `idempotency_record` | `operation s(120)`，`key u`，`request_hash char(64)`，`status_code? i` 处理期间为 NULL，`result_ref j` 预留标识或最终结果引用，`created_at ts` | `PK(operation,key)`，存资源引用及必要的重放元数据 |
| `file_job` | `asset_id u→file_asset` 目标文件，`source_asset_id? u→file_asset` 归档复制源，`action s(16)`，`state s(24)`，`available_at ts`，`lease_until? ts`，`lease_epoch i DEFAULT 0` 租约世代，`retry_count i`，`error_code? s(64)` 最近错误 | `UNIQUE(asset_id,action)`，`(state,available_at,id)` |
| `agent_cleanup_job` | `attempt_id u PK`，`state s(16)`，`available_at ts`，`lease_until? ts`，`lease_epoch i DEFAULT 0`，`retry_count i DEFAULT 0`，`error_code? s(64)`，`completed_at? ts` | 无外键。部分索引 `(available_at,attempt_id) WHERE state='queued'`、`(lease_until) WHERE state='running'`。仅 done 有完成时间，仅 running 有租约截止时间 |

### 3.3 Agent 库 jobfit_agent

| 表 | 物理列与字段含义 | 唯一约束或查询索引 |
| --- | --- | --- |
| `provider` | `name s(120)`，`protocol s(32)`，`endpoint s(2048)`，`retired_at? ts` | `(name,id)` |
| `provider_secret` | `provider_id u→provider`，`key_version i`，`ciphertext bytea` 含认证标签，`nonce bytea`，`updated_at ts` | `PK(provider_id)` |
| `provider_model` | `provider_id u→provider`，`label s(120)`，`upstream_model_id s(200)`，`max_input_tokens? i`，`retired_at? ts` | `(provider_id,upstream_model_id)` |
| `model_capability` | `model_id u→provider_model`，`capability s(24)`，`validation_state s(16)`，`checked_at ts`，`limits j` 能力验证边界 | `PK(model_id,capability)` |
| `model_validation_run` | `candidate_hash char(64)` 候选端点、协议和上游模型的摘要，`checks j` 验证结果及限制，`expires_at ts`，`created_at ts` | `(candidate_hash,created_at DESC)`，`(expires_at)`。保存启用时按验证 ID 和候选摘要复验 |
| `settings_command` | `operation text`，`command_id u`，`digest char(64)` 键控摘要，`result j` 无密钥回执，`created_at ts` | `PK(operation,command_id)`，保留 24 小时 |
| `route_config` | `revision_no i`，`active b`，`created_at ts` | `UNIQUE(revision_no)`，部分唯一 `(active) WHERE active` |
| `route_binding` | `config_id u→route_config`，`purpose s(32)` 默认组或任务用途，`model_id u→provider_model`，`route_snapshot j` 供应商端点、协议、上游模型与已验证限制 | `PK(config_id,purpose)`，缺少任务级绑定才按能力组解析默认模型 |
| `agent_execution` | 业务 `attempt_id u PK`，`task_id u`，`unit_id u`，`kind s(32)`，`input_hash char(64)`，`request_hash char(64)`，`request_snapshot j` 续接所需的确认标识和冻结引用，`provider_request_id? s(200)` 供应商对账标识，`send_phase s(24)`，`phase s(24)`，`seq l`，`checkpoint_ref? s(200)`，`output? j` 校验后的候选或暂停点，`error? j`，`updated_at ts` | `(task_id,unit_id)`，`(phase,updated_at)` |
| `agent_step` | `attempt_id u→agent_execution`，`seq l`，`kind s(32)`，`outcome s(24)`，`elapsed_ms l`，`tool_name? s(80)`，`call_count? i`，`stop_reason? s(64)`，`error_code? s(64)`，`summary j`，`created_at ts` | `PK(attempt_id,seq)` |
| `agent_retirement` | `attempt_id u PK`，`requested_at ts`，`purged_at? ts` | 无外键。存在即禁止该 ID 再执行。按 `requested_at WHERE purged_at IS NULL` 扫描未完成清理。完成后保留去重标记，不存材料、模型结果或检查点内容 |
| LangGraph 检查点表 | 采用固定依赖版本提供的迁移。线程以业务任务与工作流分支标识，记录节点状态、检查点及待写数据。恢复引用固定到完成的检查点 | 由库维护主键与索引。升级前在备份库验证旧检查点续接 |

## 4. 数据库设计与事务

1. 资料确认与稿件编辑。保存候选时按条目 ID 顺序加锁，复验候选和冲突版本，一次提交所选决定。稿件更新锁语言稿或 PDF 草稿行，核对当前修订后追加新行，更新指针、建议决定和业务事件。旧建议仍可读，其过期状态由基线实时比较。采纳或撤回时同时更新事实引用。PDF 首个修订继承 Word 所依据的引用，此后随其独立修订变化。撤回以段落 ID 和采纳后的内容判定逆向修改是否还能应用。
2. 投递与定稿。Word 确认先保存快照，再从同一快照重试渲染。PDF 确认复验当前修订、预览可交付和对象状态，保留原 PDF 字节。投递先把所选的新文件复制到本次归档对象并校验摘要，再锁职位事务性提交归档、投递记录和首次状态变化。只登记日期、渠道等事实时可直接完成。更正时可保留选中的旧归档 ID，再切换新增归档及普通字段。删除投递时对记录作删除标记并回收该记录拥有的文件，职位进度由用户维护。
3. 任务与进度。调度器用 `FOR UPDATE SKIP LOCKED` 领取队列行，增加租约世代。旧调度器提交时校验世代。先查 Agent 的原尝试再判断是否重派。仅能确认未提交在线请求或取得明确失败时自动恢复相应步骤。外发结果无法确认时进入 `unknown`。接收结果锁尝试和目标，同事务去重、写结果及追加事件。重放失败的旧目标或乱序结果只记录诊断。任务事件序号在任务锁内分配。
4. 文件与删除。文件写入、绑定和回收遵循 §4.1。删除简历时清理工作区、应用内定稿、其输入载荷与关联检查点，撤销任务授权。投递归档有自己的对象键。删除面试原媒体撤销后续读取与发送权限，问题仍归该轮。已引用的文本修订保留到最后一个定位解除。
5. 访问与恢复。业务库 Flyway 和 Agent 库迁移账户独立，运行账户没有跨库凭据。模型 Key 用带认证加密保存，主密钥置于数据库外，密文记录密钥版本。原文、工具结果和检查点按业务归属保护，撤销授权时清除可重放的工具结果，日志只记标识、计数和错误码。业务修订、定稿和投递按用户删除动作保留，临时对象按回收任务清除。联合备份需记录同一恢复点的两库备份和对象清单，恢复时核验有效对象哈希、停发未核实尝试，再恢复调度。

### 4.1 文件写入、绑定和回收

`state` 记录对象是否可用。业务归属由照片、导入来源、面试素材、预览、定稿及投递归档等记录的外键确定。一个文件可以同时由 PDF 预览和 PDF 定稿持有。释放预览时仍须保留定稿所用的文件。

| 操作 | 持久化与并发规则 |
| --- | --- |
| 接收上传 | Java 流式接收到受控临时文件，校验类型、长度并计算 SHA-256。以用途和内容摘要识别同一上传。预先在短事务中登记幂等键、文件 ID、不含原文件名的唯一对象键及 `staging` 记录，随后写私有桶。请求结束清理本机临时文件 |
| 完成写入 | `finalize` 核对对象长度和 SHA-256。缺少可信摘要时流式读回校验。通过后同事务写 `ready`、暂存到期时间和成功响应。上传返回的 `File.id` 即业务请求中的 `fileId`。到期时间由服务端暂存策略指定 |
| 绑定与过期 | 绑定方锁定文件行，复核用途、状态和期限，在创建有效业务引用的同一事务清空 `expires_at`。回收方锁同一行，重新检查期限、所有有效引用和进行中的任务占用。若回收先提交，后续绑定返回 409，客户端重新上传 |
| 归档投递 | 创建归档任务时锁定并校验源文件的状态、用途和期限，登记任务占用并固定长度和摘要，为每个新增文件预留独立目标 ID 和键，写入任务输入。MinIO 在存储端复制到目标键。复制期间保留源对象。核验所有目标后，在同一事务复验投递版本、发布归档、清空目标暂存期限并释放任务占用。发生冲突时保留原投递并回收未采用的副本 |
| 解除引用 | 删除或替换时先撤销相应访问权限，解除业务引用。最后一处有效引用和任务占用释放时，在同一事务标记 `pending_delete` 并登记 `delete`。此状态禁止新增引用。已进入回收的文件不可下载 |
| 执行回收 | 工作进程领取租约后复核引用，按原键删除。确认对象已不存在即可标记 `deleted`。存储不可达时保留 `pending_delete`，在原任务上退避重试。只有持有当前租约世代的工作进程可提交结果 |

数据库事务只覆盖本机记录更新。MinIO 写入、复制、校验和删除在事务外执行。文件操作预登记时在同一事务创建对应的文件任务。相同幂等键的并发请求只允许一个写入者。待处理时返回 `409 FILE_IN_PROGRESS`，输入变化返回 `409 IDEMPOTENCY_CONFLICT`。

若进程在写入后中断，恢复时先按原键检查对象。内容一致时补交数据库状态，确认缺失时从原复制源或客户端重传的同一内容恢复。源字节不可用时保留失败原因并等待重传。摘要不符的对象标记为 `failed` 并隔离回收，禁止覆盖已发布对象。定期扫描租约过期的任务、滞留的 `staging` 记录和到期的未绑定文件。终止归档时释放源、目标占用并回收无引用副本。

### 4.2 简历删除与执行载荷清理

1. Java 创建关联尝试和删除简历时先锁同一简历行，创建方复验目标仍有效。删除方先按简历、语言、会话和 PDF 草稿追溯全部在线尝试，含历史重试、暂停及续接。以 attempt_id 插入 agent_cleanup_job，主键冲突保留原进度。本机渲染由文件流程处理。清理登记、撤权、清除本地输入快照、确认清单、补查结果、暂停内容和工作区在同一事务提交，失败全部回滚。仅保留去敏诊断，避免事件、幂等响应和日志保留原文。
2. 业务库领取到期或租约过期的清理行，递增 lease_epoch 后提交。RPC 在事务外执行。按 attempt_id、running 状态和领取世代条件更新，旧工作进程无法覆盖完成回执。恢复时同时扫描未完成队列，详见[详细设计 §8.3](8-Job-Fit%20系统详细设计.md)。
3. Python 对提交、续接、写回和清理按同一尝试 ID 取事务级互斥锁，即使 agent_execution 尚不存在也须串行。先提交 agent_retirement，再停止相关写入。清理时先释放本尝试的检查点引用，保留定位共享线程所需的最小关联，待所有持有者进入清理且写入停止后清除检查点、待写数据及关联大对象。不得等待其他持有者先取得完成回执。先删 agent_step 再删 agent_execution，核验无残留后写 purged_at。检查点清理中断时可按原线程重新核验。标记与联合备份一并恢复。

## 5. 数据字典与取值

| 字段或字段族 | 允许值与语义 |
| --- | --- |
| `language`、`language_hint` | 语言为 `zh-CN` 或 `en`。提示可另为 `ask`（需本人选择），未分析为 NULL。双语由两个语言单元表示 |
| 资料 `kind` | `identity` 个人信息，`summary` 简介，`work` 工作和实习，`education` 教育，`project` 项目，`skill` 技能，`portfolio` 作品，`certification` 资格，`language` 语言，`course` 课程，`award` 荣誉，`test` 测试，`publication` 出版，`patent` 专利，`volunteer` 志愿者，`organization` 组织，`career_break` 职业间隔，`reference` 推荐，`proper_name` 专名 |
| 资料 `data` 与展示配置 | 各类按 `schema_version` 校验。个人信息可含 `nameZh`、`nameEn`、`contacts[]`、`links[]`，各联络项保留稳定 ID。可复用经历用 `title`、可选 `organization`、`startMonth`、`endMonth` 及 `facts[]`，月份为 YYYY-MM 且结束月不早于开始月。技能可用 `label`、`detail`。专名含 `original`、可选 `translated` 和 `confirmed`。展示配置用 `contactIds[]`、`linkIds[]` 与姓名显示选择 |
| 导入与来源 | 决定 `add/supplement/replace/skip`。来源 `local/ocr/manual/paste`，资料修订来源 `manual/import/confirmed_fact`。定位可用 `page`、`paragraph`、`slide`、`sheet`、`cellRange` 及文字区间。页、段、幻灯片从 1 计数，工作表用名称 |
| 导入状态 | 批次 `open/review/done/discarded`。来源 `pending/processing/ready/partial/failed/skipped`。单元 `pending/needs_ocr/ready/failed/skipped`。候选 `pending/saved/skipped/invalidated` |
| 岗位要求 `category` | `required/responsibility/preferred/unclear`，存疑时保留原文和 `needs_review=true` |
| 稿件 `body`、建议 `patch` | `body.sections[]` 含稳定段落 ID、标题、正文与顺序。补丁按目标段落 ID 保存 `before`、`after`，可含段落顺序及版式差异。稿件来源 `initial/manual/accepted/reverted`。建议决定 `pending/accepted/rejected/reverted`，过期为派生状态。消息角色 `user/assistant`，轮次意图 `revise/regenerate/compress` |
| 文档与文件 | 格式 `docx/pdf`。文件 `staging/ready/pending_delete/deleted/failed`，定稿渲染和预览 `queued/running/ready/failed`。暂存文件用途 `import/photo/interview/application_external/generated`。投递文件格式可为 `doc/docx/pdf`。预览问题含页、区域、严重度 `warning/blocking`。布局存模板支持的参数及单位，如字号 pt 和页边距 mm |
| 职位 `status` | `not_applied/applied/interviewing/offer/rejected/withdrawn` |
| 面试字段 | 类型 `hr/technical/ai/business/comprehensive/custom`，形式 `online/offline/asynchronous`，结果 `pending/passed/failed`。素材 `audio/video/text/image`，图片可保存在轮次中，分析入口支持音视频和文本。准备项含 `strengths[]`、`practice[]`、`nextSteps[]`。追问为有序文本数组。题目可带本人回答摘要、AI 评价与建议回答，后两者作为复盘辅助内容 |
| 文本区间 | `start_offset` 含本位，`end_offset` 不含末位，按冻结原文的 Unicode 码点从 0 计数。要求 `0 <= start < end <= length`。Java 与浏览器按码点和 UTF-16 下标换算 |
| 任务用途 `purpose` | `import_parse/ocr/import_extract/job_analyze/evidence_lookup/resume_generate/resume_revise/chat_compress/chat_recall/pdf_adjust/word_render/pdf_render/interview_media/interview_text/application_archive`。混选面试素材的任务可用 `interview_review`，其单元按 `interview_text/interview_media` 路由 |
| 任务与尝试状态 | 任务和单元 `awaiting_confirmation/queued/running/awaiting_input/awaiting_review/completed/failed/unknown/skipped/cancelled`。尝试只用 `queued/running/awaiting_input/completed/failed/unknown/cancelled`。部分成功从单元读出。确认 `pending/confirmed/skipped/revoked` |
| 授权 `route`、`manifest` 和 `input_hash` | 路由保存配置修订、供应商、端点、协议、模型及上游模型标识。清单含归属、材料类型、具体修订、可读字段或范围和哈希。输入哈希为 Java 冻结的规范化输入及路由清单的 SHA-256，通过 RPC 传递 |
| 任务归属与单元 | `target` 至少保存 `kind` 与 `id`，依用途附 `revisionId`、`language`、`sessionId` 或 `roundId`。单元可为 `batch/file/page/analysis/language/turn/render/material/archive`，单元的前置依赖必须属于同任务。归档新投递时可预留 ID，完成前列表不可见 |
| `tool_invocation` | 已受理执行 `reserved/succeeded/no_match/failed`，执行前拒绝 `rejected`。结果摘要仅保留数量、已授权证据标识及原因 |
| 模型能力与路由 | 能力 `text/structured_output/tool_calling/ocr/audio/video`，验证 `unverified/passed/failed`。路由默认组 `default_text/default_multimodal`，另可按在线任务用途覆盖。API Key 只返配置状态 |
| 文件流水 | `action` 为 `finalize/copy/delete`，仅 `copy` 要求指定不同于目标的源文件。归档目标用途为 `generated`。状态 `queued/running/done/failed`。文件哈希用 64 位小写十六进制表示 |
| 跨库清理 | agent_cleanup_job.state 取 queued、running、done。202 或失败回到 queued，204 才能进入 done。agent_retirement.purged_at 为空表示已禁用且尚未完成清理 |

普通业务状态和枚举用 `CHECK`，状态迁移及 JSON 结构在服务层按用途校验。首版证据检索先限定授权修订，再对规范化标题、关键词和事实文本做本地匹配。现有查询索引围绕业务归属、列表、回放和调度，检索量增长后可依据脱敏样本的查询计划增加专用索引。

## 6. 任务与记录的生效规则

- 批次返回改选来源时保留身份。补录追加文字修订。来源移除或替换时撤销受影响的待发送确认，并把未应用候选标为 `invalidated`。候选的原文引用始终指向提取时的修订。
- 每个线上步骤保存自己的用途、输入和发送确认。一个任务可先分析 JD，再补查，最后分两种语言生成。依赖未满足时单元不领取。只跳过缺口可继续生成。跳过发送或取消前置分析时阻止依赖它的生成。局部失败保留已成功单元及其产物。
- 暂停问题、答案和恢复引用随任务保存。确认补充事实时在同一事务校验目标资料修订、写事实及推进任务。外发阶段另按新增材料确认。任务运行明细记录实际步骤、耗时、次数、结束原因和错误码。进度重放用 `task_event`，步骤历史用 `task_run_entry`。
- 问题合并只在同一轮进行。合并时为仍适用的主问题和追问重映射原文定位，以新追问下标保存。职位汇总按规范化题干分组，展示每条实际问题和轮次。删除空轮次时保留历史任务归属，归档与查询按活跃轮次过滤。
- 头像和简历照片分别引用个人照片。归档仍是头像的照片时同步清除头像指针。已被简历引用的照片保留到其引用解除，历史定稿继续使用确认时的文件。

## 7. 数据验收

- 用两条会话同时采纳不同建议验证版本冲突，并检查原消息与旧建议可查。
- 在导入核对时修改冲突条目，验证旧确认无法覆盖新事实。更新资料后检查草稿来源提示，下载旧 Word 并校验摘要一致。
- 让绑定与到期清理同时操作一个文件，验证只发生一种结果。释放共享对象的 PDF 预览后，定稿仍可下载。
- 模拟复制后进程退出、删除应答丢失和校验不一致，验证复用原目标、回收可重试、错误副本无法发布。
- 模拟 MinIO 上传完成、数据库未提交，再重试定稿及投递。重复投递请求只产生一条记录。删除简历后能读取投递归档。
- 逐一重启两端，验证暂停续接、SSE 回放及原尝试查询。重复工具调用保留原额度，达到三次后拒绝发起第四次。
- 复盘合并问题后仍可跳到各条冻结原文。删除音视频对象后能查已整理结果，迟到尝试不能新增结果。
- 删除时模拟入队失败，验证业务删除回滚。模拟租约过期和旧进程回写，验证完成记录不回退。扫描两个库及 LangGraph 残留，确认只有去敏记录保留，其他简历和独立归档不受影响。
