import { useRef } from 'react'
import { Button, Flex, Input, Tooltip, Typography } from 'antd'
import { EditOutlined } from '@ant-design/icons'
import type { Session } from './model'

export function SessionTitleInput({value,disabled,onChange,onSave,onCancel}:{
  value:string;disabled?:boolean;onChange:(value:string)=>void;onSave:()=>void;onCancel:()=>void
}) {
  const skipBlur=useRef(false)
  return <Input size="small" autoFocus value={value} maxLength={160} disabled={disabled}
    aria-label="编辑会话标题" onChange={e=>onChange(e.target.value)}
    onPressEnter={onSave}
    onBlur={()=>{
      if (skipBlur.current) {
        skipBlur.current=false
        return
      }
      onSave()
    }}
    onKeyDown={e=>{
      if (e.key==='Escape') {
        skipBlur.current=true
        onCancel()
      }
    }} />
}

export function SessionList({sessions,activeId,onSelect,onLoadMore,editingId,editingTitle,
  savingTitle,onStartTitleEdit,onTitleChange,onSaveTitle,onCancelTitleEdit}:{
  sessions:Session[];activeId?:string;onSelect:(id:string)=>void;onLoadMore:()=>void
  editingId?:string;editingTitle?:string;savingTitle?:boolean
  onStartTitleEdit:(session:Session)=>void;onTitleChange:(value:string)=>void
  onSaveTitle:(session:Session)=>void;onCancelTitleEdit:()=>void
}) {
  return <nav className="chat-session-list" aria-label="对话记录" onScroll={e=>{
    const el=e.currentTarget
    if (el.scrollHeight-el.scrollTop-el.clientHeight<50) onLoadMore()
  }}>
    {sessions.map(s=>{
      const active=s.id===activeId
      const editing=editingId===s.id
      return <div key={s.id} className={'chat-session-row'+(active?' is-active':'')}>
        {editing ? <SessionTitleInput value={editingTitle ?? ''} disabled={savingTitle}
          onChange={onTitleChange} onSave={()=>onSaveTitle(s)} onCancel={onCancelTitleEdit} /> : <>
          <Button type="text" block className="chat-session-item"
            aria-current={active?'true':undefined} onClick={()=>onSelect(s.id)}>
            <Flex vertical align="start" gap={2} style={{width:'100%',minWidth:0}}>
              <Typography.Text ellipsis strong={active} style={{width:'100%'}}>
                {s.title}{s.hasUnreadReply?' · 有新回复':''}
              </Typography.Text>
              <Typography.Text type="secondary" style={{fontSize:12}}>
                {new Date(s.updatedAt).toLocaleString()}
              </Typography.Text>
            </Flex>
          </Button>
          <Tooltip title="编辑会话标题">
            <Button className="chat-session-edit" type="text" size="small" shape="circle"
              icon={<EditOutlined />} aria-label="编辑会话标题" onClick={()=>onStartTitleEdit(s)} />
          </Tooltip>
        </>}
      </div>
    })}
  </nav>
}
