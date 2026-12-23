import { useState } from 'react'
import { Alert, Button, Checkbox, Flex, Form, Input, Modal, Typography } from 'antd'
import { SendRoute } from '../../shared/SendRoute'
import type { Task } from '../../shared/useTask'

type Unit = Task['units'][number]
type Question = NonNullable<Unit['waitingFor']>['questions'][number]
type Entry = {text:string;save?:boolean;title?:string}

export function Supplement({unit,busy,error,act,open,onOpenChange}:{
  unit:Unit;busy:boolean;error?:string;open:boolean;onOpenChange:(open:boolean)=>void
  act:(unitId:string,action:string,answers?:object[],expectedConfigRevision?:number)=>void
}) {
  const [form] = Form.useForm<Entry>()
  const [question,choose] = useState<Question>()
  const waiting = unit.waitingFor!
  const save = Form.useWatch('save',form)
  function submit({text,save,title}:Entry) {
    if (!question) return
    act(unit.id,'resume',[{
      questionId:question.id,text:text.trim(),saveAsFact:!!save,
      factDraft:save?{kind:'project',data:{title:title!.trim(),facts:[text.trim()]}}:undefined,
    }],unit.route?.configRevision)
    choose(undefined)
  }
  return <>
    <Button onClick={()=>onOpenChange(true)} style={{alignSelf:'flex-start'}}>查看匹配缺口</Button>
    <Modal open={open} zIndex={1100} centered width={720}
      title={waiting.reason==='budget_exhausted'?'本轮已完成三次补查，仍有缺口':'请核对缺少的材料'}
      onCancel={()=>onOpenChange(false)}
      styles={{body:{maxHeight:'60dvh',overflowY:'auto'}}}
      footer={(_, {CancelBtn})=><>
        <CancelBtn />
        <Button disabled={busy} onClick={()=>act(unit.id,'skip')}>跳过缺口，使用已有证据</Button>
      </>}
      cancelText="关闭">
      <Flex vertical gap="middle">
        {error && <Alert type="error" title={error} />}
        {waiting.questions.map(q=><Flex key={q.id} align="start" gap="middle">
          <Typography.Text style={{flex:1,minWidth:0,overflowWrap:'anywhere'}}>{q.prompt}</Typography.Text>
          <Button disabled={busy} onClick={()=>{form.resetFields();choose(q)}}>补充说明</Button>
        </Flex>)}
      </Flex>
    </Modal>
    <Modal open={open && !!question} zIndex={1200} title="补充材料" onCancel={()=>choose(undefined)} onOk={form.submit}
      okButtonProps={{disabled:busy || !unit.route}} okText={save?'保存项目并发送':'发送补充说明'}>
      <SendRoute route={unit.route} />
      <Form form={form} layout="vertical" onFinish={submit}>
        <Form.Item label={question?.prompt} name="text"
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
