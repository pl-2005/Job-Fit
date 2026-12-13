import { useEffect } from 'react'
import { Alert, Button } from 'antd'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { writer } from '../../shared/api'
import { useTask, type Task } from '../../shared/useTask'

/** 通过本地解析任务重试失败单元，并跟踪结果以刷新批次。 */
export function RetryUnit({ batchId, unitId }: { batchId: string; unitId: string }) {
  const cache = useQueryClient()
  const retry = useMutation({
    mutationFn: () => writer()<Task>('/tasks','POST',{purpose:'import_parse',batchId,unitIds:[unitId]}),
  })
  const result = useTask(retry.data?.id)
  useEffect(() => {
    if (result.data?.state === 'completed') void cache.invalidateQueries({queryKey:['imports',batchId]})
  },[result.data,cache,batchId])
  const busy = retry.isPending || !!(retry.data && !result.error && (!result.data || ['queued','running'].includes(result.data.state)))
  return <Alert type="warning" title={retry.error?.message ?? result.error?.message ??
    (result.data?.units[0]?.error ? '重试仍未读取到文字，请手工补录或更换文件' : '无法读取，请检查文件格式或手工补录')}
    action={<Button loading={busy} onClick={() => retry.mutate()}>重试</Button>} />
}
