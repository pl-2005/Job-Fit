import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Alert, Avatar, Button, Card, Col, Empty, Flex, Grid, Image, Modal, Pagination, Popconfirm, Result, Row, Skeleton, Spin, Table, Tooltip, Typography, type UploadFile } from 'antd'
import { AppstoreOutlined, ArrowRightOutlined, DeleteOutlined, UnorderedListOutlined, UserOutlined } from '@ant-design/icons'
import './PhotosPage.css'
import { contentUrl, writer } from '../../shared/api'
import { FilePicker, uploadSelected } from '../../shared/FilePicker'
import { PageHeader } from '../../shared/Page'
import { useProfile } from '../queries'
import { photoPageOptions, photoPageSize, usePhoto, usePhotoPage, type Photo } from './queries'

function formatSize(bytes: number) {
  if (bytes < 1024) return bytes + ' B'
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB'
  return (bytes / 1024 / 1024).toFixed(1) + ' MB'
}

const viewKey = 'jobfit.photos.view'
const uploadHint = '可多选 JPG、PNG、WebP 寸照，每张不超过 20 MB、2400 万像素。头像与简历用照分别设置。'

function Portrait({ photo, label, size }: { photo?: Photo; label: string; size: number }) {
  return <Flex vertical align="center" gap="small">
    <Avatar size={size} icon={<UserOutlined />} src={photo && contentUrl(photo.asset.id)} />
    <Typography.Text>{label}</Typography.Text>
  </Flex>
}

