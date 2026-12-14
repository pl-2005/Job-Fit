import { Alert, Button, Collapse, Flex, Popconfirm, Spin, Tag } from 'antd'
import { useQuery } from '@tanstack/react-query'
import { read } from '../../shared/api'
import { Confirmation } from './Confirmation'
import { Supplement } from './Supplement'
import { labels, steps, type Purpose, type RunLog } from './model'
import type { useResumeTask } from './useResumeTask'

export const states: Record<string,string> = {
  awaiting_confirmation:'待确认',running:'执行中',queued:'排队中',completed:'已完成',
  skipped:'已跳过',failed:'失败',unknown:'结果未知',awaiting_input:'待补充',
}
const reasons: Record<string,string> = {sufficient:'证据充分',needs_user:'待补材料',budget_exhausted:'已达三次上限',skipped:'已跳过缺口'}

export function TaskStatus({agent}: {agent:ReturnType<typeof useResumeTask>}) {
  const {current,open,busy,error,active,act} = agent
  const log = useQuery({
    queryKey:['run-log',current?.id,current?.version],
    enabled:current?.purpose==='evidence_lookup' && !active,
    queryFn:()=>read<RunLog>('/tasks/'+current!.id+'/run-log'),
  })
  return <>
    {error && !open && <Alert type="error" title={error} action={<Button href="#/settings/models">模型服务</Button>} />}
    {current && current.state!=='skipped' && <Flex gap="small" vertical>
      <Flex align="center" wrap gap="small">
        {(busy || active) && <Spin size="small" />}
        {steps[current.purpose as Purpose]}
        {current.units.map(u => <Tag key={u.id} color={u.error?'error':u.state==='completed'?'success':'processing'}>
          {u.target.language && labels[u.target.language]+' · '}{states[u.state]}
        </Tag>)}
        {!!current.pendingConfirmationIds.length && <Button size="small" onClick={agent.show}>核对发送范围</Button>}
      </Flex>
      {current.units.map(u => u.waitingFor && <Supplement key={u.id} unit={u} busy={busy} act={act} />)}
      {current.state==='awaiting_input' && error && <Flex>
        <Button onClick={()=>agent.close(true)}>退出本次核对</Button>
      </Flex>}
      {current.units.map(u => u.error && <Alert key={u.id} type="warning" title={u.error.message}
        action={<Flex wrap gap="small">
          {u.allowedActions.includes('retry') && <Button disabled={busy} onClick={()=>act(u.id,'retry')}>
            重试{u.target.language && labels[u.target.language]}</Button>}
          {u.allowedActions.includes('reconcile') && <Button disabled={busy} onClick={()=>act(u.id,'reconcile')}>查询结果</Button>}
          {u.allowedActions.includes('retry_unknown') && <Popconfirm placement="bottom"
            title="原尝试可能已计费，仍要重新发送？"
            onConfirm={()=>act(u.id,'retry_unknown')}><Button disabled={busy}>重新发送</Button></Popconfirm>}
        </Flex>} />)}
      {log.data && <Collapse size="small" items={[{key:'log',label:'补查记录',children:log.data.items.map(row =>
        <div key={row.seq}>{row.seq} · {row.toolName ? (row.toolName.startsWith('search')?'关键词检索':'读取详情')+' · ':''}
          {row.summary} {row.stopReason && reasons[row.stopReason]}</div>)}]} />}
      {open && !!current.pendingConfirmationIds.length && <Confirmation task={current} busy={busy}
        decide={agent.decide} error={error} close={()=>agent.close(true)} />}
    </Flex>}
  </>
}
