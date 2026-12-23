import { usePhotos } from '../../profile/photos/queries'
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, Button, Card, Col, Divider, Flex, Input, InputNumber, Modal, Popover, Radio, Row, Select, Typography } from 'antd'
import { QuestionCircleOutlined } from '@ant-design/icons'
import { contentUrl, read, readPages, writer } from '../../shared/api'
import { Loading, PageHeader } from '../../shared/Page'
import { StickyPanel } from '../../shared/StickyPanel'
import { DraftActionProvider, DraftActionSlot } from '../chat/DraftActionSlot'
import { labels } from '../agent/model'
import { SectionFields } from '../SectionFields'
import { SessionPanel } from '../chat/SessionPanel'
import { download, names, rendering, useTemplates, type Preview, type Sheet, type Version } from './model'
import { usePreviewFile } from './usePreviewFile'
import { RenderStatus } from './RenderStatus'
import './pdf-editor.css'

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
  return <Editor key={sheet.revisionId} source={source} sheet={sheet} />
}

const fields=[
  {key:'font',label:'字号 (pt)',min:9,max:16},
  {key:'gap',label:'段距 (pt)',min:0,max:32},
  {key:'margin',label:'页边距 (mm)',min:10,max:32},
  {key:'lineHeight',label:'行高 (%)',min:110,max:220},
  {key:'headingScale',label:'小节标题相对模板 (%)',min:90,max:180},
  {key:'nameScale',label:'姓名相对正文 (%)',min:120,max:300},
] as const

