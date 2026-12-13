import { UploadOutlined } from '@ant-design/icons'
import { Alert, Button, Flex, Upload, type UploadFile } from 'antd'
import { useState } from 'react'
import { upload } from './api'

const formats = {
  photo: '.jpg,.jpeg,.png,.webp',
  import: '.txt,.md,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx',
}

/** 校验并登记本地文件，由调用方在业务提交时触发上传。 */
export function FilePicker({ purpose, value, onChange, busy }: {
  purpose: keyof typeof formats
  value: UploadFile[]
  onChange: (files: UploadFile[]) => void
  busy: boolean
}) {
  const [error, setError] = useState('')
  const photo = purpose === 'photo'
  return <Flex vertical gap="small">
    <Upload multiple disabled={busy} accept={formats[purpose]} fileList={value}
      listType={photo ? 'picture-card' : 'text'}
      beforeUpload={file => {
        const extension = file.name.slice(file.name.lastIndexOf('.')).toLowerCase()
        if (!formats[purpose].split(',').includes(extension) || file.size > 20 * 1024 * 1024 || !file.size) {
          setError(file.name + ' 格式或大小不符合要求')
          return Upload.LIST_IGNORE
        }
        return false
      }}
      onChange={({ fileList }) => onChange(fileList)}>
      {photo
        ? <Flex vertical align="center" gap={4}>
            <UploadOutlined style={{ fontSize: 22 }} />
            <span>{busy ? '上传中' : '选择照片'}</span>
          </Flex>
        : <Button icon={<UploadOutlined />} disabled={busy}>选择文件</Button>}
    </Upload>
    {error && <Alert type="warning" title={error} closable onClose={() => setError('')} />}
  </Flex>
}

// A retried upload of the same file keeps its key, even if a later file failed.
const keys = new WeakMap<File, string>()
export function uploadSelected(file: UploadFile, purpose: keyof typeof formats) {
  const raw = file.originFileObj
  if (!raw) throw Error('请重新选择文件')
  if (!keys.has(raw)) keys.set(raw, crypto.randomUUID())
  return upload(raw, purpose, keys.get(raw)!)
}
