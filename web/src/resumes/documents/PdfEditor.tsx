import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, Button, Card, Col, Collapse, Flex, InputNumber, Row, Select, Typography } from 'antd'
import { contentUrl, read, readPages, writer } from '../../shared/api'
import { Loading, PageHeader } from '../../shared/Page'
import { labels } from '../agent/model'
import { SectionFields } from '../SectionFields'
import { SessionPanel } from '../chat/SessionPanel'
import { download, names, rendering, useTemplates, type Preview, type Sheet, type Version } from './model'
import { usePreviewFile } from './usePreviewFile'
import { RenderStatus } from './RenderStatus'

export default function PdfEditor({id,pdfId}:{id:string;pdfId:string}) {
  const path='/pdf-drafts/'+pdfId
  const query=useQuery({
    queryKey:['pdf',pdfId],queryFn:async()=>{
      const sheet=await read<Sheet>(path)
      const source=await read<Version>('/finals/'+sheet.wordFinalId)
      if (source.resumeId!==id) throw new Error('来源定稿不属于当前简历')
      return {sheet,source}
    },
  })
  if (!query.data) return <Loading queries={[query]} />
  const {source,sheet}=query.data
  return <>
    <PageHeader title="PDF 排版" back={{href:'#/resumes/'+id+'/finals',label:'定稿与版本'}} />
    <Editor key={sheet.revisionId} source={source} sheet={sheet} />
  </>
}

const fields=[
  {key:'font',label:'字号 (pt)',min:9,max:16},
  {key:'gap',label:'段距 (pt)',min:0,max:32},
  {key:'margin',label:'页边距 (mm)',min:10,max:32},
] as const

function Editor({source,sheet}:{source:Version;sheet:Sheet}) {
  const path='/pdf-drafts/'+sheet.id
  const cache=useQueryClient()
  const templates=useTemplates(source.language,'pdf')
  const [write]=useState(writer)
  const [local,setLocal]=useState(sheet)
  const [shown,setShown]=useState<string>()
  const dirty=local!==sheet && JSON.stringify(local)!==JSON.stringify(sheet)
  const previews=useQuery({
    queryKey:['pdf',sheet.id,'previews',sheet.revisionId],queryFn:()=>readPages<Preview>(path+'/previews'),
    refetchInterval:q=>q.state.data?.some(rendering)?1500:false,
  })
  const rows=previews.data ?? []
  const active=rows.find(p=>p.id===shown) ?? rows.find(p=>p.revisionId===sheet.revisionId)
  const historic=active && active.revisionId!==sheet.revisionId
  const preview=usePreviewFile(active?.file)
  const save=useMutation({
    mutationFn:()=>write<Sheet>(path,'PATCH',{expectedRevisionId:sheet.revisionId,
      templateId:local.templateId,layout:local.layout,body:local.body}),
    onSuccess:result=>cache.setQueryData(['pdf',sheet.id],{sheet:result,source}),
  })
  const confirm=useMutation({
    mutationFn:()=>write<Version>(path+'/finals','POST',{expectedRevisionId:sheet.revisionId,previewId:active!.id}),
    onSuccess:v=>{
      void cache.invalidateQueries({queryKey:['finals']})
      download(contentUrl(v.file!.id),source.resumeTitle+'-'+v.language+'-v'+v.versionNo+'.pdf')
    },
  })
  const error=previews.error||save.error||confirm.error||templates.error
  const disabled=!active?.file || !preview.href || historic || dirty || active.issues.some(i=>i.severity==='blocking')
  return <Row gutter={[20,20]}>
    <Col xs={24} lg={15}>
      <Card title="分页预览" extra={active && <Select aria-label="选择预览修订" value={active.id} onChange={setShown}
        options={rows.map((p,i)=>({value:p.id,label:'修订 '+(rows.length-i)+(p.revisionId===sheet.revisionId?' · 当前':' · 历史')}))} />}>
        <Flex vertical gap="middle">
          {historic && <Alert type="info" title="历史预览仅供回看，请切回当前修订后定稿。" />}
          {dirty && <Alert type="warning" title="调整尚未保存，预览显示的是已保存版本。" />}
          {active?.file ? <>
            <Flex justify="space-between" align="center">
              <Typography.Text>共 {active.pageCount} 页 · A4</Typography.Text>
              <Button href={contentUrl(active.file.id)} target="_blank">新窗口查看</Button>
            </Flex>
            {preview.href?<iframe title="PDF 文件预览" style={{width:'100%',height:'72vh',border:0}}
              src={preview.href+'#view=FitH'} />:<Loading queries={[preview.query]} />}
          </> : active ? <RenderStatus taskId={active.taskId} failed={active.state==='failed'} /> :
            <Loading queries={[previews]} />}
        </Flex>
      </Card>
    </Col>
    <Col xs={24} lg={9}>
      <Card title={labels[source.language]+' Word v'+source.versionNo+' · PDF 修订 '+sheet.revisionNo}>
        <Flex vertical gap="middle">
          <Typography.Text type="secondary">调整仅影响这份 PDF，原 Word 定稿会保留。</Typography.Text>
          <Select aria-label="PDF 模板" value={local.templateId} onChange={templateId=>setLocal({...local,templateId})}
            options={templates.data?.map(t=>({value:t.id,label:names[t.key]}))} />
          <Flex gap="small" wrap>
            {fields.map(({key,label,min,max})=><Flex vertical gap={4} key={key}>
              <Typography.Text>{label}</Typography.Text>
              <InputNumber aria-label={label} min={min} max={max} precision={0} value={local.layout[key]}
                onChange={v=>{if(v!==null)setLocal({...local,layout:{...local.layout,[key]:v}})}} />
            </Flex>)}
          </Flex>
          <Collapse items={[{key:'body',label:'编辑正文与段落顺序',children:<Flex vertical gap="middle">
            <SectionFields rows={local.body.sections} change={sections=>setLocal({...local,body:{sections}})} />
          </Flex>}]} />
          <Flex gap="small" wrap>
            <Button disabled={!dirty} loading={save.isPending} onClick={()=>save.mutate()}>保存并重新预览</Button>
            {dirty && <Button disabled={save.isPending} onClick={()=>setLocal(sheet)}>重置</Button>}
          </Flex>
          {active?.issues.map((issue,i)=><Alert key={i} type={issue.severity==='blocking'?'error':'warning'}
            title={(issue.page?'第 '+issue.page+' 页 · ':'')+issue.area} description={issue.message} />)}
          {error && <Alert type="error" title={error.message} />}
          <Button type="primary" loading={confirm.isPending} disabled={!!disabled} onClick={()=>confirm.mutate()}>
            {confirm.data?'重新下载 PDF':'确认定稿并下载 PDF'}
          </Button>
          {confirm.data && <Alert type="success" title={'PDF v'+confirm.data.versionNo+' 已定稿，原 Word 定稿已保留。'} />}
        </Flex>
      </Card>
      <div style={{marginTop:16}}>
        {dirty ? <Alert type="info" title="保存或重置当前调整后，可继续对话排版。" /> :
          <SessionPanel targetKind="pdf_draft" languageId={sheet.id} resumeId={source.resumeId}
            draft={{id:sheet.revisionId,revisionNo:sheet.revisionNo,body:sheet.body,gaps:[],sourceChanged:false}} />}
      </div>
    </Col>
  </Row>
}
