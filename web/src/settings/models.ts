export const protocols = {
  openai_responses: { label: 'OpenAI Responses', endpoint: 'https://api.openai.com/v1', path: '/responses' },
  openai_chat_completions: { label: 'OpenAI Chat Completions', endpoint: 'https://api.openai.com/v1', path: '/chat/completions' },
  anthropic_messages: { label: 'Anthropic Messages', endpoint: 'https://api.anthropic.com/v1', path: '/messages' },
} as const

export const capabilityNames = {
  text: '文本', structured_output: '结构化输出', tool_calling: '工具调用', ocr: '视觉识别 / OCR',
  audio: '音频', video: '视频',
}
/** 能力用途说明，用于标签悬停提示。 */
export const capabilityDescriptions = {
  text: '纯文本处理', structured_output: '结构化结果',
  tool_calling: '工具补查', ocr: '图片文字识别',
  audio: '音频分析', video: '视频分析',
} as const satisfies Record<keyof typeof capabilityNames,string>
/** 当前支持在线验证的能力。 */
export const verifiableCapabilities = ['text','structured_output','tool_calling','ocr','audio','video'] as const
export const taskNames = {
  import_extract: '提取资料候选', ocr: '扫描页识别', job_analyze: '分析岗位描述',
  evidence_lookup: '补查经历证据', resume_generate: '生成简历', global_chat: '全局对话', resume_revise: '修改简历草稿',
  chat_compress: '压缩会话', chat_recall: '召回上下文', pdf_adjust: '调整 PDF 排版',
  interview_text: '整理面试文本', interview_media: '分析面试音视频',
}
/** 任务所属业务模块，用于设置抽屉按模块分组展示。 */
export const taskModules = {
  import_extract: '我的资料', ocr: '我的资料',
  job_analyze: '简历工作台', evidence_lookup: '简历工作台', resume_generate: '简历工作台',
  global_chat: '简历工作台', resume_revise: '简历工作台', chat_compress: '简历工作台', chat_recall: '简历工作台',
  pdf_adjust: '简历工作台',
  interview_text: '面试复盘', interview_media: '面试复盘',
} as const satisfies Record<keyof typeof taskNames,string>
export type Protocol = keyof typeof protocols
export type Capability = keyof typeof capabilityNames
export type Task = keyof typeof taskNames
export type Group = 'default_text' | 'default_multimodal'
export type Purpose = Task | Group
export type Provider = {
  id: string; name: string; endpoint: string; protocol: Protocol; keyConfigured: boolean
}
export type Check = { kind: Capability; state: 'passed' | 'failed' | 'unverified'; checkedAt: string | null }
export type Model = {
  id: string; providerId: string; label: string; upstreamModelId: string; maxInputTokens: number | null
  capabilities: Check[]
}
export type CatalogModel = { id: string; label: string; maxInputTokens: number | null }

export const megaInputTokens = 1_000_000

export function tokenLabel(n: number) {
  if (n >= 1_000_000 && n % 1_000_000 === 0) return n / 1_000_000 + 'M'
  if (n >= 1000 && n % 1000 === 0) return n / 1000 + 'K'
  return String(n)
}

export function addModels(draft: Draft, provider: DraftProvider, selected: CatalogModel[]): Draft {
  const next = updateProvider(draft,provider)
  const additions = selected.map(({id,label,maxInputTokens}) => ({
    id:crypto.randomUUID(), providerId:provider.id, upstreamModelId:id, label, maxInputTokens, capabilities:[],
  }))
  return {...next, models:[...next.models,...additions]}
}

export type Binding = { purpose: Purpose; modelId: string }
export type Settings = {
  activeRevision: number | null
  providers: Provider[]
  models: Model[]
  bindings: Binding[]
  capabilitiesByPurpose: { purpose: Task; requires: Capability[] }[]
}

export type DraftProvider = Provider & { apiKey?: string }
// A validation run is tied to one capability so unchecking it can drop that run.
export type ValidationRun = { id: string; kind: Capability }
export type DraftModel = Model & { validationIds?: string[]; runs?: ValidationRun[] }
/** 页面内存中的设置草稿，暂存待提交密钥和模型验证凭据。 */
export type Draft = Omit<Settings, 'providers' | 'models'> & { providers: DraftProvider[]; models: DraftModel[] }

export const groups: { purpose: Group; name: string; requires: Capability[] }[] = [
  { purpose: 'default_text', name: '默认文本模型', requires: ['text','structured_output'] },
  { purpose: 'default_multimodal', name: '默认视觉模型', requires: ['ocr'] },
]

export function usable(model: Model, needs: Capability[]) {
  return needs.every(kind => model.capabilities.some(c => c.kind === kind && c.state === 'passed'))
}

/** 仍需测试的能力：未测试或未通过，已通过的项不重复测试。 */
export function pendingCapabilities(checks: Check[]) {
  return verifiableCapabilities.filter(kind =>
    !checks.some(check => check.kind === kind && check.state === 'passed'))
}

export function modelName(settings: Settings, id?: string) {
  const m = settings.models.find(row => row.id === id)
  return m ? m.label + ' · ' + settings.providers.find(p => p.id === m.providerId)?.name : '未配置'
}

export function bound(settings: Settings, purpose: Purpose) {
  return settings.bindings.find(b => b.purpose === purpose)?.modelId
}

/** 优先采用任务专属绑定。OCR 回退到默认视觉模型，面试音视频没有默认回退。 */
export function effective(settings: Settings, purpose: Purpose) {
  const id = bound(settings,purpose)
  if (id || purpose === 'interview_media' || purpose.startsWith('default_')) return id
  return bound(settings, purpose === 'ocr' ? 'default_multimodal' : 'default_text')
}

/** 连接协议、地址或密钥变化后，清除该供应商模型的旧验证记录。 */
export function updateProvider(draft: Draft, provider: DraftProvider) {
  const previous = draft.providers.find(p => p.id === provider.id)
  const invalidate = previous && (previous.protocol !== provider.protocol ||
    previous.endpoint !== provider.endpoint || previous.apiKey !== provider.apiKey)
  return {
    ...draft, providers: upsert(draft.providers,provider),
    models: draft.models.map(m => invalidate && m.providerId === provider.id
      ? { ...m, capabilities: [], validationIds: [], runs: [] } : m),
  }
}

export function upsert<T extends {id: string}>(rows: T[], value: T) {
  return rows.some(row => row.id === value.id)
    ? rows.map(row => row.id === value.id ? value : row) : [...rows, value]
}

export function withoutModels(draft: Draft, ids: string[]): Draft {
  return { ...draft, models: draft.models.filter(m => !ids.includes(m.id)),
    bindings: draft.bindings.filter(b => !ids.includes(b.modelId)) }
}

export function providerInput({ id, name, endpoint, protocol, apiKey }: DraftProvider) {
  return { id, name, endpoint, protocol, apiKey }
}

/** 将草稿转换为生效请求，携带基线版本及验证 ID 供后端复核。 */
export function enableInput(draft: Draft) {
  return {
    expectedActiveRevision: draft.activeRevision,
    providers: draft.providers.map(providerInput),
    models: draft.models.map(({ capabilities, runs, ...model }) => model),
    bindings: draft.bindings,
  }
}
