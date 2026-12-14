import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Alert, Button, Collapse, Flex, Popconfirm, Tag, Typography } from 'antd'
import { writer } from '../../shared/api'
import type { Draft } from '../agent/model'
import type { Suggestion, Turn } from './model'

const status={pending:'待采纳',accepted:'已采纳',rejected:'已拒绝',reverted:'已撤回',stale:'已过期'}

export function SuggestionCard({item,turn,draft,restart,hasInput}:{
  item:Suggestion;turn:Turn;draft:Draft;restart:()=>void;hasInput:boolean
}) {
  const cache=useQueryClient()
  const [expanded,setExpanded]=useState(item.state!=='accepted' && item.state!=='rejected')
  const command=useMutation({
    mutationFn:(action:string)=>writer()('/suggestions/'+item.id+'/decision','POST',{
      action,expectedRevisionId:action==='reject'?undefined:draft.id,
    }),
    onSuccess:(_,action)=>{
      if (action==='accept' || action==='reject') setExpanded(false)
    },
    onSettled:async()=>{
      await Promise.all(['resumes','chat','pdf'].map(k=>cache.invalidateQueries({queryKey:[k]})))
    },
  })
  const state=item.state==='pending' && turn.baseRevisionId!==draft.id?'stale':item.state
  const button=(action:string,label:string)=><Button size="small" type={action==='accept'?'primary':'default'}
    disabled={command.isPending} onClick={()=>command.mutate(action)}>{label}</Button>
  const details = <Flex vertical gap="small">
    {item.layoutChange && Object.entries(item.layoutChange.after).map(([key,value])=>{
      const before=item.layoutChange!.before[key]
      const name=key==='font'?'字号':key==='gap'?'段距':'页边距'
      return before!==value && <Typography.Text key={key}>{name}　{before} → {value} {key==='margin'?'mm':'pt'}</Typography.Text>
    })}
    {item.patches.map(p=><div key={p.sectionId}>
      {(['before','after'] as const).map(side=>{
        const part=p[side],pos=side==='before'?p.beforePosition:p.afterPosition
        return <Typography.Paragraph key={side} style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>
          <Typography.Text type={side==='before'?'secondary':'success'}>
            {side==='before'?'修改前':'修改后'}{pos?' · 第 '+pos+' 段':''}　</Typography.Text>
          {part?[part.title,part.text].filter(Boolean).join('\n'):side==='before'?'新增段落':'删除段落'}
        </Typography.Paragraph>
      })}
    </div>)}
    {state==='stale' && <Alert type="warning" title={'建议已过期，当前为修订 '+draft.revisionNo} />}
    {command.error && <Alert type="error" title={command.error.message} />}
    <Flex gap="small" wrap>
      {state==='pending' && button('accept','采纳')}
      {state==='stale' && <Popconfirm placement="bottom" disabled={!hasInput}
        title="用原改稿要求替换尚未发送的文字？" onConfirm={restart}>
        <Button size="small" onClick={()=>{if (!hasInput) restart()}}>基于当前稿重新生成</Button>
      </Popconfirm>}
      {(state==='pending'||state==='stale') && button('reject','拒绝')}
      {state==='accepted' && button('revert','撤回')}
    </Flex>
  </Flex>
  return <Collapse size="small" activeKey={expanded?[item.id]:[]}
    onChange={keys=>setExpanded(keys.includes(item.id))} items={[{
    key:item.id, label:'修改建议', extra:<Tag>{status[state]}</Tag>, children:details,
  }]} />
}
