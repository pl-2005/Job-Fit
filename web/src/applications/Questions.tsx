import { PlusOutlined } from '@ant-design/icons'
import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Alert, Button, Card, Checkbox, Col, Empty, Flex, Form, Input, Modal, Pagination, Popconfirm, Row, Tag, Typography, theme } from 'antd'
import { read } from '../shared/api'
import { Loading } from '../shared/Page'
import { useCommand } from '../shared/useCommand'
import { lines, useRows, type Question, type Source } from './model'

const sections={answerSummary:'我的回答',evaluation:'AI 评价',suggestedAnswer:'AI 建议回答'}
const keys=Object.keys(sections) as (keyof typeof sections)[]
const pageSize=10

function Origin({source,close}:{source:Source;close:()=>void}) {
  const query=useQuery({queryKey:['text',source.textRevisionId],gcTime:0,
    queryFn:()=>read<{text:string}>('/text-revisions/'+source.textRevisionId)})
  const chars=Array.from(query.data?.text??'')
  const {startOffset:start,endOffset:end}=source.locator
  return <Modal title="提取时的原文" open footer={null} onCancel={close} width={680}>
    {query.data?<div style={{whiteSpace:'pre-wrap',maxHeight:'60vh',overflow:'auto',overflowWrap:'anywhere'}}>
      {chars.slice(0,start).join('')}<mark ref={el=>{el?.scrollIntoView({block:'center'})}}>
        {chars.slice(start,end).join('')}</mark>{chars.slice(end).join('')}
    </div>:<Loading queries={[query]} />}
  </Modal>
}

function Editor({round,rows,close}:{round:string;rows:Question[];close:()=>void}) {
  const [form]=Form.useForm()
  const save=useCommand<Question>('applications',close)
  const [first]=rows
  const merging=rows.length>1
  const parts=rows.flatMap(row=>[row.question,...row.followUps].map((text,i)=>({
    text,sourceQuestionId:row.id,sourceFollowUpIndex:i?i-1:null,
  })))
  const path='/rounds/'+round
  return <Modal open title={merging?'合并问题':first?'编辑问题':'添加问题'} onCancel={close}
    onOk={form.submit} confirmLoading={save.isPending} okText={merging?'合并并替换原题':'保存'} width={680}>
    <Form layout="vertical" form={form} initialValues={{topic:first?.topic,question:first?.question,
      followUps:parts.slice(1).map(p=>p.text).join('\n'),
      ...Object.fromEntries(keys.map(k=>[k,rows.map(r=>r[k]).filter(Boolean).join('\n')]))}}
      onFinish={v=>{
        const merged={topic:v.topic?.trim()||null,question:v.question.trim(),followUps:lines(v.followUps),
          ...Object.fromEntries(keys.map(k=>[k,v[k]?.trim()||null]))}
        const sources=rows.map(r=>({id:r.id,expectedVersion:r.version}))
        const sourceMappings=parts.flatMap(({text,...part},i)=>{
          const index=merged.followUps.indexOf(text)
          if(i && index<0 && merged.question!==text) return []
          return [{...part,targetFollowUpIndex:i && index>=0?index:null}]
        })
        save.mutate(merging?{path:path+'/question-merges',method:'POST',body:{merged,sources,sourceMappings}}:
          {path:first?'/questions/'+first.id:path+'/questions',method:first?'PATCH':'POST',body:{...merged,expectedVersion:first?.version}})
      }}>
      {merging && <Alert title="首题作为主问题，其余问题并入追问。保留原文的追问会继承出处。" />}
      <Form.Item name="topic" label="主题"><Input maxLength={160} /></Form.Item>
      <Form.Item name="question" label="问题" rules={[{required:true,whitespace:true}]}>
        <Input.TextArea rows={2} maxLength={10000} />
      </Form.Item>
      <Form.Item name="followUps" label="追问" extra="每行一条"><Input.TextArea rows={3} /></Form.Item>
      {keys.map(k=><Form.Item key={k} name={k} label={sections[k]}><Input.TextArea rows={2} maxLength={20000} /></Form.Item>)}
      {save.error && <Alert title={save.error.message} type="error" />}
    </Form>
  </Modal>
}

