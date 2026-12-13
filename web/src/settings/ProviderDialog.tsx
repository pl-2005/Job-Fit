import { useState } from 'react'
import { Alert, Button, Flex, Form, Input, Modal, Select, Typography } from 'antd'
import { writer } from '../shared/api'
import { protocols, type DraftProvider, type Protocol } from './models'

type Fields = { name: string; protocol: Protocol; endpoint: string; apiKey?: string }

export function ProviderDialog({ provider, save, close }: {
  provider?: DraftProvider; save: (value: DraftProvider) => void; close: () => void
}) {
  const [form] = Form.useForm<Fields>()
  const [id] = useState(() => provider?.id ?? crypto.randomUUID())
  const [checking,setChecking] = useState(false)
  const [notice,setNotice] = useState<{ ok: boolean; message: string }>()
  const protocol: Protocol = Form.useWatch('protocol', form) ?? 'openai_responses'
  const endpoint = Form.useWatch('endpoint', form)?.trim().replace(/\/+$/, '')
  const unchanged = provider && provider.protocol === protocol && endpoint === provider.endpoint
  const keepKey = unchanged && (provider.keyConfigured || !!provider.apiKey)

  function values(input: Fields): DraftProvider {
    return { id, name: input.name.trim(), protocol: input.protocol, endpoint: input.endpoint.trim().replace(/\/+$/, ''),
      apiKey: input.apiKey?.trim() || (unchanged ? provider?.apiKey : undefined),
      keyConfigured: !!(unchanged && provider?.keyConfigured) }
  }

  async function check() {
    const input = await form.validateFields().catch(() => null)
    if (!input) return
    setChecking(true)
    try {
      const { name, protocol, endpoint, apiKey } = values(input)
      const result = await writer()<{ ok: boolean; error?: { message: string } }>('/settings/providers/check','POST',
        { providerId: id, name, protocol, endpoint, apiKey })
      setNotice({ ok: result.ok, message: result.ok ? '连接成功，已读取模型列表' : result.error?.message ?? '连接失败' })
    } catch (error) {
      setNotice({ ok:false, message:(error as Error).message })
    } finally { setChecking(false) }
  }

  return <Modal open title={provider ? '编辑供应商' : '添加供应商'} onCancel={close} onOk={form.submit}
    okText="保存到草稿" okButtonProps={{disabled:checking}} mask={{closable:false}}>
    <Form layout="vertical" form={form} disabled={checking} autoComplete="off"
      initialValues={{ name:provider?.name, protocol:provider?.protocol ?? 'openai_responses',
        endpoint:provider?.endpoint ?? protocols.openai_responses.endpoint }}
      onValuesChange={change => {
        setNotice(undefined)
        if (change.protocol) {
          const current = form.getFieldValue('endpoint')
          if (Object.values(protocols).some(p => p.endpoint === current)) {
            form.setFieldValue('endpoint', protocols[change.protocol as Protocol].endpoint)
          }
        }
        if ('endpoint' in change || 'protocol' in change) form.setFieldValue('apiKey','')
      }}
      onFinish={input => save(values(input))}>
      <Form.Item name="name" label="供应商名称" rules={[{required:true,whitespace:true,message:'请填写名称'}]}>
        <Input maxLength={120} placeholder="例如 工作室模型服务" />
      </Form.Item>
      <Form.Item name="protocol" label="接口协议" required>
        <Select options={Object.entries(protocols).map(([value,p]) => ({value,label:p.label}))} />
      </Form.Item>
      <Form.Item name="endpoint" label="API 基础地址" extra={'请求路径将追加 ' + protocols[protocol].path}
        rules={[{required:true,message:'请填写地址'},{ validator: async (_,value) => {
          try {
            const u = new URL(value)
            if (!u.search && !u.hash && !u.username && !u.password &&
              (u.protocol === 'https:' || (u.protocol === 'http:' && ['127.0.0.1','localhost','[::1]'].includes(u.hostname)))) return
          } catch { /* Show the same field error for malformed URLs. */ }
          throw Error('请输入 HTTPS 地址，本机回环地址可使用 HTTP')
        } }]}>
        <Input maxLength={2048} />
      </Form.Item>
      <Form.Item name="apiKey" label="API Key" rules={[{ required: !keepKey, whitespace:true, message:'请输入 API Key' }]}>
        <Input.Password autoComplete="new-password" maxLength={4096}
          placeholder={keepKey ? '留空沿用现有密钥' : '地址或协议变更后需重新填写'} />
      </Form.Item>
      <Flex vertical gap="small" align="start">
        <Typography.Text type="secondary">测试将携带密钥请求此地址的 /models，部分兼容服务只支持直接验证模型。</Typography.Text>
        <Button loading={checking} onClick={check}>测试连接</Button>
        {notice && <Alert type={notice.ok ? 'success' : 'error'} title={notice.message} />}
      </Flex>
    </Form>
  </Modal>
}
