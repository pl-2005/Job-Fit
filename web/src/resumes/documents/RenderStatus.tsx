import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Alert, Button, Spin } from 'antd'
import { writer } from '../../shared/api'
import { useTask, type Task } from '../../shared/useTask'

export function RenderStatus({taskId,failed}:{taskId:string;failed:boolean}) {
  const query=useTask(taskId)
  const cache=useQueryClient()
  const [write]=useState(writer)
  const retry=useMutation({
    mutationFn:()=>write<Task>('/tasks/'+taskId+'/units/'+query.data!.units[0].id+'/actions','POST',{
      expectedVersion:query.data!.version,action:'retry',
    }),
    onSuccess:task=>{
      cache.setQueryData(['task',taskId],task)
      void cache.invalidateQueries({queryKey:['finals']})
      void cache.invalidateQueries({queryKey:['pdf']})
    },
  })
  if (!failed) return <><Spin size="small" /> 正在生成文件</>
  return <Alert type="error" title={retry.error?.message || query.error?.message || query.data?.units[0].error?.message || '生成失败'}
    action={<Button disabled={!query.data} loading={retry.isPending} onClick={()=>retry.mutate()}>重试</Button>} />
}