/** 管理照片库，并通过资料版本控制默认头像的切换。 */
export default function PhotosPage() {
  const profile = useProfile()
  const cache = useQueryClient()
  const screens = Grid.useBreakpoint()
  const [page, setPage] = useState(1)
  const [cursors, setCursors] = useState<(string | null)[]>([null])
  const [jumping, setJumping] = useState(false)
  const [jumpError, setJumpError] = useState<string>()
  const [selected, setSelected] = useState<UploadFile[]>([])
  const [next, setNext] = useState<Photo>()
  const [view, setView] = useState<'grid' | 'list'>(() => localStorage.getItem(viewKey) === 'list' ? 'list' : 'grid')
  const [write] = useState(writer)
  const cursor = cursors[page - 1] ?? null
  const photos = usePhotoPage(cursor)
  const avatarPhoto = usePhoto(profile.data?.profile.avatarPhotoId)
  const uploadBar = useRef<HTMLDivElement>(null)
  const uploadReady = !!profile.data && !!photos.data

  useLayoutEffect(() => {
    if (!uploadReady) return
    const bar = uploadBar.current
    if (!bar) return
    const update = () => bar.style.setProperty('--photo-vcenter', Math.max(0, (bar.clientHeight - 102) / 2) + 'px')
    update()
    const observer = new ResizeObserver(update)
    observer.observe(bar)
    return () => observer.disconnect()
  }, [uploadReady])

  useEffect(() => {
    if (!photos.data || photos.isPlaceholderData) return
    const nextCursor = photos.data.nextCursor
    setCursors(prev => {
      if (nextCursor === null) return prev.length > page ? prev.slice(0, page) : prev
      if (prev[page] === nextCursor) return prev
      return [...prev.slice(0, page), nextCursor]
    })
  }, [photos.data, photos.isPlaceholderData, page])

  useEffect(() => {
    if (!photos.isPlaceholderData && photos.data && !photos.data.items.length && page > 1) setPage(page - 1)
  }, [photos.data, photos.isPlaceholderData, page])

  async function goTo(target: number) {
    if (target === page || jumping) return
    setJumpError(undefined)
    if (target <= cursors.length) { setPage(target); return }
    setJumping(true)
    try {
      const chain = [...cursors]
      while (chain.length < target) {
        const result = await cache.fetchQuery(photoPageOptions(chain[chain.length - 1] ?? null))
        if (!result.nextCursor) break
        chain.push(result.nextCursor)
      }
      setCursors(chain)
      setPage(Math.min(target, chain.length))
    } catch (error) {
      setJumpError(error instanceof Error ? error.message : '加载照片分页失败')
    } finally {
      setJumping(false)
    }
  }

  function changeView(value: 'grid' | 'list') {
    setView(value)
    try { localStorage.setItem(viewKey, value) } catch { /* 展示偏好不影响照片管理。 */ }
  }
  const action = useMutation({
    mutationFn: async (command: { type: 'upload' } | { type: 'archive' | 'avatar'; id: string }) => {
      if (command.type === 'upload') {
        const failures: string[] = []
        for (const file of selected) {
          try {
            const asset = await uploadSelected(file, 'photo')
            await write('/profile/photos', 'POST', { fileId: asset.id, label: asset.name.slice(0,120) })
            setSelected(files => files.filter(f => f.uid !== file.uid))
          } catch (error) {
            failures.push(file.name + ' · ' + (error instanceof Error ? error.message : '上传失败'))
          }
        }
        if (failures.length) throw Error(failures.join('，'))
      } else if (command.type === 'archive') {
        await write('/profile/photos/' + command.id + '/archive', 'POST')
      } else {
        await write('/profile', 'PATCH', { expectedVersion: profile.data!.profile.version, avatarPhotoId: command.id })
        setNext(undefined)
      }
    },
    onSettled: () => cache.invalidateQueries({ queryKey: ['profile'] }),
  })
  const header = <PageHeader title="个人照片" back={{ href: '#/', label: '返回我的资料' }} />
  if (profile.isError || photos.isError) return <>{header}<Result status="warning" title="无法读取照片库"
    extra={<Button onClick={() => cache.invalidateQueries({ queryKey: ['profile'] })}>重试</Button>} /></>
  if (!profile.data || !photos.data) return <>{header}<Skeleton active /></>
  const avatar = profile.data.profile.avatarPhotoId
  const items = photos.data.items
  const total = photos.data.total
  const actions = (photo: Photo) => <Flex align="center" justify="center" gap="small">
    <Tooltip title={avatar === photo.id ? '当前头像' : '设为头像'}>
      <Button size="small" type="text" icon={<UserOutlined />} disabled={action.isPending || avatar===photo.id}
        style={avatar === photo.id ? { color: '#52c41a' } : undefined}
        aria-label={avatar === photo.id ? '当前头像' : '设为头像'}
        onClick={() => { action.reset(); setNext(photo) }} />
    </Tooltip>
    <Popconfirm placement="bottom" title="从照片库移除？" description={avatar===photo.id ? '同时清空当前头像。' : undefined}
      onConfirm={() => action.mutate({ type: 'archive', id: photo.id })}>
      <Button size="small" type="text" danger disabled={action.isPending} icon={<DeleteOutlined />} aria-label="移除照片" />
    </Popconfirm>
  </Flex>
  return <>{header}<Flex vertical gap="large">
    <Card>
      <Flex vertical gap="small">
        <div ref={uploadBar} className={selected.length ? 'photo-upload-bar has-pending' : 'photo-upload-bar'}>
          <div className="photo-upload-row">
            <div className="photo-upload-picker">
              <FilePicker purpose="photo" value={selected} onChange={setSelected} busy={action.isPending} />
            </div>
            {!!selected.length && <Button type="primary" loading={action.isPending} className="photo-upload-submit"
              onClick={() => action.mutate({ type: 'upload' })}>上传 {selected.length} 张照片</Button>}
          </div>
          <div className="photo-upload-hint-space" aria-hidden="true">
            <Typography.Text type="secondary">{uploadHint}</Typography.Text>
          </div>
          <span className="photo-upload-hint">
            <Typography.Text type="secondary">{uploadHint}</Typography.Text>
          </span>
        </div>
        {action.error && <Alert type="error" title={action.error.message} />}
      </Flex>
    </Card>
    {!total && <Card><Empty description="暂无个人照片" /></Card>}
    {!!total && <>
      <Flex align="center" justify="space-between" gap="small" wrap>
        <Typography.Text type="secondary">共 {total} 张照片</Typography.Text>
        <div className="photo-switch">
          <div className="radio-inputs">
            <label className="radio" title="缩略图">
              <input name="photo-view" type="radio" checked={view === 'grid'} onChange={() => changeView('grid')} aria-label="缩略图" />
              <span className="name"><AppstoreOutlined /></span>
            </label>
            <label className="radio" title="信息列表">
              <input name="photo-view" type="radio" checked={view === 'list'} onChange={() => changeView('list')} aria-label="信息列表" />
              <span className="name"><UnorderedListOutlined /></span>
            </label>
          </div>
        </div>
      </Flex>
      <Spin spinning={jumping || photos.isPlaceholderData}>
        {view === 'grid' ?
          <Row gutter={[16,16]}>
            {items.map(photo => <Col key={photo.id} xs={24} sm={12} lg={8} xxl={6}>
              <Card title={<Typography.Text ellipsis>{photo.label}</Typography.Text>}
                extra={actions(photo)}>
                <Flex vertical gap="middle">
                  <Image src={contentUrl(photo.asset.id)} alt={photo.label} height={screens.sm ? 220 : 180} width="100%"
                    styles={{ image: { objectFit: 'contain' } }} />
                </Flex>
              </Card>
            </Col>)}
          </Row> :
          <Card styles={{ body: { padding: 0 } }}>
            <Table<Photo> rowKey="id" dataSource={items} pagination={false} size="small" scroll={{ x: 640 }} columns={[
              { title: '照片', width: 96, align: 'center', render: (_, photo) => <Image src={contentUrl(photo.asset.id)} alt={photo.label}
                width={64} height={48} styles={{ image: { objectFit: 'contain' } }} /> },
              { title: '照片名', render: (_, photo) => <Typography.Text ellipsis style={{ maxWidth: 240 }}>{photo.label}</Typography.Text> },
              { title: '文件', render: (_, photo) => <Typography.Text type="secondary">{photo.asset.name}</Typography.Text> },
              { title: '类型', width: 110, align: 'center', render: (_, photo) => <Typography.Text type="secondary">{photo.asset.mimeType}</Typography.Text> },
              { title: '大小', width: 100, align: 'center', render: (_, photo) => <Typography.Text type="secondary">{formatSize(photo.asset.byteSize)}</Typography.Text> },
              { title: '操作', width: 96, align: 'center', render: (_, photo) => actions(photo) },
            ]} />
          </Card>}
      </Spin>
      {jumpError && <Alert type="error" title={jumpError} />}
      {total > photoPageSize && <Flex justify="center">
        <Pagination current={page} pageSize={photoPageSize} total={total} showSizeChanger={false}
          disabled={jumping} onChange={target => { void goTo(target) }} />
      </Flex>}
    </>}
    <Modal title="预览新头像" open={!!next} onCancel={() => setNext(undefined)}
      okText="确认更换" confirmLoading={action.isPending}
      onOk={() => next && action.mutate({ type: 'avatar', id: next.id })}>
      <Flex align="center" justify="space-evenly" gap="small" wrap style={{ paddingBlock: 24 }}>
        <Portrait label="当前头像" photo={avatarPhoto.data ?? items.find(p => p.id === avatar)} size={screens.sm ? 96 : 72} />
        <ArrowRightOutlined />
        <Portrait label="新头像" photo={next} size={screens.sm ? 96 : 72} />
      </Flex>
      {action.error && <Alert type="error" title={action.error.message} />}
    </Modal>
  </Flex></>
}
