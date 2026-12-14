import { useQuery } from '@tanstack/react-query'
import { Alert, Button, Card, Col, Collapse, Empty, Flex, Row, Tabs, Typography } from 'antd'
import { useDirectory, type Job } from '../../jobs/model'
import { read } from '../../shared/api'
import { Loading, PageHeader } from '../../shared/Page'
import type { Resume } from '../model'
import { EvidencePanel } from './EvidencePanel'
import { TaskStatus } from './TaskStatus'
import { labels, type Analysis, type Draft, type Language } from './model'
import { useResumeTask } from './useResumeTask'
import { DraftEditor } from '../chat/DraftEditor'
import { ConfirmWord } from '../documents/ConfirmWord'
import { SessionPanel } from '../chat/SessionPanel'

function DraftBody({branch,resumeId}: {branch:Resume['branches'][number];resumeId:string}) {
  const query = useQuery({
    queryKey:['resumes','draft',branch.id,branch.revisionId],
    queryFn:()=>read<Draft>('/resume-languages/'+branch.id+'/draft'),
  })
  if (!query.data) return <Loading queries={[query]} />
  return <Row gutter={[24,24]}>
    <Col xs={24} lg={13}>
      <DraftEditor draft={query.data} languageId={branch.id} />
      <ConfirmWord resumeId={resumeId} branch={branch} draft={query.data} />
    </Col>
    <Col xs={24} lg={11}><SessionPanel draft={query.data} languageId={branch.id} resumeId={resumeId} /></Col>
  </Row>
}

const back = {href:'#/resumes',label:'返回工作台'}

export default function DraftsPage({id}:{id:string}) {
  const resume = useQuery({queryKey:['resumes','work',id],queryFn:()=>read<Resume>('/resumes/'+id)})
  const directory = useDirectory()
  if (!resume.data || !directory.data) return <Loading queries={[resume,directory]} />
  return <Workspace resume={resume.data} job={directory.data.jobs.find(j=>j.id===resume.data.jobId)} />
}

function Workspace({resume,job}:{resume:Resume;job?:Job}) {
  const {id,analysisId,branches} = resume
  const agent = useResumeTask(id,branches.find(b=>b.latestTaskUnit)?.latestTaskUnit?.taskId)
  const analysis = useQuery({
    queryKey:['analysis',id,analysisId],enabled:!!analysisId,
    queryFn:()=>read<Analysis>('/analyses/'+analysisId),
  })
  const jdRevisionId = job?.jdRevisionId
  const current = analysis.data?.jdRevisionId===jdRevisionId ? analysis.data : undefined
  const busy = agent.busy || agent.active
  const pending = branches.filter(b=>!b.revisionId)
  const editing = pending.length<branches.length
  const waiting = agent.current?.state==='awaiting_input'
  const reviewing = agent.current?.state==='awaiting_confirmation'
  const canGenerate = !busy && !waiting && !reviewing && (!resume.jobId || !!current) && !!resume.itemIds.length
  const generate = (languages:Language[]) => agent.start('resume_generate',{
    languages,analysisId:current?.id,expectedJdRevisionId:jdRevisionId ?? undefined,
  })
  return <>
    <PageHeader title={resume.title} back={back} hint="每次发送前都可核对模型和资料。已保存的语言初稿不会被覆盖。">
      <Button href={'#/resumes/'+id}>简历设置</Button>
      {editing && <Button href={'#/resumes/'+id+'/finals'}>定稿与版本</Button>}
    </PageHeader>
    <Flex vertical gap="large">
      <TaskStatus agent={agent} />
      {!resume.itemIds.length && <Alert type="warning" title="请在简历设置中选择用于起草的资料。" />}
      <Row gutter={[24,24]}>
        {resume.jobId && <Col xs={24} lg={editing?24:11}>
          <Collapse defaultActiveKey={editing?[]:['analysis']} items={[{key:'analysis',label:'岗位要求与依据',children:
            <Flex vertical gap="middle">
              {!job?.jd ? <Alert type="warning" title="请先补充岗位描述" action={<Button href="#/resumes/jobs">编辑职位</Button>} /> :
                <Collapse items={[{key:'jd',label:job.title+' · JD 原文',children:
                  <Typography.Paragraph style={{whiteSpace:'pre-wrap'}}>{job.jd}</Typography.Paragraph>}]} />}
              <Flex gap="small" wrap>
                <Button disabled={busy || !jdRevisionId} type={current?'default':'primary'}
                  onClick={()=>agent.start('job_analyze',{jdRevisionId})}>{current?'重新分析 JD':'分析 JD'}</Button>
                {current && <Button type="primary" disabled={busy || !resume.itemIds.length}
                  onClick={()=>agent.start('evidence_lookup',{analysisId,jdRevisionId})}>匹配证据</Button>}
              </Flex>
              {analysisId && !analysis.data && <Loading queries={[analysis]} />}
              {analysis.data && !current && <Alert type="warning" title="JD 已变更，请重新分析。" />}
              {current && <EvidencePanel analysis={current} />}
              {!analysisId && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="分析 JD 后可逐条核对岗位要求、已有依据和资料缺口。" />}
            </Flex>
          }]} />
        </Col>}
        <Col xs={24} lg={resume.jobId && !editing?13:24}>
          <Card title={editing?'简历草稿':'简历初稿'} extra={pending.length===2 && <Button type="primary" disabled={!canGenerate}
            onClick={()=>generate(pending.map(b=>b.language))}>生成中英文初稿</Button>}>
            <Tabs destroyOnHidden defaultActiveKey={localStorage.getItem('draft-language:'+id) || undefined}
              onChange={key=>localStorage.setItem('draft-language:'+id,key)} items={branches.map(branch=>({
              key:branch.id,label:labels[branch.language]+(branch.revisionId?' · 已保存':''),
              children:branch.revisionId ? <DraftBody branch={branch} resumeId={id} /> :
                <Empty description={waiting?'请先补充或跳过缺口':reviewing?'请核对发送范围或取消发送':
                  resume.jobId && !current?'请先分析 JD':'已选 '+resume.itemIds.length+' 条资料'}>
                  <Button disabled={!canGenerate} type="primary" onClick={()=>generate([branch.language])}>
                    生成{labels[branch.language]}初稿
                  </Button>
                </Empty>,
            }))} />
          </Card>
        </Col>
      </Row>
    </Flex>
  </>
}
