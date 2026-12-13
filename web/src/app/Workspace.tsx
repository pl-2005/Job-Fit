import { useState } from 'react'
import { Avatar, Breadcrumb, Button, ConfigProvider, Flex, Grid, Layout, Menu, Tooltip, Typography, theme } from 'antd'
import zhCN from 'antd/locale/zh_CN'
import { FileTextOutlined, MenuFoldOutlined, MenuUnfoldOutlined, MoonOutlined,
  ScheduleOutlined, SettingOutlined, SunOutlined, UserOutlined } from '@ant-design/icons'
import { useRoute } from './routes'
import { useProfile } from '../profile/queries'
import { usePhotos } from '../profile/photos/queries'
import { contentUrl } from '../shared/api'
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
  { key: 'resumes', icon: <FileTextOutlined />, label: '简历工作台', disabled: true, title: '开发中' },
  { key: 'applications', icon: <ScheduleOutlined />, label: '投递与复盘', disabled: true, title: '开发中' },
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
  const { token } = theme.useToken()
  const screens = Grid.useBreakpoint()
  const { breadcrumbs, page } = useRoute()
  const profile = useProfile()
  const photos = usePhotos()
  const avatar = photos.data?.find(photo => photo.id === profile.data?.profile.avatarPhotoId)
  const collapsed = compact || !screens.lg
  const border = `${siderBorderWidth}px solid ${token.colorBorderSecondary}`
  const labelMotion = { opacity: collapsed ? 0 : 1, transition: `opacity ${token.motionDurationMid}` }
  return <Layout style={{ minHeight: '100vh' }}>
    {screens.sm && <Layout.Sider width={216} collapsedWidth={collapsedSiderWidth} theme="light" collapsible collapsed={collapsed}
      trigger={null} style={{ background: token.colorBgContainer, borderInlineEnd: border }}>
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
        aria-label="主导航" selectedKeys={['profile']} items={navigation}
        onClick={() => { location.hash = '#/' }}
        style={{ borderInlineEnd: 0 }} styles={{ itemContent: labelMotion }} />
    </Layout.Sider>}
    <Layout>
      <Layout.Header style={{ background: token.colorBgContainer, borderBottom: border, paddingInline: screens.md ? 36 : 16 }}>
        <Flex align="center" justify="space-between" style={{ height: '100%' }}>
          <Breadcrumb items={breadcrumbs} />
          <Flex align="center" gap="small">
            <Tooltip title="模型服务">
              <Button href="#/settings/models" aria-label="模型服务" type="text" icon={<SettingOutlined />} />
            </Tooltip>
            <Tooltip title={dark ? '浅色主题' : '暗黑主题'}>
              <Button aria-label="切换主题" type="text" onClick={toggleTheme} icon={dark ? <SunOutlined /> : <MoonOutlined />} />
            </Tooltip>
          </Flex>
        </Flex>
      </Layout.Header>
      <Layout.Content className="workspace-content">{page}</Layout.Content>
    </Layout>
  </Layout>
}

export function Workspace() {
  const [dark, toggleTheme] = usePreference('jobfit.dark')
  return <ConfigProvider locale={zhCN} theme={{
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
    <WorkspaceLayout dark={dark} toggleTheme={toggleTheme} />
  </ConfigProvider>
}
