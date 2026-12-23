import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Alert, Button, Card, Col, Flex, Modal, Popconfirm, Row, Tag, Typography } from 'antd'
import { usePhotos } from '../../profile/photos/queries'
import { names, useTemplates } from '../documents/model'
import { read, writer } from '../../shared/api'
import { Image, Pagination } from 'antd'
import type { Draft } from '../agent/model'
import type { Suggestion, Turn } from './model'

type Section = Draft['body']['sections'][number]
type Line = { text: string; title: boolean }
type DiffLine = Line & { changed: boolean }

function sectionLines(section: Section | null): Line[] {
  if (!section) return []
  const lines: Line[] = []
  if (section.title) lines.push({ text: section.title, title: true })
  if (section.text) lines.push(...section.text.split('\n').map(text => ({ text, title: false })))
  return lines
}

/** 按段落做 LCS 比较，标出左右两侧各自新增或删除的段落。 */
function diffLines(before: Line[], after: Line[]): { before: DiffLine[]; after: DiffLine[] } {
  const a = before.map(line => line.text)
  const b = after.map(line => line.text)
  const dp = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0))
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
    }
  }
  const left: DiffLine[] = []
  const right: DiffLine[] = []
  let i = 0, j = 0
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      left.push({ ...before[i], changed: false })
      right.push({ ...after[j], changed: false })
      i++; j++
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      left.push({ ...before[i++], changed: true })
    } else {
      right.push({ ...after[j++], changed: true })
    }
  }
  while (i < a.length) left.push({ ...before[i++], changed: true })
  while (j < b.length) right.push({ ...after[j++], changed: true })
  return { before: left, after: right }
}

export const suggestionStatus: Record<Suggestion['state'], string> = {
  pending: '待采纳', accepted: '已采纳', rejected: '已拒绝', reverted: '已撤回', stale: '已过期',
}

export function suggestionState(item: Suggestion, turn: Turn, draft: Draft): Suggestion['state'] {
  return item.state === 'pending' && turn.baseRevisionId !== draft.id ? 'stale' : item.state
}

const layoutNames: Record<string, string> = { font: '字号', gap: '段距', margin: '页边距', lineHeight:'行高', headingScale:'小节标题相对模板', nameScale:'姓名相对正文' }
const layoutUnits: Record<string, string> = { font: 'pt', gap: 'pt', margin: 'mm', lineHeight:'%', headingScale:'%', nameScale:'%' }

function PatchContent({ lines, missing, kind }: { lines: DiffLine[]; missing: string; kind: 'removed' | 'added' }) {
  if (!lines.length) return <Typography.Text type="secondary">{missing}</Typography.Text>
  return <Flex vertical gap={2}>
    {lines.map((line, index) => <div key={index}
      className={['suggestion-diff-line', line.changed ? 'suggestion-diff-' + kind : '', line.title ? 'suggestion-diff-title' : '']
        .filter(Boolean).join(' ')}>
      {line.text || ' '}
    </div>)}
  </Flex>
}

type Inspection = {pageCount:number; images:{page:number;png:string}[]}

function PdfComparison({id}:{id:string}) {
  const preview=useMutation({
    mutationFn:(page:number)=>read<{before:Inspection;after:Inspection}>('/suggestions/'+id+'/pdf-comparison?page='+page),
    gcTime:0,
  })
  const data=preview.data
  const page=preview.variables ?? 1
  if (!data) return <Flex vertical gap="small">
    <Button loading={preview.isPending} onClick={()=>preview.mutate(page)}>对比排版效果</Button>
    {preview.error && <Alert type="error" title={preview.error.message} />}
  </Flex>
  return <Flex vertical gap="small">
    <Row gutter={12}>
      {[data.before,data.after].map((side,i)=>{
        const picture=side.images.find(p=>p.page===page)
        return <Col span={12} key={i}>
          <Card size="small" title={(i?'修改后':'修改前')+' · 共 '+side.pageCount+' 页'}>
            {picture ? <Image width="100%" alt={(i?'候选':'原稿')+'第 '+page+' 页'} src={'data:image/png;base64,'+picture.png}/>
              : <Typography.Text type="secondary">此版本没有这一页</Typography.Text>}
          </Card>
        </Col>
      })}
    </Row>
    <Pagination simple current={page} pageSize={1} total={Math.max(data.before.pageCount,data.after.pageCount)}
      showSizeChanger={false} onChange={next=>preview.mutate(next)} />
  </Flex>
}

function PhotoLabel({id}:{id:string}) {
  const photos=usePhotos()
  const photo=photos.data?.find(p=>p.id===id)
  return <Typography.Text>照片　{photo?.label ?? (photos.isLoading?'加载中':'已保留的历史照片')}</Typography.Text>
}

