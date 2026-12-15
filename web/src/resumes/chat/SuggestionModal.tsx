import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Alert, Button, Card, Col, Flex, Modal, Popconfirm, Row, Tag, Typography } from 'antd'
import { writer } from '../../shared/api'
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

const layoutNames: Record<string, string> = { font: '字号', gap: '段距', margin: '页边距' }
const layoutUnits: Record<string, string> = { font: 'pt', gap: 'pt', margin: 'mm' }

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

export function SuggestionModal({ item, turn, draft, restart, hasInput, onClose }: {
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
      {layoutKeys.length > 0 && <Row gutter={[16,16]}>
        <Col xs={24} md={12}>
          <Card size="small" title="修改前 · 版式">
            <Flex vertical gap={4}>
              {layoutKeys.map(key => <Typography.Text key={key}>
                {layoutNames[key] ?? key}　{item.layoutChange!.before[key]} {layoutUnits[key] ?? ''}
              </Typography.Text>)}
            </Flex>
          </Card>
        </Col>
        <Col xs={24} md={12}>
          <Card size="small" title="修改后 · 版式">
            <Flex vertical gap={4}>
              {layoutKeys.map(key => <Typography.Text key={key} type="success">
                {layoutNames[key] ?? key}　{item.layoutChange!.after[key]} {layoutUnits[key] ?? ''}
              </Typography.Text>)}
            </Flex>
          </Card>
        </Col>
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
