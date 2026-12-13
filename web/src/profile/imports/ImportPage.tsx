import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { ArrowLeftOutlined, DeleteOutlined, EditOutlined } from '@ant-design/icons'
import { Alert, Button, Card, Checkbox, Col, Collapse, Empty, Flex, Image, Input, Modal,
  Popconfirm, Result, Row, Skeleton, Tag, Typography, type UploadFile } from 'antd'
import { FilePicker, uploadSelected } from '../../shared/FilePicker'
import { activeBatch, importUrl, position, reviewUrl, sourceName, type Batch, type Unit } from './model'
import { useBatch, useBatchChange } from './queries'
import { SendPreview } from './SendPreview'
import { RetryUnit } from './RetryUnit'

function Sources({ batch }: { batch: Batch }) {
  const change = useBatchChange(batch.id)
  const [edit, setEdit] = useState<Unit>()
  const [draft, setDraft] = useState('')
  const [excluded, setExcluded] = useState<string[]>([])
  const [send, setSend] = useState<'ocr' | 'import_extract'>()
  const units = batch.sources.flatMap(s => s.units)
  const selected = (state: Unit['state']) => units.filter(u => u.state === state && !excluded.includes(u.id)).map(u => u.id)
  const ready = selected('ready')
  const scans = selected('needs_ocr')
  const version = { expectedVersion: batch.version }
  const patch = (u: Unit, action: 'correct' | 'skip') => change.mutate({
    path: '/units/' + u.id, method: 'PATCH',
    data: { expectedVersion: u.version, action, text: action === 'correct' ? draft : undefined },
    onSuccess: () => setEdit(undefined),
  })
  return <Flex vertical gap="middle">
    <Flex wrap align="center" justify="space-between">
      <Typography.Text>已选 {ready.length} 条文字 · {scans.length} 张扫描页</Typography.Text>
      <Button type="link" onClick={() => setExcluded(excluded.length ? [] : units.map(u => u.id))}>
        {excluded.length ? '全部选中' : '取消全选'}
      </Button>
    </Flex>
    <Collapse defaultActiveKey={batch.sources[0]?.id} items={batch.sources.map((s,index) => ({
      key: s.id, label: sourceName(s,index) + '（' + s.units.length + '）',
      extra: <Popconfirm title="移除来源并作废相关待核对项？" onConfirm={() => change.mutate({
        path: '/sources', method: 'PATCH', data: { ...version, removeSourceIds: [s.id] },
      })}><Button type="text" danger icon={<DeleteOutlined />} aria-label="移除来源"
        onClick={e => e.stopPropagation()} /></Popconfirm>,
      children: <Flex vertical gap="middle" style={{ maxHeight: 480, overflow: 'auto' }}>
        {s.units.map(u => <Card key={u.id} size="small">
          <Flex justify="space-between" align="center" wrap>
            <Checkbox checked={!excluded.includes(u.id) && ['ready','needs_ocr'].includes(u.state)}
              disabled={!['ready','needs_ocr'].includes(u.state)}
              onChange={e => setExcluded(e.target.checked ? excluded.filter(x => x !== u.id) : [...excluded,u.id])}>
              {position(u.locator)}
            </Checkbox>
            <Flex gap="small" align="center">
              {u.state === 'skipped' && <Tag>已跳过</Tag>}
              {u.state !== 'skipped' && <Button type="link" onClick={() => patch(u,'skip')}>跳过</Button>}
              <Button icon={<EditOutlined />} aria-label="补录或校正" onClick={() => { setDraft(u.text ?? ''); setEdit(u) }} />
            </Flex>
          </Flex>
          {u.error && <RetryUnit batchId={batch.id} unitId={u.id} />}
          {u.state === 'needs_ocr' && <Image width={140} alt="扫描页" src={'/api/v1/imports/'+batch.id+'/units/'+u.id+'/scan'} />}
          <Typography.Paragraph style={{ whiteSpace: 'pre-wrap', margin: 0 }}
            ellipsis={{ rows: 4, expandable: true, symbol: '展开' }}>{u.text}</Typography.Paragraph>
        </Card>)}
      </Flex>,
    }))} />
    {change.error && <Alert type="error" title={change.error.message} />}
    <Flex gap="small" wrap>
      {!!scans.length && <Button onClick={() => setSend('ocr')}>预览扫描页识别</Button>}
      <Button type="primary" disabled={!ready.length} onClick={() => setSend('import_extract')}>预览在线整理</Button>
      <Button disabled={!ready.length} loading={change.isPending} onClick={() => change.mutate({
        path: '/local', data: { ...version, unitIds: ready }, onSuccess: () => { location.hash = reviewUrl(batch.id) },
      })}>本地分行核对</Button>
      {batch.state === 'review' && <Button href={reviewUrl(batch.id)}>继续核对</Button>}
      <Popconfirm title="放弃本批次未应用的内容？" onConfirm={() => change.mutate({
        path: '/discard', data: version, onSuccess: () => { localStorage.removeItem(activeBatch); location.hash = '#/imports' },
      })}><Button danger>放弃导入</Button></Popconfirm>
    </Flex>
    <Typography.Text type="secondary">本地按“技能：Java、SQL”“项目：名称”等标签拆分，未识别的行按简介核对，不会发送给模型。</Typography.Text>
    {send && <SendPreview batch={batch} purpose={send} unitIds={send === 'ocr' ? scans : ready}
      close={() => setSend(undefined)} />}
    <Modal open={!!edit} title="补录或校正原文" onCancel={() => setEdit(undefined)} confirmLoading={change.isPending}
      okButtonProps={{ disabled: !draft.trim() }} onOk={() => edit && patch(edit,'correct')}>
      <Input.TextArea rows={8} maxLength={100000} value={draft} onChange={e => setDraft(e.target.value)} />
      {change.error && <Alert type="error" title={change.error.message} />}
    </Modal>
  </Flex>
}

