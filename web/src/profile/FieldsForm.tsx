import { DeleteOutlined, PlusOutlined } from '@ant-design/icons'
import { Button, Checkbox, Col, DatePicker, Flex, Form, Input, Radio, Row, Select, Typography } from 'antd'
import dayjs, { type Dayjs } from 'dayjs'
import 'dayjs/locale/zh-cn'
import { sections, type Fields, type Kind } from './model'

const required = [{ required: true, whitespace: true, message: '请填写此项' }]

function field(name: string, label: string, mandatory = false, multiline = false) {
  return <Form.Item label={label} name={name} rules={mandatory ? required : []}>
    {multiline ? <Input.TextArea rows={4} maxLength={10000} /> :
      <Input maxLength={10000} />}
  </Form.Item>
}

const monthFormat = 'YYYY-MM'
const languageLevels = ['母语', '精通', '熟练', '良好', '一般', '入门']

function monthField(name: 'startMonth' | 'endMonth', label: string) {
  const isEnd = name === 'endMonth'
  return <Form.Item label={label} name={name}
    getValueProps={(value?: string) => ({
      value: value ? dayjs().date(1).year(Number(value.slice(0, 4))).month(Number(value.slice(5)) - 1) : null,
    })}
    getValueFromEvent={(value: Dayjs | null) => value?.format(monthFormat)}
    dependencies={isEnd ? ['startMonth'] : undefined}
    rules={isEnd ? [({ getFieldValue }) => ({
      async validator(_, end?: string) {
        const start = getFieldValue('startMonth')
        if (start && end && end < start) throw new Error('结束月份不能早于开始月份')
      },
    })] : undefined}>
    <DatePicker picker="month" format={monthFormat} style={{ width: '100%' }} />
  </Form.Item>
}

function ContactList({ name, label }: { name: 'contacts' | 'links'; label: string }) {
  return <Form.List name={name}>
    {(fields, { add, remove }) => <>
      <Typography.Title level={4}>{label}</Typography.Title>
      {fields.map(row => <Flex align="start" gap={10} key={row.key} wrap>
        <Form.Item name={[row.name, 'id']} hidden><Input /></Form.Item>
        <Form.Item name={[row.name, 'label']} rules={required} style={{ flex: '1 1 120px', minWidth: 0, marginBottom: 12 }}>
          <Input aria-label="名称" placeholder={name === 'links' ? '作品集' : '邮箱'} />
        </Form.Item>
        <Form.Item name={[row.name, 'value']} rules={required} style={{ flex: '2 1 160px', minWidth: 0, marginBottom: 12 }}>
          <Input aria-label={label} placeholder={label} />
        </Form.Item>
        <Button aria-label={'移除' + label} icon={<DeleteOutlined />} onClick={() => remove(row.name)} />
      </Flex>)}
      <Button type="dashed" icon={<PlusOutlined />} onClick={() => add({ id: crypto.randomUUID() })}>
        添加{label}
      </Button>
    </>}
  </Form.List>
}

/** 按资料类型选择字段组合，供资料编辑和导入候选校正共用。 */
export function FieldsForm({ kind }: { kind: Kind }) {
  switch (kind) {
    case 'identity':
      return <>
        <Row gutter={12}>
          <Col xs={24} sm={12}>{field('nameZh', '中文姓名')}</Col>
          <Col xs={24} sm={12}>{field('nameEn', '英文姓名')}</Col>
        </Row>
        {field('headline', '求职标题')}{field('location', '所在地')}
        <ContactList name="contacts" label="联系方式" />
        <ContactList name="links" label="作品链接" />
      </>
    case 'summary': return field('text', '简介', true, true)
    case 'skill': return <>{field('label', '技能名称', true)}{field('detail', '使用场景', false, true)}</>
    case 'proper_name': return <>
      {field('original', '原名', true)}{field('translated', '译名')}
      <Form.Item name="confirmed" valuePropName="checked"><Checkbox>确认译名</Checkbox></Form.Item>
    </>
    case 'language': return <>
      {field('title', '语言名称', true)}
      <Form.Item label="掌握程度" name="organization">
        <Select allowClear placeholder="选择掌握程度"
          options={languageLevels.map(level => ({ value: level, label: level }))} />
      </Form.Item>
      {field('facts', '说明与成果（每行一项）', false, true)}
      {field('url', '相关链接')}
    </>
    default: {
      const [, , title, org] = sections[kind]
      return <>
        {field('title', title, true)}
        {org && field('organization', org)}
        <Row gutter={12}>
          <Col xs={24} sm={12}>{monthField('startMonth', '开始月份')}</Col>
          <Col xs={24} sm={12}>{monthField('endMonth', '结束月份')}</Col>
        </Row>
        {field('facts', '说明与成果（每行一项）', false, true)}
        {field('url', '相关链接')}
      </>
    }
  }
}

/** 按稳定的联系人和链接 ID 保存简历的默认展示选项。 */
export function DefaultsForm({ identity }: { identity?: Fields }) {
  return <>
    <Form.Item name="name" label="姓名显示">
      <Radio.Group options={[{ label: '中文', value: 'nameZh' }, { label: '英文', value: 'nameEn' },
        { label: '中英文', value: 'both' }]} />
    </Form.Item>
    {(['contacts', 'links'] as const).map(key => {
      const entries = identity?.[key] || []
      return <Form.Item key={key} name={key === 'contacts' ? 'contactIds' : 'linkIds'}
        label={key === 'contacts' ? '联系方式' : '作品链接'}
        extra={!entries.length && '可在个人信息中添加'}>
        <Checkbox.Group options={entries.map(item => ({ label: item.label + ' · ' + item.value, value: item.id }))} />
      </Form.Item>
    })}
  </>
}
