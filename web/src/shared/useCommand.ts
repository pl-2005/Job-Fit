import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { writer } from './api'

type Request = { path: string; method: 'POST' | 'PATCH'; body: unknown }

/** 每个编辑器保留独立的幂等键，提交后刷新受影响的列表和详情。 */
export function useCommand<T>(scope: string, saved: (result: T) => void) {
  const [write] = useState(writer)
  const cache = useQueryClient()
  const refresh = () => cache.invalidateQueries({ queryKey: [scope] })
  return useMutation({
    mutationFn: ({ path, method, body }: Request) => write<T>(path, method, body),
    onSuccess: async result => { await refresh(); saved(result) },
    onError: refresh,
  })
}
