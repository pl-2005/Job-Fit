import { useRef, useState } from 'react'
import { Button, Flex, Input, Typography } from 'antd'
import { SendOutlined } from '@ant-design/icons'

export function MessageEditor({initialText,disabled,pending,blockedReason,onCancel,onSubmit}:{
  initialText:string;disabled:boolean;pending:boolean;blockedReason?:string
  onCancel:()=>void;onSubmit:(text:string)=>void
}) {
  const [text,setText]=useState(initialText)
  const composing=useRef(false)
  const canSubmit=!disabled && !pending && !blockedReason && !!text.trim()

  function submit() {
    if (canSubmit) onSubmit(text)
  }

  return <Flex vertical gap="small" className="chat-edit">
    <Input.TextArea value={text} aria-label="编辑消息" autoFocus disabled={pending}
      maxLength={30000} autoSize={{minRows:2,maxRows:8}} onChange={e=>setText(e.target.value)}
      onCompositionStart={()=>{composing.current=true}}
      onCompositionEnd={()=>{composing.current=false}}
      onKeyDown={e=>{
        if (e.key!=='Enter' || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return
        if (composing.current || e.nativeEvent.isComposing) return
        e.preventDefault()
        submit()
      }} />
    <Flex gap="small" justify="flex-end">
      <Button size="small" disabled={pending} onClick={onCancel}>取消</Button>
      <Button size="small" type="primary" icon={<SendOutlined />} loading={pending}
        disabled={!canSubmit} onClick={submit}>重新发送</Button>
    </Flex>
    <Typography.Text type="secondary" style={{fontSize:12}}>
      {blockedReason ?? '重新发送将替换此消息，并丢弃其后的对话历史。'}
    </Typography.Text>
  </Flex>
}
