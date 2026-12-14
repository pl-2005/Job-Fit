import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Alert, Button, Card, Empty, Flex, Modal, Tag, Typography } from 'antd'
import { read } from '../../shared/api'
import { Loading } from '../../shared/Page'
import { sections, title, type Item } from '../../profile/model'
import { categories, labels, type Analysis } from './model'

type Proof = Analysis['requirements'][number]['evidence'][number]

function Fact({proof,close}:{proof:Proof;close:()=>void}) {
  const fact = useQuery({queryKey:['fact-revision',proof.revisionId],
    queryFn:()=>read<Item>('/profile/items/'+proof.itemId+'/revisions/'+proof.revisionId)})
  const item = fact.data
  return <Modal open title="证据原文" onCancel={close} footer={null}>
    {item ? <Flex vertical gap="small">
      <Typography.Text type="secondary">{sections[item.kind][0]} · 第 {item.revisionNo} 版</Typography.Text>
      <Typography.Text strong>{title(item.data)}</Typography.Text>
      <Typography.Text>{[item.data.organization,item.data.startMonth,item.data.endMonth].filter(Boolean).join(' · ')}</Typography.Text>
      {item.data.detail}
      {item.data.facts?.map((line,i)=><div key={i}>{line}</div>)}
    </Flex>:<Loading queries={[fact]} />}
  </Modal>
}

export function EvidencePanel({analysis}: {analysis:Analysis}) {
  const [revision,select] = useState<Proof>()
  const gaps = analysis.requirements.filter(r=>r.gap)
  const supported = analysis.requirements.filter(r=>r.evidence.length)
  return <Flex vertical gap="middle">
    <Flex wrap gap="small">
      <Tag color="blue">{analysis.languageHint==='ask'?'投递语言待确认':'建议投递'+labels[analysis.languageHint]+'版'}</Tag>
      <Tag>要求 {analysis.requirements.length}</Tag>
      <Tag color="success">有依据 {supported.length}</Tag>
      <Tag color="warning">有缺口 {gaps.length}</Tag>
    </Flex>
    {!analysis.requirements.length && <Empty description="未提取到明确要求，请核对 JD" />}
    {analysis.requirements.map(row=><Card size="small" key={row.id}>
      <Flex vertical gap="small">
        <Flex gap="small" wrap>
          <Tag>{categories[row.category]}</Tag>
          {row.needsReview && <Tag color="warning">请核实原文含义</Tag>}
          <Typography.Text type="secondary">JD 第 {row.locator.startOffset+1}–{row.locator.endOffset} 字</Typography.Text>
        </Flex>
        <Typography.Text strong>{row.quote}</Typography.Text>
        {row.evidence.map(e=><div key={e.revisionId}>
          <Typography.Text>{e.explanation}</Typography.Text>
          <Button type="link" size="small" onClick={()=>select(e)}>查看依据</Button>
        </div>)}
        {row.gap && <Alert type="warning" title={row.gap} />}
        {!row.gap && !row.evidence.length && <Typography.Text type="secondary">尚未匹配资料</Typography.Text>}
      </Flex>
    </Card>)}
    {!!gaps.length && <Alert type="info" title="可在「我的资料」补充经历，回到简历设置重新选择并匹配，也可保留缺口继续生成。"
      action={<Button href="#/">补充资料</Button>} />}
    {revision && <Fact proof={revision} close={()=>select(undefined)} />}
  </Flex>
}
