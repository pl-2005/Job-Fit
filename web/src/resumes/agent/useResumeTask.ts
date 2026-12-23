import { useEffect, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { writer } from '../../shared/api'
import { useTask, type Task } from '../../shared/useTask'
import type { Preview, Purpose } from './model'

type Command =
  | {kind:'start'; purpose:Purpose; params:object}
  | {kind:'decide'; previews:Preview[]; action:'confirm'|'skip'}
  | {kind:'act'; unitId:string; action:string; answers?:object[]; expectedConfigRevision?:number}

export function useResumeTask(resumeId:string, fallback?:string, sessionId?:string) {
  const key = 'resume-task:'+resumeId
  const [savedId,setId] = useState(() => localStorage.getItem(key) || fallback)
  const [dismissedSupplement,setDismissedSupplement] = useState<string>()
  const id = sessionId ? fallback : savedId
  const cache = useQueryClient()
  const task = useTask(id)
  const current = task.data
  const [write] = useState(writer)
  const command = useMutation({
    mutationFn:async (c:Command) => {
      if (c.kind==='start') return write<Task>('/tasks','POST',{purpose:c.purpose,resumeId,...c.params})
      if (c.kind==='act') return write<Task>('/tasks/'+id+'/units/'+c.unitId+'/actions','POST',{
        expectedVersion:current!.version,action:c.action,answers:c.answers,expectedConfigRevision:c.expectedConfigRevision,
      })
      let result = current!
      for (const p of c.previews) {
        result = await write<Task>('/confirmations/'+p.id+'/decision','POST',{
          expectedVersion:p.version,inputHash:p.inputHash,action:c.action,
        })
        cache.setQueryData(['task',result.id],result)
      }
      return result
    },
    onSuccess: result => {
      if (result.purpose==='evidence_lookup') void cache.invalidateQueries({queryKey:['profile']})
      cache.setQueryData(['task',result.id],result)
      if (!sessionId) {
        localStorage.setItem(key,result.id)
        setId(result.id)
      }
    },
    onError: () => {
      void cache.invalidateQueries({queryKey:['model-route']})
      if (id) void task.refetch()
      void cache.invalidateQueries({queryKey:['jobs']})
      void cache.invalidateQueries({queryKey:['resumes']})
    },
  })
  const active = !!current?.units.some(u=>u.state==='running' || u.state==='queued')
  useEffect(() => {
    if (!current) return
    if (active) {
      if (current.purpose==='resume_generate' && current.units.some(unit=>unit.state==='completed'))
        void cache.invalidateQueries({queryKey:['resumes','work',resumeId]})
      return
    }
    if (sessionId) {
      void cache.invalidateQueries({queryKey:['chat']})
      return
    }
    void cache.invalidateQueries({queryKey:['resumes']})
    void cache.invalidateQueries({queryKey:['analysis',resumeId]})
  },[current,active,cache,resumeId,sessionId])

  return {
    current, previews:task.previews, busy:command.isPending, active, error:command.error?.message || task.error?.message,
    dismissedSupplement, setDismissedSupplement,
    close:(forget=false)=>{
      command.reset()
      if (forget && !sessionId) { localStorage.removeItem(key);setId(undefined) }
    },
    start:(purpose:Purpose,params:object)=>command.mutate({kind:'start',purpose,params}),
    decide:(previews:Preview[],action:'confirm'|'skip')=>command.mutate({kind:'decide',previews,action}),
    act:(unitId:string,action:string,answers?:object[],expectedConfigRevision?:number)=>
      command.mutate({kind:'act',unitId,action,answers,expectedConfigRevision}),
  }
}
