import { useState } from 'react'
import { Alert, Button, Checkbox, Flex, Modal, Progress, Typography } from 'antd'
import { writer } from '../shared/api'
import { CheckTags } from './CapabilityTags'
import { capabilityNames, providerInput, verifiableCapabilities, type Capability, type Check, type DraftModel,
  type DraftProvider } from './models'

/** 添加模型后按所选能力逐项验证，结果直接写回设置草稿。 */
export function VerifyDialog({ provider, models, close, apply }: {
  provider: DraftProvider; models: DraftModel[]; close: () => void
  apply: (change: (models: DraftModel[]) => DraftModel[]) => void
}) {
  const [selected,setSelected] = useState<Capability[]>([...verifiableCapabilities])
  const [busy,setBusy] = useState(false)
  const [done,setDone] = useState(0)
  const [total,setTotal] = useState(0)
  const [error,setError] = useState('')
  // 已通过的能力不重复发送样例，便于失败后重试剩余项。
  const pending = (model: DraftModel) => selected.filter(kind =>
    !model.capabilities.some(c => c.kind === kind && c.state === 'passed'))
  const remaining = models.reduce((count,model) => count + pending(model).length,0)

  async function start() {
    const tasks = models.flatMap(model => pending(model).map(kind => ({ model, kind })))
    setBusy(true); setError(''); setDone(0); setTotal(tasks.length)
    try {
      for (const task of tasks) {
        const { model } = task
        const result = await writer()<{ validationId:string; checks:Check[] }>('/settings/models/check','POST',{
          model: { providerId:model.providerId, label:model.label,
            upstreamModelId:model.upstreamModelId, maxInputTokens:model.maxInputTokens },
          provider: providerInput(provider), capabilities:[task.kind],
        })
        apply(rows => rows.map(row => row.id === model.id ? {
          ...row,
          capabilities: [...row.capabilities.filter(c => !result.checks.some(r => r.kind === c.kind)), ...result.checks],
          validationIds: [...(row.validationIds ?? []), result.validationId],
          runs: [...(row.runs ?? []), { id:result.validationId, kind:task.kind }],
        } : row))
        setDone(value => value + 1)
      }
    } catch (e) { setError((e as Error).message) }
    finally { setBusy(false) }
  }

  return <Modal open title="验证模型能力" mask={{ closable:false }} keyboard={!busy}
    closable={!busy} onCancel={busy ? undefined : close}
    footer={busy ? <Typography.Text type="secondary">正在验证所选能力…</Typography.Text> : [
      <Button key="skip" onClick={close}>{total ? '关闭' : '暂不验证'}</Button>,
      <Button key="start" type="primary" disabled={!remaining} onClick={start}>开始验证</Button>,
    ]}>
    <Flex vertical gap="middle">
      <Typography.Paragraph type="secondary" style={{margin:0}}>
        已添加 {models.length} 个模型。默认验证全部可测试能力，可取消不需要的项。
      </Typography.Paragraph>
      <Checkbox.Group aria-label="验证能力" disabled={busy} value={selected}
        onChange={values => setSelected(values as Capability[])}
        options={verifiableCapabilities.map(kind => ({ value:kind, label:capabilityNames[kind] }))} />
      <Typography.Text type="secondary">
        仅向 {provider.endpoint} 发送测试样例（失败时自动重试），可能产生费用。不会发送个人资料。
      </Typography.Text>
      <Flex vertical gap="small">
        {models.map(model => <Flex key={model.id} align="center" justify="space-between" gap="small" wrap>
          <Typography.Text strong>{model.label}</Typography.Text>
          <CheckTags checks={model.capabilities} />
        </Flex>)}
      </Flex>
      {(busy || done > 0 || error) && <Progress status={error ? 'exception' : busy ? 'active' : 'success'}
        percent={total ? Math.round(done / total * 100) : 0} />}
      {!busy && !error && total > 0 && done === total &&
        <Typography.Text type="success">验证完成，可保存并启用。</Typography.Text>}
      {error && <Alert type="error" title={error} />}
    </Flex>
  </Modal>
}
