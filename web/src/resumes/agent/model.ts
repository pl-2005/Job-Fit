import type { ModelRoute } from '../../shared/SendRoute'

export const steps = {
  global_chat:'全局对话', resume_revise:'对话改稿', chat_compress:'压缩上下文', pdf_adjust:'调整 PDF',
  job_analyze: '分析 JD', evidence_lookup: '匹配证据', resume_generate: '生成初稿',
}
export const categories = {
  required: '明确要求', responsibility: '主要职责', preferred: '加分项', unclear: '存疑项',
}
export const labels = { 'zh-CN':'中文', en:'英文' }
export type Purpose = keyof typeof steps
export type Language = keyof typeof labels
export type Analysis = {
  id: string; jdRevisionId: string; languageHint: Language | 'ask'
  requirements: {
    id: string; category: keyof typeof categories; quote: string; needsReview: boolean
    locator: { startOffset: number; endOffset: number }
    evidence: {itemId: string; revisionId: string; explanation: string}[]
    gap: string | null
  }[]
}
export type Draft = {
  id: string; revisionNo: number; sourceChanged: boolean
  body: {sections: {id: string; title: string | null; text: string}[]}
  gaps: {reason: string; requirementId: string | null}[]
}
export type Preview = {
  id: string; unitId: string; version: number; inputHash: string; route: ModelRoute
  materials: {id: string; label: string; previewText: string; kind: string}[]
}
export type RunLog = {items: {seq: string; summary: string; toolName: string | null; stopReason: string | null}[]}
