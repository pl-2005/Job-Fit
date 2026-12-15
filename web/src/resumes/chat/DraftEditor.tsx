import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Alert, Button, Flex, Modal, Typography } from 'antd'
import { writer } from '../../shared/api'
import type { Draft } from '../agent/model'

import { SectionFields } from '../SectionFields'
import { DraftActionSlot } from './DraftActionSlot'

export function DraftEditor({draft,languageId}:{draft:Draft;languageId:string}) {
  const [editing,setEditing] = useState<Draft>()
  const [write] = useState(writer)
  const cache = useQueryClient()
  const save = useMutation({
    mutationFn: (data:Draft)=>write<Draft>('/resume-languages/'+languageId+'/draft','PUT',{
      expectedRevisionId:data.id,body:data.body,
    }),
    onSuccess:()=>setEditing(undefined),
    onSettled:()=>cache.invalidateQueries({queryKey:['resumes']}),
  })
  const rows = editing?.body.sections ?? []
  function change(sections:Draft['body']['sections']) { setEditing({...editing!,body:{sections}}) }
  return <Flex vertical gap="middle">
    <Flex align="center" justify="space-between">
      <Typography.Text type="secondary">当前稿 · 修订 {draft.revisionNo}</Typography.Text>
      <Flex align="center" gap="small">
        <DraftActionSlot />
        <Button onClick={()=>{save.reset();setEditing(draft)}}>手工编辑</Button>
      </Flex>
    </Flex>
    {draft.sourceChanged && <Alert type="warning" title="引用资料已修改或移除，以下仍为保存时的内容。" />}
    {draft.body.sections.map(part=><section key={part.id}>
      {part.title && <Typography.Title level={4}>{part.title}</Typography.Title>}
      <Typography.Paragraph style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{part.text}</Typography.Paragraph>
    </section>)}
    {!!draft.gaps.length && <Alert type="warning" title="待补材料"
      description={draft.gaps.map((gap,i)=><div key={i}>{gap.reason}</div>)} />}
    <Modal open={!!editing} title={'编辑草稿 · 修订 '+editing?.revisionNo} width={760}
      mask={{closable:false}} confirmLoading={save.isPending} onCancel={()=>setEditing(undefined)}
      okText="保存为新修订" onOk={()=>save.mutate(editing!)}>
      <Flex vertical gap="middle">
        <SectionFields rows={rows} change={change} />
        {save.error && <Alert type="error" title={save.error.message} />}
      </Flex>
    </Modal>
  </Flex>
}
