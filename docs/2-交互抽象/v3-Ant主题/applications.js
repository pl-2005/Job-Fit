(() => {
  const statuses = { pending: '未投递', submitted: '已投递', interviewing: '面试中', offer: '已获 Offer', rejected: '未通过', withdrawn: '已撤回' };
  const mediaTypes = { text: '文本', image: '图片', audio: '音频', video: '视频' };
  const finalizedResumes = window.jobFitScreens.S11.finalizedFiles;
  const storageKey = 'jobfit-v3-applications';
  const samples = [
    {
      id: 'backend', company: '星河科技', name: '后端开发工程师', city: '上海', status: 'interviewing',
      url: 'https://jobs.example.com/backend', description: '负责订单服务、告警与监控。',
      submissions: [
        { id: 'sub-1', date: '2026-12-01', channel: '内推', versions: ['中文 Word v2'] },
        { id: 'sub-2', date: '2026-12-04', channel: '官网', versions: ['中文 PDF v1', 'English Word v1'] },
      ],
      rounds: [
        { id: 'r1', name: '技术面', date: '2026-12-03', format: '线上', result: '通过', records: [
          { id: 'technical-audio', type: 'audio', name: 'technical-round.m4a', state: '已整理' },
          { id: 'technical-text', type: 'text', name: '技术面补充笔记', state: '已整理' },
        ], reviewItems: [
          { question: '消息重复消费时如何处理？', answer: '我给每笔业务操作设置幂等键，再用数据库唯一约束防止重复写入。',
            evaluation: '说明了防重机制，可以继续交代并发和写入失败的处理。',
            suggestion: '使用事件 ID 和操作类型生成幂等键。在同一个事务内登记消费记录并执行业务更新，提交后再确认消息。' },
          { question: '如果订单处理失败呢？', answer: '先回滚数据库事务，再由消息队列重新投递。',
            evaluation: '回答涵盖回滚与重投递，可以补充重试上限和失败定位。',
            suggestion: '区分临时故障与不可重试错误。对临时故障退避重试，超过上限进入死信队列，同时保留事件 ID 用于定位与补偿。' },
          { question: '告警触发后，如何排查消费积压？', answer: '我会先查看消费延迟、生产速率和消费者错误日志。',
            evaluation: '排查方向明确，可以进一步描述如何确认瓶颈并验证恢复。',
            suggestion: '先看各分区积压和生产消费速率，再检查慢处理、重试和消费者负载。修复后观察积压回落和延迟是否恢复。' },
        ] },
        { id: 'r2', name: 'AI 面', date: '2026-12-04', format: '异步录制', result: '待反馈', records: [
          { id: 'ai-video', type: 'video', name: 'ai-round.mp4', state: '已整理' },
        ], reviewItems: [
          { question: '如何设计失败重试？', answer: '我会按错误类型决定是否重试，并设置最大次数。',
            evaluation: '覆盖了异常分类和次数限制，可以说明退避策略和幂等要求。',
            suggestion: '只重试临时故障，使用带随机抖动的指数退避，给操作设置幂等键，并记录最终失败。' },
        ] },
        { id: 'r3', name: 'HR 面', date: '2026-12-06', format: '线下', result: '待反馈', records: [] },
      ],
    },
    {
      id: 'data', company: '星河科技', name: '数据平台开发', city: '杭州', status: 'submitted',
      description: '建设离线数仓和可观测性指标。',
      submissions: [{ id: 'data-sub', date: '2026-12-05', channel: '内推', file: '数据平台开发_中文版.docx' }],
      rounds: [],
    },
    { id: 'analytics', company: '原点数据', name: '数据分析师', city: '上海', status: 'pending', submissions: [], rounds: [] },
  ];
  let jobs = samples;
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    if (Array.isArray(saved) && saved.length) jobs = saved;
  } catch {}
  const titles = { S14: '投递与复盘', S18: '面试复盘', S29: '添加职位' };
  const parents = { S15: 'S14', S18: 'S15', S29: 'S14' };
  const views = new Set(['S14', 'S15', 'S18', 'S29']);
  let company = jobs[0].company;
  let filter = '';

  function context() {
    const [, query] = location.hash.split('?');
    const params = new URLSearchParams(query);
    const job = jobs.find(item => item.id === params.get('job')) || jobs[0];
    const round = job.rounds.find(item => item.id === params.get('round')) || job.rounds[0];
    return { job, round };
  }

  function address(key, job, round) {
    const params = new URLSearchParams();
    if (job) params.set('job', job.id);
    if (round) params.set('round', round.id);
    return '#' + key + (params.size ? '?' + params : '');
  }

  function element(tag, content = '', className = '') {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = content;
    return node;
  }

  function button(label, action, style = '') {
    const node = element('button', label, 'job-action ' + style);
    node.type = 'button';
    node.addEventListener('click', action);
    return node;
  }

  function link(label, href, style = '') {
    const node = element('a', label, 'job-action ' + style);
    node.href = href;
    return node;
  }

  function panel(title, ...actions) {
    const card = element('section', '', 'job-card');
    const head = element('header', '', 'job-head');
    head.append(element('h2', title), ...actions);
    card.append(head);
    return card;
  }

  function row(title, subtitle, ...actions) {
    const item = element('li', '', 'job-row');
    const summary = actions[0]?.classList.contains('job-row-action') ? actions.shift() : element('div');
    summary.classList.add('job-summary');
    summary.append(element('strong', title), element('small', subtitle));
    item.append(summary, ...actions);
    return item;
  }

  function list(card, rows, empty) {
    if (!rows.length) {
      card.append(window.jobFitEmptyState('file', empty));
      return;
    }
    const ul = element('ul', '', 'job-list');
    ul.append(...rows);
    card.append(ul);
  }

  function tag(label, tone) {
    const node = element('span', label, 'job-tag');
    node.dataset.tone = tone;
    return node;
  }

  function statusPicker(job, refresh) {
    const control = element('details', '', 'job-status');
    control.name = 'job-status';
    const trigger = element('summary');
    const label = tag(statuses[job.status], job.status);
    label.append(element('span', '⌄', 'job-tag-arrow'));
    trigger.append(label);
    trigger.setAttribute('aria-label', job.name + '投递状态，' + statuses[job.status] + '，选择新状态');
    const menu = element('div', '', 'job-status-menu');
    menu.append(element('span', '投递状态', 'job-status-caption'));
    for (const [value, name] of Object.entries(statuses)) {
      const option = button('', () => {
        job.status = value;
        persist();
        refresh();
        [...document.querySelectorAll('.job-status summary')].find(item => item.dataset.job === job.id)?.focus();
      });
      option.append(tag(name, value));
      if (job.status === value) {
        option.setAttribute('aria-current', 'true');
        option.append(element('span', '✓'));
      }
      menu.append(option);
    }
    trigger.dataset.job = job.id;
    control.addEventListener('keydown', event => {
      if (event.key === 'Escape' && control.open) {
        control.open = false;
        trigger.focus();
      }
    });
    control.addEventListener('focusout', event => {
      if (!control.contains(event.relatedTarget)) control.open = false;
    });
    control.append(trigger, menu);
    return control;
  }

  function persist() {
    try { localStorage.setItem(storageKey, JSON.stringify(jobs)); return true; }
    catch { return false; }
  }

  function field(name, label, options = {}) {
    const wrap = element('label', label, 'job-field');
    const input = element(options.choices ? 'select' : options.multiline ? 'textarea' : 'input');
    input.name = name;
    if (input.tagName === 'INPUT') input.type = options.type || 'text';
    if (options.accept) input.accept = options.accept;
    if (options.choices) {
      for (const [value, text] of Object.entries(options.choices)) {
        const option = element('option', text);
        option.value = value;
        input.append(option);
      }
    }
    if (options.value !== undefined) input.value = options.value;
    input.required = Boolean(options.required);
    if (options.max) input.maxLength = options.max;
    wrap.append(input);
    return wrap;
  }

  function form(title, fields, save, remove) {
    const dialog = element('dialog', '', 'job-dialog');
    dialog.setAttribute('aria-label', title);
    const body = element('form');
    const head = element('header', '', 'job-dialog-head');
    const close = window.jobFitIconControl(button('关闭', () => dialog.close(), 'job-link'), 'close');
    close.setAttribute('aria-label', '关闭');
    head.append(element('h2', title), close);
    const footer = element('footer');
    if (remove) footer.append(window.jobFitIconControl(button('删除', () => {
      if (!window.confirm('确认删除这条记录？')) return;
      dialog.close();
      remove();
    }, 'job-danger'), 'remove'));
    const submit = element('button', '保存', 'job-action job-primary');
    submit.type = 'submit';
    footer.append(button('取消', () => dialog.close()), submit);
    body.append(head, ...fields, footer);
    body.addEventListener('submit', event => {
      event.preventDefault();
      const data = new FormData(body);
      dialog.close();
      save(data);
    });
    dialog.append(body);
    document.body.append(dialog);
    dialog.addEventListener('close', () => dialog.remove(), { once: true });
    dialog.showModal();
  }

  function values(data, ...keys) {
    return Object.fromEntries(keys.map(key => [key, String(data.get(key) || '').trim()]));
  }

  function saveItem(items, current, data, refresh) {
    if (current) Object.assign(current, data);
    else items.push({ id: crypto.randomUUID(), ...data });
    persist();
    refresh();
  }

  function removeItem(items, current, refresh) {
    items.splice(items.indexOf(current), 1);
    persist();
    refresh();
  }

  function resumePicker(selected) {
    const field = element('div', '', 'job-field');
    const label = element('span', '关联已定稿简历');
    label.id = 'job-resume-label';
    const dropdown = element('details', '', 'job-resume-picker');
    const trigger = element('summary');
    trigger.setAttribute('aria-labelledby', 'job-resume-label job-resume-selection');
    const selection = element('span', '', 'job-resume-selection');
    selection.id = 'job-resume-selection';
    trigger.append(selection, element('span', '⌄', 'job-tag-arrow'));
    const options = element('div', '', 'job-resume-options');
    options.setAttribute('role', 'group');
    options.setAttribute('aria-labelledby', label.id);
    function reflectSelection() {
      const checked = [...options.querySelectorAll('input:checked')];
      selection.replaceChildren(...checked.map(input => element('span', input.dataset.label, 'job-resume-chip')));
      if (!checked.length) selection.textContent = '选择定稿文件，可多选';
      selection.classList.toggle('placeholder', !checked.length);
    }
    for (const resume of finalizedResumes) {
      const option = element('label');
      const input = element('input');
      input.type = 'checkbox';
      input.name = 'resumeIds';
      input.value = resume.id;
      input.checked = selected.has(resume.id);
      input.dataset.label = resume.label;
      const copy = element('span', resume.label);
      copy.append(element('small', resume.file));
      option.append(input, copy);
      options.append(option);
    }
    options.addEventListener('change', reflectSelection);
    dropdown.addEventListener('focusout', event => {
      if (!dropdown.contains(event.relatedTarget)) dropdown.open = false;
    });
    dropdown.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || !dropdown.open) return;
      event.preventDefault();
      event.stopPropagation();
      dropdown.open = false;
      trigger.focus();
    });
    dropdown.append(trigger, options);
    field.append(label, dropdown);
    reflectSelection();
    return field;
  }

  function submissionResumes(item) {
    return finalizedResumes.filter(resume => item.resumeIds?.includes(resume.id) || item.versions?.includes(resume.label));
  }

  function editSubmission(job, current, refresh) {
    const item = current || {};
    const selection = new Set(submissionResumes(item).map(resume => resume.id));
    form(current ? '编辑投递记录' : '记录投递', [
      field('date', '投递日期', { type: 'date', value: item.date, required: true }),
      field('channel', '渠道', { value: item.channel, required: true, max: 40 }),
      resumePicker(selection),
      field('notes', '备注', { value: item.notes, multiline: true, max: 400 }),
    ], data => {
      if (!current && job.status === 'pending') job.status = 'submitted';
      saveItem(job.submissions, current, {
        ...values(data, 'date', 'channel', 'notes'),
        resumeIds: data.getAll('resumeIds'),
        versions: item.versions?.filter(label => !finalizedResumes.some(resume => resume.label === label)),
      }, refresh);
    }, current && (() => removeItem(job.submissions, current, refresh)));
  }

  function editRound(job, current, refresh) {
    const item = current || {};
    form(current ? '编辑面试轮次' : '新增面试轮次', [
      field('name', '面试类型（可用顿号分隔）', { value: item.name, required: true, max: 30 }),
      field('date', '面试日期', { type: 'date', value: item.date, required: true }),
      field('format', '面试形式', { value: item.format, choices: { '线上': '线上', '线下': '线下', '异步录制': '异步录制' } }),
      field('result', '面试结果', { value: item.result, choices: { '待反馈': '待反馈', '通过': '通过', '未通过': '未通过' } }),
      field('feedback', '反馈', { value: item.feedback, multiline: true, max: 400 }),
    ], data => saveItem(job.rounds, current, {
      ...values(data, 'name', 'date', 'format', 'result', 'feedback'), records: item.records || [],
    }, refresh), current && !current.records.length && !current.reviewItems?.length && (() => removeItem(job.rounds, current, refresh)));
  }

  function heading(title, ...actions) {
    const head = element('div', '', 'job-page-head');
    head.append(element('h1', title), ...actions);
    return head;
  }

  function dashboard(root, refresh) {
    const companies = [...new Set(jobs.map(job => job.company))];
    const companyPanel = panel('公司');
    const search = element('div', '', 'job-field job-company-search');
    const companyQuery = element('input');
    companyQuery.type = 'search';
    companyQuery.name = 'company-search';
    companyQuery.placeholder = '查找公司';
    companyQuery.setAttribute('aria-label', '查找公司');
    search.append(companyQuery, window.jobFitActionIcon('search'));
    const companyList = element('div', '', 'job-company-list');
    function renderCompanies(query = '') {
      companyList.replaceChildren(...companies.filter(name => name.includes(query)).map(name => {
        const pick = button('', () => { company = name; refresh(); });
        pick.append(element('strong', name), element('small', jobs.filter(job => job.company === name).length + ' 个职位'));
        pick.setAttribute('aria-pressed', String(company === name));
        return pick;
      }));
      if (!companyList.children.length) companyList.append(window.jobFitEmptyState('file', '暂无匹配的公司。'));
    }
    companyQuery.addEventListener('input', () => renderCompanies(companyQuery.value.trim()));
    renderCompanies();
    companyPanel.append(search, companyList);
    const companyJobs = panel(company);
    const filters = element('div', '', 'job-filters');
    for (const [key, name] of [['', '全部进度'], ...Object.entries(statuses)]) {
      const choice = button(name, () => {
        filter = key;
        refresh();
        document.querySelector('.job-filters [aria-pressed="true"]')?.focus();
      });
      choice.setAttribute('aria-pressed', String(filter === key));
      filters.append(choice);
    }
    companyJobs.append(filters);
    const found = jobs.filter(job => job.company === company && (!filter || job.status === filter));
    list(companyJobs, found.map(job => row(job.name,
      [job.city, job.submissions.length + ' 次投递', job.rounds.length + ' 轮面试'].filter(Boolean).join(' · '),
      link('', address('S15', job), 'job-row-action'), statusPicker(job, refresh)
    )), '暂无符合条件的职位。');
    const grid = element('div', '', 'job-grid job-dashboard');
    grid.append(companyJobs, companyPanel);
    root.append(heading('投递与复盘', window.jobFitIconControl(link('添加职位', '#S29', 'job-primary'), 'add')), grid);
  }

  function jobFields(job = {}) {
    return [
      field('company', '公司名称', { value: job.company || company, required: true, max: 50 }),
      field('name', '职位名称', { value: job.name, required: true, max: 50 }),
      field('city', '地点', { value: job.city, max: 30 }),
      field('url', '岗位链接', { value: job.url, type: 'url' }),
      field('description', '岗位描述', { value: job.description, multiline: true, max: 2000 }),
    ];
  }

  function detail(root, job, refresh) {
    const head = heading(job.name, statusPicker(job, refresh));
    head.classList.add('job-detail-heading');
    root.append(head);
    const about = panel('职位信息', window.jobFitIconControl(button('编辑职位', () => form('编辑职位', jobFields(job), data => {
      saveItem(jobs, job, values(data, 'company', 'name', 'city', 'url', 'description'), refresh);
    }), 'job-link'), 'edit'));
    about.append(element('p', [job.company, job.city].filter(Boolean).join(' · '), 'job-meta'));
    if (job.description) about.append(element('p', job.description));
    if (/^https?:\/\//i.test(job.url || '')) {
      const posting = link('职位原文', job.url, 'job-link');
      posting.target = '_blank';
      posting.rel = 'noopener';
      about.append(posting);
    }
    const submissions = panel('投递记录', window.jobFitIconControl(button('记录投递', () => editSubmission(job, null, refresh)), 'add'));
    list(submissions, [...job.submissions].sort((a, b) => b.date.localeCompare(a.date)).map(item => row(
      item.date + ' · ' + item.channel, [...new Set([
        ...submissionResumes(item).map(resume => resume.label), ...(item.versions || []), item.file, item.notes,
      ].filter(Boolean))].join(' / '),
      button('', () => editSubmission(job, item, refresh), 'job-row-action')
    )), '暂无投递记录。');
    const reviewLink = link('面试复盘', address('S18', job, job.rounds[0]), 'job-link');
    const rounds = panel('面试轮次', ...(job.rounds.length ? [reviewLink] : []),
      window.jobFitIconControl(button('新增面试轮次', () => editRound(job, null, refresh)), 'add'));
    list(rounds, job.rounds.map((item, index) => row(
      '第 ' + (index + 1) + ' 轮 · ' + item.name,
      [item.date, item.format, item.records.length + ' 条复盘记录', item.feedback].filter(Boolean).join(' / '),
      button('', () => editRound(job, item, refresh), 'job-row-action'),
      tag(item.result, item.result === '通过' ? 'offer' : item.result === '未通过' ? 'rejected' : 'neutral')
    )), '暂无面试轮次，添加轮次后即可进入复盘。');
    const grid = element('div', '', 'job-grid');
    grid.append(submissions, rounds);
    root.append(about, grid);
  }

  const textFile = /\.(txt|md|csv|log|json|srt|vtt)$/i;
  const mediaExtensions = {
    image: /\.(png|jpe?g|webp|gif|bmp|heic|avif)$/i,
    audio: /\.(mp3|m4a|wav|aac|flac|ogg|opus)$/i,
    video: /\.(mp4|mov|webm|mkv|avi|m4v)$/i,
  };
  const supportedFiles = 'text/plain,text/markdown,text/csv,.txt,.md,.csv,.log,.json,.srt,.vtt,image/*,audio/*,video/*';

  function sourceType(file) {
    if (textFile.test(file.name) || file.type.startsWith('text/')) return 'text';
    return Object.keys(mediaExtensions).find(type => file.type.startsWith(type + '/') || mediaExtensions[type].test(file.name));
  }

  let sourceDatabase;
  function openSources() {
    if (!sourceDatabase) {
      sourceDatabase = new Promise((resolve, reject) => {
        const request = indexedDB.open('jobfit-interview-sources', 1);
        request.onupgradeneeded = () => request.result.createObjectStore('files');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      }).catch(error => {
        sourceDatabase = undefined;
        throw error;
      });
    }
    return sourceDatabase;
  }

  async function accessSources(mode, operation) {
    const db = await openSources();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction('files', mode);
      const request = operation(transaction.objectStore('files'));
      transaction.oncomplete = () => resolve(request?.result);
      transaction.onabort = () => reject(transaction.error);
    });
  }

  function sourceGroups(container, records, renderRecord) {
    for (const [type, title] of Object.entries(mediaTypes)) {
      const groupRecords = records.filter(record => record.type === type);
      if (!groupRecords.length) continue;
      const group = element('section', '', 'review-source-group');
      group.append(element('h3', title), ...groupRecords.map(renderRecord));
      container.append(group);
    }
  }

  const reviewFields = {
    question: '面试官问题', answer: '我的回答', evaluation: 'AI 评价', suggestion: 'AI 建议回答',
  };
  const reviewLabels = {
    面试管问题: 'question', 面试官问题: 'question', 问题: 'question', 问: 'question',
    我的回答: 'answer', 回答: 'answer', 答: 'answer', AI评价: 'evaluation', AI建议回答: 'suggestion',
  };

  function organizeTranscript(transcript) {
    const labels = /^(?:【(面试管问题|面试官问题|问题|问|我的回答|回答|答|AI\s*评价|AI\s*建议回答)】\s*[:：]?|(面试管问题|面试官问题|问题|问|我的回答|回答|答|AI\s*评价|AI\s*建议回答)\s*[:：])\s*(.*)$/iu;
    const items = [];
    let current;
    let active;
    for (const line of transcript.split(/\r?\n/u).map(line => line.trim()).filter(Boolean)) {
      const match = line.match(labels);
      const key = match ? reviewLabels[(match[1] || match[2]).toUpperCase().replace(/\s/gu, '')] : undefined;
      const questionLine = !key && /[?？]$/u.test(line) &&
        (!current || active === 'answer' || (active === 'question' && /[?？]$/u.test(current.question)));
      if (key === 'question' || questionLine) {
        current = {question: match ? match[3] : line};
        items.push(current);
        active = 'question';
      } else if (current && key) {
        current[key] = match[3];
        active = key;
      } else if (current) {
        if (active === 'question' && /[?？]$/u.test(current.question)) active = 'answer';
        current[active] = [current[active], line].filter(Boolean).join('\n');
      }
    }
    return items.filter(item => item.question.trim()).slice(0, 20);
  }

  function roundReviewItems(round) {
    if (Array.isArray(round.reviewItems)) return round.reviewItems;
    round.reviewItems = round.records.flatMap(record => {
      if (record.state !== '已整理') return [];
      const recovered = organizeTranscript(record.transcript || '');
      if (recovered.length) return recovered;
      return (record.sources || []).map(([, question]) => ({question})).filter(item => item.question);
    });
    for (const record of round.records) delete record.sources;
    persist();
    return round.reviewItems;
  }

  function reviewCard(review) {
    const item = element('li', '', 'review-result');
    const details = element('dl');
    const placeholders = {answer: '未识别到回答', evaluation: '待生成', suggestion: '待生成'};
    for (const [key, label] of Object.entries(reviewFields)) {
      const field = element('div', '', 'review-field review-' + key);
      field.append(element('dt', label), element('dd', review[key] || placeholders[key], review[key] ? '' : 'review-missing'));
      details.append(field);
    }
    item.append(details);
    return item;
  }

  function roundFiles(round, onResultsChanged) {
    const dialog = element('dialog', '', 'job-dialog review-files');
    dialog.ariaLabel = '本轮文件';
    const picker = element('input');
    picker.type = 'file';
    picker.accept = supportedFiles;
    picker.multiple = true;
    picker.hidden = true;
    const upload = window.jobFitIconControl(button('上传文件', () => picker.click()), 'upload');
    const close = window.jobFitIconControl(button('关闭', () => dialog.close(), 'job-link'), 'close');
    const fileHeader = element('header', '', 'job-dialog-head');
    fileHeader.append(element('h2', '本轮文件'), upload, close);
    const fileList = element('div');
    const status = element('p', '', 'job-meta review-status');
    status.setAttribute('role', 'status');
    const selected = new Set();
    let busy = false;
    const organize = button('整理所选文件', organizeSelected, 'job-primary');
    const count = element('span', '', 'job-meta');
    const actions = element('div', '', 'review-actions');
    actions.append(count, organize);
    dialog.append(fileHeader, picker, fileList, actions, status);

    function updateSelection() {
      count.textContent = '已选 ' + selected.size + ' 个';
      organize.disabled = busy || !selected.size;
      upload.disabled = busy;
    }

    function showFile(record) {
      const line = element('div', '', 'review-file-row');
      const label = element('label');
      const checkbox = element('input');
      checkbox.type = 'checkbox';
      checkbox.checked = selected.has(record.id);
      checkbox.disabled = busy;
      checkbox.addEventListener('change', () => {
        if (checkbox.checked) selected.add(record.id);
        else selected.delete(record.id);
        updateSelection();
      });
      const title = element('strong', record.name);
      title.title = record.name;
      label.append(checkbox, title, tag(record.state || '待整理', record.state === '已整理' ? 'offer' : 'neutral'));
      line.append(label);
      if (record.blobId) {
        const download = window.jobFitIconControl(button('下载 ' + record.name, async () => {
          try {
            const file = await accessSources('readonly', store => store.get(record.blobId));
            if (!file) throw Error('File unavailable');
            const url = URL.createObjectURL(file);
            const anchor = element('a');
            anchor.href = url;
            anchor.download = record.name;
            anchor.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
          } catch { status.textContent = '无法读取原文件。'; }
        }, 'job-link'), 'download');
        line.append(download);
      }
      const remove = window.jobFitIconControl(button('移除 ' + record.name, () => removeSource(record), 'job-link'), 'remove');
      remove.disabled = busy;
      line.append(remove);
      return line;
    }

    function render() {
      fileList.replaceChildren();
      if (round.records.length) sourceGroups(fileList, round.records, showFile);
      else fileList.append(window.jobFitEmptyState('file', '暂无文件，点击上传图标添加。'));
      updateSelection();
    }

    async function runWork(action, message) {
      if (busy) return;
      busy = true;
      status.textContent = message;
      render();
      try { status.textContent = await action(); }
      catch { status.textContent = '操作未完成，请重试。'; }
      finally { busy = false; render(); }
    }

    picker.addEventListener('change', () => {
      const picked = [...picker.files];
      picker.value = '';
      if (!picked.length) return;
      runWork(async () => {
        const pending = picked.map(file => ({file, type: sourceType(file)})).filter(item => item.type);
        if (!pending.length) return '所选文件格式不受支持。';
        const added = pending.map(({file, type}) => {
          const id = crypto.randomUUID();
          return {id, blobId: id, name: file.name, type, state: '待整理'};
        });
        await accessSources('readwrite', store => pending.forEach(({file}, index) => store.put(file, added[index].blobId)));
        round.records.push(...added);
        if (!persist()) {
          round.records.splice(-added.length);
          await accessSources('readwrite', store => added.forEach(record => store.delete(record.blobId)));
          return '浏览器无法保存本轮文件。';
        }
        added.forEach(record => selected.add(record.id));
        return '已上传并勾选 ' + added.length + ' 个文件。' +
          (picked.length > added.length ? '已跳过不支持的格式。' : '');
      }, '正在保存文件…');
    });

    function organizeSelected() {
      runWork(async () => {
        const batch = round.records.filter(record => selected.has(record.id));
        const changes = await Promise.all(batch.map(async record => {
          if (record.state === '已整理') return {state: record.state, items: []};
          const original = record.blobId ? await accessSources('readonly', store => store.get(record.blobId)) : null;
          if (record.blobId && !original) throw Error('File unavailable');
          const limit = 20000;
          const transcript = record.transcript || (record.type === 'text' && original ? await original.slice(0, limit).text() : '');
          if (!transcript && record.type !== 'text') return {state: '待模型识别', items: []};
          const items = organizeTranscript(transcript);
          return {state: items.length ? '已整理' : '未识别到问答', items};
        }));
        const previous = batch.map(record => record.state);
        const priorItems = round.reviewItems;
        const keyFor = item => JSON.stringify(Object.keys(reviewFields).map(key => item[key] || ''));
        const existing = new Set(priorItems.map(keyFor));
        const added = changes.flatMap(change => change.items).filter(item => {
          const key = keyFor(item);
          if (existing.has(key)) return false;
          existing.add(key);
          return true;
        });
        round.reviewItems = [...priorItems, ...added];
        batch.forEach((record, index) => { record.state = changes[index].state; });
        if (!persist()) {
          round.reviewItems = priorItems;
          batch.forEach((record, index) => { record.state = previous[index]; });
          return '整理结果暂时无法保存。';
        }
        onResultsChanged();
        const awaiting = batch.filter(record => record.state === '待模型识别').length;
        const unreadable = batch.filter(record => record.state === '未识别到问答').length;
        if (added.length && !awaiting && !unreadable) dialog.close();
        return '新增 ' + added.length + ' 道面试题。' + (awaiting ? awaiting + ' 个文件待模型识别。' : '') +
          (unreadable ? unreadable + ' 个文件未识别到问答。' : '');
      }, '正在整理所选文件…');
    }

    function removeSource(record) {
      if (!confirm('移除原文件「' + record.name + '」？已整理的问答会保留。')) return;
      runWork(async () => {
        const index = round.records.indexOf(record);
        round.records.splice(index, 1);
        if (!persist()) {
          round.records.splice(index, 0, record);
          return '浏览器无法保存修改。';
        }
        selected.delete(record.id);
        if (record.blobId) await accessSources('readwrite', store => store.delete(record.blobId));
        return '已移除文件。';
      }, '正在移除文件…');
    }

    render();
    return dialog;
  }

  function review(root, job, round) {
    root.append(heading('面试复盘'));
    if (!round) {
      const card = panel('面试轮次');
      list(card, [], '暂无面试轮次，请先在职位的面试轮次板块中添加。');
      root.append(card);
      return;
    }
    const tablist = element('div', '', 'job-tabs');
    tablist.setAttribute('role', 'tablist');
    tablist.setAttribute('aria-label', '面试轮次');
    const tabs = job.rounds.map((item, index) => {
      const tab = link('第 ' + (index + 1) + ' 轮 · ' + item.name, address('S18', job, item));
      tab.id = 'job-round-' + item.id;
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-controls', 'job-round-records');
      tab.setAttribute('aria-selected', String(item === round));
      tab.tabIndex = item === round ? 0 : -1;
      return tab;
    });
    tablist.append(...tabs);
    tablist.addEventListener('keydown', event => {
      const index = tabs.indexOf(event.target);
      if (index < 0) return;
      const next = {
        ArrowLeft: (index - 1 + tabs.length) % tabs.length,
        ArrowRight: (index + 1) % tabs.length,
        Home: 0, End: tabs.length - 1,
      }[event.key];
      if (next === undefined || next === index) return;
      event.preventDefault();
      focusRoundTab = true;
      tabs[next].click();
    });
    roundReviewItems(round);
    const resultList = element('ul', '', 'review-results');
    function renderResults() {
      resultList.replaceChildren(...round.reviewItems.map(reviewCard));
      if (!round.reviewItems.length) {
        const placeholder = element('li');
        placeholder.append(window.jobFitEmptyState('file', '暂无整理结果'));
        resultList.append(placeholder);
      }
    }
    const files = roundFiles(round, renderResults);
    const openFiles = window.jobFitIconControl(button('本轮文件', () => files.showModal()), 'add');
    openFiles.setAttribute('aria-haspopup', 'dialog');
    const cards = panel('整理结果', openFiles);
    cards.classList.add('review-workspace');
    cards.append(resultList, files);
    renderResults();
    cards.id = 'job-round-records';
    cards.setAttribute('role', 'tabpanel');
    cards.setAttribute('aria-labelledby', 'job-round-' + round.id);
    cards.tabIndex = 0;
    root.append(tablist, cards);
    if (focusRoundTab) {
      focusRoundTab = false;
      requestAnimationFrame(() => tabs[job.rounds.indexOf(round)].focus());
    }
  }

  function addJob(root) {
    const card = panel('职位信息');
    const editor = element('form', '', 'job-add-form');
    const save = element('button', '保存职位', 'job-action job-primary');
    save.type = 'submit';
    editor.append(...jobFields(), save);
    editor.addEventListener('submit', event => {
      event.preventDefault();
      const job = {
        id: crypto.randomUUID(), ...values(new FormData(editor), 'company', 'name', 'city', 'url', 'description'),
        status: 'pending', submissions: [], rounds: [],
      };
      jobs.push(job);
      company = job.company;
      filter = '';
      persist();
      location.hash = address('S15', job);
    });
    card.append(editor);
    root.append(heading('添加职位'), card);
  }

  let focusRoundTab = false;
  const legacy = {
    S16: 'S15?job=backend', S17: 'S15?job=backend', S19: 'S18?job=backend&round=r2',
    S30: 'S15?job=data', S31: 'S18?job=backend&round=r1', S32: 'S18?job=backend&round=r1',
    S36: 'S18?job=backend&round=r1',
  };
  const api = window.jobFitApplications = {
    listJobs: () => jobs.map(({id, company, name, city, description}) => ({id, company, name, city, description})),
    canonical(hash) {
      const [key, query] = hash.split('?');
      if (key !== 'S33') return legacy[key] || hash;
      const params = new URLSearchParams(query);
      params.delete('record');
      return 'S18' + (params.size ? '?' + params : '');
    },
    handles: key => views.has(key),
    parent: key => parents[key],
    title(key) {
      if (key === 'S15') return context().job.name;
      return titles[key];
    },
    hrefFor(current, destination) {
      if (!views.has(current)) return '#' + destination;
      const { job, round } = context();
      if (destination === 'S15') return address(destination, job);
      if (destination === 'S18') return address(destination, job, round);
      return '#' + destination;
    },
    mount(content, screen) {
      const root = element('main', '', 'job-workspace');
      content.append(root);
      if (screen === 'S15' || screen === 'S18') company = context().job.company;
      const refresh = () => {
        if (!jobs.some(job => job.company === company)) company = jobs[0].company;
        root.replaceChildren();
        const { job, round } = context();
        if (screen === 'S14') dashboard(root, refresh);
        else if (screen === 'S15') detail(root, job, refresh);
        else if (screen === 'S18') review(root, job, round);
        else addJob(root);
        document.title = api.title(screen) + ' · Job-Fit';
        const current = content.querySelector('.breadcrumbs [aria-current="page"]');
        if (current) current.textContent = api.title(screen);
      };
      refresh();
    },
  };
})();