function Editor({source,sheet}:{source:Version;sheet:Sheet}) {
  const path='/pdf-drafts/'+sheet.id
  const cache=useQueryClient()
  const [editing,setEditing]=useState(false)
  const [write]=useState(writer)
  const [shown,setShown]=useState<string>()
  const previews=useQuery({
    queryKey:['pdf',sheet.id,'previews',sheet.revisionId],queryFn:()=>readPages<Preview>(path+'/previews'),
    refetchInterval:q=>q.state.data?.some(rendering)?1500:false,
  })
  const rows=previews.data ?? []
  const active=rows.find(p=>p.id===shown) ?? rows.find(p=>p.revisionId===sheet.revisionId)
  const historic=active && active.revisionId!==sheet.revisionId
  const preview=usePreviewFile(active?.file)
  const confirm=useMutation({
    mutationFn:()=>write<Version>(path+'/finals','POST',{expectedRevisionId:sheet.revisionId,previewId:active!.id}),
    onSuccess:v=>{
      void cache.invalidateQueries({queryKey:['finals']})
      download(contentUrl(v.file!.id),source.resumeTitle+'-'+v.language+'-v'+v.versionNo+'.pdf')
    },
  })
  const error=previews.error||confirm.error
  const warnings=active?.issues.filter(issue=>issue.severity==='warning') ?? []
  const disabled=!active?.file || !preview.href || historic || active.issues.some(i=>i.severity==='blocking')
  return <>
    <PageHeader title="PDF 排版" back={{href:'#/resumes/'+source.resumeId+'/finals',label:'定稿与版本'}}>
      <Button disabled={historic || confirm.isPending} onClick={()=>setEditing(true)}>编辑正文与版式</Button>
      <Button type="primary" loading={confirm.isPending} disabled={!!disabled} onClick={()=>confirm.mutate()}>
        {confirm.data?'重新下载 PDF':'确认定稿并下载 PDF'}
      </Button>
    </PageHeader>
    <DraftActionProvider>
      <Row gutter={[24,24]}>
        <Col xs={24} lg={13}>
          <Card styles={{header:{paddingInline:12}}} title={<Flex className="pdf-preview-bar" align="center" justify="space-between" gap="small" wrap>
              <Flex align="center" gap="small" wrap>
                <strong>分页预览</strong>
                <Typography.Text type="secondary">{labels[source.language]} Word v{source.versionNo}</Typography.Text>
                {active?.file && <Typography.Text type="secondary">共 {active.pageCount} 页 · A4</Typography.Text>}
              </Flex>
              <Flex align="center" gap={6} wrap>
                {active && <Select aria-label="选择预览修订" value={active.id} onChange={setShown}
                  options={rows.map((p,i)=>({value:p.id,label:'修订 '+(rows.length-i)+(p.revisionId===sheet.revisionId?' · 当前':' · 历史')}))} />}
                {active?.file && <Button href={contentUrl(active.file.id)} target="_blank">新窗口查看</Button>}
                <DraftActionSlot />
              </Flex>
            </Flex>}>
            {active && warnings.length>0 && <Popover key={active.id} title="PDF 修订提示"
              placement="bottomLeft" trigger={['hover','focus','click']} zIndex={1210}
              content={<Flex vertical gap="small" style={{maxWidth:'min(320px, 75vw)',maxHeight:'45dvh',overflowY:'auto'}}>
                {warnings.map((issue,i)=><div key={i}>
                  <Typography.Text strong>{issue.page?'第 '+issue.page+' 页 · ':''}{issue.area}</Typography.Text>
                  <div>{issue.message}</div>
                </div>)}
              </Flex>}>
              <Button aria-label="查看 PDF 修订提示" type="link" size="small" icon={<QuestionCircleOutlined />}
                style={{position:'absolute',left:0,top:1,zIndex:1,width:16,minWidth:16,height:16,padding:0,
                  background:'transparent',border:0,boxShadow:'none'}} />
            </Popover>}
            <Flex vertical gap="middle">
              {historic && <Alert type="info" title="历史预览仅供回看，请切回当前修订后编辑或定稿。" />}
              {error && <Alert type="error" title={error.message} />}
              {!historic && confirm.data && <Alert type="success" title={'PDF v'+confirm.data.versionNo+' 已定稿，原 Word 定稿已保留。'} />}
              {active?.issues.filter(issue=>issue.severity==='blocking').map((issue,i)=><Alert key={i} type="error"
                title={(issue.page?'第 '+issue.page+' 页 · ':'')+issue.area} description={issue.message} />)}
              {active?.file ? <>
                {preview.href?<iframe title="PDF 文件预览" style={{width:'100%',height:'72vh',border:0}}
                  src={preview.href+'#view=FitH'} />:<Loading queries={[preview.query]} />}
              </> : active ? <RenderStatus taskId={active.taskId} failed={active.state==='failed'} /> :
                <Loading queries={[previews]} />}
            </Flex>
          </Card>
        </Col>
        <Col xs={24} lg={11}>
          <StickyPanel className="draft-chat" minWidth={992}>
            <SessionPanel targetKind="pdf_draft" languageId={sheet.id} resumeId={source.resumeId}
              draft={{id:sheet.revisionId,revisionNo:sheet.revisionNo,body:sheet.body,gaps:[],sourceChanged:false}} />
          </StickyPanel>
        </Col>
      </Row>
    </DraftActionProvider>
    {editing && <EditDialog source={source} sheet={sheet} onClose={()=>setEditing(false)} />}
  </>
}

