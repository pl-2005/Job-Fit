import { useState } from 'react'
import { Alert, Button, Flex, Form, Input, Modal, Select } from 'antd'
import { PlusOutlined } from '@ant-design/icons'
import { useCommand } from '../shared/useCommand'
import { progress, type Company, type Job } from './model'

type Editor<T> = { current?: T; close: () => void; saved: (item: T) => void }
const nullable = (value?: string | null) => value?.trim() || null
const required = [{ required: true, whitespace: true, message: '请填写名称' }]

export function CompanyEditor({ current, close, saved }: Editor<Company>) {
  const [form] = Form.useForm<Company>()
  const save = useCommand<Company>('jobs', saved)
  return <Modal open title={current ? '编辑公司' : '新建公司'} onCancel={close}
    confirmLoading={save.isPending} okText="保存" onOk={form.submit}>
    <Form name="company" form={form} layout="vertical" initialValues={current} onFinish={({name,website,notes}) => save.mutate({
      path: current ? '/companies/' + current.id : '/companies', method: current ? 'PATCH' : 'POST',
      body: { expectedVersion: current?.version, name: name.trim(), website: nullable(website), notes: nullable(notes) },
    })}>
      <Form.Item name="name" label="公司名称" rules={required}><Input maxLength={160} /></Form.Item>
      <Form.Item name="website" label="公司官网">
        <Input placeholder="https://" maxLength={2048} allowClear />
      </Form.Item>
      <Form.Item name="notes" label="备注"><Input.TextArea rows={3} maxLength={50000} /></Form.Item>
      {save.error && <Alert type="error" title={save.error.message} />}
    </Form>
  </Modal>
}

export function JobEditor({ companies, companyId, current, saved, close }: Editor<Job> & {
  companies: Company[]; companyId?: string
}) {
  const [form] = Form.useForm<Job>()
  const [adding, setAdding] = useState(false)
  const save = useCommand<Job>('jobs', saved)
  function submit(values: Job) {
    const { companyId, title, location, url, notes, jd, status } = values
    save.mutate({
      path: current ? '/jobs/' + current.id : '/jobs', method: current ? 'PATCH' : 'POST',
      body: { companyId, title: title.trim(), location: nullable(location), url: nullable(url),
        notes: nullable(notes), jd: nullable(jd), status, expectedVersion: current?.version },
    })
  }
  return <Modal open title={current ? '编辑职位' : '新建职位'} width={660} onCancel={close}
    okText="保存职位" confirmLoading={save.isPending} onOk={form.submit}>
    <Form name="job" form={form} layout="vertical" initialValues={current ?? { companyId }} onFinish={submit}>
      <Flex gap="small" align="start">
        <Form.Item style={{flex:1}} name="companyId" label="所属公司" rules={[{required:true,message:'请选择公司'}]}>
          <Select showSearch={{optionFilterProp:'label'}} placeholder="选择公司"
            options={companies.map(c => ({value:c.id,label:c.name}))} />
        </Form.Item>
        <Button style={{marginTop:30}} onClick={() => setAdding(true)} icon={<PlusOutlined />}>新建公司</Button>
      </Flex>
      <Flex wrap gap="middle">
        <Form.Item name="title" label="职位名称" style={{flex:'2 1 190px'}} rules={required}>
          <Input maxLength={160} />
        </Form.Item>
        <Form.Item name="location" label="工作地点" style={{flex:'1 1 130px'}}><Input maxLength={160} /></Form.Item>
        {current && <Form.Item name="status" label="进度" style={{flex:'1 1 130px'}}>
          <Select options={progress} />
        </Form.Item>}
      </Flex>
      <Form.Item name="url" label="岗位链接" rules={[{pattern:/^https?:\/\//i,message:'请填写 HTTP 或 HTTPS 链接'}]}>
        <Input placeholder="https://" maxLength={2048} allowClear />
      </Form.Item>
      <Form.Item name="jd" label="岗位描述（JD）">
        <Input.TextArea rows={7} maxLength={100000} showCount placeholder="粘贴岗位职责、任职要求和投递说明" />
      </Form.Item>
      <Form.Item name="notes" label="备注"><Input.TextArea rows={2} maxLength={50000} /></Form.Item>
      {save.error && <Alert type="error" title={save.error.message} />}
    </Form>
    {adding && <CompanyEditor close={() => setAdding(false)} saved={c => {
      form.setFieldValue('companyId',c.id)
      setAdding(false)
    }} />}
  </Modal>
}
