import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Alert, Avatar, Button, Card, Col, Empty, Flex, Grid, Image, Modal, Popconfirm, Result, Row, Skeleton, Tag, Typography, type UploadFile } from 'antd'
import { ArrowLeftOutlined, ArrowRightOutlined, DeleteOutlined, UserOutlined } from '@ant-design/icons'
import { contentUrl, writer } from '../../shared/api'
import { FilePicker, uploadSelected } from '../../shared/FilePicker'
import { useProfile } from '../queries'
import { usePhotos, type Photo } from './queries'

function Portrait({ photo, label, size }: { photo?: Photo; label: string; size: number }) {
  return <Flex vertical align="center" gap="small">
    <Avatar size={size} icon={<UserOutlined />} src={photo && contentUrl(photo.asset.id)} />
    <Typography.Text>{label}</Typography.Text>
  </Flex>
}

/** 管理照片库，并通过资料版本控制默认头像的切换。 */
export default function PhotosPage() {
  const photos = usePhotos()
  const profile = useProfile()
  const screens = Grid.useBreakpoint()
  const cache = useQueryClient()
  const [selected, setSelected] = useState<UploadFile[]>([])
  const [next, setNext] = useState<Photo>()
  const [write] = useState(writer)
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
  if (profile.isError || photos.isError) return <Result status="warning" title="无法读取照片库"
    extra={<Button onClick={() => cache.invalidateQueries({ queryKey: ['profile'] })}>重试</Button>} />
  if (!profile.data || !photos.data) return <Skeleton active />
  const avatar = profile.data.profile.avatarPhotoId
  return <Flex vertical gap="large">
    <Flex gap="small" align="center" wrap>
      <Button type="text" href="#/" icon={<ArrowLeftOutlined />} aria-label="返回我的资料" />
      <Typography.Title level={2} style={{ margin: 0 }}>个人照片</Typography.Title>
    </Flex>
    <Card>
      <Flex vertical gap="middle" align="start">
        <Typography.Text type="secondary">可多选 JPG、PNG、WebP 寸照，每张不超过 20 MB、2400 万像素。头像与简历用照分别设置。</Typography.Text>
        <FilePicker purpose="photo" value={selected} onChange={setSelected} busy={action.isPending} />
        {!!selected.length && <Button type="primary" loading={action.isPending}
          onClick={() => action.mutate({ type: 'upload' })}>上传 {selected.length} 张照片</Button>}
        {action.error && <Alert type="error" title={action.error.message} />}
      </Flex>
    </Card>
    {!photos.data.length && <Card><Empty description="暂无个人照片" /></Card>}
    <Row gutter={[16,16]}>
      {photos.data.map(photo => <Col key={photo.id} xs={24} sm={12} lg={8} xxl={6}>
        <Card title={<Typography.Text ellipsis>{photo.label}</Typography.Text>}
          extra={avatar === photo.id && <Tag color="success">当前头像</Tag>}>
          <Flex vertical gap="middle">
            <Image src={contentUrl(photo.asset.id)} alt={photo.label} height={screens.sm ? 220 : 180} width="100%"
              styles={{ image: { objectFit: 'contain' } }} />
            <Flex align="center" justify="space-between" gap="small" wrap>
              <Button disabled={action.isPending || avatar===photo.id} onClick={() => { action.reset(); setNext(photo) }}>
                设为头像
              </Button>
              <Popconfirm title="从照片库移除？" description={avatar===photo.id ? '同时清空当前头像。' : '已使用的简历照片保留。'}
                onConfirm={() => action.mutate({ type: 'archive', id: photo.id })}>
                <Button danger disabled={action.isPending} icon={<DeleteOutlined />} aria-label="移除照片" />
              </Popconfirm>
            </Flex>
          </Flex>
        </Card>
      </Col>)}
    </Row>
    <Modal title="预览新头像" open={!!next} onCancel={() => setNext(undefined)}
      okText="确认更换" confirmLoading={action.isPending}
      onOk={() => next && action.mutate({ type: 'avatar', id: next.id })}>
      <Flex align="center" justify="space-evenly" gap="small" wrap style={{ paddingBlock: 24 }}>
        <Portrait label="当前头像" photo={photos.data.find(p => p.id === avatar)} size={screens.sm ? 96 : 72} />
        <ArrowRightOutlined />
        <Portrait label="新头像" photo={next} size={screens.sm ? 96 : 72} />
      </Flex>
      {action.error && <Alert type="error" title={action.error.message} />}
    </Modal>
  </Flex>
}
