import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { read, readPages, writer } from '../shared/api'
import type { Defaults, Fields, Item, Kind, Profile, Workspace } from './model'

const profileKey = ['profile'] as const

async function loadProfile(): Promise<Workspace> {
  const profile = await read<Profile>('/profile')
  const items = await readPages<Item>('/profile/items')
  return { profile, items }
}

export function useProfile() {
  return useQuery({ queryKey: profileKey, queryFn: loadProfile, retry: 1 })
}

type Command =
  | { action: 'defaults'; profile: Profile; values: Defaults }
  | { action: 'archive'; item: Item }
  | { action: 'create'; kind: Kind; data: Fields }
  | { action: 'edit'; item: Item; data: Fields }

/** 按原始快照提交版本条件，写入完成或失败时刷新资料缓存。 */
export function useProfileMutation(onSaved: () => void) {
  const [write] = useState(writer)
  const cache = useQueryClient()
  const refresh = () => cache.invalidateQueries({ queryKey: profileKey })
  return useMutation({
    mutationFn(command: Command) {
      switch (command.action) {
        case 'defaults':
          return write('/profile', 'PATCH', {
            expectedVersion: command.profile.version, displayDefaults: command.values,
          })
        case 'archive':
          return write('/profile/items/' + command.item.id + '/archive', 'POST', {
            expectedRevisionId: command.item.revisionId,
          })
        case 'create':
          return write('/profile/items', 'POST', {
            kind: command.kind, schemaVersion: 1, data: command.data,
          })
        case 'edit':
          return write('/profile/items/' + command.item.id, 'PUT', {
            expectedRevisionId: command.item.revisionId, schemaVersion: 1, data: command.data,
          })
      }
    },
    onSuccess: async () => { await refresh(); onSaved() },
    onError: refresh,
  })
}
