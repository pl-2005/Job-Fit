import { useState } from 'react'
import { Flex, Form, Input, Modal, Select, Typography } from 'antd'
import { ModelPicker } from './ModelPicker'
import { protocols, type CatalogModel, type DraftModel, type DraftProvider, type Protocol } from './models'

type Fields = { name: string; protocol: Protocol; endpoint: string; apiKey?: string }

type Props = {
  provider?: DraftProvider; picking?: boolean; models: DraftModel[]
  save: (value: DraftProvider, selected: CatalogModel[]) => void; close: () => void
}

export function ProviderDialog(props: Props) {
  const [selected,setSelected] = useState<CatalogModel[]>([])
  const { provider, picking, models, save, close } = props
  const pickerProps = {
    selected, onChange:setSelected, capacity:100-models.length,
    existing:models.filter(m=>m.providerId === provider?.id).map(m=>m.upstreamModelId),
  }
  if (picking && provider) return <Modal open title={'添加模型 · '+provider.name} onCancel={close}
    onOk={()=>save(provider,selected)} okText="保存到草稿" okButtonProps={{disabled:!selected.length}}>
    <ModelPicker connection={provider} {...pickerProps} />
  </Modal>
  return <ProviderForm provider={provider} save={save} close={close} {...pickerProps} />
}

function ProviderForm({provider,save,close,...picker}: Pick<Props,'provider'|'save'|'close'> &
  Omit<React.ComponentProps<typeof ModelPicker>,'connection'>) {
  const [form] = Form.useForm<Fields>()
  const [id] = useState(() => provider?.id ?? crypto.randomUUID())
  const [revision,setRevision] = useState(0)
  const [ready,setReady] = useState(!!provider)
  const protocol: Protocol = Form.useWatch('protocol', form) ?? 'openai_responses'
  const endpoint = Form.useWatch('endpoint', form)?.trim().replace(/\/+$/, '')
  const unchanged = provider && provider.protocol === protocol && endpoint === provider.endpoint
  const keepKey = unchanged && (provider.keyConfigured || !!provider.apiKey)

  function values(input: Fields): DraftProvider {
    return { id, name: input.name.trim(), protocol: input.protocol, endpoint: input.endpoint.trim().replace(/\/+$/, ''),
      apiKey: input.apiKey?.trim() || (unchanged ? provider?.apiKey : undefined),
      keyConfigured: !!(unchanged && provider?.keyConfigured) }
  }

  const apiKey = Form.useWatch('apiKey', form)?.trim()
  const connection = ready && endpoint && (apiKey || keepKey)
    ? values({ name: form.getFieldValue('name') ?? '', protocol, endpoint, apiKey }) : undefined
  return <Modal open title={provider ? '编辑供应商' : '添加供应商'} onCancel={close} onOk={form.submit}
    okText="保存到草稿" mask={{closable:false}}>
    <Form layout="vertical" form={form} autoComplete="off"
      initialValues={{ name:provider?.name, protocol:provider?.protocol ?? 'openai_responses',
        endpoint:provider?.endpoint ?? protocols.openai_responses.endpoint }}
      onValuesChange={change => {
        if ('apiKey' in change || 'endpoint' in change || 'protocol' in change) {
          setReady(false)
          setRevision(r=>r+1)
          picker.onChange([])
        }
        if (change.protocol) {
          const current = form.getFieldValue('endpoint')
          if (Object.values(protocols).some(p => p.endpoint === current)) {
            form.setFieldValue('endpoint', protocols[change.protocol as Protocol].endpoint)
          }
        }
        if ('endpoint' in change || 'protocol' in change) form.setFieldValue('apiKey','')
      }}
      onFinish={input => save(values(input),picker.selected)}>
      <Form.Item name="name" label="供应商名称" rules={[{required:true,whitespace:true,message:'请填写名称'}]}>
        <Input maxLength={120} placeholder="例如 工作室模型服务" />
      </Form.Item>
      <Form.Item name="protocol" label="接口协议" required>
        <Select options={Object.entries(protocols).map(([value,p]) => ({value,label:p.label}))} />
      </Form.Item>
      <Form.Item name="endpoint" label="API 基础地址（Base URL）" extra={'请求路径将追加 ' + protocols[protocol].path}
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
        <Input.Password onChange={e=>{if ((e.nativeEvent as InputEvent).inputType === 'insertFromPaste') setReady(true)}}
          onBlur={()=>setReady(true)} autoComplete="new-password" maxLength={4096}
          placeholder={keepKey ? '留空沿用现有密钥' : '地址或协议变更后需重新填写'} />
      </Form.Item>
      <Flex vertical gap="small">
        <Typography.Text type="secondary">粘贴密钥或离开密钥输入框后，自动请求此地址的 /models 获取列表。</Typography.Text>
        <ModelPicker key={revision} connection={connection} {...picker} />
      </Flex>
    </Form>
  </Modal>
}
