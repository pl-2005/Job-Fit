import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Alert, Button, Card, Col, Flex, Form, Input, Popconfirm, Radio, Row, Select, Switch, Typography } from 'antd'
import { PlusOutlined } from '@ant-design/icons'
import { read } from '../shared/api'
import { Loading, PageHeader } from '../shared/Page'
import { useCommand } from '../shared/useCommand'
import { useDirectory, type Directory, type Job } from '../jobs/model'
import { JobEditor } from '../jobs/Editors'
import type { Defaults, Workspace } from '../profile/model'
import { useProfile } from '../profile/queries'
import { DefaultsForm } from '../profile/FieldsForm'
import { usePhotos, type Photo } from '../profile/photos/queries'
import { ItemSelection, PhotoSelection } from './Materials'
import { languageCodes, languageOf, languages, type Language, type Resume } from './model'

type Route = {id?: string; jobId?: string}
type Settings = Defaults & { title: string; jobId: string; language: Language; photoId: string; itemIds: string[] }
const back = {href:'#/resumes',label:'返回工作台'}
const hint = '仅保存这份简历的设置，不修改个人资料，也不会向模型发送内容。'

export default function SetupPage({id, jobId}: Route) {
  const directory = useDirectory()
  const profile = useProfile()
  const photos = usePhotos()
  const detail = useQuery({
    queryKey:['resumes',id], enabled:!!id,
    queryFn:async () => {
      const resume = await read<Resume>('/resumes/'+id)
      const options = await read<{items:Photo[]}>('/resumes/'+id+'/photo-options')
      return {resume,options}
    },
  })
  if (!directory.data || !profile.data || !photos.data || (id && !detail.data))
    return <>
      <PageHeader title={id ? '简历设置' : '新建简历'} back={back} hint={hint} />
      <Loading queries={[directory,profile,photos,detail]} />
    </>
  const available = new Map(photos.data.map(p => [p.id,p]))
  const retained = detail.data?.options.items.find(p => p.id === detail.data?.resume.photoId)
  if (retained) available.set(retained.id,retained)
  return <Setup directory={directory.data} workspace={profile.data} photos={[...available.values()]}
    resume={detail.data?.resume} jobId={jobId} />
}

type Props = {directory: Directory; workspace: Workspace; photos: Photo[]; resume?: Resume; jobId?: string}

