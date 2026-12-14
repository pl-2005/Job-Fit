import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { FileTextOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import { read } from '../shared/api'
import { StickyPanel } from '../shared/StickyPanel'
import type { Draft } from './agent/model'
import { languageOf, languages, type Resume } from './model'
import './recent-resume.css'

export function RecentResume({ resume, position }: { resume: Resume; position?: string }) {
  const [preview, setPreview] = useState(false)
  const branch = resume.branches.find(b => b.revisionId)
  const draft = useQuery({
    queryKey: ['resumes', 'draft', branch?.id, branch?.revisionId],
    queryFn: () => read<Draft>('/resume-languages/' + branch!.id + '/draft'),
    enabled: preview && !!branch,
    retry: false,
  })
  const excerpt = draft.data?.body.sections.map(section => section.text).join('\n').trim().slice(0, 300)
  return <StickyPanel className="recent-resume" minWidth={992}>
    <a className="recent-cover" href={'#/resumes/' + resume.id + '/work'}
      aria-label={'继续上次编辑 ' + resume.title}
      onMouseEnter={() => setPreview(true)} onFocus={() => setPreview(true)}>
      <div className="recent-info">
        <strong>继续上次编辑</strong>
        <h2 title={resume.title}>{resume.title}</h2>
        <div title={position}>{position ?? '未关联职位'} · {languages[languageOf(resume)]}</div>
        <time dateTime={resume.updatedAt}>最近修改 {dayjs(resume.updatedAt).format('YYYY-MM-DD HH:mm')}</time>
      </div>
      <div className="recent-excerpt" aria-hidden="true">
        {excerpt || ('已选 ' + resume.itemIds.length + ' 条资料 · ' + (branch ? '修订 ' + branch.revisionNo : '暂无初稿'))}
      </div>
      <FileTextOutlined className="recent-icon" />
    </a>
  </StickyPanel>
}
