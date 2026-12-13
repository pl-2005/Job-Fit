import type { ReactNode } from 'react'
import { Button, Flex, Typography, theme } from 'antd'
import { EditOutlined } from '@ant-design/icons'
import type { Defaults, Fields } from './model'

const { Text } = Typography

type ActionProps = { label: string; onOpen: () => void }

function ActionCard({ label, onOpen, children }: ActionProps & { children: ReactNode }) {
  const { token } = theme.useToken()
  return <Button block aria-label={label} onClick={onOpen}
    styles={{
      root: { height: 'auto', padding: '16px 20px', textAlign: 'start', borderColor: token.colorBorderSecondary },
      content: { width: '100%', minWidth: 0 },
    }}>
    {children}
  </Button>
}

type RowProps = ActionProps & { description?: string; count?: number; icon: ReactNode; inline?: boolean }

export function ProfileRow({ label, description, count, icon, onOpen, inline }: RowProps) {
  return <ActionCard label={label} onOpen={onOpen}>
    {inline ? <Flex component="span" align="center" gap="small" style={{ minHeight: 28 }}>
      <Text strong ellipsis style={{ fontSize: 16, flexShrink: 0, maxWidth: '40%' }}>{label}</Text>
      {description && <Text type="secondary" ellipsis style={{ flex: 1, minWidth: 0 }}>{description}</Text>}
      {!!count && <Text type="secondary">{count} 项</Text>}
      <Text type="secondary">{icon}</Text>
    </Flex> : <Flex component="span" align="center" gap="large" style={{ minHeight: 58 }}>
      <Flex component="span" vertical gap={4} style={{ flex: 1, minWidth: 0 }}>
        <Text strong ellipsis style={{ fontSize: 16 }}>{label}</Text>
        {description && <Text type="secondary" ellipsis>{description}</Text>}
      </Flex>
      {!!count && <Text type="secondary">{count} 项</Text>}
      <Text type="secondary">{icon}</Text>
    </Flex>}
  </ActionCard>
}

function DetailCard({ label, onOpen, children }: ActionProps & { children: ReactNode }) {
  return <ActionCard label={label} onOpen={onOpen}>
    <Flex component="span" vertical gap={8}>
      <Flex component="span" justify="space-between" align="center">
        <Text strong style={{ fontSize: 16 }}>{label}</Text>
        <Text type="secondary"><EditOutlined /></Text>
      </Flex>
      {children}
    </Flex>
  </ActionCard>
}

function Visibility({ label, ids }: { label: string; ids: string[] }) {
  return <Flex component="span" justify="space-between">
    <Text>{label}</Text>
    <Text type={ids.length ? 'success' : 'secondary'}>{ids.length ? '显示 ' + ids.length + ' 项' : '隐藏'}</Text>
  </Flex>
}

interface DetailsProps {
  identity?: Fields
  summary?: string
  defaults: Defaults
  onOpen: (kind: 'identity' | 'summary' | 'defaults') => void
}

export function ProfileDetails({ identity, summary, defaults, onOpen }: DetailsProps) {
  const { token } = theme.useToken()
  return <>
    <DetailCard label="个人信息" onOpen={() => onOpen('identity')}>
      <Text strong ellipsis>{identity?.nameZh || identity?.nameEn || '待填写'}</Text>
      <Text type="secondary" ellipsis>{identity?.headline || '求职标题待填写'}</Text>
      <Text type="secondary" ellipsis>{identity?.contacts?.map(c => c.value).join(' · ') || '联系方式待填写'}</Text>
    </DetailCard>
    <DetailCard label="个人简介" onOpen={() => onOpen('summary')}>
      <Text type="secondary" className="profile-summary">
        {summary || '可填写专业方向与求职相关经验。'}
      </Text>
    </DetailCard>
    <DetailCard label="简历展示默认值" onOpen={() => onOpen('defaults')}>
      <Text type="secondary">新建简历时带入，可在岗位内调整。</Text>
      <Flex component="span" vertical gap={8}
        style={{ borderBlockStart: '1px solid ' + token.colorBorderSecondary, paddingBlockStart: 12 }}>
        <Visibility label="联系方式" ids={defaults.contactIds} />
        <Visibility label="作品链接" ids={defaults.linkIds} />
      </Flex>
    </DetailCard>
  </>
}
