/** 定义资料板块的标识、展示文案和顺序。 */
export const sections = {
  identity: ['个人信息', '姓名、求职标题、所在地和联系方式'],
  summary: ['个人简介', '可填写专业方向与求职相关经验。'],
  work: ['工作与实习', '职位、组织、任职时间和成果', '职位或角色', '公司或组织'],
  education: ['教育经历', '学校、专业和学位', '学校', '专业与学位'],
  project: ['项目经历', '项目角色、做法和成果', '项目名称', '项目角色'],
  skill: ['技能', '技术、工具和使用场景'],
  portfolio: ['作品与链接', '作品集、代码库和个人网站', '作品名称'],
  certification: ['资格认证', '证书、颁发机构和凭证', '证书名称', '颁发机构'],
  language: ['语言能力', '语言和掌握程度', '语言名称', '掌握程度'],
  course: ['课程', '课程名称、机构和学习成果', '课程名称', '学校或机构'],
  award: ['荣誉奖项', '荣誉、授予方和获奖时间', '奖项名称', '授予方'],
  test: ['测试成绩', '考试、分数和日期', '考试名称', '分数或等级'],
  publication: ['出版作品', '论文、文章和书籍', '作品名称', '出版机构'],
  patent: ['专利发明', '发明名称和公开编号', '发明名称', '专利或公开号'],
  volunteer: ['志愿者经历', '组织、角色和服务成果', '志愿者角色', '组织名称'],
  organization: ['参与组织', '专业协会、社团和角色', '组织名称', '角色'],
  career_break: ['职业间隔期', '间隔起止和说明', '间隔名称'],
  reference: ['推荐材料', '已有的推荐信或证明材料', '材料名称', '提供方'],
  proper_name: ['专名', '原名与确认后的译名'],
} as const
export type Kind = keyof typeof sections
export const core: Kind[] = ['work', 'education', 'project', 'skill']
export const kinds = Object.keys(sections) as Kind[]
export const single = (kind: Kind) => kind === 'identity' || kind === 'summary'

export type Contact = { id: string; label: string; value: string }
export interface Fields {
  nameZh?: string; nameEn?: string; headline?: string; location?: string
  contacts?: Contact[]; links?: Contact[]
  text?: string; title?: string; organization?: string; startMonth?: string; endMonth?: string
  facts?: string[]; url?: string; label?: string; detail?: string
  original?: string; translated?: string; confirmed?: boolean
}
/** 当前资料条目快照，修改和归档时以修订 ID 校验并发。 */
export type Item = { kind: Kind; id: string; revisionId: string; revisionNo: number; data: Fields }
export type Defaults = { name: 'nameZh' | 'nameEn' | 'both'; contactIds: string[]; linkIds: string[] }
export type Profile = { version: number; displayDefaults: Defaults; avatarPhotoId: string | null }
export type Workspace = { profile: Profile; items: Item[] }

export function title(data: Fields) {
  return data.title || data.label || data.nameZh || data.nameEn || data.text || data.original
}

export type Target = { kind: Kind; item?: Item } | { kind: 'defaults'; profile: Profile }
