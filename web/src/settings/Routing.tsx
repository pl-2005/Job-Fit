import { SlidersOutlined } from '@ant-design/icons'
import { Alert, Button, Card, Col, Drawer, Flex, Row, Select, Typography } from 'antd'
import { bound, capabilityNames, effective, groups, modelName, taskModules, taskNames, usable,
  type Capability, type Draft, type Purpose, type Settings } from './models'

/** 默认模型编辑草稿；按任务配置直接写入生效配置并立即启用。 */
export function Routing({ draft, active, update, disabled, open, opening, onOpen, onClose, bind, binding, bindError }: {
  draft: Draft; active: Settings; update: (next: Draft) => void; disabled: boolean
  open: boolean; opening: boolean; onOpen: () => void; onClose: () => void
  bind: (purpose: Purpose, modelId?: string) => void; binding: boolean; bindError: string
}) {
  function picker(purpose: Purpose, name: string, needs: Capability[], live = false) {
    const source = live ? active : draft
    // 抽屉展示任务实际生效的模型：未单独绑定时显示回退的默认模型，而不是留空。
    const id = live ? effective(active,purpose) : bound(draft,purpose)
    const choices = source.models.filter(m => usable(m,needs))
    const invalid = !!id && !choices.some(m => m.id === id)
    const unsupported = purpose === 'interview_media'
    const options = choices.map(m => ({value:m.id,label:modelName(source,m.id),disabled:false}))
    if (invalid) options.push({value:id,label:'需重新验证 · ' + modelName(source,id),disabled:true})
    return <Flex key={purpose} vertical gap={6}>
      <Typography.Text strong>{name}</Typography.Text>
      <Select aria-label={name} allowClear value={id} options={options}
        disabled={unsupported || disabled || (live && binding)}
        status={invalid ? 'error' : undefined}
        placeholder={unsupported ? '音视频能力暂未接入' : '未配置'}
        notFoundContent={'需要通过验证的能力：' + needs.map(k => capabilityNames[k]).join('、')}
        onChange={value => {
          if (live) {
            bind(purpose,value)
            return
          }
          const bindings = draft.bindings.filter(b => b.purpose !== purpose)
          if (value) bindings.push({purpose,modelId:value})
          update({...draft,bindings})
        }} />
      {!live && <Typography.Text type="secondary">当前生效 · {modelName(active,effective(active,purpose))}</Typography.Text>}
    </Flex>
  }
  const modules = new Map<string, typeof draft.capabilitiesByPurpose>()
  for (const item of draft.capabilitiesByPurpose) {
    const name = taskModules[item.purpose] ?? '其他任务'
    modules.set(name,[...(modules.get(name) ?? []),item])
  }
  return <Flex vertical gap="middle">
    <Card title="默认模型" extra={<Button icon={<SlidersOutlined />} loading={opening}
      onClick={onOpen}>按任务配置</Button>}>
      <Flex vertical gap="large">
        {groups.map(g => picker(g.purpose,g.name,g.requires))}
      </Flex>
    </Card>
    <Drawer open={open} onClose={onClose} placement="right"
      title="按任务配置" size="min(720px, 100vw)" mask={{ closable:true }}>
      <Flex vertical gap="large">
        <Typography.Text type="secondary">选择后立即生效。</Typography.Text>
        {bindError && <Alert type="error" showIcon title={bindError} />}
        {[...modules].map(([name,items]) => <Flex key={name} vertical gap="middle">
          <Typography.Title level={5} style={{margin:0}}>{name}</Typography.Title>
          <Row gutter={[16,16]}>
            {items.map(item => <Col key={item.purpose} xs={24} md={12}>
              {picker(item.purpose,taskNames[item.purpose],item.requires,true)}
            </Col>)}
          </Row>
        </Flex>)}
      </Flex>
    </Drawer>
  </Flex>
}
