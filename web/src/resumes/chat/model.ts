import { useInfiniteQuery } from '@tanstack/react-query'
import { read } from '../../shared/api'
import type { PdfHeader } from '../documents/model'
import type { Draft } from '../agent/model'

type Section = Draft['body']['sections'][number]
export type Session = {
  id:string; targetKind:string; targetId:string; title:string; updatedAt:string; hasUnreadReply:boolean
  latestTurn:{taskId:string;state:string}|null
}
export type Line = {
  id:string;turnId:string;role:'user'|'assistant';modelName?:string|null;text:string;seq:string
  editStatus:'AVAILABLE'|'UNAVAILABLE'|'WORKSPACE_HISTORY'
}
export type Suggestion = {
  layoutChange?:{before:Record<string,number>;after:Record<string,number>
    headerBefore?:PdfHeader|null;headerAfter?:PdfHeader|null;templateBefore?:string|null;templateAfter?:string|null}|null
  id:string;state:'pending'|'stale'|'accepted'|'reverted'|'rejected'
  patches:{sectionId:string;before:Section|null;after:Section|null;beforePosition?:number;afterPosition?:number}[]
}
export type Turn = {
  id:string;taskId:string;intent:string;requestText:string;baseRevisionId:string;state:string
  workspace?:{
    state:'pending'|'applied'|'rejected'|'undone'
    labels:string[]
    writes:{name:string;id?:string|null;values:Record<string,unknown>}[]
    canUndo:boolean
    taskIds:string[]
    targets:Record<string,string>
  }|null
  suggestions:Suggestion[];context:{recallStatus:string}
}
type Page<T> = {items:T[];nextCursor:string|null}
export function usePages<T>(path:string,watch=false) {
  const query=useInfiniteQuery({
    queryKey:['chat',path],initialPageParam:'',
    queryFn:({pageParam})=>read<Page<T>>(path+(path.includes('?')?'&':'?')+'limit=20'+(pageParam?'&cursor='+pageParam:'')),
    getNextPageParam:page=>page.nextCursor,
    refetchInterval:watch?5000:false,
  })
  return {...query,rows:query.data?.pages.flatMap(p=>p.items) ?? []}
}
