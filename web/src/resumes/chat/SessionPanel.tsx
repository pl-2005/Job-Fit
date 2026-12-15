import { useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, Button, Card, Empty, Flex, Select, Tooltip, Typography } from 'antd'
import { EditOutlined, MenuFoldOutlined, MenuUnfoldOutlined, PlusOutlined } from '@ant-design/icons'
import { read, writer } from '../../shared/api'
import { Loading } from '../../shared/Page'
import type { Draft } from '../agent/model'
import { usePages, type Session } from './model'
import { Conversation } from './Conversation'
import { SessionList, SessionTitleInput } from './SessionSidebar'

const collapsedKey='jobfit.chat.sessions-collapsed'

export function SessionPanel({resumeId,languageId,draft,targetKind='resume_language',sidebar=false}:{
  resumeId:string;languageId:string;draft?:Draft;targetKind?:'global'|'resume_language'|'pdf_draft';sidebar?:boolean
}) {
  const global=targetKind==='global'
  const key='chat-session:'+resumeId+':'+languageId
  const [chosen,setChosen]=useState(()=>localStorage.getItem(key))
  const [collapsed,setCollapsed]=useState(()=>localStorage.getItem(collapsedKey)==='true')
  const [titleEdit,setTitleEdit]=useState<{id:string;value:string;where:'list'|'header'}>()
  const savingTitle=useRef(false)
  const cache=useQueryClient()
  const sessions=usePages<Session>('/sessions?targetKind='+targetKind+'&targetId='+languageId,true)
  const listed=sessions.rows.find(s=>s.id===chosen)
  const saved=useQuery({
    queryKey:['chat','session',chosen],enabled:!!chosen && !listed,retry:false,
    queryFn:()=>read<Session>('/sessions/'+chosen),refetchInterval:5000,
  })
  const active=listed ?? (saved.data?.targetKind===targetKind && saved.data.targetId===languageId?saved.data:sessions.rows[0])
  function select(id:string) {
    localStorage.setItem(key,id)
    setChosen(id)
  }
  function toggleCollapsed() {
    setCollapsed(value=>{
      const next=!value
      localStorage.setItem(collapsedKey,String(next))
      return next
    })
  }
  const create=useMutation({
    mutationFn:()=>writer()<Session>('/sessions','POST',{targetKind,targetId:languageId}),
    onSuccess:s=>{
      cache.setQueryData(['chat','session',s.id],s)
      setTitleEdit(undefined)
      select(s.id)
      void cache.invalidateQueries({queryKey:['chat']})
    },
  })
  const rename=useMutation({
    mutationFn:({id,title}:{id:string;title:string})=>writer()<Session>('/sessions/'+id+'/title','PUT',{title}),
    onSuccess:s=>{
      cache.setQueryData(['chat','session',s.id],s)
      void cache.invalidateQueries({queryKey:['chat']})
    },
  })
  function startTitleEdit(session:Session,where:'list'|'header') {
    rename.reset()
    setTitleEdit({id:session.id,value:session.title,where})
  }
  async function saveTitle(session:Session) {
    if (!titleEdit || savingTitle.current) return
    const title=titleEdit.value.trim()
    if (!title || title===session.title) {
      setTitleEdit(undefined)
      return
    }
    savingTitle.current=true
    try {
      await rename.mutateAsync({id:session.id,title})
      setTitleEdit(undefined)
    } catch { /* 保留输入并显示错误。 */ } finally {
      savingTitle.current=false
    }
  }
  const list=active && !sessions.rows.some(s=>s.id===active.id)?[active,...sessions.rows]:sessions.rows
  const loading=!sessions.data || !!chosen && !listed && saved.isPending
  const createButton=<Button icon={<PlusOutlined />} type="text" aria-label="新建会话"
    onClick={()=>create.mutate()} loading={create.isPending}>新对话</Button>
  if (sidebar) {
    const editingActive=titleEdit?.where==='header' && !!active && titleEdit.id===active.id
    const conversationPane=<Card key="conversation" size="small" className="chat-conversation-pane"
      title={editingActive && active && titleEdit ?
        <SessionTitleInput value={titleEdit.value} disabled={rename.isPending}
          onChange={value=>setTitleEdit({id:active.id,value,where:'header'})}
          onSave={()=>void saveTitle(active)} onCancel={()=>setTitleEdit(undefined)} /> :
        active?.title ?? '对话'}
      extra={active && !editingActive ? <Tooltip title="编辑会话标题">
        <Button type="text" size="small" icon={<EditOutlined />} aria-label="编辑会话标题"
          onClick={()=>startTitleEdit(active,'header')} />
      </Tooltip> : undefined}>
      {rename.error && <Alert type="error" title={rename.error.message} style={{marginBottom:8}} />}
      {loading ? <Loading queries={[sessions]} /> : active ?
        <Conversation key={active.id} session={active} draft={draft} resumeId={resumeId} /> :
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="选择或新建对话" />}
    </Card>
    const sidebarPane=collapsed ?
      <Card key="sessions" size="small" className="chat-sessions-pane is-collapsed"
        styles={{body:{padding:6}}}>
        <Flex key="rail" vertical align="center" gap="small" className="chat-sessions-rail-content">
          <Tooltip title="新对话" placement="right">
            <Button type="text" icon={<PlusOutlined />} aria-label="新建会话"
              onClick={()=>create.mutate()} loading={create.isPending} />
          </Tooltip>
          <Tooltip title="展开对话记录" placement="right">
            <Button type="text" icon={<MenuUnfoldOutlined />} aria-label="展开对话记录"
              onClick={toggleCollapsed} />
          </Tooltip>
        </Flex>
      </Card> :
      <Card key="sessions" size="small" className="chat-sessions-pane" title="对话记录"
        extra={<Flex align="center" gap={2}>
          {createButton}
          <Tooltip title="收起对话记录">
            <Button type="text" icon={<MenuFoldOutlined />} aria-label="收起对话记录"
              onClick={toggleCollapsed} />
          </Tooltip>
        </Flex>}>
        <Flex key="list" vertical gap="small" className="chat-sessions chat-sessions-content">
          {create.error && <Alert type="error" title={create.error.message} />}
          {loading ? <Loading queries={[sessions]} /> : !!list.length ?
            <SessionList sessions={list} activeId={active?.id} onSelect={select} onLoadMore={()=>{
              if (sessions.hasNextPage && !sessions.isFetching) void sessions.fetchNextPage()
            }} editingId={titleEdit?.where==='list'?titleEdit.id:undefined}
              editingTitle={titleEdit?.where==='list'?titleEdit.value:undefined} savingTitle={rename.isPending}
              onStartTitleEdit={session=>startTitleEdit(session,'list')}
              onTitleChange={value=>setTitleEdit(edit=>edit?{...edit,value}:edit)}
              onSaveTitle={session=>void saveTitle(session)} onCancelTitleEdit={()=>setTitleEdit(undefined)} /> :
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={global?'还没有对话':'暂无对话'}>
              <Button type="primary" loading={create.isPending} onClick={()=>create.mutate()}>
                {global?'开始全局对话':'开始新对话'}
              </Button>
            </Empty>}
        </Flex>
      </Card>
    return <div className={'chat-workspace'+(collapsed?' is-collapsed':'')}>
      {sidebarPane}
      {conversationPane}
    </div>
  }
  return <Card size="small" title={global?'会话':targetKind==='pdf_draft'?'PDF 排版对话':'简历对话'} extra={createButton}>
    <Flex className="chat-session" vertical gap="middle">
      {create.error && <Alert type="error" title={create.error.message} />}
      {!sessions.data || chosen && !listed && saved.isPending ? <Loading queries={[sessions]} /> :
        active ? <>
          <Select aria-label="切换会话" value={active.id} onChange={select} style={{width:'100%'}}
            onPopupScroll={e=>{
              const el=e.currentTarget
              if (el.scrollHeight-el.scrollTop-el.clientHeight<50 && sessions.hasNextPage && !sessions.isFetching)
                void sessions.fetchNextPage()
            }}
            options={list.map(s=>({value:s.id,label:s.title+(s.hasUnreadReply?' · 有新回复':''),session:s}))}
            optionRender={({data})=><Flex justify="space-between" gap="small">
              <Typography.Text ellipsis>{data.value===active.id?'● ':''}{data.label}</Typography.Text>
              <Typography.Text type="secondary">{new Date(data.session.updatedAt).toLocaleString()}</Typography.Text>
            </Flex>} />
          <Conversation key={active.id} session={active} draft={draft} resumeId={resumeId} />
        </> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={global?<Button type="primary" loading={create.isPending} onClick={()=>create.mutate()}>开始全局对话</Button>:"新建会话，从当前稿开始对话"} />}
    </Flex>
  </Card>
}
