import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Button, Card, Col, Empty, Flex, Row, Segmented, Tag, Typography, theme } from 'antd'
import { ApartmentOutlined, FileTextOutlined, PlusOutlined, RightOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import { readPages } from '../shared/api'
import { Loading, PageHeader } from '../shared/Page'
import { useDirectory } from '../jobs/model'
import { languageOf, languages, type Resume } from './model'
import { labels } from './agent/model'

function DraftStatus({resume}: {resume: Resume}) {
  const saved = resume.branches.filter(b => b.revisionId)
  return <Flex gap="small" wrap>
    {resume.analysisId && <Tag color="blue">已分析 JD</Tag>}
    {saved.map(b => <Tag key={b.id} color={b.sourceChanged?'warning':'success'}>
      {labels[b.language]} · 修订 {b.revisionNo}{b.sourceChanged?' · 资料有变化':''}
    </Tag>)}
    {!saved.length && <Tag>暂无初稿</Tag>}
  </Flex>
}

export default function ResumesPage() {
  const { token } = theme.useToken()
  const directory = useDirectory()
  const list = useQuery({queryKey:['resumes','list'],queryFn:() => readPages<Resume>('/resumes')})
  const [filter, setFilter] = useState('全部')
  const header = <PageHeader title="简历工作台">
    <Button icon={<ApartmentOutlined />} href="#/resumes/jobs">公司与职位</Button>
    <Button type="primary" icon={<PlusOutlined />} href="#/resumes/new">新建简历</Button>
  </PageHeader>
  if (!list.data || !directory.data) return <>{header}<Loading queries={[list,directory]} /></>
  const { companies, jobs } = directory.data
  const names = new Map(companies.map(c => [c.id,c.name]))
  const positions = new Map(jobs.map(j => [j.id,names.get(j.companyId)+' · '+j.title]))
  const recent = list.data[0]
  const visible = list.data.filter(r => filter === '全部' || (filter === '有草稿'
    ? r.branches.some(b => b.revisionId) : (filter === '岗位简历') === !!r.jobId))
  const summary = (r: Resume) => [r.jobId ? positions.get(r.jobId) : '通用简历',
    languages[languageOf(r)],'最近修改 '+dayjs(r.updatedAt).format('YYYY-MM-DD HH:mm')].join(' · ')
  return <>
    {header}
    <Row gutter={[24,24]}>
      <Col xs={24} lg={15}>
        <Card title="我的简历">
          <Flex vertical gap="middle">
            <Segmented block options={['全部','岗位简历','通用简历','有草稿']} value={filter} onChange={setFilter} />
            {visible.map(r => <Card key={r.id} size="small">
              <Flex align="center" justify="space-between" gap="middle">
                <Flex vertical gap={4} style={{minWidth:0}}>
                  <Typography.Link strong href={'#/resumes/'+r.id+'/work'}>{r.title}</Typography.Link>
                  <Typography.Text type="secondary">{summary(r)}</Typography.Text>
                  <DraftStatus resume={r} />
                </Flex>
                <Button type="text" href={'#/resumes/'+r.id+'/work'} aria-label={'打开 '+r.title} icon={<RightOutlined />} />
              </Flex>
            </Card>)}
            {!visible.length && <Empty description={recent ? '暂无此类简历' : '还没有简历'}>
              <Button href="#/resumes/new">新建简历</Button>
            </Empty>}
          </Flex>
        </Card>
      </Col>
      <Col xs={24} lg={9}>
        <Card style={{background:token.colorPrimaryBg,borderColor:token.colorPrimaryBorder}}>
          <Flex vertical gap="middle" align="start">
            <FileTextOutlined style={{fontSize:36,color:token.colorPrimary}} />
            <Typography.Text>{recent ? '继续上次编辑' : '从目标职位开始'}</Typography.Text>
            {recent ? <>
              <Typography.Title level={3} style={{margin:0}}>{recent.title}</Typography.Title>
              <Typography.Text>{summary(recent)}</Typography.Text>
              <Tag>已选 {recent.itemIds.length} 条资料</Tag>
              <DraftStatus resume={recent} />
              <Button type="primary" href={'#/resumes/'+recent.id+'/work'}>继续编辑</Button>
            </> : <>
              <Typography.Text>录入职位和 JD 后，可为同一职位创建多份简历。暂时没有目标职位时，也可以直接创建通用简历。</Typography.Text>
              <Button href="#/resumes/jobs">管理公司与职位</Button>
            </>}
          </Flex>
        </Card>
      </Col>
    </Row>
  </>
}
