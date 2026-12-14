import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, Button, Card, Flex, Modal, Popconfirm, Typography } from 'antd'
import { read } from '../shared/api'
import { useTask, type Task } from '../shared/useTask'
import { useCommand } from '../shared/useCommand'
import { Loading } from '../shared/Page'
import { SendRoute, type ModelRoute } from '../shared/SendRoute'

type Preview={id:string;route:ModelRoute;version:number;inputHash:string;
  materials:{label:string;previewText:string|null;sha256:string}[]}

function Confirm({id,done}:{id:string;done:(t:Task)=>void}) {
  const query=useQuery({queryKey:['interview-preview',id],queryFn:()=>read<Preview>('/confirmations/'+id),gcTime:0})
  const decision=useCommand<Task>('applications',done)
  const p=query.data
  if(!p) return <Loading queries={[query]} />
  const send=(action:string)=>decision.mutate({path:'/confirmations/'+id+'/decision',method:'POST',
    body:{expectedVersion:p.version,inputHash:p.inputHash,action}})
  return <Card size="small" title={p.materials[0].label}>
    <Flex vertical gap="small">
      <SendRoute route={p.route} />
      {p.materials.map(m=>m.previewText!==null?<Typography.Paragraph key={m.label}
        style={{whiteSpace:'pre-wrap',maxHeight:220,overflow:'auto'}}>{m.previewText}</Typography.Paragraph>:
        <Typography.Text key={m.label}>将发送原始音视频文件 · SHA-256 {m.sha256}</Typography.Text>)}
      {decision.error && <Alert title={decision.error.message} type="error" />}
      <Flex justify="end" gap="small">
        <Button disabled={decision.isPending} onClick={()=>send('skip')}>跳过</Button>
        <Button loading={decision.isPending} type="primary" onClick={()=>send('confirm')}>确认发送</Button>
      </Flex>
    </Flex>
  </Card>
}

const labels:Record<string,string>={retry:'重试',reconcile:'查询原尝试',retry_unknown:'重新发送',cancel:'放弃归档'}
export function TaskPanel({id,auto=false}:{id:string;auto?:boolean}) {
  const query=useTask(id)
  const task=query.data
  const cache=useQueryClient()
  const [open,setOpen]=useState(auto)
  function update(t:Task) {
    cache.setQueryData(['task',id],t)
    setOpen(t.pendingConfirmationIds.length>0)
  }
  const action=useCommand<Task>('applications',update)
  useEffect(()=>{
    if (!task) return
    void cache.invalidateQueries({queryKey:['applications']})
    if (task.purpose==='application_archive')
      void cache.invalidateQueries({queryKey:['jobs']})
  },[cache,task?.version,id])
  if(!task) return <Loading queries={[query]} />
  const pending=task.pendingConfirmationIds
  return <Flex vertical gap="small">
    {task.units.some(u=>['running','queued'].includes(u.state)) &&
      <Alert showIcon title={task.purpose==='application_archive'?'正在归档，全部文件校验通过后发布':'正在整理本轮素材'} />}
    {task.units.map((u,i)=>{
      function act(value:string) {
        action.mutate({path:'/tasks/'+id+'/units/'+u.id+'/actions',method:'POST',
          body:{expectedVersion:task!.version,action:value}})
      }
      return u.error && <Alert key={u.id} showIcon type="warning"
        title={(task.units.length>1?'素材 '+(i+1)+' · ':'')+u.error.message}
        action={<Flex wrap gap="small">{u.allowedActions.map(value=>value==='retry_unknown'?
          <Popconfirm key={value} placement="bottom" title="重新发送可能重复计费，继续？" onConfirm={()=>act(value)}>
            <Button disabled={action.isPending}>{labels[value]}</Button>
          </Popconfirm>:<Button key={value} onClick={()=>act(value)} loading={action.isPending}>{labels[value]}</Button>)}</Flex>} />
    })}
    {action.error && <Alert title={action.error.message} type="error" />}
    {!!pending.length && <>
      <Button onClick={()=>setOpen(true)}>核对待发送素材（{pending.length}）</Button>
      <Modal title="发送前核对" open={open} onCancel={()=>setOpen(false)} width={700} footer={null} destroyOnHidden>
        <Flex vertical gap="middle">{pending.map(cid=><Confirm key={cid} id={cid} done={update} />)}</Flex>
      </Modal>
    </>}
  </Flex>
}
