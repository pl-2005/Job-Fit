import { useState } from 'react'
import { useProfile } from './queries'
import { Button, Card, Col, Empty, Flex, Modal, Result, Row, Skeleton, Tooltip, Typography } from 'antd'
import { EditOutlined, PlusOutlined, RightOutlined, PictureOutlined, UploadOutlined } from '@ant-design/icons'
import { core, kinds, type Target, sections, single, title, type Kind } from './model'
import { ProfileDetails, ProfileRow } from './ProfileCards'
import Editor from './Editor'

const { Title } = Typography

/** 选择板块时只对名称不易区分的板块保留说明。 */
const catalogHints: Partial<Record<Kind, string>> = {
  portfolio: sections.portfolio[1],
  certification: sections.certification[1],
  organization: sections.organization[1],
  reference: sections.reference[1],
  proper_name: sections.proper_name[1],
}

/** 展示资料工作区，并从当前快照打开对应板块的编辑器。 */
export function ProfilePage() {
  const query = useProfile()
  const [catalog, setCatalog] = useState(false)
  const [list, setList] = useState<Kind>()
  const [target, setTarget] = useState<Target>()

  if (!query.data) return query.isPending ? <Skeleton active /> :
    <Result status="warning" title="暂时无法读取资料" subTitle={query.error?.message}
      extra={<Button onClick={() => query.refetch()}>重新连接</Button>} />

  const { items, profile } = query.data
  const rows = (kind: Kind) => items.filter(item => item.kind === kind)
  const optional = kinds.filter(kind => !single(kind) && !core.includes(kind) && rows(kind).length)

  function open(kind: Kind | 'defaults') {
    setCatalog(false)
    if (kind === 'defaults') setTarget({ kind, profile })
    else if (single(kind)) setTarget({ kind, item: rows(kind)[0] })
    else if (rows(kind).length) setList(kind)
    else setTarget({ kind })
  }

  function card(kind: Kind) {
    const entries = rows(kind)
    const [name, hint] = sections[kind]
    return <ProfileRow key={kind} label={name} count={entries.length} onOpen={() => open(kind)}
      description={entries.length ? entries.map(row => title(row.data)).join('、') : hint}
      icon={entries.length ? <RightOutlined /> : <PlusOutlined />} />
  }

  return <>
    <Flex align="center" justify="space-between" gap="small" wrap style={{ marginBottom: 48 }}>
      <Title style={{ margin: 0, fontSize: 'clamp(24px, 4vw, 32px)' }}>我的资料</Title>
      <Flex gap="small">
      <Tooltip title="个人照片">
        <Button href="#/photos" size="large" aria-label="个人照片" icon={<PictureOutlined />} />
      </Tooltip>
      <Tooltip title="导入资料">
        <Button href="#/imports" size="large" aria-label="导入资料" icon={<UploadOutlined />} />
      </Tooltip>
      <Tooltip title="添加板块">
        <Button type="primary" size="large" aria-label="添加板块" icon={<PlusOutlined />} onClick={() => setCatalog(true)} />
      </Tooltip>
      </Flex>
    </Flex>
    <Row gutter={[24, 24]}>
      <Col xs={24} md={14} lg={15}>
        <Flex vertical gap={12}>
          <Title level={2} style={{ margin: 0, fontSize: 20 }}>经历与能力</Title>
          {core.map(card)}
          <Title level={2} style={{ margin: '10px 0 0', fontSize: 20 }}>补充资料</Title>
          {optional.length ? optional.map(card) : <Card size="small">
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} style={{ marginBlock: 0 }} styles={{ image: { height: 32 } }}
              description="暂无补充资料，可添加作品、证书或语言能力。">
              <Button icon={<PlusOutlined />} aria-label="添加补充资料" onClick={() => setCatalog(true)} />
            </Empty>
          </Card>}
        </Flex>
      </Col>
      <Col xs={24} md={10} lg={9}>
        <Flex vertical gap={12}>
          <Title level={2} style={{ margin: 0, fontSize: 20 }}>个人档案</Title>
          <ProfileDetails identity={rows('identity')[0]?.data} summary={rows('summary')[0]?.data.text}
            defaults={profile.displayDefaults} onOpen={open} />
        </Flex>
      </Col>
    </Row>
    <Modal open={catalog} title="添加板块" onCancel={() => setCatalog(false)} footer={null} width={720}>
      <Row gutter={[12, 12]}>{kinds.map(kind => <Col key={kind} xs={24} sm={12}>
        <ProfileRow label={sections[kind][0]} description={catalogHints[kind]}
          onOpen={() => open(kind)} icon={<RightOutlined />} />
      </Col>)}</Row>
    </Modal>
    {list && <Modal open title={sections[list][0]} onCancel={() => setList(undefined)}
      footer={<Button icon={<PlusOutlined />} type="primary" onClick={() => setTarget({kind: list})}>新增</Button>}>
      <Flex vertical gap={12}>
        {rows(list).map(item => <ProfileRow key={item.id} label={title(item.data) || sections[list][0]}
          description={[item.data.organization, item.data.startMonth, item.data.detail, item.data.translated].filter(Boolean).join(' · ')}
          icon={<EditOutlined />} onOpen={() => setTarget({ kind: list, item })} />)}
        {!rows(list).length && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无条目" />}
      </Flex>
    </Modal>}
    {target && <Editor target={target} latest={query.data} close={() => setTarget(undefined)} />}
  </>
}
