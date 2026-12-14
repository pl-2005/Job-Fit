import type { Defaults } from '../profile/model'

export const languages = { zh: '中文', en: '英文', both: '中英文' }
export type Language = keyof typeof languages
export type Resume = {
  id: string; version: number; jobId: string | null; title: string; photoId: string | null
  itemIds: string[]; displayOptions: Defaults; updatedAt: string
  analysisId: string | null
  branches: {id: string; language: 'zh-CN' | 'en'; revisionId: string | null; revisionNo:number|null; sourceChanged: boolean
    latestTaskUnit: {taskId: string; unitId: string; state: string} | null}[]
}

export function languageOf(resume: Resume): Language {
  return resume.branches.length === 2 ? 'both' : resume.branches[0].language === 'en' ? 'en' : 'zh'
}

export function languageCodes(choice: Language) {
  return choice === 'both' ? ['zh-CN','en'] : [choice === 'en' ? 'en' : 'zh-CN']
}
