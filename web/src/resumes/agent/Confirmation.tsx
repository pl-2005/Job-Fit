import { Button, Flex } from 'antd'
import { useQuery } from '@tanstack/react-query'
import { read } from '../../shared/api'
import { SendRoute } from '../../shared/SendRoute'
import type { Task } from '../../shared/useTask'
import { type Preview } from './model'

/** 恢复升级前已经创建的待发送任务。 */
export function Confirmation({task,decide,busy}: {
  task: Task; decide: (previews:Preview[],action:'confirm'|'skip') => void; busy:boolean
}) {
  const ids = task.pendingConfirmationIds
  const query = useQuery({
    queryKey:['resumePreview',...ids],retry:false,gcTime:0,
    queryFn:()=>Promise.all(ids.map(id => read<Preview>('/confirmations/'+id))),
  })
  return <Flex gap="small" align="center" wrap>
    <Button type="primary" disabled={!query.data} loading={busy} onClick={()=>query.data && decide(query.data,'confirm')}>发送待处理任务</Button>
    <Button disabled={!query.data || busy} onClick={()=>query.data && decide(query.data,'skip')}>跳过</Button>
    <SendRoute route={query.data?.[0]?.route} loading={query.isFetching} />
  </Flex>
}
