import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Alert, Button, Empty, Flex, Input, Tag, Typography } from 'antd'
import './conversation.css'
import { CommentOutlined, SendOutlined } from '@ant-design/icons'
import { LivePreview } from '../../shared/LivePreview'
import { ApiError, writer } from '../../shared/api'
import { useModelRoute } from '../../shared/SendRoute'
import { TaskStatus } from '../agent/TaskStatus'
import { useResumeTask } from '../agent/useResumeTask'
import type { Draft } from '../agent/model'
import { usePages, type Line, type Session, type Suggestion, type Turn } from './model'
import { suggestionState, suggestionStatus, SuggestionModal } from './SuggestionModal'
import { DraftAction } from './DraftActionSlot'

export function Conversation({session,draft,resumeId}:{session:Session;draft:Draft;resumeId:string}) {
  const revisionRoute=useModelRoute(session.targetKind==='resume_language'?'resume_revise':'pdf_adjust')
  const compressionRoute=useModelRoute('chat_compress')
  const path='/sessions/'+session.id
  const inputKey='unsent:'+session.id
  const [text,setText]=useState(()=>sessionStorage.getItem(inputKey) ?? '')
  const [quotes,setQuotes]=useState<Line[]>([])
  const [selected,setSelected]=useState<{item:Suggestion;turn:Turn}>()
  const pendingSuggestionTask=useRef<string | undefined>(undefined)
  const [write,setWrite]=useState(writer)
  const composing=useRef(false)
  const continuation=useRef<{intent:'revise'|'regenerate';text:string;revision:string;configRevision:number;taskId?:string}|null>(null)
  const cache=useQueryClient()
  const messages=usePages<Line>(path+'/messages')
  const turns=usePages<Turn>(path+'/turns')
  const taskId=session.latestTurn?.taskId
  const agent=useResumeTask(resumeId,taskId,session.id)
  const task=agent.current
  const taskState=task?.state ?? session.latestTurn?.state
  const liveItems=task && agent.previews[task.units[0]?.id]
  const liveReply=liveItems?.[0]?.title==='' ? liveItems[0].text : undefined
  const liveSuggestions=liveReply ? liveItems?.slice(1) : liveItems
  const generatingSuggestion=!!task && (task.purpose==='resume_revise' || task.purpose==='pdf_adjust') &&
    ['queued','running'].includes(task.state)
  const followReply=useRef(true)
  const busy=['awaiting_confirmation','queued','running','unknown','awaiting_input'].includes(
    taskState ?? '')
  const scroll=useRef<HTMLDivElement>(null)
  const previousHeight=useRef(0)
  const last=messages.rows[0]
  const first=messages.rows.at(-1)
  const latest=turns.rows[0]
  const reply=messages.rows.find(m=>m.role==='assistant')

  function change(value:string) {
    setText(value)
    sessionStorage.setItem(inputKey,value)
  }
  const send=useMutation({
    mutationFn:async({intent,expectedConfigRevision}: {intent:'compress'|'revise'|'regenerate';expectedConfigRevision?:number})=>{
      const route=intent==='compress'?compressionRoute.data:revisionRoute.data
      if (!route && expectedConfigRevision==null) throw Error('目标模型不可用，请检查模型服务。')
      return write<Turn>(path+'/turns','POST',{
        intent,expectedConfigRevision:expectedConfigRevision ?? route!.configRevision,baseRevisionId:draft.id,...(intent==='revise'?{
          message:text,quotedMessageIds:quotes.map(m=>m.id),
        }:{}),
      })
    },
    onSuccess:async turn=>{
      setWrite(()=>writer())
      if (turn.intent!=='compress') pendingSuggestionTask.current=turn.taskId
      if (turn.intent==='compress' && continuation.current) continuation.current.taskId=turn.taskId
      if (turn.intent==='revise') {
        change('')
        setQuotes([])
      }
      await cache.invalidateQueries({queryKey:['chat']})
    },
    onError:(error,{intent,expectedConfigRevision})=>{
      if (error instanceof ApiError && error.code==='COMPRESSION_REQUIRED' && intent!=='compress' &&
        revisionRoute.data && compressionRoute.data) {
        continuation.current={intent,text,revision:draft.id,configRevision:expectedConfigRevision ?? revisionRoute.data.configRevision}
        send.mutate({intent:'compress',expectedConfigRevision:compressionRoute.data.configRevision})
      } else {
        continuation.current=null
        void cache.invalidateQueries({queryKey:['resumes']})
        void cache.invalidateQueries({queryKey:['model-route']})
      }
    },
  })

  useEffect(()=>{
    if (taskId && (taskState==='queued' || taskState==='running'))
      pendingSuggestionTask.current=taskId
  },[taskId,taskState])

  useEffect(()=>{
    if (!latest || latest.taskId!==pendingSuggestionTask.current || latest.state!=='completed') return
    pendingSuggestionTask.current=undefined
    const item=latest.suggestions.find(suggestion=>suggestion.state==='pending' || suggestion.state==='stale')
    if (item) setSelected({item,turn:latest})
  },[latest,taskId,taskState])

  useEffect(()=>{
    const next=continuation.current
    if (!next || !task || task.id!==next.taskId || send.isPending || busy) return
    continuation.current=null
    if (task.state==='completed' && next.text===text && next.revision===draft.id) send.mutate({intent:next.intent,expectedConfigRevision:next.configRevision})
  },[task,send,busy,text,draft.id])

  useLayoutEffect(()=>{
    const el=scroll.current
    if (liveItems?.length && el && followReply.current) el.scrollTop=el.scrollHeight
  },[liveItems])

  useLayoutEffect(()=>{
    const el=scroll.current
    if (!el) return
    el.scrollTop=el.scrollHeight-previousHeight.current
    previousHeight.current=0
  },[last?.id,first?.id,latest?.suggestions.length])
  useEffect(()=>{
    if (!session.hasUnreadReply || !reply || !scroll.current) return
    const node=scroll.current.querySelector('[data-message="'+reply.id+'"]')
    if (!node) return
    const observer=new IntersectionObserver(entries=>{
      if (!entries[0].isIntersecting || document.hidden) return
      observer.disconnect()
      void writer()(path+'/read-position','POST',{throughSeq:reply.seq})
        .then(()=>cache.invalidateQueries({queryKey:['chat','/sessions?targetKind='+session.targetKind+'&targetId='+session.targetId]}))
        .catch(()=>{})
    })
    observer.observe(node)
    return ()=>observer.disconnect()
  },[reply?.id,reply?.seq,session.hasUnreadReply,path,cache,session.targetId,session.targetKind])

  function older() {
    if (!messages.hasNextPage || messages.isFetching || turns.isFetching) return
    const el=scroll.current!
    previousHeight.current=el.scrollHeight-el.scrollTop
    void messages.fetchNextPage()
    if (turns.hasNextPage) void turns.fetchNextPage()
  }
  const problem=messages.error || turns.error || send.error
  return <Flex className="chat-conversation" vertical gap="small">
    <div ref={scroll} className="chat-history" role="log" aria-live="polite"
      onScroll={e=>{
        const el=e.currentTarget
        followReply.current=el.scrollHeight-el.scrollTop-el.clientHeight<48
        if (el.scrollTop<8) older()
      }}>
      {messages.hasNextPage && <Button type="link" loading={messages.isFetchingNextPage} onClick={older}>更早的消息</Button>}
      {!last && <Empty image={<CommentOutlined style={{fontSize:46}} />} styles={{image:{height:52}}}
        description="从左侧当前稿开始对话" />}
      {messages.rows.slice().reverse().map(m=>{
        const turn=turns.rows.find(t=>t.id===m.turnId)
        return <div key={m.id} data-message={m.id} className={'chat-message '+m.role}>
          <Flex justify="space-between" align="center" gap="small" wrap>
            <Typography.Text type="secondary">{m.role==='user'?'我':m.modelName || '模型名称未知'} · {m.seq}</Typography.Text>
            <Flex align="center" gap="small" wrap>
              {m.role==='assistant' && turn?.suggestions.map(item=>
                <Button key={item.id} type="link" size="small" onClick={()=>setSelected({item,turn})}>
                  修改建议（{suggestionStatus[suggestionState(item,turn,draft)]}）
                </Button>)}
              <Button type="link" size="small" disabled={quotes.some(q=>q.id===m.id)}
                onClick={()=>setQuotes([...quotes,m])}>引用此消息</Button>
            </Flex>
          </Flex>
          <p className="chat-bubble">{m.text}</p>
          {m.role==='user' && turn?.state==='skipped' && <Tag>已跳过</Tag>}
          {m.role==='user' && turn?.state==='failed' && <Tag color="error">生成失败</Tag>}
        </div>
      })}
      {(liveReply || generatingSuggestion) && <div className="chat-message assistant" aria-busy="true">
        {liveReply && <>
          <Typography.Text type="secondary">{task?.units[0]?.route?.modelName} · 正在回复</Typography.Text>
          <p className="chat-bubble">{liveReply}</p>
        </>}
        {generatingSuggestion && (liveSuggestions?.length ?
          <LivePreview items={liveSuggestions} label="修改建议预览" /> :
          <Button loading>修改建议生成中</Button>)}
      </div>}
    </div>
    {problem && <Alert type="error" title={problem.message} />}
    <TaskStatus key={taskId} agent={agent} />
    {!!quotes.length && <Flex gap="small" wrap>{quotes.map(m=><Tag key={m.id} closable onClose={()=>setQuotes(quotes.filter(q=>q!==m))}>
      引用 {m.seq} · {m.text.slice(0,16)}</Tag>)}</Flex>}
    <Input.TextArea placeholder={session.targetKind==='pdf_draft'?'例如，将段距缩小到 6 pt，精简项目描述':'例如，精简项目描述，突出我的具体贡献'}
      aria-label="改稿要求" value={text}
      disabled={send.isPending} maxLength={30000} onChange={e=>change(e.target.value)} autoSize={{minRows:3,maxRows:8}}
      onCompositionStart={()=>{composing.current=true}}
      onCompositionEnd={()=>{composing.current=false}}
      onKeyDown={e=>{
        if (e.key!=='Enter' || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return
        if (composing.current || e.nativeEvent.isComposing) return
        e.preventDefault()
        if (!busy && !send.isPending && text.trim() && revisionRoute.data) send.mutate({intent:'revise'})
      }} />
    <Flex wrap gap="small" justify="space-between">
      <Flex gap="small" wrap>
        <Button disabled={busy || send.isPending || !last || !compressionRoute.data} onClick={()=>send.mutate({intent:'compress'})}>压缩上下文</Button>
        <DraftAction fallback={
          <Button disabled={busy || send.isPending || !revisionRoute.data} onClick={()=>send.mutate({intent:'regenerate'})}>重新起草全文</Button>
        }>
          <Button disabled={busy || send.isPending || !revisionRoute.data} onClick={()=>send.mutate({intent:'regenerate'})}>重新起草全文</Button>
        </DraftAction>
      </Flex>
      <Button type="primary" icon={<SendOutlined />} disabled={busy || !text.trim() || !revisionRoute.data} loading={send.isPending}
        onClick={()=>send.mutate({intent:'revise'})}>发送</Button>
    </Flex>
    {selected && <SuggestionModal key={selected.item.id} item={selected.item} turn={selected.turn} draft={draft}
      restart={()=>change(selected.turn.requestText)} hasInput={!!text} onClose={()=>setSelected(undefined)} />}
  </Flex>
}
