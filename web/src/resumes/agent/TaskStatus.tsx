import { Alert, Button, Collapse, Flex, Spin, Tag } from 'antd'
import { useQuery } from '@tanstack/react-query'
import { LivePreview } from '../../shared/LivePreview'
import { SendRoute } from '../../shared/SendRoute'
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

export function TaskStatus({agent,inlinePreview=true}: {agent:ReturnType<typeof useResumeTask>;inlinePreview?:boolean}) {
  const {current,busy,error,active,act} = agent
  const chat=!!current && ['global_chat','resume_revise','pdf_adjust'].includes(current.purpose)
  const log = useQuery({
    queryKey:['run-log',current?.id,current?.version],
    enabled:(chat || current?.purpose==='evidence_lookup') && !active,
    queryFn:()=>read<RunLog>('/tasks/'+current!.id+'/run-log'),
  })
  return <>
    {error && <Alert type="error" title={error} action={<Button href="#/settings/models">模型服务</Button>} />}
    {current && current.state!=='skipped' && <Flex gap="small" vertical>
      <Flex align="center" wrap gap="small">
        {(busy || active) && <Spin size="small" />}
        {steps[current.purpose as Purpose]}
        {current.units.map(u => <Tag key={u.id} color={u.error?'error':u.state==='completed'?'success':'processing'}>
          {u.target.language && labels[u.target.language]+' · '}{states[u.state]}
        </Tag>)}
      </Flex>
      {inlinePreview && (current.purpose==='job_analyze' || current.purpose==='evidence_lookup') &&
        <LivePreview items={agent.previews[current.units[0].id]} label={steps[current.purpose]} />}
      {current.units.map(unit => {
        if (!unit.waitingFor) return null
        const round = unit.waitingFor.questions[0]?.id ?? unit.id
        return <Supplement key={round} unit={unit} busy={busy} error={error} act={act}
          open={agent.dismissedSupplement!==round}
          onOpenChange={open=>agent.setDismissedSupplement(open ? undefined : round)} />
      })}
      {current.state==='awaiting_input' && error && <Flex>
        <Button onClick={()=>agent.close(true)}>退出本次补查</Button>
      </Flex>}
      {current.units.map(u => u.error && <Alert key={u.id} type="warning" title={u.error.message}
        description={<Flex vertical gap="small">
          <Flex wrap gap="small">
            {u.allowedActions.includes('retry') && <Button disabled={busy} onClick={()=>act(u.id,'retry',undefined,u.route?.configRevision)}>
              重试{u.target.language && labels[u.target.language]}</Button>}
            {u.allowedActions.includes('reconcile') && <Button disabled={busy} onClick={()=>act(u.id,'reconcile')}>查询结果</Button>}
            {u.allowedActions.includes('retry_unknown') && <Button disabled={busy}
              onClick={()=>act(u.id,'retry_unknown',undefined,u.route?.configRevision)}>重新发送</Button>}
          </Flex>
          {!!u.route && <SendRoute route={u.route} />}
        </Flex>} />)}
      {chat && log.data?.items.some(row=>row.toolName) && <Collapse size="small" items={[{
        key:'tools',label:'本轮查询记录',children:log.data.items.filter(row=>row.toolName).map(row=>
          <div key={row.seq}>{row.seq} · {row.summary}</div>),
      }]} />}
      {!chat && log.data && <Collapse size="small" items={[{key:'log',label:'补查记录',children:log.data.items.map(row =>
        <div key={row.seq}>{row.seq} · {row.toolName ? (row.toolName.startsWith('search')?'关键词检索':'读取详情')+' · ':''}
          {row.summary} {row.stopReason && reasons[row.stopReason]}</div>)}]} />}
      {!!current.pendingConfirmationIds.length && <Confirmation task={current} busy={busy} decide={agent.decide} />}
    </Flex>}
  </>
}
