import { useState } from 'react'
import { Button, Checkbox, Flex, Image, Radio, Typography } from 'antd'
import { ZoomInOutlined } from '@ant-design/icons'
import { contentUrl } from '../shared/api'
import { kinds, sections, title, type Item } from '../profile/model'
import type { Photo } from '../profile/photos/queries'
import './Materials.css'

type Selection<T> = { value?: T; onChange?: (value: T) => void }

export function ItemSelection({items,value = [],onChange}: Selection<string[]> & {items: Item[]}) {
  const entries = items.filter(i => i.kind !== 'identity')
  if (!entries.length) return <Typography.Text type="secondary">暂无可选经历，可先创建简历，稍后在「我的资料」补充。</Typography.Text>
  return <Flex vertical gap="middle">
    <Flex align="center" gap="small" wrap>
      <Typography.Text type="secondary">已选 {value.length} / 100</Typography.Text>
      <ButtonSelection entries={entries} onChange={onChange} />
    </Flex>
    {kinds.map(kind => {
      const rows = entries.filter(item => item.kind === kind)
      if (!rows.length) return null
      return <Flex key={kind} vertical gap="small">
        <Typography.Text strong>{sections[kind][0]}</Typography.Text>
        {rows.map(({id,data}) => <Checkbox key={id} checked={value.includes(id)}
          disabled={value.length >= 100 && !value.includes(id)}
          onChange={e => onChange?.(e.target.checked ? [...value,id] : value.filter(v => v !== id))}>
          <span style={{overflowWrap:'anywhere'}}>
            {[title(data) || sections[kind][0],data.organization,data.startMonth,data.detail].filter(Boolean).join(' · ')}
          </span>
        </Checkbox>)}
      </Flex>
    })}
  </Flex>
}

function ButtonSelection({entries,onChange}: Selection<string[]> & {entries: Item[]}) {
  return <>
    {entries.length <= 100 && <Button type="link" size="small" onClick={() => onChange?.(entries.map(i => i.id))}>全选</Button>}
    <Button type="link" size="small" onClick={() => onChange?.([])}>清空</Button>
  </>
}

export function PhotoSelection({photos,value,onChange}: Selection<string> & {photos: Photo[]}) {
  const [preview, setPreview] = useState<string>()
  return <Radio.Group value={value} onChange={e => onChange?.(e.target.value)}>
    <Flex gap="small" wrap align="center">
      {photos.map(p => <Flex vertical gap={4} key={p.id} style={{maxWidth:130}}>
        <div className="resume-photo-thumb">
          <Image width={72} height={90} style={{objectFit:'cover'}} src={contentUrl(p.asset.id)} alt={p.label}
            onClick={() => onChange?.(p.id)}
            preview={preview === p.id ? { open:true, onOpenChange:open => { if (!open) setPreview(undefined) } } : false} />
          <Button className="resume-photo-zoom" type="text" size="small" shape="circle" icon={<ZoomInOutlined />}
            aria-label={'放大照片 '+p.label} onClick={() => setPreview(p.id)} />
        </div>
        <Radio value={p.id}>{p.label}</Radio>
      </Flex>)}
    </Flex>
  </Radio.Group>
}