function Setup({directory, workspace, photos, resume, jobId}: Props) {
  // 编辑期间始终使用打开时的版本，后台刷新不能让未保存的输入覆盖他人的修改。
  const [original] = useState(resume)
  const [form] = Form.useForm<Settings>()
  const [editing, setEditing] = useState<Job | 'new'>()
  const save = useCommand<Resume>('resumes', saved => { location.hash = '#/resumes/'+saved.id+'/work' })
  const remove = useCommand<void>('resumes', () => { location.hash = '#/resumes' })
  const {companies,jobs} = directory
  const {items,profile} = workspace
  const identity = items.find(i => i.kind === 'identity')?.data
  const defaults = original?.displayOptions ?? profile.displayDefaults
  const selected = original?.itemIds ?? items.filter(i => i.kind !== 'identity').slice(0,100).map(i => i.id)
  const initial: Settings = {
    title: original?.title ?? '', language:original ? languageOf(original) : 'zh',
    jobId:original?.jobId ?? jobId ?? '', photoId:original?.photoId ?? '', name:defaults.name,
    itemIds:selected.filter(id => items.some(i => i.id === id)),
    contactIds:defaults.contactIds.filter(id => identity?.contacts?.some(c => c.id === id)),
    linkIds:defaults.linkIds.filter(id => identity?.links?.some(c => c.id === id)),
  }
  const stale = initial.itemIds.length !== selected.length || initial.contactIds.length !== defaults.contactIds.length ||
    initial.linkIds.length !== defaults.linkIds.length
  // 照片开关只决定是否附带照片，最近一次选中的照片在关闭开关后仍然保留，便于再次打开。
  const [lastPhoto, setLastPhoto] = useState(initial.photoId || photos[0]?.id || '')
  const photoId = Form.useWatch('photoId', form) ?? initial.photoId
  const usePhoto = !!photoId
  function togglePhoto(checked: boolean) {
    const fallback = photos.some(p => p.id === lastPhoto) ? lastPhoto : photos[0]?.id ?? ''
    form.setFieldValue('photoId', checked ? fallback : '')
  }
  const target = Form.useWatch('jobId',form) ?? initial.jobId
  const job = jobs.find(j => j.id === target)
  const choices = companies.flatMap(c => jobs.filter(j => j.companyId === c.id).map(j => ({
    value:j.id, label:[c.name,j.title,j.location].filter(Boolean).join(' · '),
  })))
  const busy = save.isPending || remove.isPending
  const missing = !!target && !job?.jd && !original
  function submit(values: Settings) {
    if (missing || busy) return
    const {name,contactIds,linkIds,itemIds,photoId,language,title} = values
    save.mutate({
      path: original ? '/resumes/'+original.id : '/resumes', method:original ? 'PATCH' : 'POST',
      body: {
        title:title?.trim() || job?.title || '通用简历', itemIds, photoId:photoId || null,
        displayOptions:{name,contactIds,linkIds},
        ...(original ? {expectedVersion:original.version} : {languages:languageCodes(language),jobId:target || null}),
      },
    })
  }

  return <>
    <PageHeader title={original ? '简历设置' : '新建简历'} back={back} hint={hint}>
      {!original && <Button type="primary" disabled={missing || busy} loading={save.isPending}
        onClick={() => form.submit()}>创建简历</Button>}
      {original && <Popconfirm title="删除这份简历？" description="删除后无法恢复，个人资料及职位会保留。"
        okText="删除" okButtonProps={{danger:true}} onConfirm={() => remove.mutate({
          path:'/resumes/'+original.id+'/delete',method:'POST',body:{expectedVersion:original.version},
        })}>
        <Button danger disabled={busy}>删除简历</Button>
      </Popconfirm>}
    </PageHeader>
    <Form name="resume" layout="vertical" form={form} initialValues={initial} onFinish={submit} disabled={busy}
      onValuesChange={changed => { if (typeof changed.photoId === 'string' && changed.photoId) setLastPhoto(changed.photoId) }}>
      <Row gutter={[24,24]}>
        <Col xs={24} lg={12}>
          <Flex vertical gap="large">
            <Card title="关联职位" extra={!original && <Button type="link" icon={<PlusOutlined />}
              onClick={() => setEditing('new')}>新建职位</Button>}>
              <Form.Item name="jobId" label="公司 / 职位">
                <Select disabled={!!original || busy} showSearch={{optionFilterProp:'label'}}
                  options={[{value:'',label:'不关联职位（通用简历）'},...choices]} />
              </Form.Item>
              {job && <Flex vertical gap="small" style={{marginBottom:24}}>
                <Flex justify="space-between" align="center">
                  <Typography.Text strong>岗位描述（JD）</Typography.Text>
                  <Button type="link" onClick={() => setEditing(job)}>{job.jd ? '编辑职位' : '补充 JD'}</Button>
                </Flex>
                {job.jd ? <Typography.Paragraph ellipsis={{rows:6,expandable:'collapsible'}} style={{whiteSpace:'pre-wrap'}}>
                  {job.jd}</Typography.Paragraph> : <Alert type="warning" title="该职位暂无 JD，请先补充岗位描述。" />}
              </Flex>}
              {target && !job && <Alert type="warning" title="找不到所选职位，请重新选择。" />}
              <Form.Item label="简历名称" name="title">
                <Input maxLength={160} placeholder={job?.title || '通用简历'} />
              </Form.Item>
              <Form.Item name="language" label="简历语言" style={{marginBottom:0}}>
                <Radio.Group disabled={!!original || busy} options={Object.entries(languages).map(([value,label]) => ({value,label}))} />
              </Form.Item>
            </Card>
            <Card title="展示设置">
              <DefaultsForm identity={identity} />
              <Flex vertical gap="small">
                <Flex align="center" gap="small">
                  <Typography.Text strong>简历照片</Typography.Text>
                  <Switch size="small" checked={usePhoto} disabled={busy || !photos.length}
                    checkedChildren="使用" unCheckedChildren="不使用" onChange={togglePhoto} />
                </Flex>
                <Form.Item name="photoId" style={{marginBottom:0, display:usePhoto ? undefined : 'none'}}>
                  <PhotoSelection photos={photos} />
                </Form.Item>
                {!usePhoto && <Typography.Text type="secondary">
                  {photos.length ? '不使用照片' : '可在「我的资料」中上传个人照片'}
                </Typography.Text>}
              </Flex>
            </Card>
          </Flex>
        </Col>
        <Col xs={24} lg={12}>
          <Flex vertical gap="middle">
            <Card title="选择资料">
              {stale && <Alert type="warning" title="部分资料、联系方式或链接已移除，保存后会剔除失效选择。" />}
              <Form.Item name="itemIds" style={{marginBottom:0}}><ItemSelection items={items} /></Form.Item>
            </Card>
            {(save.error || remove.error) && <Alert type="error" title={save.error?.message ?? remove.error?.message} />}
            {original && <Button size="large" type="primary" htmlType="submit" disabled={missing || busy} loading={save.isPending}>
              保存设置
            </Button>}
          </Flex>
        </Col>
      </Row>
    </Form>
    {editing && <JobEditor companies={companies} current={editing === 'new' ? undefined : editing}
      close={() => setEditing(undefined)} saved={result => {
        form.setFieldValue('jobId',result.id)
        setEditing(undefined)
      }} />}
  </>
}
