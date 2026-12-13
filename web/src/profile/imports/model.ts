import type { Asset } from '../../shared/api'
import type { Fields, Kind } from '../model'

type Locator = { page?: number; paragraph?: number; slide?: number; sheet?: string; cellRange?: string }
export type Unit = { id: string; version: number; locator: Locator; text: string | null
  state: 'ready' | 'failed' | 'skipped' | 'needs_ocr'; error?: { message: string } }
export type Source = { id: string; asset?: Asset; pastedText?: string; units: Unit[] }
export type Batch = { id: string; version: number; state: 'open' | 'review' | 'done' | 'discarded'; sources: Source[] }
export type Decision = 'add' | 'supplement' | 'replace' | 'skip'
/** 供用户核对的提取结果，包含建议值、匹配的旧值和原文定位。 */
export type Candidate = {
  id: string; version: number; kind: Kind; disposition: 'pending' | 'invalidated' | 'saved' | 'skipped'
  extracted: Fields; corrected: Fields | null; oldValue: Fields | null; conflictRevisionId: string | null
  decision: Decision | null; fieldPaths: string[]
  sources: { unitId: string; locator: Locator; textRevisionId: string }[]
}

export function position(loc: Locator) {
  if (loc.page) return '第 ' + loc.page + ' 页'
  if (loc.slide) return '幻灯片 ' + loc.slide
  if (loc.sheet) return loc.sheet + ' · ' + loc.cellRange
  return '第 ' + loc.paragraph + ' 段'
}

export function sourceName(source: Source, index: number) {
  return source.asset?.name ?? '粘贴文本 ' + (index + 1)
}

export const activeBatch = 'jobfit.activeImport'
export const importUrl = (id: string) => '#/imports/' + id
export const reviewUrl = (id: string) => importUrl(id) + '/review'
