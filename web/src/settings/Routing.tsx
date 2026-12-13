import { Card, Collapse, Flex, Select, Typography } from 'antd'
import { bound, capabilityNames, effective, groups, modelName, taskNames, usable,
  type Capability, type Draft, type Purpose, type Settings } from './models'

/** 按已通过的能力筛选可绑定模型，并展示任务实际采用的路由。 */
export function Routing({ draft, active, update, disabled }: {
  draft: Draft; active: Settings; update: (next: Draft) => void; disabled: boolean
}) {
  function picker(purpose: Purpose, name: string, needs: Capability[], isDefault = false) {
    const id = bound(draft,purpose)
    const choices = draft.models.filter(m => usable(m,needs))
    const invalid = !!id && !choices.some(m => m.id === id)
    const selected = draft.models.find(m => m.id === effective(draft,purpose))
    const inherits = !id && !isDefault && purpose !== 'interview_media'
    const unsupported = purpose === 'interview_media'
    const options = choices.map(m => ({value:m.id,label:modelName(draft,m.id),disabled:false}))
    if (invalid) options.push({value:id,label:'需重新验证 · ' + modelName(draft,id),disabled:true})
    return <Flex key={purpose} vertical gap={6}>
      <Typography.Text strong>{name}</Typography.Text>
      <Select aria-label={name} allowClear value={id} options={options} disabled={unsupported || disabled}
        status={invalid ? 'error' : undefined}
        placeholder={unsupported ? '音视频能力暂未接入' : inherits ? '跟随默认' : '未配置'}
        notFoundContent={'需要通过验证的能力：' + needs.map(k => capabilityNames[k]).join('、')}
        onChange={value => {
          const bindings = draft.bindings.filter(b => b.purpose !== purpose)
          if (value) bindings.push({purpose,modelId:value})
          update({...draft,bindings})
        }} />
      {inherits && <Typography.Text type={selected && !usable(selected,needs) ? 'warning' : 'secondary'}>
        {selected && !usable(selected,needs) ? '默认模型缺少所需能力，请单独指定' : '跟随默认 · ' + modelName(draft,selected?.id)}
      </Typography.Text>}
      <Typography.Text type="secondary">当前生效 · {modelName(active,effective(active,purpose))}</Typography.Text>
    </Flex>
  }
  return <Flex vertical gap="middle">
    <Card title="默认模型">
      <Flex vertical gap="large">
        {groups.map(g => picker(g.purpose,g.name,g.requires,true))}
      </Flex>
    </Card>
    <Collapse items={[{key:'tasks',label:'按任务配置', children:<Flex vertical gap="large">
      {draft.capabilitiesByPurpose.map(item => picker(item.purpose,taskNames[item.purpose],item.requires))}
    </Flex>}]} />
  </Flex>
}
