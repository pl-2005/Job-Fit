import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { Button, Result } from 'antd'
import { createRoot } from 'react-dom/client'

const client = new QueryClient()

function Workspace() {
  const health = useQuery({
    queryKey: ['health'],
    queryFn: async () => {
      const response = await fetch('/actuator/health')
      if (!response.ok || (await response.json()).status !== 'UP') {
        throw new Error('Service unavailable')
      }
      return true
    },
    retry: false,
  })

  return (
    <Result
      title="Job-Fit · 开发环境"
      status={health.isPending ? 'info' : health.isSuccess ? 'success' : 'warning'}
      subTitle={health.isPending ? '正在检查连接…' : health.isSuccess
        ? 'Java 服务与业务数据库已连接'
        : '暂时无法连接业务服务或数据库，请检查 Compose 日志'}
      extra={<Button loading={health.isFetching} onClick={() => health.refetch()}>重新检查</Button>}
    />
  )
}

createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={client}>
    <Workspace />
  </QueryClientProvider>,
)
