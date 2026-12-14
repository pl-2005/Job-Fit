import { Alert, DatePicker, Flex, Form, Input, InputNumber, Modal, Select } from 'antd'
import dayjs from 'dayjs'
import { useCommand } from '../shared/useCommand'
import { fields, lines, modes, options, prep, results, types, type Round } from './model'

export function RoundEditor({job,current,count,close}:{job:string;current?:Round;count:number;close:()=>void}) {
  const save=useCommand<Round>('applications',close)
  const [form]=Form.useForm()
  const limit=current?count:count+1
  return <Modal open title={current?'编辑面试轮次':'新增面试轮次'} onCancel={close} width={640}
    okText="保存" confirmLoading={save.isPending} onOk={form.submit}>
    <Form layout="vertical" form={form} initialValues={{mode:'online',result:'pending',position:limit,...current,
      types:current?.types.map(t=>t.code==='custom'?t.label:t.code),
      interviewedOn:current?.interviewedOn?dayjs(current.interviewedOn):current?null:dayjs(),
      ...Object.fromEntries(fields.map(k=>[k,current?.preparation[k].join('\n')]))}}
      onFinish={v=>save.mutate({method:current?'PATCH':'POST',path:current?'/rounds/'+current.id:'/jobs/'+job+'/rounds',
        body:{expectedVersion:current?.version,position:v.position,interviewedOn:v.interviewedOn?.format('YYYY-MM-DD')??null,
          mode:v.mode,result:v.result,feedback:v.feedback?.trim()||null,
          types:v.types.map((code:string)=>Object.hasOwn(types,code)?{code}:{code:'custom',label:code}),
          preparation:Object.fromEntries(fields.map(k=>[k,lines(v[k])]))}})}>
      <Flex wrap gap="middle">
        <Form.Item label="轮次" name="position" rules={[{required:true}]}><InputNumber min={1} max={limit} precision={0} /></Form.Item>
        <Form.Item label="面试日期" name="interviewedOn" rules={[{required:!current}]}><DatePicker /></Form.Item>
        <Form.Item label="形式" name="mode" style={{minWidth:120}}><Select options={options(modes)} /></Form.Item>
        <Form.Item label="结果" name="result" style={{minWidth:108}}><Select options={options(results)} /></Form.Item>
      </Flex>
      <Form.Item name="types" label="面试类型" rules={[{required:true,message:'请选择或输入面试类型'}]}>
        <Select mode="tags" maxCount={10} options={options(types)} placeholder="可多选，输入自定义类型后按回车" />
      </Form.Item>
      <Form.Item name="feedback" label="反馈"><Input.TextArea rows={2} maxLength={50000} /></Form.Item>
      {fields.map(k=><Form.Item key={k} name={k} label={prep[k]}><Input.TextArea autoSize={{minRows:1,maxRows:5}} placeholder="每行一项" /></Form.Item>)}
      {save.error && <Alert type="error" title={save.error.message} />}
    </Form>
  </Modal>
}
