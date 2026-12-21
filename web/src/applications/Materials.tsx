import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, Button, Card, Checkbox, Empty, Flex, Form, Image, Input, Modal, Popconfirm, Tag, Typography, Upload } from 'antd'
import { contentUrl, read, upload, writer } from '../shared/api'
import { Loading } from '../shared/Page'
import { useCommand } from '../shared/useCommand'
import type { Task } from '../shared/useTask'
import { useRows, type Material } from './model'
import { SendRoute, useModelRoute } from '../shared/SendRoute'
import { TaskPanel } from './TaskPanel'

function TextEditor({path,current,close}:{path:string;current?:Material;close:()=>void}) {
  const [form]=Form.useForm()
  const text=useQuery({queryKey:['text',current?.textRevisionId],enabled:!!current,gcTime:0,
    queryFn:()=>read<{text:string}>('/text-revisions/'+current?.textRevisionId)})
  const save=useCommand('applications',close)
  return <Modal open title={current?'编辑文字记录':'粘贴文字记录'} onCancel={close} onOk={form.submit}
    okText="保存" width={660} confirmLoading={save.isPending} okButtonProps={{disabled:!!current&&!text.data}}>
    {current && !text.data?<Loading queries={[text]} />:<Form layout="vertical" form={form}
      initialValues={{title:current?.title??'面试记录',text:text.data?.text}}
      onFinish={v=>save.mutate(current?{path:'/materials/'+current.id+'/text',method:'PUT',body:{expectedVersion:current.version,text:v.text}}:
        {path,method:'POST',body:{kind:'text',...v}})}>
      {!current && <Form.Item name="title" label="标题" rules={[{required:true,whitespace:true}]}><Input maxLength={255} /></Form.Item>}
      <Form.Item name="text" label="原文" rules={[{required:true,whitespace:true}]}>
        <Input.TextArea rows={12} showCount maxLength={100000} />
      </Form.Item>
      {current && <Alert title="保存新版本会取消这份素材未完成的整理，已有题卡保留原文出处。" />}
      {save.error && <Alert type="error" title={save.error.message} />}
    </Form>}
  </Modal>
}

const states:Record<string,string>={awaiting_confirmation:'待确认',queued:'排队中',running:'整理中',skipped:'已跳过',
  failed:'整理失败',cancelled:'已取消',unknown:'结果未知'}

function canSelect(m:Material) {
  return m.kind!=='image' && !['awaiting_confirmation','queued','running','unknown','completed'].includes(m.analysis?.state??'')
}

