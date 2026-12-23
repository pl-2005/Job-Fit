import { useQuery } from '@tanstack/react-query'
import { readPages, type Asset } from '../../shared/api'
import type { Draft, Language } from '../agent/model'

export type Format='docx'|'pdf'
export type Template={id:string;key:'single'|'columns'|'english'|'classic';language:Language;format:Format}
export const names={single:'简洁单栏',columns:'双栏技能版',english:'英文单栏',classic:'经典 Word'}
type Output={id:string;state:'queued'|'running'|'ready'|'failed';file:(Asset & {sha256:string})|null}
export type Version=Output & {format:Format;language:Language;versionNo:number;resumeId:string;resumeTitle:string
  renderTaskId:string|null;confirmedAt:string}
export type PdfHeader={name:string;lines:string[];showPhoto:boolean;photoId?:string|null}
export type Sheet={id:string;wordFinalId:string;revisionId:string;revisionNo:number;templateId:string
  body:Draft['body'];header:PdfHeader;hasPhoto:boolean
  layout:{margin:number;font:number;gap:number;lineHeight:number;headingScale:number;nameScale:number}}
export type Preview=Output & {revisionId:string;pageCount:number|null;taskId:string
  issues:{severity:'warning'|'blocking';area:string;message:string;page:number|null}[]}
export const rendering=(row:Output)=>row.state==='queued'||row.state==='running'
export function useTemplates(language:Language,format:Format) {
  return useQuery({queryKey:['templates',language,format],
    queryFn:()=>readPages<Template>('/templates?language='+language+'&format='+format)})
}
export function download(url:string,name:string) {
  const a=document.createElement('a')
  a.href=url
  a.download=name
  a.click()
}