export function Questions({round,focus}:{round:string;focus:string|null}) {
  const {token}=theme.useToken()
  const list=useRows<Question>('/rounds/'+round+'/questions')
  const [editing,edit]=useState<Question[]>()
  const [source,show]=useState<Source>()
  const [selected,pick]=useState<string[]>([])
  const [page,setPage]=useState(1)
  const remove=useCommand('applications',()=>pick([]))
  const rows=list.data
  const current=Math.min(page,Math.max(1,Math.ceil((rows?.length??0)/pageSize)))
  const offset=(current-1)*pageSize
  const focusIndex=rows?.findIndex(q=>q.id===focus)??-1
  const focusPage=focusIndex<0?null:Math.floor(focusIndex/pageSize)+1
  useEffect(()=>{
    if (focusPage!==null) setPage(focusPage)
  },[focus,focusPage])
  useEffect(()=>{
    if (focus && current===focusPage) document.getElementById(focus)?.scrollIntoView({block:'center'})
  },[focus,focusPage,current])
  if(!rows)return <Loading queries={[list]} />
  const byId=new Map(rows.map(q=>[q.id,q]))
  const chosen=selected.flatMap(id=>byId.get(id)??[])
  const allSelected=rows.length>0 && chosen.length===rows.length
  return <Card title="整理结果" extra={<Flex wrap gap="small">
    {!!chosen.length && <Button disabled={chosen.length<2} onClick={()=>edit(chosen)}>合并所选</Button>}
    <Button icon={<PlusOutlined />} aria-label="添加问题" title="添加问题" onClick={()=>edit([])} />
  </Flex>}>
    <Flex vertical gap="middle">
      {!rows.length && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="可手动添加问题，也可以在「素材与 AI 整理」中提取" />}
      {!!rows.length && <Flex align="center" justify="space-between" wrap gap="small">
        <Checkbox checked={allSelected} indeterminate={chosen.length>0 && !allSelected}
          onChange={e=>pick(e.target.checked?rows.map(q=>q.id):[])}>全选本轮问题（{rows.length}）</Checkbox>
        <Pagination size="small" current={current} pageSize={pageSize} total={rows.length}
          hideOnSinglePage showSizeChanger={false} onChange={setPage} />
      </Flex>}
      {rows.slice(offset,offset+pageSize).map((q,i)=><Card id={q.id} key={q.id} size="small"
        styles={{title:{paddingBlock:8,paddingInlineStart:8}}}
        title={<Checkbox checked={selected.includes(q.id)}
          onChange={e=>pick(ids=>e.target.checked?[...ids,q.id]:ids.filter(id=>id!==q.id))}>
          面试官问题 {offset+i+1} {q.topic && <Tag>{q.topic}</Tag>}</Checkbox>}
        extra={<Flex><Button type="link" onClick={()=>edit([q])}>编辑</Button>
          <Popconfirm placement="bottom" title="删除问题及其出处引用？" onConfirm={()=>remove.mutate({
            path:'/questions/'+q.id+'/delete',method:'POST',body:{expectedVersion:q.version}})}>
            <Button type="text" danger>删除</Button>
          </Popconfirm></Flex>}>
        <Flex vertical gap="small">
          <Typography.Text strong>{q.question}</Typography.Text>
          {q.followUps.map((s,j)=><Typography.Text key={j}>追问 {j+1} · {s}</Typography.Text>)}
          {(q.answerSummary || q.evaluation) && <Row gutter={[20,8]}>
            {(['answerSummary','evaluation'] as const).map(k=>q[k] && <Col key={k} xs={24} md={q.answerSummary && q.evaluation?12:24}>
              <Typography.Text type="secondary">{sections[k]}</Typography.Text>
              <div style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{q[k]}</div>
            </Col>)}
          </Row>}
          {q.suggestedAnswer?.trim() && <div style={{background:token.colorPrimaryBg,borderRadius:token.borderRadius,padding:'8px 12px'}}>
            <Typography.Text style={{color:token.colorPrimary}} strong>{sections.suggestedAnswer}</Typography.Text>
            <div style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{q.suggestedAnswer}</div>
          </div>}
          {!!q.sources.length && <Flex wrap gap="small">{q.sources.map((s,j)=>
            <Button key={j} type="link" onClick={()=>show(s)}>{s.followUpIndex===null?'主问题':'追问 '+(s.followUpIndex+1)} · 查看原文</Button>)}</Flex>}
        </Flex>
      </Card>)}
      {remove.error && <Alert type="error" title={remove.error.message} />}
    </Flex>
    {source && <Origin source={source} close={()=>show(undefined)} />}
    {editing && <Editor round={round} rows={editing} close={()=>{edit(undefined);pick([])}} />}
  </Card>
}
