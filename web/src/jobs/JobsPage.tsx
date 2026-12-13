import { useState } from 'react'
import { Button, Card, Col, Empty, Flex, Input, Row, Select, Tag, Typography } from 'antd'
import { EditOutlined, PlusOutlined } from '@ant-design/icons'
import { Loading, PageHeader } from '../shared/Page'
import { CompanyEditor, JobEditor } from './Editors'
import { progress, statuses, useDirectory, type Company, type Job } from './model'

type Target = { type: 'company'; current?: Company } | { type: 'job'; current?: Job }

export default function JobsPage() {
  const directory = useDirectory()
  const [companyId, select] = useState<string>()
  const [term, search] = useState('')
  const [status, filter] = useState<string>()
  const [editor, edit] = useState<Target>()
  if (!directory.data) return <Loading queries={[directory]} />
  const { companies, jobs } = directory.data
  const company = companies.find(c => c.id === companyId)
  const names = new Map(companies.map(c => [c.id,c.name]))
  const matches = companies.filter(c => c.name.toLowerCase().includes(term.trim().toLowerCase()))
  const visible = jobs.filter(j => (!company || j.companyId === company.id) && (!status || status === j.status))
  const close = () => edit(undefined)
  return <>
    <PageHeader title="公司与职位">
      <Button icon={<PlusOutlined />} onClick={() => edit({type:'company'})}>新建公司</Button>
      <Button type="primary" icon={<PlusOutlined />} onClick={() => edit({type:'job'})}>新建职位</Button>
    </PageHeader>
    <Row gutter={[24,24]}>
      <Col xs={24} md={8}>
        <Card title="公司">
          <Flex vertical gap="small">
            <Input.Search placeholder="搜索公司" allowClear value={term} onChange={e => search(e.target.value)} />
            <Button type={!company ? 'primary' : 'text'} onClick={() => select(undefined)}>全部职位 · {jobs.length}</Button>
            {matches.map(c => <Button key={c.id} type={c.id === companyId ? 'primary' : 'text'}
              onClick={() => select(c.id)} style={{justifyContent:'space-between',height:'auto',whiteSpace:'normal'}}>
              <span style={{overflowWrap:'anywhere'}}>{c.name}</span>{c.jobCount}
            </Button>)}
            {!matches.length && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={term ? '未找到公司' : '暂无公司'} />}
          </Flex>
        </Card>
      </Col>
      <Col xs={24} md={16}>
        <Flex vertical gap="middle">
          <Flex justify="space-between" align="center" gap="small" wrap>
            <Flex align="center" style={{minWidth:0,flex:1}}>
              <Typography.Title level={4} ellipsis style={{margin:0}}>{company?.name ?? '全部职位'}</Typography.Title>
              {company && <Button type="text" aria-label="编辑公司" icon={<EditOutlined />}
                onClick={() => edit({type:'company',current:company})} />}
            </Flex>
            <Select allowClear placeholder="全部进度" aria-label="按进度筛选" style={{width:140}}
              options={progress} value={status} onChange={filter} />
          </Flex>
          {company?.notes && <Typography.Text type="secondary">{company.notes}</Typography.Text>}
          {visible.map(job => <Card key={job.id}>
            <Flex vertical gap="small">
              <Flex justify="space-between" gap="small" wrap>
                <Typography.Text strong>{job.title}</Typography.Text><Tag>{statuses[job.status]}</Tag>
              </Flex>
              <Typography.Text type="secondary">{[names.get(job.companyId),job.location].filter(Boolean).join(' · ')}</Typography.Text>
              {job.jd ? <Typography.Paragraph style={{whiteSpace:'pre-wrap'}} ellipsis={{rows:3,expandable:'collapsible'}}>
                {job.jd}</Typography.Paragraph> : <Typography.Text type="warning">尚未录入 JD</Typography.Text>}
              <Flex gap="small" align="center" wrap>
                {job.url && <Button type="link" href={job.url} target="_blank" rel="noopener noreferrer">岗位链接</Button>}
                <Button onClick={() => edit({type:'job',current:job})}>{job.jd ? '编辑职位' : '补充 JD'}</Button>
                <Button href={'#/resumes/new?job='+job.id}>为此职位新建简历</Button>
              </Flex>
            </Flex>
          </Card>)}
          {!visible.length && <Card><Empty description={status ? '没有符合当前进度的职位' : '暂无职位'} /></Card>}
        </Flex>
      </Col>
    </Row>
    {editor?.type === 'company' && <CompanyEditor current={editor.current} close={close}
      saved={c => { search(''); select(c.id); close() }} />}
    {editor?.type === 'job' && <JobEditor companies={companies} companyId={companyId} current={editor.current}
      close={close} saved={job => { select(job.companyId); filter(undefined); search(''); close() }} />}
  </>
}
