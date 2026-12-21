import { useQuery } from '@tanstack/react-query'
import { Typography } from 'antd'
import { read } from './api'

export type ModelRoute = {
  pdfVision?: boolean
  providerName: string; modelName: string; upstreamModelId: string; configRevision: number
}

export function useModelRoute(purpose: string, enabled = true) {
  return useQuery({
    queryKey: ['model-route',purpose], enabled, retry: false,
    queryFn: () => read<ModelRoute>('/tasks/model-route/'+purpose),
  })
}

export function SendRoute({route,label='目标模型',loading}: {
  route?: ModelRoute; label?: string; loading?: boolean
}) {
  return <Typography.Text type="secondary">
    {label} · {route ? [route.providerName,route.modelName,
      route.upstreamModelId!==route.modelName && route.upstreamModelId].filter(Boolean).join(' · ') :
      loading ? '正在读取' : <Typography.Link href="#/settings/models">模型不可用</Typography.Link>}
  </Typography.Text>
}
