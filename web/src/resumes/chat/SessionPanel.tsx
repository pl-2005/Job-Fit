import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, Button, Card, Empty, Flex, Select, Typography } from 'antd'
import { PlusOutlined } from '@ant-design/icons'
import { read, writer } from '../../shared/api'
import { Loading } from '../../shared/Page'
import type { Draft } from '../agent/model'
import { usePages, type Session } from './model'
import { Conversation } from './Conversation'

export function SessionPanel({resumeId,languageId,draft,targetKind='resume_language'}:{
  resumeId:string;languageId:string;draft:Draft;targetKind?:'resume_language'|'pdf_draft'
}) {
  const key='chat-session:'+resumeId+':'+languageId
  const [chosen,setChosen]=useState(()=>localStorage.getItem(key))
  const cache=useQueryClient()
  const sessions=usePages<Session>('/sessions?targetKind='+targetKind+'&targetId='+languageId,true)
  const listed=sessions.rows.find(s=>s.id===chosen)
  const saved=useQuery({
    queryKey:['chat','session',chosen],enabled:!!chosen && !listed,retry:false,
    queryFn:()=>read<Session>('/sessions/'+chosen),refetchInterval:5000,
  })
  const active=listed ?? (saved.data?.targetId===languageId?saved.data:sessions.rows[0])
  function select(id:string) {
    localStorage.setItem(key,id)
    setChosen(id)
  }
  const create=useMutation({
    mutationFn:()=>writer()<Session>('/sessions','POST',{targetKind,targetId:languageId}),
    onSuccess:s=>{
      cache.setQueryData(['chat','session',s.id],s)
      select(s.id)
      void cache.invalidateQueries({queryKey:['chat']})
    },
  })
  const list=active && !sessions.rows.some(s=>s.id===active.id)?[active,...sessions.rows]:sessions.rows
  return <Card size="small" title={targetKind==='pdf_draft'?'PDF 排版对话':'简历对话'} extra={<Button icon={<PlusOutlined />} type="text"
    aria-label="新建会话" onClick={()=>create.mutate()} loading={create.isPending}>新对话</Button>}>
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
        </> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="新建会话，从当前稿开始对话" />}
    </Flex>
  </Card>
}
