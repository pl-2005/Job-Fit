import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeftOutlined, EditOutlined } from '@ant-design/icons'
import { Alert, Button, Card, Checkbox, Col, Descriptions, Empty, Flex, Form, Modal,
  Popconfirm, Radio, Result, Row, Skeleton, Tag, Typography } from 'antd'
import { read, writer } from '../../shared/api'
import { FieldsForm } from '../FieldsForm'
import { normalize, type ItemValues } from '../formValues'
import { sections, single, type Fields } from '../model'
import { activeBatch, importUrl, position, sourceName, type Batch, type Candidate, type Decision } from './model'
import { useBatch, useBatchChange, useCandidates } from './queries'

const labels: Record<keyof Fields,string> = {
  nameZh: '中文姓名', nameEn: '英文姓名', headline: '求职标题', location: '所在地', contacts: '联系方式',
  links: '链接', text: '简介', title: '名称', organization: '组织或角色', startMonth: '开始月份',
  endMonth: '结束月份', facts: '说明与成果', url: '相关链接', label: '技能名称', detail: '使用场景',
  original: '原名', translated: '译名', confirmed: '确认译名',
}

function display(value: unknown): string {
  if (typeof value === 'boolean') return value ? '是' : '否'
  if (Array.isArray(value)) return value.map(v => typeof v === 'string' ? v : v.label + ' · ' + v.value).join('、')
  return String(value)
}

function Values({ value }: { value: Fields }) {
  return <Descriptions size="small" column={1} styles={{ content: { overflowWrap: 'anywhere' } }}
    items={Object.entries(value).map(([key,v]) =>
      ({ key, label: labels[key as keyof Fields], children: display(v) }))} />
}

function Evidence({ batch, source }: { batch: Batch; source: Candidate['sources'][number] }) {
  const [open,setOpen] = useState(false)
  const index = batch.sources.findIndex(s => s.units.some(unit => unit.id === source.unitId))
  const original = useQuery({ queryKey: ['revision',source.textRevisionId], enabled: open,
    queryFn: () => read<{text:string}>('/import-text-revisions/' + source.textRevisionId) })
  const label = (index < 0 ? '已移除来源' : sourceName(batch.sources[index],index)) + ' · ' + position(source.locator)
  return <>
    <Button type="link" style={{ whiteSpace: 'normal', height: 'auto', paddingInline: 0, textAlign: 'start' }}
      onClick={() => setOpen(true)}>{label}</Button>
    <Modal open={open} title={label} footer={null} onCancel={() => setOpen(false)} loading={original.isPending}>
      <Typography.Paragraph style={{ whiteSpace: 'pre-wrap' }}>{original.error?.message ?? original.data?.text}</Typography.Paragraph>
    </Modal>
  </>
}

function CandidateEditor({ batch, candidate, close, saved }: {
  batch: Batch; candidate: Candidate; close: () => void; saved: () => void
}) {
  const [write] = useState(writer)
  const cache = useQueryClient()
  const value = candidate.corrected ?? candidate.extracted
  const save = useMutation({
    mutationFn: (values: ItemValues) => write('/imports/' + batch.id + '/candidates/' + candidate.id, 'PATCH',
      { expectedVersion: candidate.version, corrected: normalize(values), expectedConflictRevisionId: candidate.conflictRevisionId }),
    onSuccess: async () => { await cache.invalidateQueries({queryKey:['imports',batch.id]}); saved(); close() },
  })
  const [form] = Form.useForm<ItemValues>()
  return <Modal open title={'校正候选 · ' + sections[candidate.kind][0]} confirmLoading={save.isPending}
    okText="保存核对内容" onOk={form.submit} onCancel={close}>
    <Form form={form} layout="vertical" initialValues={{ ...value, facts: value.facts?.join('\n') }}
      onFinish={values => save.mutate(values)}>
      <FieldsForm kind={candidate.kind} />
    </Form>
    {save.error && <Alert type="error" title={save.error.message} />}
  </Modal>
}

type Selection = { decision: Decision; fieldPaths: string[] }
function defaults(c: Candidate): Selection {
  return { decision: c.decision ?? (c.oldValue ? 'supplement' : 'add'), fieldPaths: c.fieldPaths ?? [] }
}

