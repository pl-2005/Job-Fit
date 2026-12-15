import { useEffect, useState } from 'react'
import { Avatar, Breadcrumb, Button, ConfigProvider, Drawer, Flex, Grid, Layout, Menu, Tooltip, Typography, theme } from 'antd'
import zhCN from 'antd/locale/zh_CN'
import { FileTextOutlined, MenuFoldOutlined, MenuOutlined, MenuUnfoldOutlined, MoonOutlined,
  ScheduleOutlined, SettingOutlined, SunOutlined, UserOutlined } from '@ant-design/icons'
import { GlobalChat } from './GlobalChat'
import { useRoute } from './routes'
import { useProfile } from '../profile/queries'
import { usePhotos } from '../profile/photos/queries'
import { contentUrl } from '../shared/api'
import { SelectionTheme } from '../shared/selection'
import './workspace.css'

function usePreference(key: string) {
  const [value, setValue] = useState(() => localStorage.getItem(key) === 'true')
  return [value, () => {
    localStorage.setItem(key, String(!value))
    setValue(!value)
  }] as const
}

const navigation = [
  { key: 'profile', icon: <UserOutlined />, label: '我的资料' },
  { key: 'resumes', icon: <FileTextOutlined />, label: '简历工作台' },
  { key: 'applications', icon: <ScheduleOutlined />, label: '投递与复盘' },
  { key: 'settings', icon: <SettingOutlined />, label: '模型服务' },
]

const avatarSize = 34
const collapsedSiderWidth = 80
const siderBorderWidth = 1
const siderInlinePadding = (collapsedSiderWidth - siderBorderWidth - avatarSize) / 2
const menuItemMargin = 12
const menuIconSize = 16
const menuIndent = (collapsedSiderWidth - siderBorderWidth - menuIconSize) / 2 - menuItemMargin

