import { useState } from 'react'
import { Alert, Button, Checkbox, Flex, Form, Input, Modal } from 'antd'
import { SendRoute } from '../../shared/SendRoute'
import type { Task } from '../../shared/useTask'

type Unit = Task['units'][number]
type Entry = {text:string;save?:boolean;title?:string}

export function Supplement({unit,busy,act}:{
  unit:Unit;busy:boolean;act:(unitId:string,action:string,answers?:object[],expectedConfigRevision?:number)=>void
}) {
  const [open,setOpen] = useState(false)
  const [form] = Form.useForm<Entry>()
  const [question,choose] = useState(0)
  const waiting = unit.waitingFor!
  const save = Form.useWatch('save',form)
  function submit({text,save,title}:Entry) {
    act(unit.id,'resume',[{
      questionId:waiting.questions[question].id,text:text.trim(),saveAsFact:!!save,
      factDraft:save?{kind:'project',data:{title:title!.trim(),facts:[text.trim()]}}:undefined,
    }],unit.route?.configRevision)
    setOpen(false)
  }
  return <>
    <Alert type="warning" title={waiting.reason==='budget_exhausted'?'本轮已完成三次补查，仍有缺口':'请核对缺少的材料'}
      description={<Flex vertical gap="small">
        {waiting.questions.map((q,i)=><Flex key={q.id} align="center" justify="space-between" gap="small" wrap>
          {q.prompt}
          <Button disabled={busy} onClick={()=>{form.resetFields();choose(i);setOpen(true)}}>补充说明</Button>
        </Flex>)}
        <Flex><Button disabled={busy} onClick={()=>act(unit.id,'skip')}>跳过缺口，使用已有证据</Button></Flex>
      </Flex>} />
    <Modal open={open} zIndex={1100} title="补充材料" onCancel={()=>setOpen(false)} onOk={form.submit}
      okButtonProps={{disabled:busy || !unit.route}} okText={save?'保存项目并发送':'发送补充说明'}>
      <SendRoute route={unit.route} />
      <Form form={form} layout="vertical" onFinish={submit}>
        <Form.Item label={waiting.questions[question]?.prompt} name="text"
          rules={[{required:true,whitespace:true,message:'请填写说明'}]}
          extra="说明仅用于本次补查。只有已保存为个人资料的事实才能作为初稿依据。">
          <Input.TextArea maxLength={10000} rows={4} />
        </Form.Item>
        <Form.Item name="save" valuePropName="checked"><Checkbox>同时保存为项目经历并选入当前简历</Checkbox></Form.Item>
        {save && <Form.Item label="项目名称" name="title" rules={[{required:true,whitespace:true,message:'请填写项目名称'}]}>
          <Input maxLength={160} />
        </Form.Item>}
      </Form>
    </Modal>
  </>
}