/** 保留候选选择和字段决策，提交时携带批次及候选的版本。 */
export default function ReviewPage({ id }: { id: string }) {
  const batch = useBatch(id)
  const candidates = useCandidates(id)
  const change = useBatchChange(id)
  const cache = useQueryClient()
  const draft = useMutation({
    mutationFn: ({ candidate, choice }: { candidate: Candidate; choice: Selection }) =>
      writer()('/imports/' + id + '/candidates/' + candidate.id, 'PATCH', {
        ...choice, expectedVersion: candidate.version, expectedConflictRevisionId: candidate.conflictRevisionId,
      }),
    onSuccess: () => cache.invalidateQueries({ queryKey: ['imports',id,'candidates'] }),
  })
  const [editing,setEditing] = useState<Candidate>()
  const [selected,setSelected] = useState<string[]>([])
  const [choices,setChoices] = useState<Record<string,Selection>>({})
  if (candidates.error || batch.error) return <Result status="warning" title="无法读取核对内容" extra={<Button href={importUrl(id)}>返回来源</Button>} />
  if (!batch.data || !candidates.data) return <Skeleton active />
  const current = batch.data
  if (current.state === 'done' || current.state === 'discarded') return <Result status="success"
    title={current.state === 'done' ? '已完成核对' : '已放弃导入'} extra={<Button href="#/">返回我的资料</Button>} />
  const pending = candidates.data.filter(c => c.disposition === 'pending')
  const checked = pending.filter(c => selected.includes(c.id))
  function select(c: Candidate, patch: Partial<Selection>) {
    setChoices(old => ({...old, [c.id]: { ...(old[c.id] ?? defaults(c)), ...patch }}))
    setSelected(old => old.includes(c.id) ? old : [...old,c.id])
  }
  const decisions = checked.map(c => ({
    candidateId: c.id, expectedVersion: c.version, ...(choices[c.id] ?? defaults(c)),
    expectedConflictRevisionId: c.conflictRevisionId ?? undefined,
  }))
  const incomplete = decisions.some(d => ['replace','supplement'].includes(d.decision) && !d.fieldPaths.length)
  return <Flex vertical gap="middle">
    <Flex gap="small" align="center" wrap>
      <Button href={importUrl(id)} type="text" icon={<ArrowLeftOutlined />} aria-label="返回导入资料" />
      <Typography.Title level={2} style={{ margin: 0 }}>核对导入 / 替换</Typography.Title>
    </Flex>
    <Alert type="info" title="点击出处查看原文。只应用勾选项，返回或关闭不会修改正式资料。" />
    {!pending.length && <Empty description="暂无待核对候选，请返回检查来源" />}
    <Flex justify="space-between" align="center" wrap>
      <Checkbox checked={!!pending.length && checked.length===pending.length}
        indeterminate={!!checked.length && checked.length<pending.length}
        onChange={e => setSelected(e.target.checked ? pending.map(c => c.id) : [])}>全选（{checked.length}/{pending.length}）</Checkbox>
      <Popconfirm title={'确认应用 ' + checked.length + ' 项决定？'} description="替换仅修改选定的字段。"
        onConfirm={() => change.mutate({ path:'/apply',data:{expectedVersion:current.version, choices:decisions},
          onSuccess: result => {
            setSelected([]); setChoices({})
            if (result.state === 'done') localStorage.removeItem(activeBatch)
          } })}>
        <Button type="primary" disabled={!checked.length || incomplete} loading={change.isPending}>应用所选</Button>
      </Popconfirm>
    </Flex>
    {incomplete && <Alert type="warning" title="请为补充或替换选择具体字段" />}
    {change.error && <Alert type="error" title={change.error.message}
      description="如原资料已变更，请打开校正并保存，以重新匹配最新资料。" />}
    {draft.error && <Alert type="error" title={draft.error.message} />}
    {pending.map(c => {
      const choice = choices[c.id] ?? defaults(c)
      const value = c.corrected ?? c.extracted
      return <Card key={c.id} title={<Checkbox checked={selected.includes(c.id)}
        onChange={e => setSelected(old => e.target.checked ? [...old,c.id] : old.filter(x => x!==c.id))}>
        {sections[c.kind][0]}</Checkbox>}
        extra={<Button icon={<EditOutlined />} onClick={() => setEditing(c)}>校正</Button>}>
        <Flex vertical gap="middle">
          <Flex wrap>{c.sources.map(s => <Evidence key={s.textRevisionId} source={s} batch={current} />)}</Flex>
          <Row gutter={[16,16]}>
            {c.oldValue && <Col xs={24} md={12}><Tag>原资料</Tag><Values value={c.oldValue} /></Col>}
            <Col xs={24} md={c.oldValue ? 12 : 24}><Tag color="blue">{c.corrected ? '已校正' : '候选值'}</Tag><Values value={value} /></Col>
          </Row>
          <Radio.Group value={choice.decision} onChange={e => select(c,{decision:e.target.value,fieldPaths:[]})}
            style={{ display: 'flex', flexWrap: 'wrap', rowGap: 8 }}>
            {(!c.oldValue || !single(c.kind)) && <Radio value="add">新增</Radio>}
            {c.oldValue && <><Radio value="supplement">补充</Radio><Radio value="replace">替换</Radio></>}
            <Radio value="skip">跳过</Radio>
          </Radio.Group>
          {['supplement','replace'].includes(choice.decision) && <Checkbox.Group value={choice.fieldPaths}
            onChange={fieldPaths => select(c,{fieldPaths})} options={Object.keys(value).map(key => ({
              value:key, label:labels[key as keyof Fields],
            }))} />}
          <Flex justify="end">
            <Button type="link" disabled={!choices[c.id] || draft.isPending} onClick={() => draft.mutate({candidate:c,choice})}>
              {draft.isSuccess && draft.variables.candidate.id===c.id && draft.variables.choice===choice ? '决定已暂存' : '暂存决定'}
            </Button>
          </Flex>
        </Flex>
      </Card>
    })}
    {editing && <CandidateEditor batch={current} candidate={editing} close={() => setEditing(undefined)}
      saved={() => {
        setChoices(previous => { const next = {...previous}; delete next[editing.id]; return next })
        setSelected(previous => previous.filter(id => id !== editing.id))
      }} />}
  </Flex>
}
