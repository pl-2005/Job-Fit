import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { read, readPages, writer } from '../../shared/api'
import type { Batch, Candidate } from './model'

const batchKey = (id?: string) => ['imports', id] as const

export function useBatch(id?: string) {
  return useQuery({ queryKey: batchKey(id), enabled: !!id,
    queryFn: () => read<Batch>('/imports/' + id), retry: false })
}

export function useCandidates(id: string) {
  return useQuery({ queryKey: [...batchKey(id), 'candidates'],
    queryFn: () => readPages<Candidate>('/imports/' + id + '/candidates') })
}

type Change = { path: string; data: unknown; method?: string; onSuccess?: (value: Batch) => void }

/** 同步批次和候选缓存，应用候选后同时刷新正式资料。 */
export function useBatchChange(id?: string) {
  const cache = useQueryClient()
  const [write] = useState(writer)
  return useMutation({
    mutationFn: ({ path, data, method }: Change) =>
      write<Batch>('/imports' + (id ? '/' + id : '') + path, method ?? 'POST', data),
    onSuccess: async (value, change) => {
      if (value) cache.setQueryData(batchKey(value.id), value)
      if (id) await cache.invalidateQueries({ queryKey: [...batchKey(id), 'candidates'] })
      if (change.path === '/apply') await cache.invalidateQueries({ queryKey: ['profile'] })
      change.onSuccess?.(value)
    },
    onError: () => cache.invalidateQueries({ queryKey: batchKey(id) }),
  })
}
