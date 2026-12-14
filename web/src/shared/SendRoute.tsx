import { Alert } from 'antd'
import { protocols, type Protocol } from '../settings/models'

export type ModelRoute = {
  providerName: string; modelName: string; endpoint: string; protocol: Protocol; upstreamModelId: string
}

export function SendRoute({route}: {route: ModelRoute}) {
  return <Alert type="info" title={route.providerName+' · '+route.modelName+' · '+protocols[route.protocol].label}
    description={'仅发送以下材料至 '+route.endpoint+'，模型 ID 为 '+route.upstreamModelId+'。'} />
}
