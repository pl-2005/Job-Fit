import { useState } from 'react'
import { useProfile } from './queries'
import { Button, Card, Col, Empty, Flex, Modal, Pagination, Result, Row, Skeleton, Tooltip, Typography } from 'antd'
import { EditOutlined, PlusOutlined, RightOutlined, PictureOutlined, UploadOutlined } from '@ant-design/icons'
import { core, kinds, type Item, type Target, sections, single, title, type Kind } from './model'
import { ProfileDetails, ProfileRow } from './ProfileCards'
import { PageHeader } from '../shared/Page'
import { StickyPanel } from '../shared/StickyPanel'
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

const pageSize = 10

/** 按板块分页展示条目，避免条目较多时弹窗过长。 */
function SectionDialog({ kind, entries, onOpen, onNew, onClose }: {
  kind: Kind; entries: Item[]; onOpen: (item: Item) => void; onNew: () => void; onClose: () => void
}) {
  const [page, setPage] = useState(1)
  const pages = Math.max(1, Math.ceil(entries.length / pageSize))
  const current = Math.min(page, pages)
  const visible = entries.slice((current - 1) * pageSize, current * pageSize)
  const describe = (item: Item) => kind === 'language'
    ? [item.data.organization, item.data.facts?.join('、'), item.data.url].filter(Boolean).join(' · ')
    : [item.data.organization, item.data.startMonth, item.data.detail, item.data.translated].filter(Boolean).join(' · ')
  return <Modal open title={sections[kind][0]} width={720} onCancel={onClose}
    footer={<Button icon={<PlusOutlined />} type="primary" onClick={onNew}>新增</Button>}>
    {!entries.length ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无条目" /> : kind === 'language'
      ? <Flex vertical gap={8}>{visible.map(item => <ProfileRow key={item.id} inline
          label={title(item.data) || sections[kind][0]} description={describe(item)}
          icon={<EditOutlined />} onOpen={() => onOpen(item)} />)}</Flex>
      : <Row gutter={[12, 12]}>{visible.map(item => <Col key={item.id} xs={24} sm={12}>
          <ProfileRow label={title(item.data) || sections[kind][0]} description={describe(item)}
            icon={<EditOutlined />} onOpen={() => onOpen(item)} />
        </Col>)}</Row>}
    {entries.length > pageSize && <Flex justify="center" style={{ marginTop: 16 }}>
      <Pagination size="small" current={current} pageSize={pageSize} total={entries.length}
        showSizeChanger={false} onChange={setPage} />
    </Flex>}
  </Modal>
}

/** 分页展示全部板块，并标记已有条目的板块。 */
function CatalogDialog({ countOf, onOpen, onClose }: {
  countOf: (kind: Kind) => number; onOpen: (kind: Kind) => void; onClose: () => void
}) {
  const [page, setPage] = useState(1)
  const pages = Math.max(1, Math.ceil(kinds.length / pageSize))
  const current = Math.min(page, pages)
  const visible = kinds.slice((current - 1) * pageSize, current * pageSize)
  return <Modal open title="添加板块" onCancel={onClose} footer={null} width={720}>
    <Row gutter={[12, 12]}>{visible.map(kind => <Col key={kind} xs={24} sm={12}>
      <ProfileRow label={sections[kind][0]} description={catalogHints[kind]} count={countOf(kind)}
        onOpen={() => onOpen(kind)} icon={<RightOutlined />} />
    </Col>)}</Row>
    {kinds.length > pageSize && <Flex justify="center" style={{ marginTop: 16 }}>
      <Pagination size="small" current={current} pageSize={pageSize} total={kinds.length}
        showSizeChanger={false} onChange={setPage} />
    </Flex>}
  </Modal>
}

/** 展示资料工作区，并从当前快照打开对应板块的编辑器。 */
export function ProfilePage() {
  const query = useProfile()
  const [catalog, setCatalog] = useState(false)
  const [list, setList] = useState<Kind>()
  const [target, setTarget] = useState<Target>()

  if (!query.data) return <>
    <PageHeader title="我的资料" />
    {query.isPending ? <Skeleton active /> :
      <Result status="warning" title="暂时无法读取资料" subTitle={query.error?.message}
        extra={<Button onClick={() => query.refetch()}>重新连接</Button>} />}
  </>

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
    <PageHeader title="我的资料">
      <Tooltip title="个人照片">
        <Button href="#/photos" aria-label="个人照片" icon={<PictureOutlined />} />
      </Tooltip>
      <Tooltip title="导入资料">
        <Button href="#/imports" aria-label="导入资料" icon={<UploadOutlined />} />
      </Tooltip>
      <Tooltip title="添加板块">
        <Button type="primary" aria-label="添加板块" icon={<PlusOutlined />} onClick={() => setCatalog(true)} />
      </Tooltip>
    </PageHeader>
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
        <StickyPanel className="profile-details" minWidth={768}>
          <Flex vertical gap={12}>
            <Title level={2} style={{ margin: 0, fontSize: 20 }}>个人档案</Title>
            <ProfileDetails identity={rows('identity')[0]?.data} summary={rows('summary')[0]?.data.text}
              defaults={profile.displayDefaults} onOpen={open} />
          </Flex>
        </StickyPanel>
      </Col>
    </Row>
    {catalog && <CatalogDialog countOf={kind => rows(kind).length} onOpen={open}
      onClose={() => setCatalog(false)} />}
    {list && <SectionDialog key={list} kind={list} entries={rows(list)}
      onOpen={item => setTarget({ kind: list, item })}
      onNew={() => setTarget({ kind: list })} onClose={() => setList(undefined)} />}
    {target && <Editor target={target} latest={query.data} close={() => setTarget(undefined)} />}
  </>
}
