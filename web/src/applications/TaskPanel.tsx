import { useEffect } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, Button, Flex } from 'antd'
import { read } from '../shared/api'
import { LivePreview } from '../shared/LivePreview'
import { useTask, type Task } from '../shared/useTask'
import { useCommand } from '../shared/useCommand'
import type { Material } from './model'
import { Loading } from '../shared/Page'
import { SendRoute, useModelRoute, type ModelRoute } from '../shared/SendRoute'

type Preview={id:string;route:ModelRoute;version:number;inputHash:string;
  materials:{label:string}[]}

function Confirm({id,done}:{id:string;done:(t:Task)=>void}) {
  const query=useQuery({queryKey:['interview-preview',id],queryFn:()=>read<Preview>('/confirmations/'+id),gcTime:0})
  const decision=useCommand<Task>('applications',done)
  const p=query.data
  if(!p) return <Loading queries={[query]} />
  const send=(action:string)=>decision.mutate({path:'/confirmations/'+id+'/decision',method:'POST',
    body:{expectedVersion:p.version,inputHash:p.inputHash,action}})
  return <Flex align="center" gap="small" wrap>
    {p.materials[0].label}
    <Button loading={decision.isPending} type="primary" onClick={()=>send('confirm')}>发送待处理素材</Button>
    <Button disabled={decision.isPending} onClick={()=>send('skip')}>跳过</Button>
    <SendRoute route={p.route} />
    {decision.error && <Alert title={decision.error.message} type="error" />}
  </Flex>
}

const labels:Record<string,string>={retry:'重试',reconcile:'查询原尝试',retry_unknown:'重新发送',cancel:'放弃归档'}
export function TaskPanel({id,materials}:{id:string;materials?:Material[]}) {
  const query=useTask(id)
  const task=query.data
  const cache=useQueryClient()
  function update(t:Task) {
    cache.setQueryData(['task',id],t)
  }
  const action=useCommand<Task>('applications',update)
  useEffect(()=>{
    if (!task) return
    void cache.invalidateQueries({queryKey:['applications']})
    if (task.purpose==='application_archive')
      void cache.invalidateQueries({queryKey:['jobs']})
  },[cache,task?.version,id])
  if(!task) return <Loading queries={[query]} />
  return <Flex vertical gap="small">
    {task.units.some(u=>['running','queued'].includes(u.state)) &&
      <Alert showIcon title={task.purpose==='application_archive'?'正在归档，全部文件校验通过后发布':'正在整理本轮素材'} />}
    {task.units.map((unit,index)=><LivePreview key={unit.id} items={query.previews[unit.id]}
      label={materials?.find(m=>m.id===unit.target.id)?.title ?? '素材 '+(index+1)+' 的面试题'} />)}
    {task.units.map((u,i)=>u.error && <RetryActions key={u.id} unit={u}
      title={(task.units.length>1?'素材 '+(i+1)+' · ':'')+u.error.message} busy={action.isPending}
      act={(value,expectedConfigRevision)=>action.mutate({
        path:'/tasks/'+id+'/units/'+u.id+'/actions',method:'POST',
        body:{expectedVersion:task.version,action:value,expectedConfigRevision},
      },{onError:()=>{void cache.invalidateQueries({queryKey:['model-route']})}})} />)}
    {action.error && <Alert title={action.error.message} type="error" />}
    {task.pendingConfirmationIds.map(cid=><Confirm key={cid} id={cid} done={update} />)}
  </Flex>
}

function RetryActions({unit,title,busy,act}: {
  unit: Task['units'][number]; title:string; busy:boolean; act:(value:string,revision?:number)=>void
}) {
  const sends = (value:string) => unit.purpose!=='application_archive' && ['retry','retry_unknown'].includes(value)
  const needsRoute=unit.allowedActions.some(sends)
  const route=useModelRoute(unit.purpose,needsRoute)
  return <Alert showIcon type="warning" title={title} action={<Flex wrap align="center" gap="small">
    {unit.allowedActions.map(value=><Button key={value} loading={busy} disabled={sends(value) && !route.data}
      onClick={()=>act(value,sends(value)?route.data?.configRevision:undefined)}>{labels[value]}</Button>)}
    {needsRoute && <SendRoute route={route.data} loading={route.isFetching} />}
  </Flex>} />
}
