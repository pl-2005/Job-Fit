import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { DeleteOutlined, EditOutlined, KeyOutlined, PlusOutlined } from '@ant-design/icons'
import { Alert, Button, Card, Checkbox, Col, Empty, Flex, Modal, Popconfirm, Result, Row, Skeleton, Tag, theme, Tooltip, Typography } from 'antd'
import { read, writer } from '../shared/api'
import { PageHeader } from '../shared/Page'
import { CapabilityToggle, CheckTags } from './CapabilityTags'
import { ModelDialog } from './ModelDialog'
import { ProviderDialog } from './ProviderDialog'
import { Routing } from './Routing'
import { VerifyDialog } from './VerifyDialog'
import { addModels, enableInput, megaInputTokens, protocols, providerInput, tokenLabel, upsert, withoutModels,
  type Capability, type CatalogModel, type Check, type Draft, type DraftModel, type DraftProvider, type Purpose, type Settings } from './models'

type Editor = { type: 'provider'; provider?: DraftProvider; picking?: boolean } |
  { type: 'model'; provider: DraftProvider; model: DraftModel }
const key = ['settings','models'] as const
const path = '/settings/models'

/** 以生效版本为草稿基线，统一提交供应商、模型和任务绑定。 */
export default function SettingsPage() {
  const cache = useQueryClient()
  const { token } = theme.useToken()
  const query = useQuery({ queryKey:key, queryFn:() => read<Settings>(path), retry:false })
  const [changes,setChanges] = useState<Draft>()
  const [editor,setEditor] = useState<Editor>()
  const [testError,setTestError] = useState('')
  const [testing,setTesting] = useState<Record<string,Capability[]>>({})
  const [openModels,setOpenModels] = useState<string[]>([])
  const [verification,setVerification] = useState<{ providerId:string; modelIds:string[] }>()
  const [tasksOpen,setTasksOpen] = useState(false)
  const [tasksError,setTasksError] = useState('')
  const [savePrompt,setSavePrompt] = useState(false)
  const save = useMutation({
    gcTime:0,
    mutationFn: () => writer()<Settings>(path,'PUT',enableInput(changes!)),
    onSuccess: result => {
      cache.setQueryData(key,result)
      setChanges(undefined)
      void cache.invalidateQueries({queryKey:['model-route']})
    },
    onError: () => cache.invalidateQueries({queryKey:key}),
  })
  /** 按任务配置直接写入生效配置，单次选择即完成启用。 */
  const bind = useMutation({
    gcTime:0,
    mutationFn: ({ purpose, modelId }:{ purpose:Purpose; modelId?:string }) => {
      const bindings = active.bindings.filter(b => b.purpose !== purpose)
      if (modelId) bindings.push({ purpose, modelId })
      return writer()<Settings>(path,'PUT',enableInput({ ...active, bindings }))
    },
    onSuccess: result => {
      cache.setQueryData(key,result)
      setTasksError('')
      void cache.invalidateQueries({queryKey:['model-route']})
    },
    onError: () => cache.invalidateQueries({queryKey:key}),
  })
  useEffect(() => {
    if (!changes) return
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = true }
    window.addEventListener('beforeunload',warn)
    return () => window.removeEventListener('beforeunload',warn)
  },[changes])

  if (!query.data) return <>
    <PageHeader title="模型服务" />
    {query.isPending ? <Skeleton active /> :
      <Result status="warning" title="无法读取模型服务" subTitle={query.error?.message}
        extra={<Button onClick={() => query.refetch()}>重试</Button>} />}
  </>

  const active = query.data
  const draft: Draft = changes ?? active
  const conflict = draft.activeRevision !== active.activeRevision
  const verificationProvider = verification && draft.providers.find(p => p.id === verification.providerId)
  const verificationModels = verification ? draft.models.filter(m => verification.modelIds.includes(m.id)) : []
  const close = () => setEditor(undefined)
  /** 进入按任务配置前，若有未保存草稿先提示保存并启用。 */
  function openTasks() {
    if (save.isPending) return
    setTasksError('')
    bind.reset()
    if (!changes) { setTasksOpen(true); return }
    if (conflict) {
      setTasksError('生效版本已变化，请放弃修改并载入最新配置后再进入')
      return
    }
    setSavePrompt(true)
  }
  /** 用户确认后保存并启用当前配置，成功才进入按任务配置。 */
  async function saveAndOpenTasks() {
    try {
      await save.mutateAsync()
      setSavePrompt(false)
      setTasksOpen(true)
    } catch {
      setSavePrompt(false)
      setTasksError('进入按任务配置前需要先保存并启用当前配置，请处理上方错误后重试')
    }
  }
  function update(value: Draft) {
    save.reset()
    setChanges(value)
    close()
  }
  function removeProvider(id:string) {
    const ids = draft.models.filter(m => m.providerId === id).map(m => m.id)
    update({ ...withoutModels(draft,ids), providers:draft.providers.filter(p => p.id !== id) })
  }
  function markInput(m:DraftModel, checked:boolean) {
    update({ ...draft, models:upsert(draft.models,
      { ...m, maxInputTokens:checked ? megaInputTokens : null, capabilities:[], validationIds:[], runs:[] }) })
  }
  /** 先保存新增模型，再询问是否立即验证所选能力；结果直接写回草稿。 */
  function addProviderModels(provider: DraftProvider, items: CatalogModel[]) {
    const known = new Set(draft.models.map(m => m.id))
    const next = addModels(draft,provider,items)
    const modelIds = next.models.filter(m => !known.has(m.id)).map(m => m.id)
    update(next)
    if (modelIds.length) setVerification({ providerId:provider.id, modelIds })
  }
  function patchModels(change: (models: DraftModel[]) => DraftModel[]) {
    save.reset()
    setChanges(previous => {
      const base = previous ?? active
      return { ...base, models:change(base.models) }
    })
  }
  /** 列表中长按能力后验证：单项只测该项，「全部能力」按未通过或未测试项依次测试。 */
  async function testCapabilities(provider: DraftProvider, model: DraftModel, kinds: Capability[],
    fromSummary = false) {
    setTestError('')
    if (fromSummary) setTesting(prev => ({ ...prev,
      [model.id]: [...new Set([...(prev[model.id] ?? []), ...kinds])] }))
    try {
      for (const kind of kinds) {
        try {
          const result = await writer()<{ validationId:string; checks:Check[] }>('/settings/models/check','POST',{
            model: { providerId:model.providerId, label:model.label, upstreamModelId:model.upstreamModelId,
              maxInputTokens:model.maxInputTokens },
            provider: providerInput(provider), capabilities:[kind],
          })
          patchModels(rows => rows.map(row => row.id === model.id ? {
            ...row,
            capabilities: [...row.capabilities.filter(c => !result.checks.some(r => r.kind === c.kind)), ...result.checks],
            validationIds: [...(row.validationIds ?? []), result.validationId],
            runs: [...(row.runs ?? []), { id:result.validationId, kind }],
          } : row))
        } finally {
          if (fromSummary) setTesting(prev => ({ ...prev,
            [model.id]: (prev[model.id] ?? []).filter(value => value !== kind) }))
        }
      }
    } catch (error) { setTestError((error as Error).message) }
    finally {
      if (fromSummary) setTesting(prev => ({ ...prev, [model.id]: [] }))
    }
  }
  function action(label:string, icon:React.ReactNode, onClick:()=>void) {
    return <Tooltip placement="bottom" title={label}><Button type="text" icon={icon} aria-label={label}
      disabled={save.isPending} onClick={onClick} /></Tooltip>
  }
  const header = <PageHeader title="模型服务">
    <Tag color={active.activeRevision ? 'success' : 'default'}>{active.activeRevision ? '已启用 · v'+active.activeRevision : '未配置'}</Tag>
    {changes && <Popconfirm title="放弃草稿并载入生效配置？" onConfirm={() => {setChanges(undefined); save.reset()}}>
        <Button disabled={save.isPending}>放弃修改</Button>
    </Popconfirm>}
    <Button type="primary" disabled={!changes || conflict} loading={save.isPending} onClick={() => save.mutate()}>保存并启用</Button>
  </PageHeader>
  return <>{header}<Flex vertical gap="large">
    {changes && <Alert type={conflict ? 'warning' : 'info'} showIcon title={conflict
      ? '生效版本已变化，草稿仍保留。请核对后放弃修改并载入新版本。'
      : '更改尚未启用。离开本页会丢失草稿，保存后需重新确认未发送的任务。'} />}
    {save.error && <Alert type="error" showIcon title={save.error.message} />}
    {tasksError && <Alert type="error" showIcon closable title={tasksError} onClose={() => setTasksError('')} />}
    {testError && <Alert type="error" showIcon closable title={testError} onClose={() => setTestError('')} />}
    {save.isSuccess && !changes && <Alert type="success" title="模型配置已启用" showIcon />}
    <Row gutter={[20,20]}>
      <Col xs={24} lg={14}>
        <Card title="供应商与模型" extra={<Button icon={<PlusOutlined />} disabled={save.isPending}
          onClick={() => setEditor({type:'provider'})}>添加供应商</Button>}>
          {!draft.providers.length && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无供应商" />}
          <Flex vertical gap="middle">
            {draft.providers.map(p => <Card key={p.id} size="small">
              <Flex align="start" justify="space-between" gap="small">
                <Flex vertical gap={4} style={{minWidth:0, flex:1}}>
                  <Flex align="center" gap={6} style={{minWidth:0}}>
                    <Typography.Text strong ellipsis={{ tooltip:p.name }} style={{minWidth:0}}>{p.name}</Typography.Text>
                    <Tooltip placement="bottom" title={`API Key ${p.apiKey ? '待保存' : p.keyConfigured ? '已配置' : '未配置'}`}>
                      <span style={{ flexShrink:0, display:'inline-flex', alignItems:'center', justifyContent:'center',
                        width:22, height:22, borderRadius:'50%',
                        background: p.apiKey ? token.colorWarning : p.keyConfigured ? token.colorSuccess : token.colorTextTertiary }}>
                        <KeyOutlined aria-label={`API Key ${p.apiKey ? '待保存' : p.keyConfigured ? '已配置' : '未配置'}`}
                          style={{ color:'#fff', fontSize:12 }} />
                      </span>
                    </Tooltip>
                  </Flex>
                  <Typography.Text type="secondary" style={{display:'block'}}
                    ellipsis={{ tooltip:`${protocols[p.protocol].label} · ${p.endpoint}` }}>{protocols[p.protocol].label} · {p.endpoint}</Typography.Text>
                </Flex>
                <Flex align="center" wrap={false} style={{flexShrink:0}}>
                  {action('编辑供应商',<EditOutlined />,() => setEditor({type:'provider',provider:p}))}
                  <Popconfirm placement="bottom" title="移除此供应商、所属模型和绑定？" onConfirm={() => removeProvider(p.id)}>
                    <Button type="text" disabled={save.isPending} danger icon={<DeleteOutlined />} aria-label="移除供应商" />
                  </Popconfirm>
                  <Button icon={<PlusOutlined />} disabled={save.isPending}
                    onClick={() => setEditor({type:'provider',provider:p,picking:true})}>添加模型</Button>
                </Flex>
              </Flex>
              {draft.models.filter(m => m.providerId===p.id).map(m => <Flex key={m.id} align="center"
                justify="space-between" gap="small" style={{marginTop:16}}>
                <Flex vertical gap={4} style={{minWidth:0, flex:1}}>
                  <Flex align="center" gap="small" wrap>
                    <Typography.Text strong>{m.label}</Typography.Text>
                    <CapabilityToggle checks={m.capabilities} expanded={openModels.includes(m.id)}
                      disabled={save.isPending}
                      onToggle={() => setOpenModels(prev => prev.includes(m.id)
                        ? prev.filter(id => id !== m.id) : [...prev, m.id])}
                      onTest={kinds => testCapabilities(p,m,kinds,true)} />
                  </Flex>
                  <Flex align="center" gap="small" wrap>
                    <Typography.Text type="secondary">{[m.label !== m.upstreamModelId && m.upstreamModelId,
                      m.maxInputTokens && '最大输入 '+tokenLabel(m.maxInputTokens)+' tokens'].filter(Boolean).join(' · ')}</Typography.Text>
                    <Tooltip placement="bottom" title="标记最大输入为 1,000,000 tokens">
                      <Checkbox checked={m.maxInputTokens === megaInputTokens} disabled={save.isPending}
                        aria-label={'标记 '+m.upstreamModelId+' 支持 1M 输入'} onChange={e => markInput(m,e.target.checked)}>
                        1M
                      </Checkbox>
                    </Tooltip>
                  </Flex>
                  {openModels.includes(m.id) && <CheckTags checks={m.capabilities} disabled={save.isPending}
                    testing={testing[m.id]} onTest={kind => testCapabilities(p,m,[kind])} />}
                </Flex>
                <Flex wrap={false} style={{flexShrink:0}}>
                  {!m.capabilities.length && <Button size="small" disabled={save.isPending}
                    onClick={() => setEditor({type:'model',provider:p,model:m})}>验证能力</Button>}
                  {action('编辑模型',<EditOutlined />,() => setEditor({type:'model',provider:p,model:m}))}
                  <Popconfirm placement="bottom" title="移除此模型和关联绑定？" onConfirm={() => update(withoutModels(draft,[m.id]))}>
                    <Button aria-label="删除模型" type="text" disabled={save.isPending} danger icon={<DeleteOutlined />} />
                  </Popconfirm>
                </Flex>
              </Flex>)}
            </Card>)}
          </Flex>
        </Card>
      </Col>
      <Col xs={24} lg={10}><Routing draft={draft} active={active} update={update} disabled={save.isPending}
        open={tasksOpen} opening={save.isPending} onOpen={openTasks}
        onClose={() => setTasksOpen(false)}
        bind={(purpose,modelId) => bind.mutate({purpose,modelId})}
        binding={bind.isPending} bindError={bind.isError ? bind.error.message : ''} /></Col>
    </Row>
    {editor?.type==='provider' && <ProviderDialog provider={editor.provider} close={close}
      picking={editor.picking} models={draft.models} save={addProviderModels} />}
    {editor?.type==='model' && <ModelDialog provider={editor.provider} model={editor.model} close={close}
      save={m => update({...draft,models:upsert(draft.models,m)})} />}
    {verification && verificationProvider && verificationModels.length > 0 &&
      <VerifyDialog provider={verificationProvider} models={verificationModels}
        close={() => setVerification(undefined)} apply={patchModels} />}
    <Modal open={savePrompt} title="保存并启用当前配置？" okText="保存并启用" cancelText="取消"
      confirmLoading={save.isPending} closable={!save.isPending} keyboard={!save.isPending}
      mask={{ closable:!save.isPending }} onOk={saveAndOpenTasks}
      onCancel={() => { if (!save.isPending) setSavePrompt(false) }}>
    </Modal>
  </Flex></>
}
