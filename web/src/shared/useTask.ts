import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { read } from './api'
import type { ModelRoute } from './SendRoute'

export type Task = {
  id: string; state: string; pendingConfirmationIds: string[]
  version: number; purpose: string; outcome: string | null
  lastEventId: string | null; units: { id: string; state: string; target: { id?:string; language?: 'zh-CN' | 'en' }
    waitingFor?: {reason:string;questions:{id:string;prompt:string;requirementIds:string[]}[]}
    purpose: string; route?: ModelRoute; allowedActions: string[]; error?: { message: string } }[]
}

export type LiveItem = { title:string; text:string }
type Frame = { taskId:string; unitId:string; attemptId:string; items:LiveItem[] }

// Only final state belongs in the query cache. Live text is scoped to the current subscription.
export function useTask(id?: string) {
  const cache = useQueryClient()
  const [frames,setFrames] = useState<Record<string,Frame>>({})
  const task = useQuery({
    queryKey: ['task',id], enabled: !!id, queryFn: () => read<Task>('/tasks/' + id),
    refetchInterval: q => q.state.data?.units.some(u=>['queued','running'].includes(u.state)) ? 4000 : false,
  })
  const after = task.data?.lastEventId
  const active = ['queued','running'].includes(task.data?.state ?? '')
  useEffect(() => {
    setFrames({})
    if (!active || !id || !after) return
    const source = new EventSource('/api/v1/tasks/' + id + '/events?after=' + after)
    source.addEventListener('state', e => {
      if (BigInt(e.lastEventId) > BigInt(after)) void cache.invalidateQueries({ queryKey: ['task',id] })
    })
    source.addEventListener('preview', e => {
      const frame:Frame = JSON.parse(e.data)
      if (frame.taskId===id) setFrames(previous=>({...previous,[frame.unitId]:frame}))
    })
    // EventSource reconnects with the last durable state ID. The server replays active previews.
    source.onerror = () => { void cache.invalidateQueries({ queryKey: ['task',id] }) }
    return () => source.close()
  }, [id,after,active,cache])
  const previews:Record<string,LiveItem[]> = {}
  for (const unit of task.data?.units ?? []) {
    const frame = frames[unit.id]
    if (active && unit.state==='running' && frame?.taskId===id && frame.items.length)
      previews[unit.id]=frame.items
  }
  return {...task,previews}
}
