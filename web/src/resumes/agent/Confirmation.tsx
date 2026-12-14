import { Alert, Button, Collapse, Flex, Modal, Spin, Typography } from 'antd'
import { useQuery } from '@tanstack/react-query'
import { read } from '../../shared/api'
import { SendRoute } from '../../shared/SendRoute'
import type { Task } from '../../shared/useTask'
import { labels, steps, type Preview, type Purpose } from './model'

function format(material: Preview['materials'][number]) {
  if (material.kind === 'jd') return material.previewText
  try { return JSON.stringify(JSON.parse(material.previewText),null,2) }
  catch { return material.previewText }
}

export function Confirmation({task,decide,busy,error,close}: {
  task: Task; decide: (previews:Preview[],action:'confirm'|'skip') => void
  busy:boolean; error?:string; close:()=>void
}) {
  const ids = task.pendingConfirmationIds
  const query = useQuery({
    queryKey:['resumePreview',...ids],retry:false,gcTime:0,
    queryFn:()=>Promise.all(ids.map(id => read<Preview>('/confirmations/'+id))),
  })
  const previews = query.data
  const info = previews?.[0]
  const language = previews?.map(p => task.units.find(u => u.id===p.unitId)?.target.language)
    .map(code => code && labels[code]).filter(Boolean).join('、')
  const message = query.error?.message || error
  return <Modal open width={760} zIndex={1100} title={'发送前核对 · '+steps[task.purpose as Purpose]}
    onCancel={()=>previews ? decide(previews,'skip') : close()} closable={!busy} mask={{closable:false}} keyboard={!busy}
    footer={<Flex gap="small" justify="end" wrap>
      <Button disabled={busy} onClick={() => previews ? decide(previews,'skip') : close()}>
        {previews ? '取消发送' : '关闭'}
      </Button>
      <Button type="primary" disabled={!info || !!message} loading={busy}
        onClick={() => previews && decide(previews,'confirm')}>确认发送{language && ' · '+language}</Button>
    </Flex>}>
    <Flex vertical gap="middle">
      {query.isPending && <Spin />}
      {message && <Alert type="error" title={message} />}
      {info && <>
        <SendRoute route={info.route} />
        {task.purpose==='chat_compress' && <Alert type="info" title="将压缩早期对话，原始消息仍会保留。"
          description="下方列出本次发送的摘要和消息范围。改稿前将另行确认发送内容。" />}
        {task.purpose==='evidence_lookup' && <Typography.Text>发送岗位要求，允许模型在下列资料中检索或读取详情，最多补查三次。</Typography.Text>}
        {ids.length>1 && <Typography.Text>两种语言分别调用同一模型，使用下方同一组资料。每份结果独立保存。</Typography.Text>}
        <div style={{maxHeight:'48vh',overflow:'auto'}}>
          <Collapse defaultActiveKey={[info.materials[0]?.id]} items={info.materials.map(m => ({
            key:m.id,label:m.label,children:<Typography.Paragraph style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>
              {format(m)}</Typography.Paragraph>,
          }))} />
        </div>
      </>}
    </Flex>
  </Modal>
}
