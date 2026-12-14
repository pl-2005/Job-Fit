import { useQuery } from '@tanstack/react-query'
import { readPages, type Asset } from '../shared/api'

export type Filed = {
  id:string; version:number; channel:string; appliedOn:string; notes:string|null
  files:{id:string; sourceKind:string; finalId:string|null; language:string|null; versionNo:number|null; file:Asset}[]
}
export const types={hr:'HR 面',technical:'技术面',ai:'AI 面',business:'业务或主管面',comprehensive:'综合面'}
export const modes={online:'线上',offline:'线下',asynchronous:'异步录制'}
export const results={pending:'待反馈',passed:'通过',failed:'未通过'}
export const prep={strengths:'表现好的地方',practice:'需要练习',nextSteps:'下一步行动'}
export type Round={
  id:string; version:number; position:number; interviewedOn:string|null
  types:({code:keyof typeof types}|{code:'custom';label:string})[]
  mode:keyof typeof modes; result:keyof typeof results; feedback:string|null
  preparation:Record<keyof typeof prep,string[]>; materialCount:number; questionCount:number
}
export type Material={
  id:string;version:number;kind:string;title:string;file:Asset|null;textRevisionId:string|null
  analysis:{taskId:string;unitId:string;state:string;resultCount:number;error:{message:string}|null}|null
}
export type Source={textRevisionId:string;locator:{startOffset:number;endOffset:number};followUpIndex:number|null}
export type Question={
  id:string;version:number;topic:string|null;question:string;followUps:string[]
  answerSummary:string|null;evaluation:string|null;suggestedAnswer:string|null;sources:Source[]
}
export type Group={key:string;question:string;occurrences:{roundId:string;questionId:string;position:number;interviewedOn:string|null}[]}
export const options=(labels:Record<string,string>)=>Object.entries(labels).map(([value,label])=>({value,label}))
export const roundTitle=(r:Round)=>'第 '+r.position+' 轮 · '+r.types.map(t=>t.code==='custom'?t.label:types[t.code]).join('、')
export const fields=Object.keys(prep) as (keyof typeof prep)[]
export const lines=(text?:string)=>text?.split('\n').map(s=>s.trim()).filter(Boolean)??[]
export function useRows<T>(path:string) {
  return useQuery({queryKey:['applications',path],queryFn:()=>readPages<T>(path)})
}