function EditDialog({source,sheet,onClose}:{source:Version;sheet:Sheet;onClose:()=>void}) {
  const path='/pdf-drafts/'+sheet.id
  const cache=useQueryClient()
  const photos=usePhotos()
  const templates=useTemplates(source.language,'pdf')
  const [write]=useState(writer)
  const [local,setLocal]=useState(sheet)
  const dirty=JSON.stringify(local)!==JSON.stringify(sheet)
  const save=useMutation({
    mutationFn:()=>write<Sheet>(path,'PATCH',{expectedRevisionId:sheet.revisionId,
      header:local.header,templateId:local.templateId,layout:local.layout,body:local.body}),
    onSuccess:result=>cache.setQueryData(['pdf',sheet.id],{sheet:result,source}),
  })
  return <Modal open title={'编辑正文与版式 · PDF 修订 '+sheet.revisionNo} width={800}
    styles={{body:{maxHeight:'65dvh',overflowY:'auto',padding:'4px 12px 4px 2px'}}}
    onCancel={()=>{if (!save.isPending) onClose()}} closable={!save.isPending}
    footer={<Flex justify="space-between" gap="small" wrap>
      <Button disabled={!dirty || save.isPending} onClick={()=>{setLocal(sheet);save.reset()}}>重置</Button>
      <Flex gap="small">
        <Button disabled={save.isPending} onClick={onClose}>取消</Button>
        <Button type="primary" disabled={!dirty} loading={save.isPending} onClick={()=>save.mutate()}>保存并重新预览</Button>
      </Flex>
    </Flex>}>
    <Flex vertical gap="middle">
      <Typography.Text type="secondary">调整仅影响这份 PDF，原 Word 定稿和个人资料会保留。</Typography.Text>
      {templates.error ? <Loading queries={[templates]} /> :
        <Radio.Group aria-label="PDF 模板" optionType="button" buttonStyle="solid" value={local.templateId}
          onChange={e=>setLocal({...local,templateId:e.target.value})}
          options={templates.data?.map(t=>({value:t.id,label:names[t.key]}))} />}
      <Row gutter={[12,12]}>
        {fields.map(({key,label,min,max})=><Col key={key} xs={24} sm={8}>
          <Flex vertical gap={4}>
            <Typography.Text>{label}</Typography.Text>
            <InputNumber aria-label={label} min={min} max={max} precision={0} value={local.layout[key]} style={{width:'100%'}}
              onChange={v=>{if(v!==null)setLocal({...local,layout:{...local.layout,[key]:v}})}} />
          </Flex>
        </Col>)}
      </Row>
      <Divider style={{marginBlock:0}}>顶栏</Divider>
      <Flex align="center" gap="small" wrap>
        <Input aria-label="顶栏姓名" placeholder="姓名" maxLength={200} style={{flex:'1 1 200px'}}
          value={local.header.name} onChange={e=>setLocal({...local,header:{...local.header,name:e.target.value}})} />
        <Select aria-label="顶栏照片" style={{flex:'1 1 220px'}} loading={photos.isLoading}
          value={!local.header.showPhoto?'none':local.header.photoId ?? 'original'}
          onChange={value=>setLocal({...local,header:{...local.header,showPhoto:value!=='none',
            photoId:value==='none'||value==='original'?null:value}})}
          options={[{value:'none',label:'不使用照片'},...(local.hasPhoto?[{value:'original',label:'使用 Word 原照片'}]:[]),
            ...(photos.data ?? []).map(p=>({value:p.id,label:p.label,asset:p.asset.id})),
            ...(local.header.photoId && !photos.data?.some(p=>p.id===local.header.photoId)
              ? [{value:local.header.photoId,label:'保留当前照片'}] : [])]}
          optionRender={({data})=><Flex align="center" gap="small">
            {'asset' in data && <img width={30} height={36} style={{objectFit:'contain'}} alt="" src={contentUrl(String(data.asset))} />}
            {data.label}
          </Flex>} />
        {photos.error && <Typography.Text type="danger">照片库加载失败</Typography.Text>}
      </Flex>
      <Input.TextArea aria-label="顶栏信息" autoSize={{minRows:2,maxRows:8}} maxLength={10000}
        placeholder="求职意向、电话、邮箱、所在地或链接。换行可分行显示。"
        value={local.header.lines.join('\n')} onChange={e=>setLocal({...local,header:{...local.header,
          lines:e.target.value ? e.target.value.split('\n') : []}})} />
      <Divider style={{marginBlock:0}}>正文与段落顺序</Divider>
      <SectionFields rows={local.body.sections} change={sections=>setLocal({...local,body:{sections}})} />
    </Flex>
    {save.error && <Alert type="error" title={save.error.message} />}
  </Modal>
}
