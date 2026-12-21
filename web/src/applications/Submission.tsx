import { PlusOutlined } from '@ant-design/icons'
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, Button, Card, Checkbox, DatePicker, Empty, Flex, Form, Input, Modal, Popconfirm, Select, Typography, Upload } from 'antd'
import dayjs from 'dayjs'
import { contentUrl, read, upload, type Asset } from '../shared/api'
import { Loading } from '../shared/Page'
import { useCommand } from '../shared/useCommand'
import type { Version } from '../resumes/documents/model'
import type { Task } from '../shared/useTask'
import { useRows, type Filed } from './model'
import { TaskPanel } from './TaskPanel'

function ApplicationForm({job,current,close}:{job:string;current?:Filed;close:()=>void}) {
  const [form]=Form.useForm()
  const finals=useRows<Version>('/finals')
  const [external,setExternal]=useState<(Asset & {language?:string})[]>([])
  const [busy,setBusy]=useState(0)
  const [error,setError]=useState('')
  const cache=useQueryClient()
  const save=useCommand<Task>('applications',()=>{
    void cache.invalidateQueries({queryKey:['jobs']})
    close()
  })
  async function add(file:File) {
    setBusy(n=>n+1)
    setError('')
    try {
      const item=await upload(file,'application_external',crypto.randomUUID())
      setExternal(list=>[...list,item])
    } catch(e) { setError((e as Error).message) }
    finally { setBusy(n=>n-1) }
  }
  return <Modal open width={680} title={current?'更正投递':'记录投递'} onCancel={close} okText="保存投递"
    onOk={form.submit} okButtonProps={{disabled:busy>0}} confirmLoading={save.isPending}>
    <Form form={form} layout="vertical" initialValues={{...current,appliedOn:dayjs(current?.appliedOn),
      keep:current?.files.map(f=>f.id)??[],finals:[]}} onFinish={v=>save.mutate({
        path:current?'/applications/'+current.id:'/jobs/'+job+'/applications',method:current?'PATCH':'POST',
        body:{expectedVersion:current?.version,channel:v.channel.trim(),appliedOn:v.appliedOn.format('YYYY-MM-DD'),
          notes:v.notes?.trim()||null,files:[...(v.keep??[]).map((archiveId:string)=>({kind:'archive',archiveId})),
            ...(v.finals??[]).map((finalId:string)=>({kind:'final',finalId})),
            ...external.map(f=>({kind:'external',fileId:f.id,language:f.language}))]},
      })}>
      <Flex gap="middle" wrap>
        <Form.Item label="投递日期" name="appliedOn" rules={[{required:true}]}><DatePicker /></Form.Item>
        <Form.Item label="渠道" name="channel" style={{flex:1}} rules={[{required:true,whitespace:true}]}>
          <Input maxLength={120} placeholder="官网、内推、邮件等" />
        </Form.Item>
      </Flex>
      {!!current?.files.length && <Form.Item name="keep" label="保留原归档">
        <Checkbox.Group options={current.files.map(f=>({label:f.file.name,value:f.id}))} />
      </Form.Item>}
      <Form.Item label="实际投递的简历" name="finals" extra="可以只登记日期和渠道。选中的文件将独立归档。">
        <Select mode="multiple" allowClear loading={finals.isLoading} placeholder="选择工作台定稿，可多选"
          showSearch={{optionFilterProp:'label'}} options={finals.data?.map(f=>({value:f.id,
            label:[f.resumeTitle,f.language,f.format.toUpperCase(),'v'+f.versionNo].join(' · ')}))} />
      </Form.Item>
      {finals.error && <Alert type="warning" title={finals.error.message} />}
      <Flex vertical gap="small">
        <Upload multiple accept=".doc,.docx,.pdf" showUploadList={false} beforeUpload={file=>{void add(file);return false}}>
          <Button loading={!!busy}>添加外部文件（DOC、DOCX、PDF）</Button>
        </Upload>
        {external.map(f=><Flex key={f.id} align="center" wrap gap="small">
          <Typography.Text style={{flex:1}}>{f.name}</Typography.Text>
          <Select placeholder="语言可选" allowClear style={{width:120}} value={f.language}
            options={[{value:'zh-CN',label:'中文'},{value:'en',label:'英文'}]}
            onChange={language=>setExternal(rows=>rows.map(r=>r.id===f.id?{...r,language}:r))} />
          <Button type="text" onClick={()=>setExternal(rows=>rows.filter(r=>r.id!==f.id))}>移除</Button>
        </Flex>)}
      </Flex>
      <Form.Item name="notes" label="备注"><Input.TextArea rows={3} maxLength={50000} /></Form.Item>
      {(error || save.error) && <Alert type="error" title={error||save.error?.message} />}
    </Form>
  </Modal>
}

export function Submissions({job}:{job:string}) {
  const list=useRows<Filed>('/jobs/'+job+'/applications')
  const tasks=useQuery({queryKey:['applications','archive',job],queryFn:()=>read<Task[]>('/jobs/'+job+'/archive-tasks')})
  const [target,edit]=useState<Filed|'new'>()
  const cache=useQueryClient()
  const remove=useCommand('applications',()=>void cache.invalidateQueries({queryKey:['jobs']}))
  return <Card style={{height:'100%'}} title="投递记录" extra={<Button icon={<PlusOutlined />} title="记录投递" aria-label="记录投递" onClick={()=>edit('new')} />}>
    <Flex vertical gap="middle">
      {tasks.data?.map(t=><TaskPanel key={t.id} id={t.id} />)}
      {(!list.data || tasks.error) && <Loading queries={[list,tasks]} />}
      {list.data?.length===0 && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="还没有投递记录" />}
      {list.data?.map(item=><Card size="small" key={item.id} title={item.appliedOn+' · '+item.channel}
        extra={<Flex><Button type="link" onClick={()=>edit(item)}>更正</Button>
          <Popconfirm placement="bottom" title="删除本次登记及归档文件？" description="职位进度将保持不变。"
            onConfirm={()=>remove.mutate({path:'/applications/'+item.id+'/delete',method:'POST',body:{expectedVersion:item.version}})}>
            <Button danger type="text">删除</Button>
          </Popconfirm></Flex>}>
        <Flex vertical gap="small">
          {item.notes && <Typography.Text>{item.notes}</Typography.Text>}
          {!item.files.length && <Typography.Text type="secondary">未附文件</Typography.Text>}
          {item.files.map(f=><Typography.Link key={f.id} download={f.file.name} href={contentUrl(f.file.id)}>
            {[f.file.name,f.language,f.versionNo?'v'+f.versionNo:'外部文件'].filter(Boolean).join(' · ')}
          </Typography.Link>)}
        </Flex>
      </Card>)}
      {remove.error && <Alert type="error" title={remove.error.message} />}
    </Flex>
    {target && <ApplicationForm job={job} current={target==='new'?undefined:target} close={()=>edit(undefined)} />}
  </Card>
}
