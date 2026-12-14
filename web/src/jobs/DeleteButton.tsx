import { Button, Popconfirm, Tooltip, message } from 'antd'
import { DeleteOutlined } from '@ant-design/icons'
import { useCommand } from '../shared/useCommand'
import type { Company, Job } from './model'

function reason(item: Company | Job) {
  if ('jobCount' in item) return item.jobCount ? '请先清理该公司下的 '+item.jobCount+' 个职位' : ''
  const { resumes, applications, rounds, archives } = item.dependencies
  const children = [
    resumes && resumes+' 份关联简历',
    applications && applications+' 条投递记录',
    rounds && rounds+' 个面试轮次',
  ].filter(Boolean)
  return [
    children.length && '请先清理'+children.join('、'),
    archives && '请先完成或放弃 '+archives+' 个归档任务',
  ].filter(Boolean).join('。')
}

export function DeleteButton({ item, deleted }: { item: Company | Job; deleted?: () => void }) {
  const [notice, context] = message.useMessage()
  const remove = useCommand<void>('jobs', () => deleted?.())
  const company = 'jobCount' in item
  const title = company ? '删除公司' : '删除职位'
  const blocked = reason(item)
  const button = <Button type="text" danger icon={<DeleteOutlined />} aria-label={title}
    style={blocked ? {pointerEvents:'none'} : undefined} disabled={!!blocked} loading={remove.isPending}>{company ? null : '删除'}</Button>

  if (blocked) return <Tooltip placement="bottom" title={blocked} trigger={['hover','focus']}>
    <span style={{display:'inline-flex',cursor:'not-allowed'}} tabIndex={0} aria-label={title+'不可用。'+blocked}>
      {button}
    </span>
  </Tooltip>

  return <>
    {context}
    <Popconfirm placement="bottom" title={'确认删除「'+(company ? item.name : item.title)+'」？'}
      description={company ? '删除后无法恢复。' : '职位信息和历次 JD 将一并删除，无法恢复。'}
      okText={title} okButtonProps={{danger:true}} cancelText="取消"
      onConfirm={() => remove.mutate({
        path:(company ? '/companies/' : '/jobs/')+item.id+'/delete',
        method:'POST', body:{expectedVersion:item.version},
      }, {onError:error => void notice.error(error.message)})}>
      {button}
    </Popconfirm>
  </>
}
