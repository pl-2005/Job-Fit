import type { ReactNode } from 'react'
import { Button, Flex, Result, Skeleton, Typography } from 'antd'

export function PageHeader({ title, children }: { title: string; children: ReactNode }) {
  return <Flex align="center" justify="space-between" wrap gap="middle" style={{marginBottom:32}}>
    <Typography.Title style={{margin:0,fontSize:'clamp(24px, 4vw, 32px)'}}>{title}</Typography.Title>
    <Flex gap="small" wrap>{children}</Flex>
  </Flex>
}

export function Loading({ queries }: { queries: {error: Error | null; refetch: () => unknown}[] }) {
  const failed = queries.filter(q => q.error)
  return failed.length ? <Result status="warning" title="无法加载数据" subTitle={failed[0].error?.message}
    extra={<Button onClick={() => failed.forEach(q => q.refetch())}>重试</Button>} /> : <Skeleton active />
}
