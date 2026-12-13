import { useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Alert, Button, Checkbox, Flex, Input, Select, Typography } from 'antd'
import { ReloadOutlined } from '@ant-design/icons'
import { writer } from '../shared/api'
import { SelectionCheckmark } from '../shared/selection'
import { megaInputTokens, tokenLabel, type CatalogModel, type DraftProvider } from './models'

type Result = { ok: boolean; models: CatalogModel[]; error?: { message: string } }

async function discover({ id, name, protocol, endpoint, apiKey }: DraftProvider) {
  const result = await writer()<Result>('/settings/providers/check','POST',
    { providerId:id, name:name || '模型服务', protocol, endpoint, apiKey })
  if (!result.ok || !Array.isArray(result.models)) throw Error(result.error?.message || '无法获取模型列表')
  return result.models
}

/** 从当前连接读取模型目录，并在本次草稿中维护待加入的模型。 */
export function ModelPicker({ connection, existing, capacity, selected, onChange }: {
  connection?: DraftProvider; existing: string[]; capacity: number
  selected: CatalogModel[]; onChange: (items: CatalogModel[]) => void
}) {
  // A new picker mounts for each connection. Never include credentials in the query key.
  const [scope] = useState(() => crypto.randomUUID())
  const [manual,setManual] = useState<string>()
  const composing = useRef(false)
  const query = useQuery({
    queryKey:['provider-models',scope], enabled:!!connection, queryFn:()=>discover(connection!),
    retry:false, gcTime:0, refetchOnWindowFocus:false, refetchOnReconnect:false,
  })
  const catalog = new Map((query.data ?? []).map(m => [m.id,m]))
  const available = new Map([...catalog.values(),...selected].map(m => [m.id,m]))
  const known = new Set(existing)
  const full = selected.length >= capacity
  const value = manual?.trim() ?? ''
  const duplicate = known.has(value) || selected.some(m => m.id === value)
  const add = () => {
    if (value && !duplicate && !full) {
      onChange([...selected, available.get(value) ?? {id:value,label:value.slice(0,120),maxInputTokens:null}])
      setManual('')
    }
  }
  const mark = (id:string, checked:boolean) => onChange(selected.map(m => m.id === id
    ? {...m, maxInputTokens:checked ? megaInputTokens : catalog.get(id)?.maxInputTokens ?? null} : m))

  return <Flex vertical gap="small">
    <Flex align="center" justify="space-between">
      <Typography.Text strong>添加模型</Typography.Text>
      <Button icon={<ReloadOutlined />} loading={query.isFetching} disabled={!connection}
        onClick={()=>query.refetch()}>{query.isFetched ? '刷新列表' : '测试连接并获取列表'}</Button>
    </Flex>
    {query.error && <Alert type="warning" title={query.error.message} description="可刷新重试或手动添加模型。" />}
    {query.data && !query.error && <Typography.Text type="secondary">
      {query.data.length ? '连接成功，获取到 '+query.data.length+' 个模型' : '连接成功，列表为空，可手动添加模型'}
    </Typography.Text>}
    <Select mode="multiple" aria-label="可用模型" allowClear disabled={capacity <= 0} maxCount={capacity}
      loading={query.isFetching} placeholder="搜索模型名称或标识，可多选"
      menuItemSelectedIcon={({isSelected,disabled}) => <SelectionCheckmark checked={isSelected} disabled={disabled} />}
      showSearch={{optionFilterProp:'label'}} value={selected.map(m => m.id)}
      notFoundContent={query.isFetching ? '正在读取模型…' : '没有匹配的模型，可手动添加'}
      options={Array.from(available.values(),m => ({
        value:m.id, disabled:known.has(m.id),
        label:(m.label === m.id ? m.id : m.label+' · '+m.id)
          +(m.maxInputTokens ? ' · 最大输入 '+tokenLabel(m.maxInputTokens) : '')
          +(known.has(m.id) ? '（已添加）' : ''),
      }))}
      onChange={(ids:string[])=>onChange(ids.map(id=>available.get(id)!))} />
    {selected.length > 0 && <Flex vertical gap={4}>
      {selected.map(m => <Flex key={m.id} align="center" justify="space-between" gap="small">
        <Typography.Text type="secondary" style={{minWidth:0,overflowWrap:'anywhere'}}>
          {m.label === m.id ? m.id : m.label+' · '+m.id}
          {m.maxInputTokens && m.maxInputTokens !== megaInputTokens && ' · 最大输入 '+tokenLabel(m.maxInputTokens)}
        </Typography.Text>
        <Checkbox checked={m.maxInputTokens === megaInputTokens} aria-label={'标记 '+m.id+' 支持 1M 输入'}
          onChange={e => mark(m.id,e.target.checked)}>
          1M
        </Checkbox>
      </Flex>)}
    </Flex>}
    {full && <Typography.Text type="warning">配置最多可包含 100 个模型</Typography.Text>}
    {manual === undefined ? <Flex><Button type="link" onClick={()=>setManual('')}>手动添加模型</Button></Flex> :
      <Flex vertical gap={4}>
        <Flex gap="small">
          <Input aria-label="手动添加模型" maxLength={200} value={manual} placeholder="输入供应商支持的模型名称或别名"
            onChange={e=>setManual(e.target.value)}
            onCompositionStart={()=>{composing.current = true}}
            onCompositionEnd={()=>{composing.current = false}}
            onPressEnter={e=>{e.preventDefault(); if (!composing.current) add()}} />
          <Button disabled={!value || duplicate || full} onClick={add}>加入选择</Button>
        </Flex>
        {duplicate && <Typography.Text type="warning">该模型已添加或已选中</Typography.Text>}
      </Flex>}
  </Flex>
}
