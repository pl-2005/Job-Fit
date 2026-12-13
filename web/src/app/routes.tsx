import { lazy, Suspense, useSyncExternalStore } from 'react'
import { Skeleton } from 'antd'

const Profile = lazy(() => import('../profile/ProfilePage').then(m => ({ default: m.ProfilePage })))
const Photos = lazy(() => import('../profile/photos/PhotosPage'))
const Import = lazy(() => import('../profile/imports/ImportPage'))
const Review = lazy(() => import('../profile/imports/ReviewPage'))
const Settings = lazy(() => import('../settings/SettingsPage'))

function subscribe(callback: () => void) {
  window.addEventListener('hashchange', callback)
  return () => window.removeEventListener('hashchange', callback)
}

/** 从 URL 片段同步派生懒加载页面、面包屑和菜单选中项。 */
export function useRoute() {
  const hash = useSyncExternalStore(subscribe, () => location.hash)
  const match = hash.match(/^#\/imports(?:\/([0-9a-f-]{36})(\/review)?)?$/)
  const id = match?.[1]
  const photos = hash === '#/photos'
  const settings = hash === '#/settings/models'
  const breadcrumbs = [{ title: '我的资料', href: '#/' }]
  if (photos) breadcrumbs.push({ title: '个人照片', href: hash })
  if (settings) breadcrumbs.push({ title: '模型服务', href: hash })
  if (match) breadcrumbs.push({ title: '导入资料', href: id ? '#/imports/' + id : '#/imports' })
  if (match?.[2]) breadcrumbs.push({ title: '核对导入 / 替换', href: hash })
  const page = settings ? <Settings /> : photos ? <Photos /> : !match ? <Profile /> :
    id && match[2] ? <Review key={id} id={id} /> : <Import key={id} id={id} />
  return {
    breadcrumbs: breadcrumbs.map((item,index) => index === breadcrumbs.length-1 ? { title: item.title } : item),
    page: <Suspense fallback={<Skeleton active />}>{page}</Suspense>,
    route: settings ? 'settings' : 'profile',
  }
}
