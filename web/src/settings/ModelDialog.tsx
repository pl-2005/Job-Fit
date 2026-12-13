import { useState } from 'react'
import { Alert, Checkbox, Flex, Button, Form, Input, InputNumber, Modal, Tag, Typography } from 'antd'
import { writer } from '../shared/api'
import { capabilityNames, providerInput, protocols, type Capability, type Check, type DraftModel, type DraftProvider } from './models'

type Fields = Pick<DraftModel,'label' | 'upstreamModelId' | 'maxInputTokens'>

export function CheckTags({ checks }: { checks: Check[] }) {
  if (!checks.length) return <Typography.Text type="secondary">待验证能力</Typography.Text>
  return <Flex gap={4} wrap>
    {checks.map(c => <Tag key={c.kind} color={c.state === 'passed' ? 'success' : 'error'}>
      {capabilityNames[c.kind]} · {c.state === 'passed' ? '通过' : '未通过'}
    </Tag>)}
  </Flex>
}

export function ModelDialog({ provider, model, save, close }: {
  provider: DraftProvider; model?: DraftModel; save: (model: DraftModel) => void; close: () => void
}) {
  const [form] = Form.useForm<Fields>()
  const [capabilities,setCapabilities] = useState<Capability[]>(model?.capabilities.length
    ? model.capabilities.map(c => c.kind) : ['text','structured_output'])
  const [checks,setChecks] = useState(model?.capabilities ?? [])
  const [ids,setIds] = useState(model?.validationIds ?? [])
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  function clear() { setChecks([]); setIds([]); setError('') }
  function fields(values: Fields) {
    return { providerId: provider.id, label: values.label.trim(),
      upstreamModelId: values.upstreamModelId.trim(), maxInputTokens: values.maxInputTokens ?? null }
  }
  async function verify() {
    const input = await form.validateFields().catch(() => null)
    if (!input) return
    setBusy(true); setError('')
    try {
      const result = await writer()<{validationId:string; checks:Check[]}>('/settings/models/check','POST',{
        model: fields(input), provider: providerInput(provider), capabilities,
      })
      setChecks(result.checks)
      setIds([result.validationId])
    } catch (e) { setError((e as Error).message) }
    finally { setBusy(false) }
  }
  return <Modal title={model ? '编辑模型' : '添加模型'} open onCancel={close} mask={{closable:false}}
    okText="保存到草稿" okButtonProps={{disabled:busy}} onOk={form.submit}>
    <Form layout="vertical" form={form} disabled={busy} initialValues={model}
      onValuesChange={change => { if ('upstreamModelId' in change || 'maxInputTokens' in change) clear() }}
      onFinish={input => save({ ...fields(input), id: model?.id ?? crypto.randomUUID(), capabilities: checks, validationIds:ids })}>
      <Typography.Paragraph type="secondary">{provider.name} · {protocols[provider.protocol].label}</Typography.Paragraph>
      <Form.Item label="模型显示名称" name="label" rules={[{required:true,whitespace:true,message:'请填写模型名称'}]}>
        <Input maxLength={120} />
      </Form.Item>
      <Form.Item label="上游模型 ID" name="upstreamModelId" rules={[{required:true,whitespace:true,message:'请填写实际请求的模型 ID'}]}>
        <Input maxLength={200} placeholder="供应商提供的模型标识" />
      </Form.Item>
      <Form.Item label="最大输入 Token 数" name="maxInputTokens">
        <InputNumber precision={0} min={1} max={2147483647} placeholder="可选" style={{width:'100%'}} />
      </Form.Item>
      <Flex vertical align="start" gap="middle">
        <Typography.Text strong>能力样例</Typography.Text>
        <Checkbox.Group value={capabilities} disabled={busy} onChange={values => { clear(); setCapabilities(values) }}
          options={(['text','structured_output','tool_calling','ocr'] as const).map(value => ({value,label:capabilityNames[value]}))} />
        <Typography.Text type="secondary">每项会向 {provider.endpoint} 发送一次测试样例，可能产生费用。不会发送个人资料。验证结果 30 分钟内可启用。</Typography.Text>
        <Button loading={busy} disabled={!capabilities.length} onClick={verify}>验证能力</Button>
        <CheckTags checks={checks} />
        {error && <Alert type="error" title={error} />}
      </Flex>
    </Form>
  </Modal>
}
