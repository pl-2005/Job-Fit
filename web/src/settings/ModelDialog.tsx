import { useState } from 'react'
import { Alert, Button, Checkbox, Flex, Form, Input, InputNumber, Modal, Tooltip, Typography } from 'antd'
import { CheckOutlined, CloseOutlined, QuestionCircleOutlined } from '@ant-design/icons'
import { writer } from '../shared/api'
import { SelectionCheckmark } from '../shared/selection'
import { capabilityNames, megaInputTokens, providerInput, protocols, verifiableCapabilities, type Capability, type Check, type DraftModel, type DraftProvider, type ValidationRun } from './models'

type Fields = Pick<DraftModel,'label' | 'maxInputTokens'>
type Run = { id: string; kind?: Capability }

/** 按能力验证当前模型参数，并将验证凭据暂存在设置草稿中。 */
export function ModelDialog({ provider, model, save, close }: {
  provider: DraftProvider; model: DraftModel; save: (model: DraftModel) => void; close: () => void
}) {
  const [form] = Form.useForm<Fields>()
  const [capabilities,setCapabilities] = useState<Capability[]>(model.capabilities.length
    ? model.capabilities.map(c => c.kind) : ['text','structured_output'])
  const [checks,setChecks] = useState(model.capabilities)
  // New runs are recorded per capability so unchecking one can drop only its run.
  const [runs,setRuns] = useState<Run[]>(() => model.runs
    ?? (model.validationIds ?? []).map(id => ({id})))
  const maxInputTokens = Form.useWatch('maxInputTokens', form)
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  function clear() { setChecks([]); setRuns([]); setError('') }
  function fields(values: Fields) {
    return { providerId: provider.id, label: values.label.trim(),
      upstreamModelId: model.upstreamModelId, maxInputTokens: values.maxInputTokens ?? null }
  }
  const pending = capabilities.filter(kind => !checks.some(c => c.kind === kind && c.state === 'passed'))
  function select(values: Capability[]) {
    const kept = new Set(values)
    setCapabilities(values)
    setChecks(prev => prev.filter(c => kept.has(c.kind)))
    setRuns(prev => prev.filter(run => !run.kind || kept.has(run.kind)))
    setError('')
  }
  function toggle(kind: Capability, selected: boolean) {
    return verifiableCapabilities.filter(value => value === kind ? !selected : capabilities.includes(value))
  }
  /** 未通过项点击后直接回到已选的待验证状态，省去先取消再选的一次点击。 */
  function retry(kind: Capability) {
    setChecks(prev => prev.filter(c => c.kind !== kind))
    setRuns(prev => prev.filter(run => run.kind !== kind))
    setError('')
  }
  async function verify() {
    const input = await form.validateFields().catch(() => null)
    if (!input || !pending.length) return
    setBusy(true); setError('')
    try {
      // Passed capabilities stay valid; only untested or failed ones are sampled again.
      for (const kind of pending) {
        const result = await writer()<{validationId:string; checks:Check[]}>('/settings/models/check','POST',{
          model: fields(input), provider: providerInput(provider), capabilities: [kind],
        })
        setChecks(prev => [...prev.filter(c => !result.checks.some(r => r.kind === c.kind)), ...result.checks])
        setRuns(prev => [...prev, { id: result.validationId, kind }])
      }
    } catch (e) { setError((e as Error).message) }
    finally { setBusy(false) }
  }
  return <Modal title="编辑模型" open onCancel={close} mask={{closable:false}}
    okText="保存到草稿" okButtonProps={{disabled:busy}} onOk={form.submit}>
    <Form layout="vertical" form={form} disabled={busy} initialValues={model}
      onValuesChange={change => { if ('maxInputTokens' in change) clear() }}
      onFinish={input => save({ ...fields(input), id: model.id, capabilities: checks,
        validationIds:runs.map(run => run.id),
        runs:runs.filter((run): run is ValidationRun => !!run.kind) })}>
      <Typography.Paragraph type="secondary" style={{ overflowWrap: 'anywhere' }}>{provider.name} · {model.upstreamModelId} · {protocols[provider.protocol].label}</Typography.Paragraph>
      <Form.Item label="模型显示名称" name="label" rules={[{required:true,whitespace:true,message:'请填写模型名称'}]}>
        <Input maxLength={120} />
      </Form.Item>
      <Form.Item label="最大输入 Token 数">
        <Flex gap="small" align="center">
          <div style={{flex:1}}>
            <Form.Item name="maxInputTokens" noStyle>
              <InputNumber precision={0} min={1} max={2147483647} placeholder="可选" style={{width:'100%'}} />
            </Form.Item>
          </div>
          <Checkbox checked={maxInputTokens === megaInputTokens} disabled={busy}
            onChange={e => { form.setFieldValue('maxInputTokens',e.target.checked ? megaInputTokens : undefined); clear() }}>
            1M
          </Checkbox>
        </Flex>
      </Form.Item>
      <Flex vertical align="start" gap="middle">
        <Flex align="center" gap={4}>
          <Typography.Text strong>能力测试</Typography.Text>
          <Tooltip title={`仅向 ${provider.endpoint} 发送尚未通过的测试样例（失败时自动重试），可能产生费用。不会发送个人资料。验证结果 30 分钟内可启用。`}>
            <Typography.Text type="secondary" tabIndex={0} aria-label="能力测试说明" style={{cursor:'help'}}>
              <QuestionCircleOutlined />
            </Typography.Text>
          </Tooltip>
        </Flex>
        <Flex gap="small" wrap>
          {verifiableCapabilities.map(kind => {
            const selected = capabilities.includes(kind)
            const check = checks.find(c => c.kind === kind)
            const state = !selected ? 'off' : check?.state === 'passed' ? 'passed'
              : check?.state === 'failed' ? 'failed' : 'pending'
            return <Button key={kind} disabled={busy} aria-pressed={selected}
              aria-label={capabilityNames[kind] + (state === 'passed' ? '：已通过'
                : state === 'failed' ? '：未通过' : state === 'pending' ? '：待验证' : '：未选择')}
              color={state === 'passed' ? 'green' : state === 'failed' ? 'red'
                : state === 'pending' ? 'primary' : 'default'}
              variant={state === 'passed' || state === 'failed' ? 'filled' : 'outlined'}
              icon={<SelectionCheckmark checked={selected} disabled={busy} />}
              onClick={() => state === 'failed' ? retry(kind) : select(toggle(kind, selected))}>
              {capabilityNames[kind]}
              {state === 'passed' && <CheckOutlined aria-hidden="true" />}
              {state === 'failed' && <CloseOutlined aria-hidden="true" />}
            </Button>
          })}
        </Flex>
        <Button loading={busy} disabled={busy || !pending.length} onClick={verify}>验证能力</Button>
        {error && <Alert type="error" title={error} />}
      </Flex>
    </Form>
  </Modal>
}
