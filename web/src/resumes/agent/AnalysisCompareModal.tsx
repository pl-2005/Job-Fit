import { useState } from 'react'
import { Alert, Button, Dropdown, Empty, Flex, Modal, Tag, Tooltip, Typography } from 'antd'
import { DownOutlined } from '@ant-design/icons'
import type { Job } from '../../jobs/model'
import { SendRoute, useModelRoute, type ModelRoute } from '../../shared/SendRoute'
import { LivePreview } from '../../shared/LivePreview'
import { Loading } from '../../shared/Page'
import { EvidencePanel } from './EvidencePanel'
import { states, TaskStatus } from './TaskStatus'
import { labels, steps, type Analysis, type Language, type Purpose } from './model'
import type { useResumeTask } from './useResumeTask'
import './analysis-compare.css'

type Agent = ReturnType<typeof useResumeTask>

type AnalysisState = {
  data?: Analysis
  error: Error | null
  refetch: () => unknown
}

export type GenerateOption = {
  key: string
  label: string
  languages: Language[]
}

export function AnalysisCompareModal({
  job, jdRevisionId, analysisId, analysis, agent, busy, hasItems,
  generation, generateOptions, canGenerate, onGenerate, onClose,
}: {
  job?: Job
  jdRevisionId?: string | null
  analysisId: string | null
  analysis: AnalysisState
  agent: Agent
  busy: boolean
  hasItems: boolean
  generation: { data?:ModelRoute; isFetching:boolean }
  generateOptions: GenerateOption[]
  canGenerate: boolean
  onGenerate: (languages: Language[]) => void
  onClose: () => void
}) {
  const [jdOpen,setJdOpen] = useState(false)
  const analysisRoute = useModelRoute('job_analyze')
  const evidenceRoute = useModelRoute('evidence_lookup')
  const hasJd = !!job?.jd
  const current = analysis.data?.jdRevisionId===jdRevisionId ? analysis.data : undefined
  const requirements = current?.requirements ?? []
  const supported = requirements.filter(r=>r.evidence.length>0).length
  const gaps = requirements.filter(r=>r.gap).length
  const task = agent.current
  const taskStatus = (() => {
    if (task) return `${steps[task.purpose as Purpose] ?? task.purpose} · ${states[task.state] ?? task.state}`
    if (current) return '分析就绪'
    if (analysisId) return '待分析'
    return '未分析'
  })()
  const canGenerateNow = canGenerate && generateOptions.length>0

  function analyze() {
    if (!jdRevisionId || !analysisRoute.data) return
    agent.start('job_analyze',{jdRevisionId,expectedConfigRevision:analysisRoute.data.configRevision})
  }

  function lookup() {
    if (!current || !jdRevisionId || !evidenceRoute.data) return
    agent.start('evidence_lookup',{analysisId:current.id,jdRevisionId,expectedConfigRevision:evidenceRoute.data.configRevision})
  }

  function stateBody() {
    if (!hasJd) return <div className="compare-state">
      <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="补充岗位描述后可分析岗位要求。" />
    </div>
    if (!analysisId) return <div className="compare-state">
      <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="分析 JD 后可逐条核对岗位要求、已有依据和资料缺口。" />
    </div>
    if (!analysis.data) return <div className="compare-state"><Loading queries={[analysis]} /></div>
    return <div className="compare-state">
      <Alert type="warning" title="JD 已变更，请重新分析。" />
    </div>
  }

  return <Modal open
    title="岗位要求与依据"
    width="94vw"
    className="analysis-compare-modal"
    style={{
      top: '5dvh',
      height: '90dvh',
      width: '94vw',
      paddingBottom: 0,
    }}
    styles={{body:{flex:1,minHeight:0,padding:0,display:'flex',flexDirection:'column',overflow:'hidden'}}}
    footer={null} onCancel={onClose}>
    <div className="compare-shell">
      <div className="compare-top">
        <div className="compare-top-left">
          <Flex align="center" wrap gap="small">
            <Typography.Text strong>{job?.title ?? '职位'}</Typography.Text>
            <Typography.Text type="secondary">· JD 原文</Typography.Text>
          </Flex>
          {hasJd ? <>
            <Typography.Paragraph className="compare-jd-preview">{job!.jd}</Typography.Paragraph>
            <Flex>
              <Button type="link" size="small" style={{paddingInline:0}} onClick={()=>setJdOpen(true)}>查看全文</Button>
            </Flex>
          </> : <Alert type="warning" title="请先补充岗位描述"
            action={<Button href="#/resumes/jobs">编辑职位</Button>} />}
        </div>
        <div className="compare-top-right">
          <Flex wrap gap="small" className="compare-actions">
            <Button type={current ? 'default' : 'primary'} disabled={busy || !jdRevisionId || !hasJd || !analysisRoute.data}
              onClick={analyze}>{analysisId ? '重新分析 JD' : '分析 JD'}</Button>
            <Button disabled={busy || !current || !hasItems || !evidenceRoute.data} onClick={lookup}>匹配证据</Button>
            <Dropdown trigger={['click']} disabled={!canGenerateNow}
              menu={{
                items: generateOptions.map(option=>({key:option.key,label:option.label})),
                onClick: ({key}) => {
                  const option = generateOptions.find(item=>item.key===key)
                  if (option) onGenerate(option.languages)
                },
              }}>
              <Button type="primary" disabled={!canGenerateNow}>
                生成初稿 <DownOutlined />
              </Button>
            </Dropdown>
            {!!gaps && <Tooltip title="可在「我的资料」补充经历，回到简历设置重新选择并匹配，也可保留缺口继续生成。">
              <Button href="#/">补充资料</Button>
            </Tooltip>}
          </Flex>
          <Flex vertical gap={2}>
            <SendRoute label="JD 分析模型" route={analysisRoute.data} loading={analysisRoute.isFetching} />
            <SendRoute label="证据匹配模型" route={evidenceRoute.data} loading={evidenceRoute.isFetching} />
            {!!generateOptions.length && <SendRoute label="初稿模型" route={generation.data} loading={generation.isFetching} />}
          </Flex>
          {current && <Flex wrap gap="small" className="compare-overview">
            <Tag color="blue">{current.languageHint==='ask' ? '投递语言待确认' : '建议投递'+labels[current.languageHint]+'版'}</Tag>
            <Tag>要求 {requirements.length}</Tag>
            <Tag color="success">有依据 {supported}</Tag>
            <Tag color="warning">有缺口 {gaps}</Tag>
          </Flex>}
          <div className="compare-task-line">
            <Typography.Text type="secondary">任务状态：{taskStatus}</Typography.Text>
          </div>
          <TaskStatus agent={agent} inlinePreview={false} />
        </div>
      </div>
      <div className="compare-stage">
        {Object.keys(agent.previews).length>0 && task ?
          <div className="compare-scroll">
            {task.units.map(unit=><LivePreview key={unit.id} items={agent.previews[unit.id]}
              label={unit.target.language?labels[unit.target.language]+'初稿':steps[task.purpose as Purpose]} />)}
          </div> :
        current && hasJd ? <EvidencePanel analysis={current} /> : <>
          <div className="compare-head-row">
            <div className="compare-head-cell">JD 分析 · 岗位要求</div>
            <div className="compare-head-cell">证据匹配 · 个人资料</div>
          </div>
          <div className="compare-scroll">{stateBody()}</div>
        </>}
      </div>
    </div>
    {jdOpen && hasJd && <Modal open zIndex={1100} width={760} footer={null}
      title={job!.title+' · JD 原文'} onCancel={()=>setJdOpen(false)}>
      <Typography.Paragraph style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere',maxHeight:'60vh',overflow:'auto',margin:0}}>
        {job!.jd}
      </Typography.Paragraph>
    </Modal>}
  </Modal>
}
