# Job-Fit v2 松绿暖白

基于 v1 的业务流程，重排 38 张桌面画板与 2 张头像弹窗。在 Penpot 演示模式可从「资料导入与确认」「简历生成与导出」和「投递与面试复盘」开始。

- [Penpot v2 桌面原型](https://design.penpot.app/?screen=workspace&team-id=eefcddd4-c46e-813b-8009-0e1d9fa57fb3&file-id=7d5e2cb5-c062-80eb-8009-0e3aa3ef4b45&page-id=eefcddd4-c46e-813b-8009-0e1df9c5d56e&layout=layers)
- [Penpot v2 流程与规范](https://design.penpot.app/?screen=workspace&team-id=eefcddd4-c46e-813b-8009-0e1d9fa57fb3&file-id=7d5e2cb5-c062-80eb-8009-0e3aa3ef4b45&page-id=79d9814a-66d8-80de-8009-0e25c88c4965&layout=layers)
- [v1 用户流程与状态说明](../README.md)

## 页面布局

| 工作区 | 浏览重点 |
| --- | --- |
| 我的资料 | 已确认经历放在主区，个人信息和默认展示放在侧栏。导入时先选来源，再查看文件和发送范围。候选页并排呈现来源、选用状态和确认操作。 |
| 简历工作台 | 工作台把简历列表放在最近编辑之前。草稿页并排显示文档与对话建议，保留修改前后和出处。核对、定稿、恢复等页面把记录和下一步操作放在独立区域。PDF 保留白色纸张预览，溢出故障与导出检查相邻。 |
| 投递与复盘 | 职位记录按职位、进度和操作列呈现，公司筛选独立。职位详情优先展示面试轮次，复盘页并排显示有出处的问题和下一轮准备。 |
| 更换头像 | 从 Job-Fit 左侧头像图标打开弹窗。原型使用示例头像演示选择、预览与保存。 |

## 配色与组件

| 角色 | 值 | 用途 |
| --- | --- | --- |
| 工作区与表面 | `#F7F5EF`、`#FFFEFA` | 大面积暖白和表单、卡片表面 |
| 导航 | `#EEEEE5`、`#E1ECDE` | 浅色导航和当前项 |
| 主操作与主文字 | `#245641`、`#1F3027` | 确认、保存、生成和主要信息 |
| 辅助文字与边界 | `#536257`、`#D7DED1` | 来源、时间、分隔线 |
| 成功、提醒、错误、信息 | `#246341`、`#754710`、`#952F3C`、`#31576A` | 状态同时给出颜色与可读标签 |

桌面画板沿用 1440 × 960。导航宽度为 216，主要按钮高度为 42。中文用 Noto Sans SC，拉丁字母用 Inter。可等候的操作展示进度或待处理状态，停止时给出原因和继续入口。

Penpot 文件包含 17 个可复用颜色资源，并提供主操作按钮、次要按钮和成功状态 3 个可复用组件。正文、辅助文字、主按钮和状态标签的代表性色对比度均超过 6∶1。

## 参考与取用

- 从 Color Hunt 的近白、鼠尾草与松绿组合提取色相，用更深的颜色承担正文和主操作。[Color Hunt 色板列表](https://colorhunt.co/palettes/nature-sage-green)
- 用 shadcn MCP 检查 Sidebar、Field、Tabs、Dialog、Badge、Table、Alert、Progress、Empty、Avatar 条目。将组件层级、状态和主题角色转成 Penpot 图层与颜色资源。[shadcn MCP](https://ui.shadcn.com/docs/mcp) · [shadcn 主题规范](https://ui.shadcn.com/docs/theming)
- 用 Uiverse 的加载反馈作为进度区参考。Job-Fit 在等待或补查时提供文本和计数。[Uiverse Loaders](https://uiverse.io/loaders)
- 用 21st 的文件上传和数据表格作为资料入口、文件清单和职位表格的参考。[21st 文件上传](https://dev.21st.dev/%40sean0205/components/file-upload/table-upload) · [21st 数据表格](https://dev.21st.dev/%40wensity/components/data-table)

## 关键画板预览

- [S02 导入资料](S02-导入资料.png)
- [S03 核对导入候选](S03-核对导入候选.png)
- [S07 简历草稿](S07-简历草稿.png)
- [S13 PDF 排版预览](S13-PDF排版预览.png)
- [S14 投递与复盘](S14-投递与复盘.png)
- [S18 本轮面试复盘](S18-本轮面试复盘.png)
- [A02 预览新头像](A02-预览新头像.png)

演示使用预置文件、模型响应和头像样例。实际文件操作、数据保存和服务调用由产品实现。
