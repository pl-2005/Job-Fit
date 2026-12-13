import { Alert, Button, Collapse, Flex, Form, Modal, Popconfirm } from 'antd'
import { DeleteOutlined } from '@ant-design/icons'
import { useProfileMutation } from './queries'
import { DefaultsForm, FieldsForm } from './FieldsForm'
import { sections, type Defaults, type Target, type Workspace } from './model'
import { normalize, type ItemValues } from './formValues'

type FormValues = ItemValues | Defaults

/** 以打开时的版本为编辑基线，发现条目或资料版本变化时保留输入供核对。 */
export default function Editor({ target, latest, close }: { target: Target; latest: Workspace; close: () => void }) {
  const [form] = Form.useForm<FormValues>()
  const save = useProfileMutation(close)
  const [dialog, context] = Modal.useModal()
  const item = target.kind === 'defaults' ? undefined : target.item
  const data = item?.data
  const identity = latest.items.find(row => row.kind === 'identity')?.data
  const current = latest.items.find(row => row.id === item?.id)
  const outdated = target.kind === 'defaults'
    ? latest.profile.version !== target.profile.version
    : item && current?.revisionId !== item.revisionId
  const initial = target.kind === 'defaults' ? target.profile.displayDefaults : {
    ...(target.kind === 'proper_name' && { confirmed: false }),
    ...data, facts: data?.facts?.join('\n'),
  }
  function submit(values: FormValues) {
    if (target.kind === 'defaults' && 'name' in values) {
      save.mutate({ action: 'defaults', profile: target.profile, values })
    } else if (target.kind !== 'defaults' && !('name' in values)) {
      const data = normalize(values)
      save.mutate(target.item
        ? { action: 'edit', item: target.item, data }
        : { action: 'create', kind: target.kind, data })
    }
  }

  function cancel() {
    if (!form.isFieldsTouched()) return close()
    dialog.confirm({ title: '放弃未保存的修改？', okText: '放弃', cancelText: '继续编辑', onOk: close })
  }
  return <Modal open title={target.kind === 'defaults' ? '简历展示默认值' :
      (item ? '编辑' : '添加') + sections[target.kind][0]}
    onCancel={cancel} closable={!save.isPending} keyboard={!save.isPending}
    mask={{ closable: false }} footer={<Flex align="center" gap="small">
      {item && <Popconfirm title="移除此项资料？" description="已有历史修订会保留。"
        onConfirm={() => save.mutate({ action: 'archive', item })} okText="移除" cancelText="取消">
        <Button danger disabled={save.isPending || !!outdated} icon={<DeleteOutlined />}>移除</Button>
      </Popconfirm>}
      <span style={{ flex: 1 }} />
      <Button disabled={save.isPending} onClick={cancel}>取消</Button>
      <Button type="primary" loading={save.isPending} disabled={!!outdated} onClick={form.submit}>保存</Button>
    </Flex>}>
    {context}
    <Form form={form} layout="vertical" disabled={save.isPending} initialValues={initial}
      onFinish={submit}>
      {target.kind === 'defaults' ? <DefaultsForm identity={identity} /> : <FieldsForm kind={target.kind} />}
    </Form>
    {outdated && <Alert type="warning" title="此项已变更，请保留所需输入后重新打开。"
      description={<Collapse ghost size="small" items={[{
        key: 'latest',
        label: '查看最新内容',
        children: <pre style={{ margin: 0, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
          {JSON.stringify(target.kind === 'defaults' ? latest.profile.displayDefaults :
            current?.data ?? '已移除', null, 2)}
        </pre>,
      }]} />} />}
    {save.error && <Alert type="error" title={save.error.message} />}
  </Modal>
}
