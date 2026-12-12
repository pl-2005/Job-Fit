(() => {
  const sections = {
    identity: ['个人信息', '姓名、求职标题、所在地和联系方式', ['中文姓名', '英文姓名', '求职标题', '所在地', '联系邮箱', '联系电话']],
    about: ['个人简介', '用一段话概括专业方向和经验', ['简介']],
    work: ['工作与实习', '职位、组织、任职时间和成果', ['职位或角色', '公司或组织', '开始时间', '结束时间', '职责与成果']],
    education: ['教育经历', '学校、专业和学位', ['学校', '专业与学位', '开始时间', '结束时间']],
    projects: ['项目经历', '项目角色、做法和成果', ['项目名称', '项目角色', '开始时间', '结束时间', '项目成果', '项目链接']],
    skills: ['技能', '技术、工具和使用场景', ['技能名称', '使用场景']],
    portfolio: ['作品与链接', '作品集、代码库和个人网站', ['作品名称', '作品链接', '说明']],
    certificates: ['资格认证', '证书、颁发机构和凭证', ['证书名称', '颁发机构', '取得时间', '凭证链接']],
    languages: ['语言能力', '语言和掌握程度', ['语言名称', '掌握程度']],
    courses: ['课程', '课程名称、机构和学习成果', ['课程名称', '学校或机构', '完成时间', '学习成果']],
    awards: ['荣誉奖项', '荣誉、授予方和获奖时间', ['奖项名称', '授予方', '取得时间', '说明']],
    scores: ['测试成绩', '考试、分数和日期', ['考试名称', '分数或等级', '取得时间']],
    publications: ['出版作品', '论文、文章和书籍', ['作品名称', '出版机构', '发布时间', '作品链接']],
    patents: ['专利发明', '发明名称和公开编号', ['发明名称', '专利或公开号', '公开时间', '凭证链接']],
    volunteer: ['志愿者经历', '组织、角色和服务成果', ['志愿者角色', '组织名称', '开始时间', '结束时间', '服务成果']],
    organizations: ['参与组织', '专业协会、社团和角色', ['组织名称', '角色', '开始时间', '结束时间', '说明']],
    break: ['职业间隔期', '间隔起止和说明', ['间隔名称', '开始时间', '结束时间', '说明']],
    references: ['推荐材料', '已有的推荐信或证明材料', ['材料名称', '提供方', '材料链接', '说明']],
  };
  const core = ['work', 'education', 'projects', 'skills'];
  const optional = Object.keys(sections).slice(6);
  const sample = {
    identity: [['林晓', 'Xiao Lin', '后端开发方向', '', 'xiao@example.com', '']],
    about: [['关注后端服务与数据处理，有订单事件消费与库存告警实践。']],
    work: [['订单事件处理服务', '后端开发实习', '', '', '消费幂等与监控']],
    education: [['软件工程本科', '软件工程', '2022-09', '2026-06']],
    projects: [['库存预警平台', '告警接入与库存聚合', '2025-03', '2025-07', '使用 SQL 聚合库存数据，接入缺货企微告警。']],
    skills: [['Java'], ['Spring Boot'], ['SQL']],
  };
  const palette = {
    light: {panel:'#FFFFFF', border:'#D9D9D9', divider:'#F0F0F0', text:'#262626', secondary:'#595959', primary:'#0958D9', tint:'#E6F4FF', button:'#0958D9', success:'#237804', successBg:'#F6FFED'},
    dark: {panel:'#1F1F1F', border:'#424242', divider:'#303030', text:'#E8E8E8', secondary:'#B5B5B5', primary:'#91CAFF', tint:'#112D4E', button:'#1668DC', success:'#B7EB8F', successBg:'#162312'},
  };

  function layout(d, state, savedAvatar, avatarSummary = '后端开发方向') {
    const {box, label, button, row, empty, c} = d;
    const summary = (key, empty) => state[key]?.[0]?.[0] || empty;
    button('导入资料', 1296, 108, 42, 42, 'import', 'default', 'upload');
    button('添加板块', 1350, 108, 42, 42, 'catalog', 'primary', 'add');
    label('经历与能力', 252, 200, 19, 700);
    label('个人档案', 1000, 200, 19, 700);
    core.forEach((key, index) => {
      const [title, description] = sections[key];
      const y = 237 + index * 104;
      const entries = state[key] || [];
      const main = key === 'skills' ? entries.map(entry => entry[0]).join('、') : summary(key, description);
      row(title, 252, y, 724, 92, key);
      label(title, 274, y + 12, 16, 700);
      label(short(main, 34), 274, y + 43, 14, 500, c.secondary);
      if (entries.length) {
        label(entries.length + ' 项', 814, y + 36, 13, 500, c.secondary);
      }
    });
    row('编辑个人信息', 1000, 237, 392, 142, 'identity');
    label('个人信息', 1020, 251, 16, 700);
    label(short(summary('identity', '待填写'), 16), 1020, 281, 17, 650);
    label(short(state.identity?.[0]?.[2] || avatarSummary, 26), 1020, 310, 13, 500, c.secondary);
    label(short(state.identity?.[0]?.[4] || '联系邮箱待填写', 33), 1020, 334, 13, 500, c.secondary);

    row('编辑个人简介', 1000, 393, 392, 114, 'about');
    label('个人简介', 1020, 406, 16, 700);
    const introduction = summary('about', '可填写专业方向与求职相关经验。');
    label(short(introduction, 24, false), 1020, 441, 13, 500, c.secondary);
    if (introduction.length > 24) label(short(introduction.slice(24), 24), 1020, 462, 13, 500, c.secondary);

    box('简历展示默认值卡片', 1000, 521, 392, 172);
    label('简历展示默认值', 1020, 535, 16, 700);
    label('新建简历时带入，可在岗位内调整。', 1020, 566, 13, 500, c.secondary);
    box('分隔线', 1020, 599, 352, 1, c.divider, 0);
    label('电话、邮箱', 1020, 613, 14);
    label('显示', 1322, 613, 13, 600, c.success);
    label('作品链接', 1020, 649, 14);
    label('隐藏', 1322, 649, 13, 500, c.secondary);

    label('补充资料', 252, 663, 19, 700);
    const active = optional.filter(key => state[key]?.length);
    if (!active.length) {
      box('补充资料空状态', 252, 700, 724, 120);
      empty('folder', '暂无补充资料，可添加作品、证书或语言能力。', 252, 705, 724, 58);
      button('添加板块', 595, 771, 38, 36, 'catalog', 'default', 'add');
    } else {
      box('补充资料板块区', 252, 700, 724, 104);
      active.slice(0, 6).forEach((key, index) => {
        button(sections[key][0] + ' · ' + state[key].length, 270 + index % 3 * 230,
          709 + Math.floor(index / 3) * 42, 212, 36, key);
      });
      if (active.length > 6) button('查看全部板块', 832, 650, 144, 38, 'catalog', 'link');
    }
    row('管理照片', 1000, 707, 392, 96, 'photos');
    label('个人照片', 1020, 722, 16, 700);
    label('管理头像和简历可用的个人寸照。', 1020, 752, 13, 400, c.secondary);
    if (savedAvatar) {
      box('头像更新反馈', 252, 830, 724, 50, c.successBg, 8);
      label('头像已更新', 274, 844, 14, 600, c.success);
    }
  }

  function short(value, length, ellipsis = true) {
    const line = value.replace(/\s+/gu, ' ');
    return line.length > length ? line.slice(0, length) + (ellipsis ? '…' : '') : line;
  }

  const design = {sections, core, optional, sample, palette, layout};
  if (typeof module !== 'undefined' && module.exports) module.exports = design;
  else window.jobFitProfileDesign = design;
})();
