import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Alert, Button, Modal } from 'antd'
import { writer } from '../../shared/api'
import type { Resume } from '../model'
import { labels, type Draft } from '../agent/model'
import { useTemplates, type Version } from './model'

export function ConfirmWord({resumeId,branch,draft}:{resumeId:string;branch:Resume['branches'][number];draft:Draft}) {
  const [open,setOpen]=useState(false)
  const templates=useTemplates(branch.language,'docx')
  const template=templates.data?.[0]
  const [write]=useState(writer)
  const cache=useQueryClient()
  const confirm=useMutation({
    mutationFn:()=>write<Version>('/resume-languages/'+branch.id+'/word-finals','POST',{
      expectedRevisionId:draft.id,templateId:template!.id,
    }),
    onSuccess:()=>{
      void cache.invalidateQueries({queryKey:['finals']})
      location.hash='#/resumes/'+resumeId+'/finals'
    },
  })
  return <>
    <Button type="primary" style={{marginTop:16}} onClick={()=>setOpen(true)}>确认 Word 定稿</Button>
    <Modal open={open} title={'确认'+labels[branch.language]+' Word 定稿 · 修订 '+draft.revisionNo}
      okText="确认并生成 DOCX" okButtonProps={{disabled:!template}} confirmLoading={confirm.isPending}
      onOk={()=>confirm.mutate()} onCancel={()=>setOpen(false)}>
      <p>使用当前正文和简历设置中的姓名、联系方式、链接及照片，在本机生成可编辑的 Word。后续改稿不会改变这个版本。</p>
      <Button type="link" href={'#/resumes/'+resumeId}>核对个人信息与用照</Button>
      {draft.sourceChanged && <Alert type="warning" title="来源资料已有变化，定稿仍以当前正文为准。" />}
      {(confirm.error||templates.error) && <Alert type="error" title={(confirm.error||templates.error)?.message} />}
    </Modal>
  </>
}