/** 创建或恢复导入批次，整理其中的来源和待处理单元。 */
export default function ImportPage({ id }: { id?: string }) {
  const batch = useBatch(id)
  const change = useBatchChange(id)
  const [files,setFiles] = useState<UploadFile[]>([])
  const [text,setText] = useState('')
  const previous = localStorage.getItem(activeBatch)
  const parse = useMutation({
    mutationFn: async () => {
      const ids = []
      for (const file of files) ids.push((await uploadSelected(file,'import')).id)
      const pasted = text.trim() ? text : undefined
      await change.mutateAsync({
        path: id ? '/sources' : '', method: id ? 'PATCH' : 'POST',
        data: id ? { expectedVersion: batch.data!.version, addFileIds: ids, addPastedText: pasted }
          : { fileIds: ids, pastedText: pasted },
        onSuccess: value => {
          localStorage.setItem(activeBatch,value.id)
          setFiles([]); setText(''); location.hash = importUrl(value.id)
        },
      })
    },
  })
  if (id && batch.isPending) return <Skeleton active />
  if (id && (!batch.data || ['done','discarded'].includes(batch.data.state)))
    return <Result title={batch.error?.message ?? '该导入已结束'} extra={<Button href="#/imports">新建导入</Button>} />
  return <Flex vertical gap="large">
    <Flex align="center" gap="small" wrap>
      <Button type="text" href="#/" icon={<ArrowLeftOutlined />} aria-label="返回我的资料" />
      <Typography.Title level={2} style={{ margin: 0 }}>导入资料</Typography.Title>
    </Flex>
    {!id && previous && <Alert title="上次导入尚未结束" type="info" action={<Button href={importUrl(previous)}>继续导入</Button>} />}
    <Row gutter={[24,24]}>
      <Col xs={24} lg={10}>
        <Card title="文件与文字">
          <Flex vertical gap="middle">
            <Typography.Text type="secondary">可同时选择多份 Word、Excel、PowerPoint、PDF、MD 或 TXT，每份最大 20 MB。</Typography.Text>
            <FilePicker purpose="import" value={files} onChange={setFiles} busy={parse.isPending} />
            <Input.TextArea rows={9} value={text} disabled={parse.isPending} showCount maxLength={100000}
              placeholder="粘贴旧简历或零散经历，可与文件一起整理" onChange={e => setText(e.target.value)} />
            <Button type="primary" disabled={!files.length && !text.trim()} loading={parse.isPending}
              onClick={() => parse.mutate()}>{id ? '追加来源' : '本机解析'}</Button>
            {parse.error && <Alert type="error" title={parse.error.message} />}
          </Flex>
        </Card>
      </Col>
      <Col xs={24} lg={14}><Card title="待整理内容">
        {batch.data ? <Sources batch={batch.data} /> : <Empty description="选择文件或粘贴文字后，在此核对原文" />}
      </Card></Col>
    </Row>
  </Flex>
}