function TemplateLabel({id}:{id:string}) {
  const templates=useTemplates('zh-CN','pdf')
  const template=templates.data?.find(row=>row.id===id)
  return <Typography.Text>模板　{template ? names[template.key] : '加载中'}</Typography.Text>
}

export function SuggestionModal({ item, turn, draft, restart, hasInput, onClose, pdf }: {
  pdf?: boolean
  item: Suggestion; turn: Turn; draft: Draft; restart: () => void; hasInput: boolean; onClose: () => void
}) {
  const cache = useQueryClient()
  const command = useMutation({
    mutationFn: (action: string) => writer()('/suggestions/' + item.id + '/decision', 'POST', {
      action, expectedRevisionId: action === 'reject' ? undefined : draft.id,
    }),
    onSuccess: () => onClose(),
    onSettled: async () => {
      await Promise.all(['resumes', 'chat', 'pdf'].map(k => cache.invalidateQueries({ queryKey: [k] })))
    },
  })
  const state = suggestionState(item, turn, draft)
  const layoutKeys = item.layoutChange
    ? Object.keys(item.layoutChange.after).filter(key => item.layoutChange!.before[key] !== item.layoutChange!.after[key])
    : []

  function regenerate() {
    restart()
    onClose()
  }

  const footer = <Flex justify="end" wrap gap="small">
    {state === 'stale' && <Popconfirm placement="top" disabled={!hasInput}
      title="用原改稿要求替换尚未发送的文字？" onConfirm={regenerate}>
      <Button disabled={command.isPending} onClick={() => { if (!hasInput) regenerate() }}>基于当前稿重新生成</Button>
    </Popconfirm>}
    {(state === 'pending' || state === 'stale') && <Button disabled={command.isPending}
      onClick={() => command.mutate('reject')}>拒绝</Button>}
    {state === 'accepted' && <Button disabled={command.isPending}
      onClick={() => command.mutate('revert')}>撤回</Button>}
    {state === 'pending' && <Button type="primary" disabled={command.isPending}
      onClick={() => command.mutate('accept')}>采纳</Button>}
    <Button disabled={command.isPending} onClick={onClose}>关闭</Button>
  </Flex>

  return <Modal open title={<Flex align="center" gap="small">修改建议<Tag>{suggestionStatus[state]}</Tag></Flex>}
    width={960} onCancel={command.isPending ? undefined : onClose} footer={footer}>
    <Flex vertical gap="middle">
      {state === 'stale' && <Alert type="warning" title={'建议已过期，当前为修订 ' + draft.revisionNo} />}
      {command.error && <Alert type="error" title={command.error.message} />}
      {pdf && state === 'pending' && <PdfComparison id={item.id} />}
      {item.layoutChange && <Row gutter={[16,16]}>
        {(['before','after'] as const).map(side=>{
          const change=item.layoutChange!
          const before=side==='before'
          const header=before?change.headerBefore:change.headerAfter
          const template=before?change.templateBefore:change.templateAfter
          return <Col xs={24} md={12} key={side}>
            <Card size="small" title={before?'修改前':'修改后'}>
              <Flex vertical gap={4}>
                {header && <>
                  <Typography.Text strong>{header.name || '不显示姓名'}</Typography.Text>
                  <Typography.Text style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>
                    {header.lines.join('\\n') || '无顶栏信息'}
                  </Typography.Text>
                  {header.showPhoto && header.photoId ? <PhotoLabel id={header.photoId}/> :
                    <Typography.Text>{header.showPhoto?'使用 Word 原照片':'不使用照片'}</Typography.Text>}
                </>}
                {template && <TemplateLabel id={template} />}
                {layoutKeys.map(key=><Typography.Text key={key} type={before?undefined:'success'}>
                  {layoutNames[key] ?? key}　{change[side][key]} {layoutUnits[key] ?? ''}
                </Typography.Text>)}
              </Flex>
            </Card>
          </Col>
        })}
      </Row>}
      {item.patches.map(patch => {
        const diff = diffLines(sectionLines(patch.before), sectionLines(patch.after))
        return <Row gutter={[16,16]} key={patch.sectionId}>
          <Col xs={24} md={12}>
            <Card size="small" title={'修改前' + (patch.before && patch.beforePosition ? ' · 第 ' + patch.beforePosition + ' 段' : '')}>
              <PatchContent lines={diff.before} missing="新增段落" kind="removed" />
            </Card>
          </Col>
          <Col xs={24} md={12}>
            <Card size="small" title={'修改后' + (patch.after && patch.afterPosition ? ' · 第 ' + patch.afterPosition + ' 段' : '')}>
              <PatchContent lines={diff.after} missing="删除段落" kind="added" />
            </Card>
          </Col>
        </Row>
      })}
    </Flex>
  </Modal>
}
