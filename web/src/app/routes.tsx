import { lazy, Suspense, useSyncExternalStore } from 'react'
import { Skeleton } from 'antd'

const Profile = lazy(() => import('../profile/ProfilePage').then(m => ({ default: m.ProfilePage })))
const Photos = lazy(() => import('../profile/photos/PhotosPage'))
const Import = lazy(() => import('../profile/imports/ImportPage'))
const Review = lazy(() => import('../profile/imports/ReviewPage'))
const Settings = lazy(() => import('../settings/SettingsPage'))
const Resumes = lazy(() => import('../resumes/ResumesPage'))
const Applications = lazy(() => import('../applications/JobPage'))
const Jobs = lazy(() => import('../jobs/JobsPage'))
const Setup = lazy(() => import('../resumes/SetupPage'))
const Drafts = lazy(() => import('../resumes/agent/DraftsPage'))
const History = lazy(() => import('../resumes/documents/FinalHistory'))
const Pdf = lazy(() => import('../resumes/documents/PdfEditor'))

function subscribe(callback: () => void) {
  window.addEventListener('hashchange', callback)
  return () => window.removeEventListener('hashchange', callback)
}

/** 从 URL 片段同步派生懒加载页面、面包屑和菜单选中项。 */
export function useRoute() {
  const hash = useSyncExternalStore(subscribe, () => location.hash)
  const application = hash.match(/^#\/applications(?:\/([0-9a-f-]{36})(?:\/rounds\/([0-9a-f-]{36}))?)?(\?.*)?$/)
  if (application) {
    const [,jobId,roundId,raw = ''] = application
    const params = new URLSearchParams(raw)
    params.delete('question')
    const query = params.size ? '?'+params.toString() : ''
    const root = '#/applications'
    return {
      route:'applications',
      breadcrumbs:[{title:'投递与复盘',href:root+query},
        ...(jobId ? [{title:'职位详情',href:root+'/'+jobId+query}] : []),
        ...(roundId ? [{title:'面试复盘'}] : [])],
      page:<Suspense fallback={<Skeleton active />}>{jobId
        ? <Applications key={jobId} jobId={jobId} roundId={roundId} query={query} />
        : <Jobs applications />}</Suspense>,
    }
  }
  const output = hash.match(/^#\/resumes\/([0-9a-f-]{36})\/finals(?:\/([0-9a-f-]{36}))?$/)
  if (output) {
    const [,id,pdfId]=output
    return {
      route:'resumes',
      breadcrumbs:[{title:'简历工作台',href:'#/resumes'},{title:'定稿与版本',href:'#/resumes/'+id+'/finals'},
        ...(pdfId?[{title:'PDF 排版'}]:[])],
      page:<Suspense fallback={<Skeleton active />}>{pdfId?<Pdf key={pdfId} id={id} pdfId={pdfId} />:
        <History key={id} id={id} />}</Suspense>,
    }
  }
  const work = hash.match(/^#\/resumes\/([0-9a-f-]{36})\/work$/)
  if (work) return {
    route: 'resumes',
    breadcrumbs: [{ title: '简历工作台', href: '#/resumes' }, { title: '分析与改稿' }],
    page: <Suspense fallback={<Skeleton active />}><Drafts key={work[1]} id={work[1]} /></Suspense>,
  }
  const resume = hash.match(/^#\/resumes(?:\/(jobs|new|[0-9a-f-]{36}))?(?:\?job=([0-9a-f-]{36}))?$/)
  if (resume) {
    const section = resume[1]
    const title = section === 'jobs' ? '公司与职位' : section === 'new' ? '新建简历' : '简历设置'
    const page = !section ? <Resumes /> : section === 'jobs' ? <Jobs /> :
      <Setup key={hash} id={section === 'new' ? undefined : section} jobId={resume[2]} />
    return {
      route: 'resumes',
      breadcrumbs: section ? [{ title: '简历工作台', href: '#/resumes' }, { title }] : [{ title: '简历工作台' }],
      page: <Suspense fallback={<Skeleton active />}>{page}</Suspense>,
    }
  }
  const match = hash.match(/^#\/imports(?:\/([0-9a-f-]{36})(\/review)?)?$/)
  const id = match?.[1]
  const photos = hash === '#/photos'
  const settings = hash === '#/settings/models'
  const breadcrumbs = [{ title: '我的资料', href: '#/' }]
  if (photos) breadcrumbs.push({ title: '个人照片', href: hash })
  if (settings) breadcrumbs.push({ title: '模型服务', href: hash })
  if (match) breadcrumbs.push({ title: '导入资料', href: '#/imports' })
  if (id) breadcrumbs.push({ title: '导入批次', href: '#/imports/' + id })
  if (match?.[2]) breadcrumbs.push({ title: '核对导入 / 替换', href: hash })
  const page = settings ? <Settings /> : photos ? <Photos /> : !match ? <Profile /> :
    id && match[2] ? <Review key={id} id={id} /> : <Import key={id} id={id} />
  return {
    breadcrumbs: breadcrumbs.map((item,index) => index === breadcrumbs.length-1 ? { title: item.title } : item),
    page: <Suspense fallback={<Skeleton active />}>{page}</Suspense>,
    route: settings ? 'settings' : 'profile',
  }
}
