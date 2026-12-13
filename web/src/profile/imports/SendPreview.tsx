import { useEffect, useState } from 'react'
import { Alert, Button, Card, Flex, Image, Modal, Spin, Typography } from 'antd'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { read, writer } from '../../shared/api'
import { useTask, type Task } from '../../shared/useTask'
import { protocols, type Protocol } from '../../settings/models'
import { position, reviewUrl, sourceName, type Batch, type Unit } from './model'

type Purpose = 'import_extract' | 'ocr'
type Preview = { id: string; inputHash: string; version: number
  route: { providerName: string; modelName: string; endpoint: string; protocol: Protocol; upstreamModelId: string }
  materials: { id: string; locator: Unit['locator']; previewText: string | null }[] }

/** 展示后端确认的材料范围及模型路由，提交确认时携带版本和输入摘要。 */
export function SendPreview({ batch, purpose, unitIds, close }: {
  batch: Batch; purpose: Purpose; unitIds: string[]; close: () => void
}) {
  const [write] = useState(writer)
  const [running,setRunning] = useState<string>()
  const [ids] = useState(unitIds)
  const cache = useQueryClient()
  const preview = useQuery({
    queryKey: ['sendPreview', batch.id, batch.version, purpose, ids],
    queryFn: async () => {
      const task = await write<Task>('/tasks','POST',{ purpose, batchId:batch.id, unitIds:ids })
      return read<Preview>('/confirmations/' + task.pendingConfirmationIds[0])
    },
    retry: false, gcTime: 0, staleTime: Infinity, enabled: !running,
  })
  const decision = useMutation({
    mutationFn: (action: 'confirm' | 'skip') => {
      const value = preview.data!
      return write<Task>('/confirmations/' + value.id + '/decision','POST',{
        expectedVersion:value.version, inputHash:value.inputHash, action,
      })
    },
    onSuccess: task => task.state === 'skipped' ? close() : setRunning(task.id),
  })
  const task = useTask(running)
  const waiting = running && !task.error && (!task.data || ['queued','running'].includes(task.data.state))
  useEffect(() => {
    if (task.data?.state !== 'completed') return
    void cache.invalidateQueries({queryKey:['imports',batch.id]})
    if (purpose === 'import_extract') location.hash = reviewUrl(batch.id)
    close()
  },[task.data, cache, batch.id, purpose, close])
  const message = preview.error?.message || decision.error?.message || task.error?.message || task.data?.units[0]?.error?.message
  const info = preview.data
  const cancel = () => info && !running ? decision.mutate('skip') : close()
  return <Modal open width={720} title={purpose === 'ocr' ? '确认发送扫描页' : '确认发送文字'}
    onCancel={cancel} closable={!waiting && !decision.isPending} mask={{closable:false}}
    keyboard={!waiting && !decision.isPending} footer={<Flex gap="small" justify="end">
      <Button disabled={!!waiting || decision.isPending} onClick={decision.error ? close : cancel}>{message ? '关闭' : '取消'}</Button>
      {!message && <Button type="primary" loading={!!waiting || decision.isPending} disabled={!info}
        onClick={() => decision.mutate('confirm')}>{waiting ? '正在整理' : '确认发送'}</Button>}
    </Flex>}>
    {preview.isLoading && <Spin />}
    {message && <Alert type="error" title={message} action={<Button href="#/settings/models">模型服务</Button>} />}
    {info && <Flex vertical gap="middle">
      <Alert type="info" title={info.route.providerName + ' · ' + info.route.modelName + ' · ' + protocols[info.route.protocol].label}
        description={'仅发送以下材料至 ' + info.route.endpoint + '，模型 ID 为 ' + info.route.upstreamModelId + '。整理结果需另行核对。'} />
      <Flex vertical gap="small" style={{maxHeight:'50vh',overflow:'auto'}}>
        {info.materials.map(m => {
          const index = batch.sources.findIndex(s => s.units.some(u => u.id === m.id))
          return <Card size="small" key={m.id} title={sourceName(batch.sources[index],index)+' · '+position(m.locator)}>
            {purpose === 'ocr' ? <Image alt="待识别扫描页" src={'/api/v1/imports/'+batch.id+'/units/'+m.id+'/scan'} />
              : <Typography.Paragraph style={{whiteSpace:'pre-wrap'}}>{m.previewText}</Typography.Paragraph>}
          </Card>
        })}
      </Flex>
    </Flex>}
  </Modal>
}