function WorkspaceLayout({ dark, toggleTheme }: { dark: boolean; toggleTheme: () => void }) {
  const [compact, toggleMenu] = usePreference('jobfit.compact')
  const [drawer, setDrawer] = useState(false)
  const { token } = theme.useToken()
  const screens = Grid.useBreakpoint()
  const { breadcrumbs, page, route } = useRoute()
  const pageTitle = breadcrumbs.at(-1)?.title
  useEffect(() => { document.title = 'Job-Fit · ' + pageTitle }, [pageTitle])
  useEffect(() => { document.documentElement.dataset.theme = dark ? 'dark' : 'light' }, [dark])
  const profile = useProfile()
  const photos = usePhotos()
  const avatar = photos.data?.find(photo => photo.id === profile.data?.profile.avatarPhotoId)
  const collapsed = compact || !screens.lg
  const border = `${siderBorderWidth}px solid ${token.colorBorderSecondary}`
  const labelMotion = { opacity: collapsed ? 0 : 1, transition: `opacity ${token.motionDurationMid}` }
  // 收起时只显示图标，用 Tooltip 补回名称。
  const items = collapsed ? navigation.map(item => ({ ...item, label: <Tooltip title={item.label}>{item.label}</Tooltip> })) : navigation
  function navigate(key: string) {
    setDrawer(false)
    location.hash = key === 'settings' ? '#/settings/models' : key === 'applications' ? '#/applications' : key === 'resumes' ? '#/resumes' : '#/'
  }
  return <Layout className="workspace" style={{ minHeight: '100vh' }}>
    {screens.sm && <Layout.Sider width={216} collapsedWidth={collapsedSiderWidth} theme="light" collapsible collapsed={collapsed}
      trigger={null} style={{
        background: token.colorBgContainer, borderInlineEnd: border,
        // 窗口滚动时导航停留在视口内；flex 子项默认拉伸，需显式改回内容高度才能 sticky。
        position: 'sticky', top: 0, alignSelf: 'flex-start', height: '100vh',
        overflowX: 'hidden', overflowY: 'auto',
      }}>
      <Flex vertical align="start" gap={20} style={{ paddingBlock: 36, paddingInline: siderInlinePadding }}>
        <Flex align="center" gap={10} style={{ height: avatarSize, minWidth: avatarSize, maxWidth: '100%' }}>
          <Tooltip title="个人照片">
            <Button type="text" shape="circle" href="#/photos" aria-label="更换头像"
              style={{ width: avatarSize, height: avatarSize, flexShrink: 0 }}
              icon={<Avatar size={avatarSize} src={avatar && contentUrl(avatar.asset.id)}
                style={{ background: token.colorPrimary }} icon={<UserOutlined />} />} />
          </Tooltip>
          <Typography.Title level={3} aria-hidden={collapsed}
            style={{ margin: 0, minWidth: 0, overflow: 'hidden', whiteSpace: 'nowrap', ...labelMotion }}>
            Job-Fit
          </Typography.Title>
        </Flex>
        {screens.lg && <Button type="text" icon={compact ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
          style={{ width: avatarSize }} aria-label={compact ? '展开导航' : '收起导航'} onClick={toggleMenu} />}
      </Flex>
      {/* Keep the inline layout while the sider animates so the icons stay anchored. */}
      <Menu mode="inline" inlineCollapsed={false} inlineIndent={menuIndent}
        aria-label="主导航" selectedKeys={[route]} items={items}
        onClick={({ key }) => navigate(key)}
        style={{ borderInlineEnd: 0 }} styles={{ itemContent: labelMotion }} />
    </Layout.Sider>}
    <Layout>
      <Layout.Header style={{
        background: token.colorBgContainer, borderBottom: border, paddingInline: screens.md ? 36 : 16,
        height: 'var(--workspace-header-height)', position: 'sticky', top: 0, zIndex: 10,
      }}>
        <Flex align="center" justify="space-between" gap="small" style={{ height: '100%' }}>
          <Flex align="center" gap="small" style={{ flex: 1, minWidth: 0 }}>
            {!screens.sm && <Button type="text" aria-label="打开导航" icon={<MenuOutlined />}
              onClick={() => setDrawer(true)} />}
            <Breadcrumb className="workspace-breadcrumb" items={breadcrumbs}
              style={{ minWidth: 0 }} />
          </Flex>
          <Flex align="center" gap="small">
            <Tooltip title={dark ? '浅色主题' : '暗黑主题'}>
              <Button aria-label="切换主题" type="text" onClick={toggleTheme} icon={dark ? <SunOutlined /> : <MoonOutlined />} />
            </Tooltip>
          </Flex>
        </Flex>
      </Layout.Header>
      {!screens.sm && <Drawer open={drawer} onClose={() => setDrawer(false)} placement="left" size={260}
        title="Job-Fit" styles={{ body: { paddingInline: 0, paddingBlock: 8 } }}>
        <Menu mode="inline" aria-label="主导航" selectedKeys={[route]} items={navigation}
          onClick={({ key }) => navigate(key)} style={{ borderInlineEnd: 0 }} />
      </Drawer>}
      <Layout.Content id="workspace-content" className="workspace-content">{page}</Layout.Content>
    </Layout>
  </Layout>
}

/** 组合输入（如拼音）未结束时，阻止表单因回车被提前提交。 */
function useCompositionSubmitGuard() {
  useEffect(() => {
    let composing = false
    const start = () => { composing = true }
    const end = () => { composing = false }
    const submit = (event: Event) => { if (composing) event.preventDefault() }
    document.addEventListener('compositionstart', start, true)
    document.addEventListener('compositionend', end, true)
    document.addEventListener('submit', submit, true)
    return () => {
      document.removeEventListener('compositionstart', start, true)
      document.removeEventListener('compositionend', end, true)
      document.removeEventListener('submit', submit, true)
    }
  }, [])
}

/**
 * 页面内容里的浮层挂到内容区，使页面滚动时下拉框随内容处在吸顶页头下方；
 * 页头内（吸顶栏）以及弹窗、抽屉、侧栏中的浮层仍挂到 body，避免被遮挡。
 */
function popupContainer(node?: HTMLElement) {
  const content = document.getElementById('workspace-content')
  if (!content || !node || !content.contains(node) || node.closest('.page-header')) return document.body
  return content
}

/** 为工作台统一提供 Ant Design 语言和主题，主题偏好在浏览器中保存。 */
export function Workspace() {
  useCompositionSubmitGuard()
  const [dark, toggleTheme] = usePreference('jobfit.dark')
  return <ConfigProvider locale={zhCN} getPopupContainer={popupContainer} tooltip={{ mouseEnterDelay: 0.4 }} theme={{
    algorithm: dark ? theme.darkAlgorithm : theme.defaultAlgorithm,
    token: {
      borderRadius: 8,
      colorPrimary: dark ? '#1668dc' : '#0958d9',
      colorBgLayout: dark ? '#141414' : '#f5f5f5',
      colorBgContainer: dark ? '#1f1f1f' : '#ffffff',
      colorText: dark ? '#e8e8e8' : '#262626',
      colorTextSecondary: dark ? '#b5b5b5' : '#595959',
    },
    components: {
      Menu: {
        itemHeight: 44, itemMarginBlock: 8, itemMarginInline: menuItemMargin, iconSize: menuIconSize,
        itemSelectedColor: dark ? '#91caff' : '#0958d9',
        itemSelectedBg: dark ? '#112d4e' : '#e6f4ff',
      },
    },
  }}>
    <SelectionTheme>
      <GlobalChat />
      <WorkspaceLayout dark={dark} toggleTheme={toggleTheme} />
    </SelectionTheme>
  </ConfigProvider>
}