export function Materials({round}:{round:string}) {
  const path='/rounds/'+round+'/materials'
  const list=useRows<Material>(path)
  const [target,edit]=useState<Material|'new'>()
  const [selected,pick]=useState<string[]>([])
  const textRoute=useModelRoute('interview_text')
  const mediaRoute=useModelRoute('interview_media')
  const chosen=list.data?.filter(m=>canSelect(m) && selected.includes(m.id)) ?? []
  const chosenIds=new Set(chosen.map(m=>m.id))
  const hasText=chosen.some(m=>m.kind==='text')
  const hasMedia=chosen.some(m=>m.kind==='audio' || m.kind==='video')
  const revision=(hasText?textRoute.data:mediaRoute.data)?.configRevision
  const canSend=chosen.length>0 && revision!=null && (!hasMedia || revision===mediaRoute.data?.configRevision)
  const cache=useQueryClient()
  const remove=useCommand('applications',()=>pick([]))
  const start=useCommand<Task>('applications',t=>{cache.setQueryData(['task',t.id],t);pick([])})
  function organize() {
    if (!canSend) return
    start.mutate({path:'/tasks',method:'POST',body:{
      purpose:'interview_review',roundId:round,materialIds:[...chosenIds],expectedConfigRevision:revision,
    }},{onError:()=>{void cache.invalidateQueries({queryKey:['model-route']})}})
  }
  const add=useMutation({mutationFn:async (files:File[])=>{
    const failures:string[]=[]
    for(const file of files) try {
      const asset=await upload(file,'interview',crypto.randomUUID())
      await writer()(path,'POST',{kind:asset.mimeType.split('/')[0],fileId:asset.id,title:file.name})
    } catch(e) { failures.push(file.name+' · '+(e as Error).message) }
    if(failures.length)throw Error(failures.join('；'))
  },onSettled:()=>cache.invalidateQueries({queryKey:['applications']})})
  const tasks=new Set(list.data?.flatMap(m=>m.analysis && !['skipped','cancelled','completed'].includes(m.analysis.state)?[m.analysis.taskId]:[]))
  return <Card title="本轮素材" extra={<Flex gap="small" wrap>
    <Button onClick={()=>edit('new')}>粘贴文字</Button>
    <Upload multiple showUploadList={false} accept=".wav,.mp3,.m4a,.mp4,.webm,.mov,.txt,.md,.jpg,.jpeg,.png,.webp"
      beforeUpload={(file,files)=>{if(file===files[0]) add.mutate(files);return false}}>
      <Button loading={add.isPending}>上传文件</Button>
    </Upload>
  </Flex>}>
    <Flex vertical gap="middle">
      <Typography.Text type="secondary">支持音频、带声视频、UTF-8 文本和图片。图片仅留作附件。整理音视频时发送所选原件。回答个人经历类问题时，AI 可按需检索脱敏的个人资料并发送给所选模型。</Typography.Text>
      {!list.data?<Loading queries={[list]} />:!list.data.length && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="尚未添加素材" />}
      {list.data?.map(m=>{
        const url=m.file && contentUrl(m.file.id)
        const a=m.analysis
        return <Flex key={m.id} align="center" wrap gap="small">
          <Checkbox checked={chosenIds.has(m.id)} disabled={!canSelect(m)}
            onChange={e=>pick(ids=>e.target.checked?[...ids,m.id]:ids.filter(id=>id!==m.id))}>{m.title}</Checkbox>
          {a && <Tag>{a.state==='completed'?(a.resultCount?'已提取 '+a.resultCount+' 题':'未提取到问题'):states[a.state]}</Tag>}
          {url && (m.kind==='audio'?<audio controls src={url} preload="none" style={{maxWidth:'100%'}} />:
            m.kind==='video'?<video controls src={url} preload="metadata" style={{width:280,maxWidth:'100%'}} />:
            m.kind==='image'?<Image width={70} src={url} alt={m.title} />:null)}
          {url && <Button type="link" href={url} download={m.file?.name}>下载原件</Button>}
          {m.kind==='text' && <Button type="link" onClick={()=>edit(m)}>查看 / 编辑</Button>}
          <Popconfirm placement="bottom" title="移除素材并取消未完成的整理？" description="已保存的问题和引用的原文仍将保留。"
            onConfirm={()=>remove.mutate({path:'/materials/'+m.id+'/remove',method:'POST',body:{expectedVersion:m.version}})}>
            <Button danger type="text">移除</Button>
          </Popconfirm>
        </Flex>
      })}
      <Flex gap="small" wrap align="center">
        <Button type="primary" disabled={!canSend} loading={start.isPending} onClick={organize}>整理所选素材（{chosen.length}）</Button>
        <Typography.Link href="#/settings/models">模型服务</Typography.Link>
      </Flex>
      <Flex gap="small" wrap>
        {(hasText || !chosen.length) && <SendRoute label="文字模型" route={textRoute.data} loading={textRoute.isFetching} />}
        {(hasMedia || !chosen.length) && <SendRoute label="音视频模型" route={mediaRoute.data} loading={mediaRoute.isFetching} />}
      </Flex>
      {[add.error,start.error,remove.error].map((e,i)=>e && <Alert key={i} type="error" title={e.message} />)}
      {[...tasks].map(id=><TaskPanel key={id} id={id} materials={list.data} />)}
    </Flex>
    {target && <TextEditor path={path} current={target==='new'?undefined:target} close={()=>edit(undefined)} />}
  </Card>
}
