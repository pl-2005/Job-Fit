import { useEffect, useState, type CSSProperties } from 'react'
import { Button, Card, Col, Empty, Flex, Input, Row, Select, Tag, Typography, theme } from 'antd'
import { EditOutlined, PlusOutlined } from '@ant-design/icons'
import { Loading, PageHeader } from '../shared/Page'
import { useDebouncedInput } from '../shared/useDebouncedInput'
import { CompanyEditor, JobEditor } from './Editors'
import { DeleteButton } from './DeleteButton'
import { FilterButton } from './FilterButton'
import { progress, statuses, useDirectory, type Company, type Job } from './model'
import { StickyPanel } from '../shared/StickyPanel'
import './jobs.css'

type Target = { type: 'company'; current?: Company } | { type: 'job'; current?: Job }

export default function JobsPage({ applications = false }: { applications?:boolean }) {
  const params=new URLSearchParams(applications ? location.hash.split('?')[1] : '')
  const { token } = theme.useToken()
  const directory = useDirectory()
  const [companyId, select] = useState<string|undefined>(params.get('company') ?? undefined)
  const search = useDebouncedInput(300)
  const query = search.query.trim()
  const [status, filter] = useState<string|undefined>(params.get('status') ?? undefined)
  const criteria = new URLSearchParams({...(companyId?{company:companyId}:{}),...(status?{status}:{})}).toString()
  const suffix = criteria ? '?'+criteria : ''
  useEffect(() => {
    if (applications && location.hash.startsWith('#/applications')) history.replaceState(null,'','#/applications'+suffix)
  }, [applications,suffix])
  const [editor, edit] = useState<Target>()
  const header = <PageHeader title={applications?"投递与复盘":"公司与职位"} back={applications?undefined:{href:'#/resumes',label:'返回工作台'}}>
    {directory.data && <>
      <Button icon={<PlusOutlined />} onClick={() => edit({type:'company'})}>新建公司</Button>
      <Button type="primary" icon={<PlusOutlined />} onClick={() => edit({type:'job'})}>新建职位</Button>
    </>}
  </PageHeader>
  if (!directory.data) return <>{header}<Loading queries={[directory]} /></>
  const { companies, jobs } = directory.data
  const company = companies.find(c => c.id === companyId)
  const names = new Map(companies.map(c => [c.id,c.name]))
  const matches = companies.filter(c => c.name.toLowerCase().includes(query.toLowerCase()))
  const visible = jobs.filter(j => (!company || j.companyId === company.id) && (!status || status === j.status))
  const close = () => edit(undefined)
  return <>
    {header}
    <div className="jobs-page" style={{ '--jobs-bg': token.colorBgLayout } as CSSProperties}>
      <Row gutter={[24,24]}>
        <Col xs={24} md={6}>
          <StickyPanel className="jobs-companies">
            <Card title="公司">
              <Flex vertical gap="small">
                <Input.Search placeholder="搜索公司" allowClear value={search.value}
                  onChange={search.onChange} onCompositionStart={search.onCompositionStart}
                  onCompositionEnd={search.onCompositionEnd} />
                <FilterButton selected={!company} label="全部职位" count={jobs.length} variant="all"
                  onClick={() => select(undefined)} />
                {matches.map(c => <FilterButton key={c.id} selected={c.id === companyId}
                  label={c.name} count={c.jobCount} onClick={() => select(c.id)} />)}
                {!matches.length && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={query ? '未找到公司' : '暂无公司'} />}
                {company && <Flex align="center" justify="end" gap="small">
                  <Typography.Text type="secondary" ellipsis>{company.name}</Typography.Text>
                  <DeleteButton item={company} deleted={() => select(undefined)} />
                </Flex>}
              </Flex>
            </Card>
          </StickyPanel>
        </Col>
        <Col xs={24} md={18}>
          <Flex vertical gap="middle">
            <div className="jobs-toolbar">
              <Flex justify="space-between" align="center" gap="small" wrap>
                <Flex align="center" style={{minWidth:0,flex:1}}>
                  <Typography.Title level={4} ellipsis style={{margin:0}}>{company?.name ?? '全部职位'}</Typography.Title>
                  {company && <Button type="text" aria-label="编辑公司" icon={<EditOutlined />}
                    onClick={() => edit({type:'company',current:company})} />}
                  {company?.website && <Button type="link" href={company.website} target="_blank"
                    rel="noopener noreferrer">公司官网</Button>}
                </Flex>
                <Select allowClear placeholder="全部进度" aria-label="按进度筛选" style={{width:140}}
                  options={progress} value={status} onChange={filter} />
              </Flex>
            </div>
            {company?.notes && <Typography.Text type="secondary">{company.notes}</Typography.Text>}
            {visible.map(job => <Card key={job.id}>
              <Flex vertical gap="small">
                <Flex justify="space-between" align="start" gap="small" wrap>
                  <Flex align="baseline" gap="small" wrap style={{minWidth:0}}>
                    <Typography.Text strong style={{overflowWrap:'anywhere'}}>{job.title}</Typography.Text>
                    {job.url && <Typography.Link href={job.url} target="_blank" rel="noopener noreferrer"
                      style={{textDecoration:'underline dashed',textUnderlineOffset:'4px',whiteSpace:'nowrap'}}>
                      岗位链接
                    </Typography.Link>}
                  </Flex>
                  <Tag>{statuses[job.status]}</Tag>
                </Flex>
                <Typography.Text type="secondary">{[names.get(job.companyId),job.location].filter(Boolean).join(' · ')}</Typography.Text>
                {job.jd ? <Typography.Paragraph style={{whiteSpace:'pre-wrap'}} ellipsis={{rows:3,expandable:'collapsible'}}>
                  {job.jd}</Typography.Paragraph> : <Typography.Text type="warning">尚未录入 JD</Typography.Text>}
                <Flex gap="small" align="center" wrap>
                  <Button onClick={() => edit({type:'job',current:job})}>{job.jd ? '编辑职位' : '补充 JD'}</Button>
                  <Button type={applications?'primary':'default'} href={'#/applications/'+job.id+suffix}>投递与复盘</Button>
                  {job.lastAppliedOn && <Typography.Text type="secondary">最近投递 · {job.lastAppliedOn} · {job.lastChannel}</Typography.Text>}
                  <Button href={'#/resumes/new?job='+job.id}>为此职位新建简历</Button>
                  <Flex style={{marginInlineStart:'auto'}}>
                    <DeleteButton item={job} />
                  </Flex>
                </Flex>
              </Flex>
            </Card>)}
            {!visible.length && <Card><Empty description={status ? '没有符合当前进度的职位' : '暂无职位'} /></Card>}
          </Flex>
        </Col>
      </Row>
    </div>
    {editor?.type === 'company' && <CompanyEditor current={editor.current} close={close}
      saved={c => { search.reset(); select(c.id); close() }} />}
    {editor?.type === 'job' && <JobEditor companies={companies} companyId={companyId} current={editor.current}
      close={close} saved={job => { select(job.companyId); filter(undefined); search.reset(); close() }} />}
  </>
}
