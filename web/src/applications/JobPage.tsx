import { PlusOutlined } from '@ant-design/icons'
import { useState } from 'react'
import { Alert, Button, Card, Col, Drawer, Empty, Flex, Popconfirm, Row, Select, Tabs, Typography } from 'antd'
import { useQueryClient } from '@tanstack/react-query'
import { DeleteButton } from '../jobs/DeleteButton'
import { JobEditor } from '../jobs/Editors'
import { progress, useDirectory } from '../jobs/model'
import { Loading, PageHeader } from '../shared/Page'
import { useCommand } from '../shared/useCommand'
import { Submissions } from './Submission'
import { RoundEditor } from './RoundEditor'
import { fields, modes, prep, results, roundTitle, useRows, type Round } from './model'
import { Materials } from './Materials'
import { Questions } from './Questions'

export default function JobPage({jobId,roundId,query}:{jobId:string;roundId?:string;query:string}) {
  const directory=useDirectory()
  const rounds=useRows<Round>('/jobs/'+jobId+'/rounds')
  const [editing,setEditing]=useState(false)
  const [target,edit]=useState<Round|'new'>()
  const [panel,showPanel]=useState<'details'|'materials'>()
  const root='#/applications'
  const path=root+'/'+jobId
  const link=(id:string)=>path+'/rounds/'+id+query
  const cache=useQueryClient()
  const status=useCommand('jobs',()=>{})
  const remove=useCommand('applications',()=>{void cache.invalidateQueries({queryKey:['jobs']});if(roundId)location.hash=path+query})
  if(!directory.data || !rounds.data) return <Loading queries={[directory,rounds]} />
  const job=directory.data.jobs.find(j=>j.id===jobId)
  const round=rounds.data.find(r=>r.id===roundId)
  if(!job || (roundId && !round)) return <Empty description="职位或轮次已移除">
    <Button href={(job?path:root)+query}>返回上级</Button>
    <Button onClick={()=>void cache.invalidateQueries()}>刷新</Button>
  </Empty>
  const name=directory.data.companies.find(c=>c.id===job.companyId)?.name
  const actions=(r:Round)=><Flex gap="small">
    <Button onClick={()=>edit(r)}>编辑轮次</Button>
    {!r.materialCount && !r.questionCount && <Popconfirm placement="bottom" title="确认删除空轮次？" onConfirm={()=>remove.mutate({
      path:'/rounds/'+r.id+'/delete',method:'POST',body:{expectedVersion:r.version}})}>
      <Button type="text" danger>删除</Button>
    </Popconfirm>}
  </Flex>
  return <>
    <PageHeader title={round?'面试复盘':job.title} back={{href:(round?path:root)+query,label:round?'返回职位':'返回投递列表'}}>
      {!round && <Select options={progress} value={job.status} style={{width:138}} aria-label="职位进度" loading={status.isPending}
        onChange={value=>status.mutate({path:'/jobs/'+jobId,method:'PATCH',body:{expectedVersion:job.version,status:value}})} />}
    </PageHeader>
    {(status.error || remove.error) && <Alert type="error" title={(status.error||remove.error)?.message} />}
    {round?<Flex vertical gap="middle">
      <Flex justify="space-between" wrap gap="small" align="center">
        <Tabs type="card" tabBarStyle={{marginBottom:0}} style={{flex:'1 1 320px',minWidth:0}} activeKey={round.id}
          items={rounds.data.map(r=>({key:r.id,label:roundTitle(r)}))} onChange={id=>{location.hash=link(id)}} />
        <Flex gap="small" wrap>
          <Button onClick={()=>showPanel('details')}>轮次信息</Button>
          <Button onClick={()=>showPanel('materials')}>素材与 AI 整理（{round.materialCount}）</Button>
        </Flex>
      </Flex>
      <Drawer title={job.title+' · '+roundTitle(round)} open={panel==='details'} onClose={()=>showPanel(undefined)} size="large">
        <Flex vertical gap="small">
          {actions(round)}
          <Typography.Text>{round.interviewedOn} · {modes[round.mode]} · {results[round.result]}</Typography.Text>
          {round.feedback && <Typography.Paragraph style={{whiteSpace:'pre-wrap'}}>{round.feedback}</Typography.Paragraph>}
          <Row gutter={[16,16]}>
            {fields.map(k=><Col xs={24} md={8} key={k}><Typography.Text strong>{prep[k]}</Typography.Text>
              {round.preparation[k].map((s,i)=><div key={i}>{s}</div>)}
              {!round.preparation[k].length && <div><Typography.Text type="secondary">尚未填写</Typography.Text></div>}
            </Col>)}
          </Row>
        </Flex>
      </Drawer>
      <Drawer title="素材与 AI 整理" open={panel==='materials'} onClose={()=>showPanel(undefined)} size="large" forceRender>
        <Materials key={round.id} round={round.id} />
      </Drawer>
      <Questions key={'q'+round.id} round={round.id} focus={new URLSearchParams(location.hash.split('?')[1]).get('question')} />
    </Flex>:<Row gutter={[20,20]}>
      <Col span={24}>
        <Card title="职位信息" extra={<Flex gap="small" wrap>
          <Button onClick={()=>setEditing(true)}>编辑职位</Button>
          <DeleteButton item={job} deleted={()=>{location.hash=root+query}} />
        </Flex>}>
          <Flex vertical gap="small">
            <Flex align="center" wrap gap="small">
              <Typography.Text type="secondary">{[name,job.location].filter(Boolean).join(' · ')}</Typography.Text>
              {job.url && <Typography.Link href={job.url} target="_blank" rel="noopener noreferrer">职位链接</Typography.Link>}
              <Typography.Link href={'#/resumes/new?job='+jobId}>为此职位新建简历</Typography.Link>
            </Flex>
            <Typography.Paragraph style={{whiteSpace:'pre-wrap',margin:0}} ellipsis={{rows:5,expandable:'collapsible'}}>
              {job.jd||'尚未录入 JD'}</Typography.Paragraph>
            {job.notes && <Typography.Text type="secondary">{job.notes}</Typography.Text>}
          </Flex>
        </Card>
      </Col>
      <Col xs={24} lg={12}><Submissions job={jobId} /></Col>
      <Col xs={24} lg={12}>
        <Card style={{height:'100%'}} title="面试轮次" extra={<Button icon={<PlusOutlined />} title="新增轮次" aria-label="新增轮次" onClick={()=>edit('new')} />}>
          <Flex vertical gap="middle">
            {!rounds.data.length && <Empty description="还没有面试轮次" image={Empty.PRESENTED_IMAGE_SIMPLE} />}
            {rounds.data.map(r=><Card size="small" key={r.id} title={roundTitle(r)} extra={actions(r)}>
              <Flex align="center" justify="space-between" wrap gap="small">
                <Typography.Text>{r.interviewedOn} · {modes[r.mode]} · {results[r.result]}</Typography.Text>
                <Typography.Link href={link(r.id)}>本轮复盘 · {r.materialCount} 份素材 · {r.questionCount} 题</Typography.Link>
              </Flex>
            </Card>)}
          </Flex>
        </Card>
      </Col>
    </Row>}
    {editing && <JobEditor current={job} companies={directory.data.companies} close={()=>setEditing(false)} saved={()=>setEditing(false)} />}
    {target && <RoundEditor job={jobId} current={target==='new'?undefined:target} count={rounds.data.length} close={()=>{edit(undefined);void cache.invalidateQueries({queryKey:['jobs']})}} />}
  </>
}
