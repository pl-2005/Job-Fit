import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Alert, Button, Card, Flex, Modal, Radio, Select, Tag, Typography } from 'antd'
import dayjs from 'dayjs'
import { contentUrl, read, readPages, writer } from '../../shared/api'
import { Loading, PageHeader } from '../../shared/Page'
import type { Resume } from '../model'
import { labels } from '../agent/model'
import { RenderStatus } from './RenderStatus'
import { download, names, rendering, useTemplates, type Sheet, type Version } from './model'

const label=(v:Version)=>labels[v.language]+' '+(v.format==='docx'?'Word':'PDF')+' v'+v.versionNo

function Layouts({word}:{word:Version}) {
  const [open,setOpen]=useState(false)
  const [choice,setChoice]=useState<string>()
  const [write]=useState(writer)
  const templates=useTemplates(word.language,'pdf')
  const drafts=useQuery({queryKey:['pdf','drafts',word.id],enabled:open,
    queryFn:()=>readPages<Sheet>('/pdf-drafts?wordFinalId='+word.id)})
  const url='#/resumes/'+word.resumeId+'/finals/'
  const templateId=choice ?? templates.data?.[0]?.id
  const create=useMutation({
    mutationFn:()=>write<Sheet>('/pdf-drafts','POST',{wordFinalId:word.id,templateId}),
    onSuccess:sheet=>{location.hash=url+sheet.id},
  })
  return <>
    <Button type="primary" onClick={()=>setOpen(true)}>PDF 排版</Button>
    <Modal open={open} title={'选择 PDF 模板 · '+label(word)} okText="新建排版并预览" onOk={()=>create.mutate()}
      okButtonProps={{disabled:!templateId}} confirmLoading={create.isPending} onCancel={()=>setOpen(false)}>
      <Flex vertical gap="middle">
        {drafts.data?.map((sheet,i)=><Button key={sheet.id} href={url+sheet.id}>
          继续排版 {drafts.data.length-i} · {names[templates.data?.find(t=>t.id===sheet.templateId)?.key ?? 'single']} · 修订 {sheet.revisionNo}
        </Button>)}
        <Typography.Text>新建排版会复制这份定稿，后续调整只作用于 PDF。</Typography.Text>
        <Radio.Group value={templateId} onChange={e=>setChoice(e.target.value)}
          options={templates.data?.map(t=>({value:t.id,label:names[t.key]}))} />
        {(drafts.error||create.error||templates.error) && <Alert type="error" title={(drafts.error||create.error||templates.error)?.message} />}
      </Flex>
    </Modal>
  </>
}

function Bundle({items}:{items:Version[]}) {
  const [zh,setZh]=useState<string>()
  const [en,setEn]=useState<string>()
  const ready=items.filter(v=>v.file && v.format==='docx')
  const options=(lang:string)=>ready.filter(v=>v.language===lang).map(v=>({label:label(v),value:v.id}))
  const cn=options('zh-CN'),english=options('en')
  const finalIds=[zh ?? cn[0]?.value,en ?? english[0]?.value]
  const zip=useMutation({
    mutationFn:()=>writer()<Blob>('/final-downloads','POST',{finalIds}),
    onSuccess:blob=>{
      const url=URL.createObjectURL(blob)
      download(url,'中英文简历.zip')
      setTimeout(()=>URL.revokeObjectURL(url),10000)
    },
  })
  if (!cn.length || !english.length) return null
  return <Card title="中英文 Word 合并下载" size="small">
    <Flex wrap gap="small">
      <Select aria-label="中文版本" options={cn} value={finalIds[0]} onChange={setZh} />
      <Select aria-label="英文版本" options={english} value={finalIds[1]} onChange={setEn} />
      <Button onClick={()=>zip.mutate()} loading={zip.isPending}>下载 ZIP</Button>
      {zip.error && <Alert type="error" title={zip.error.message} />}
    </Flex>
  </Card>
}

export default function FinalHistory({id}:{id:string}) {
  const history=useQuery({
    queryKey:['finals',id],queryFn:async()=>{
      const resume=await read<Resume>('/resumes/'+id)
      const groups=await Promise.all(resume.branches.filter(b=>b.revisionId)
        .map(b=>readPages<Version>('/resume-languages/'+b.id+'/finals')))
      return {resume,items:groups.flat().sort((a,b)=>b.confirmedAt.localeCompare(a.confirmedAt))}
    },refetchInterval:q=>q.state.data?.items.some(rendering)?1500:false,
  })
  if (!history.data) return <Loading queries={[history]} />
  const {items,resume}=history.data
  return <>
    <PageHeader title="定稿与版本" back={{label:'返回草稿',href:'#/resumes/'+id+'/work'}} />
    <Flex vertical gap="middle">
      <Typography.Title level={4}>{resume.title}</Typography.Title>
      <Bundle items={items} />
      {!items.length && <Alert type="info" title="请先在草稿中确认 Word 定稿。" />}
      {items.map(v=><Card key={v.id} size="small">
        <Flex wrap align="center" justify="space-between" gap="middle">
          <Flex vertical gap={4}>
            <Typography.Text strong>{label(v)}</Typography.Text>
            <Typography.Text type="secondary">{dayjs(v.confirmedAt).format('YYYY-MM-DD HH:mm:ss')}</Typography.Text>
          </Flex>
          {v.file?<Flex align="center" gap="small" wrap>
            <Tag color="success">已定稿</Tag>
            <Button href={contentUrl(v.file.id)} download={label(v)+'.'+v.format}>下载 {v.format.toUpperCase()}</Button>
            {v.format==='docx'?<Layouts word={v} />:<Button href={contentUrl(v.file.id)} target="_blank">查看 PDF</Button>}
          </Flex>:<RenderStatus taskId={v.renderTaskId!} failed={v.state==='failed'} />}
        </Flex>
      </Card>)}
    </Flex>
  </>
}
