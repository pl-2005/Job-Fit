import { useEffect } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { read } from './api'

export type Task = {
  id: string; state: string; pendingConfirmationIds: string[]
  lastEventId: string | null; units: { error?: { message: string } }[]
}

// Events only trigger a fresh snapshot. Polling also covers proxies that buffer SSE.
export function useTask(id?: string) {
  const cache = useQueryClient()
  const task = useQuery({
    queryKey: ['task',id], enabled: !!id, queryFn: () => read<Task>('/tasks/' + id),
    refetchInterval: q => ['queued','running'].includes(q.state.data?.state ?? '') ? 4000 : false,
  })
  const after = task.data?.lastEventId
  const active = ['queued','running'].includes(task.data?.state ?? '')
  useEffect(() => {
    if (!active || !id || !after) return
    const source = new EventSource('/api/v1/tasks/' + id + '/events?after=' + after)
    source.addEventListener('state', e => {
      if (BigInt(e.lastEventId) > BigInt(after)) void cache.invalidateQueries({ queryKey: ['task',id] })
    })
    source.onerror = () => source.close()
    return () => source.close()
  }, [id,after,active,cache])
  return task
}
