import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, Button, Descriptions, Flex, Modal, Typography } from 'antd'
import { read, writer } from '../../shared/api'
import { useTask, type Task } from '../../shared/useTask'
import { SendRoute } from '../../shared/SendRoute'
import type { Preview } from '../agent/model'
import type { Turn } from './model'

const fields:Record<string,string>={
  title:'标题', name:'名称', notes:'备注', status:'进度', location:'地点', jd:'岗位描述',
  website:'官网', data:'资料内容', label:'标签', expectedLabel:'原标签', avatarPhotoId:'头像',
  displayDefaults:'展示偏好', photoId:'照片', templateId:'模板', body:'正文', header:'顶栏',
  layout:'版式', text:'文本', appliedOn:'投递日期', channel:'投递渠道', files:'附件',
  interviewedOn:'面试日期', result:'结果', feedback:'反馈', preparation:'准备事项', question:'问题',
  action:'动作', purpose:'任务', expectedVersion:'目标版本', expectedRevisionId:'目标修订',
}
export function WorkspaceActions({path,turn,busy}:{path:string;turn:Turn;busy:boolean}) {
  const [open,setOpen]=useState(false)
  const [write]=useState(writer)
  const cache=useQueryClient()
  const decision=useMutation({
    mutationFn:(action:'confirm'|'reject'|'undo')=>write(path+'/turns/'+turn.id+'/decision','POST',{action}),
    onSuccess:async()=>{
      setOpen(false)
      await cache.invalidateQueries()
    },
    onError:()=>void cache.invalidateQueries({queryKey:['chat']}),
  })
  const plan=turn.workspace!
  const pending=plan.state==='pending'
  const disabled=busy || decision.isPending
  const sending=pending && plan.writes.some(w=>w.name==='create_task' || w.name==='task_action')
  return <Flex gap="small" wrap>
    <Button size="small" type={pending?'primary':'default'} onClick={()=>setOpen(true)}>
      {pending?'核对操作':'操作详情'}
    </Button>
    {plan.canUndo && <Button size="small" disabled={disabled} onClick={()=>setOpen(true)}>撤销</Button>}
    <Modal open={open} title={pending?'确认工作区操作':'工作区操作详情'}
      onCancel={()=>setOpen(false)} footer={<Flex justify="end" gap="small">
        <Button disabled={disabled} onClick={()=>pending?decision.mutate('reject'):setOpen(false)}>
          {pending?'取消操作':'关闭'}
        </Button>
        {(pending || plan.canUndo) && <Button type="primary" disabled={busy} loading={decision.isPending}
          danger={pending && plan.writes.some(w=>/^(delete|remove|discard|archive)/.test(w.name))}
          onClick={()=>decision.mutate(pending?'confirm':'undo')}>{pending?'确认执行':'撤销本次操作'}</Button>}
      </Flex>}>
      <Flex vertical gap="middle" style={{maxHeight:'60vh',overflow:'auto'}}>
        {pending && <Alert type="warning" showIcon title="请核对目标和内容。删除与覆盖可能无法撤销。" />}
        {sending && <Alert type="info" title="创建任务后，需另行核对发送给模型的材料。" />}
        {plan.writes.map((w,i)=><Descriptions key={i} column={1} size="small" bordered title={[plan.labels[i],w.id && plan.targets[w.id]].filter(Boolean).join(" · ")}>
          {w.id && <Descriptions.Item label="目标编号"><Typography.Text copyable>{w.id}</Typography.Text></Descriptions.Item>}
          {Object.entries(w.values).map(([key,value])=><Descriptions.Item key={key} label={fields[key] ?? key}>
            <span style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>
              {value==null?'清空':typeof value==='object'?JSON.stringify(value,null,2):String(value)}
            </span>
          </Descriptions.Item>)}
        </Descriptions>)}
        {decision.error && <Alert type="error" title={decision.error.message} />}
      </Flex>
    </Modal>
    {plan.taskIds.map(id=><WorkspaceTask id={id} key={id} />)}
  </Flex>
}

function WorkspaceTask({id}:{id:string}) {
  const task=useTask(id)
  if (task.error) return <Alert type="error" title={task.error.message} />
  if (!task.data) return null
  return <Flex vertical gap="small">
    {task.data.pendingConfirmationIds.map(cid=><ConfirmSend id={cid} key={cid} />)}
    {task.data.state==='failed' && <Alert type="error" title={task.data.units.find(u=>u.error)?.error?.message ?? '任务失败'} />}
    {task.data.state==='completed' && <Typography.Text type="secondary">任务已完成</Typography.Text>}
    {['queued','running'].includes(task.data.state) && <Typography.Text type="secondary">任务处理中</Typography.Text>}
  </Flex>
}

function ConfirmSend({id}:{id:string}) {
  const [write]=useState(writer)
  const [open,setOpen]=useState(false)
  const cache=useQueryClient()
  const preview=useQuery({queryKey:['workspace-preview',id],enabled:open,gcTime:0,
    queryFn:()=>read<Preview>('/confirmations/'+id)})
  const send=useMutation({
    mutationFn:(action:'confirm'|'skip')=>write<Task>('/confirmations/'+id+'/decision','POST',{
      expectedVersion:preview.data!.version,inputHash:preview.data!.inputHash,action,
    }),
    onSuccess:task=>cache.setQueryData(['task',task.id],task),
  })
  const error=preview.error ?? send.error
  return <>
    <Button size="small" type="primary" onClick={()=>setOpen(true)}>核对发送范围</Button>
    <Modal open={open} title="确认发送给模型的材料" onCancel={()=>setOpen(false)}
      footer={<Flex gap="small" justify="end">
        <Button disabled={!preview.data || send.isPending} onClick={()=>send.mutate('skip')}>跳过此任务</Button>
        <Button type="primary" disabled={!preview.data} loading={send.isPending} onClick={()=>send.mutate('confirm')}>确认发送</Button>
      </Flex>}>
      <SendRoute route={preview.data?.route} loading={preview.isFetching} />
      <div style={{maxHeight:'50vh',overflow:'auto'}}>
        {preview.data?.materials.map(m=><div key={m.id}>
          <Typography.Text strong>{m.label}</Typography.Text>
          <Typography.Paragraph style={{whiteSpace:'pre-wrap'}}>{m.previewText}</Typography.Paragraph>
        </div>)}
      </div>
      {error && <Alert type="error" title={error.message} />}
    </Modal>
  </>
}
