import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Button, Card, Col, Empty, Flex, Row, Segmented, Tag, Typography, theme } from 'antd'
import { ApartmentOutlined, FileTextOutlined, PlusOutlined, RightOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import { readPages } from '../shared/api'
import { Loading, PageHeader } from '../shared/Page'
import { useDirectory } from '../jobs/model'
import { languageOf, languages, type Resume } from './model'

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
  const visible = list.data.filter(r => filter === '全部' || (filter === '岗位简历') === !!r.jobId)
  const summary = (r: Resume) => [r.jobId ? positions.get(r.jobId) : '通用简历',
    languages[languageOf(r)],'最近修改 '+dayjs(r.updatedAt).format('YYYY-MM-DD HH:mm')].join(' · ')
  return <>
    {header}
    <Row gutter={[24,24]}>
      <Col xs={24} lg={15}>
        <Card title="我的简历">
          <Flex vertical gap="middle">
            <Segmented options={['全部','岗位简历','通用简历']} value={filter} onChange={setFilter} />
            {visible.map(r => <Card key={r.id} size="small">
              <Flex align="center" justify="space-between" gap="middle">
                <Flex vertical gap={4} style={{minWidth:0}}>
                  <Typography.Link strong href={'#/resumes/'+r.id}>{r.title}</Typography.Link>
                  <Typography.Text type="secondary">{summary(r)}</Typography.Text>
                </Flex>
                <Button type="text" href={'#/resumes/'+r.id} aria-label={'编辑 '+r.title} icon={<RightOutlined />} />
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
              <Button type="primary" href={'#/resumes/'+recent.id}>继续编辑</Button>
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
