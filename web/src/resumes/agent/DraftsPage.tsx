import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Alert, Button, Card, Col, Empty, Flex, Row, Tabs } from 'antd'
import { useDirectory, type Job } from '../../jobs/model'
import { read } from '../../shared/api'
import { Loading, PageHeader } from '../../shared/Page'
import { LivePreview } from '../../shared/LivePreview'
import { SendRoute, useModelRoute } from '../../shared/SendRoute'
import { StickyPanel } from '../../shared/StickyPanel'
import type { Resume } from '../model'
import { AnalysisCompareModal, type GenerateOption } from './AnalysisCompareModal'
import { TaskStatus } from './TaskStatus'
import { labels, type Analysis, type Draft, type Language } from './model'
import { useResumeTask } from './useResumeTask'
import { DraftEditor } from '../chat/DraftEditor'
import { ConfirmWord } from '../documents/ConfirmWord'
import { SessionPanel } from '../chat/SessionPanel'
import { DraftActionProvider } from '../chat/DraftActionSlot'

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
  const languageKey='draft-language:'+id
  const [selected,setSelected]=useState(()=>localStorage.getItem(languageKey))
  const [compareOpen,setCompareOpen]=useState(()=>!!resume.jobId && pending.length===branches.length)
  const [generating,setGenerating]=useState<Language[] | null>(null)
  const branch=branches.find(b=>b.id===selected) ?? branches[0]
  const generatingUnit=agent.current?.purpose==='resume_generate' &&
    agent.current.units.find(unit=>unit.target.language===branch.language && ['queued','running'].includes(unit.state))
  const draft=useQuery({
    queryKey:['resumes','draft',branch.id,branch.revisionId],enabled:!!branch.revisionId,
    queryFn:()=>read<Draft>('/resume-languages/'+branch.id+'/draft'),
  })
  const waiting = agent.current?.state==='awaiting_input'
  const reviewing = agent.current?.state==='awaiting_confirmation'
  const generation = useModelRoute('resume_generate', pending.length>0)
  const canGenerate = !!generation.data && !busy && !waiting && !reviewing && (!resume.jobId || !!current) && !!resume.itemIds.length
  useEffect(() => {
    if (!generating) return
    const ready = generating.every(language => branches.some(b=>b.language===language && b.revisionId))
    if (!ready) return
    const first = branches.find(b=>generating.includes(b.language) && b.revisionId)
    if (first) {
      setSelected(first.id)
      localStorage.setItem(languageKey,first.id)
    }
    setGenerating(null)
    setCompareOpen(false)
  },[branches,generating,languageKey])
  const generate = (languages:Language[]) => {
    if (!canGenerate || !languages.length) return
    setGenerating(languages)
    const target = branches.find(item=>item.language===languages[0])
    if (languages.length===1 && target) setSelected(target.id)
    agent.start('resume_generate',{
      languages,expectedConfigRevision:generation.data!.configRevision,analysisId:current?.id,expectedJdRevisionId:jdRevisionId ?? undefined,
    })
  }
  const generateOptions: GenerateOption[] = [
    ...pending.map(item=>({
      key:item.language,label:'生成'+labels[item.language]+'初稿',languages:[item.language],
    })),
    ...(pending.length===2 ? [{
      key:'both',label:'生成中英文初稿',languages:pending.map(item=>item.language),
    }] : []),
  ]
  return <>
    <PageHeader title={resume.title} back={back} hint="分析、起草和改稿会发送至各操作旁显示的模型。">
      {resume.jobId && <Button onClick={()=>setCompareOpen(true)}>岗位要求与依据</Button>}
      <Button href={'#/resumes/'+id}>简历设置</Button>
      {editing && <Button href={'#/resumes/'+id+'/finals'}>定稿与版本</Button>}
    </PageHeader>
    <Flex vertical gap="large">
      {!compareOpen && <TaskStatus agent={agent} />}
      {!resume.itemIds.length && <Alert type="warning" title="请在简历设置中选择用于起草的资料。" />}
      <DraftActionProvider>
      <Row gutter={[24,24]}>
        <Col xs={24} lg={branch.revisionId?13:24}>
          <Card title={editing?'简历草稿':'简历初稿'} extra={pending.length===2 && <Button type="primary" disabled={!canGenerate}
            onClick={()=>generate(pending.map(b=>b.language))}>生成中英文初稿</Button>}>
            {!branch.revisionId && <SendRoute route={generation.data} loading={generation.isFetching} />}
            <Tabs activeKey={branch.id}
              onChange={key=>{setSelected(key);localStorage.setItem(languageKey,key)}}
              items={branches.map(item=>({
                key:item.id,label:labels[item.language]+(item.revisionId?' · 已保存':''),
              }))} />
            {generatingUnit && !branch.revisionId ?
              agent.previews[generatingUnit.id] ?
                <LivePreview label={labels[branch.language]+'初稿'} items={agent.previews[generatingUnit.id]} /> :
                <Alert type="info" title={'正在起草'+labels[branch.language]+'简历…'} /> :
            !branch.revisionId ?
              <Empty description={waiting?'请先补充或跳过缺口':reviewing?'请发送或跳过待发送任务':
                  resume.jobId && !current?'请先分析 JD':'已选 '+resume.itemIds.length+' 条资料'}>
                  <Button disabled={!canGenerate} type="primary" onClick={()=>generate([branch.language])}>
                    生成{labels[branch.language]}初稿
                  </Button>
              </Empty> : draft.data ? <>
                <DraftEditor key={branch.id} draft={draft.data} languageId={branch.id} />
                <ConfirmWord key={'confirm-'+branch.id} resumeId={id} branch={branch} draft={draft.data} />
              </> : <Loading queries={[draft]} />}
          </Card>
        </Col>
        {branch.revisionId && draft.data && <Col xs={24} lg={11}>
          <StickyPanel className="draft-chat" minWidth={992}>
            <SessionPanel key={branch.id} draft={draft.data} languageId={branch.id} resumeId={id} />
          </StickyPanel>
        </Col>}
      </Row>
      </DraftActionProvider>
    </Flex>
    {resume.jobId && compareOpen && <AnalysisCompareModal
      job={job} jdRevisionId={jdRevisionId} analysisId={analysisId} analysis={analysis}
      agent={agent} busy={busy} hasItems={!!resume.itemIds.length}
      generation={generation} generateOptions={generateOptions} canGenerate={canGenerate}
      onGenerate={generate} onClose={()=>setCompareOpen(false)} />}
  </>
}
