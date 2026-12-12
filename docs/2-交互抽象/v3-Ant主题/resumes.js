(() => {
  const storageKey = 'jobfit-v3-resumes';
  const photoSetup = 'resume-setup';
  const languages = { zh: '中文', en: '英文', both: '中英文' };
  const draftCopy = window.jobFitScreens.S07.items.filter(item =>
    item[0] && item[2] === 302.5 && [478, 507, 585, 614].includes(item[3])).map(item => item[7][0]);
  const generalCopy = window.jobFitScreens.S34.items.filter(item =>
    item[0] && [271, 296, 343, 368].includes(item[3])).map(item => item[7][0]);
  const samples = [
    { id: 'backend', title: '后端开发工程师', company: '星河科技', language: 'both', date: '2026-12-06', excerpt: draftCopy, route: 'S07' },
    { id: 'general', title: '通用简历', language: 'zh', date: '2026-12-03', excerpt: generalCopy, confirmed: true, route: 'S11' },
  ];
  const englishCopy = [
    '库存预警平台',
    'Aggregated inventory data in SQL and integrated stock alerts.',
    '订单事件处理服务',
    'Implemented event consumption, monitoring alerts, and idempotency.',
  ];
  let drafts = [];
  try { drafts = JSON.parse(localStorage.getItem(storageKey)) || []; } catch {}
  if (!Array.isArray(drafts)) drafts = [];
  let filter = 'all';

  function routeParams() {
    return new URLSearchParams(location.hash.split('?')[1]);
  }

  function current() {
    const id = routeParams().get('resume');
    return drafts.find(item => item.id === id) || samples.find(item => item.id === id);
  }

  function activeLanguage(resume, screen) {
    return resume.language === 'en' || (screen === 'S25' && resume.language === 'both') ? 'en' : 'zh';
  }

  function editScreen(resume, language) {
    if (language === 'en') return 'S25';
    return resume.route === 'S34' || resume.id === 'general' ? 'S34' : 'S07';
  }

  function address(screen, resume, params = {}) {
    return '#' + screen + '?' + new URLSearchParams({resume: resume.id, ...params});
  }

  function element(tag, text = '', className = '') {
    const node = document.createElement(tag);
    node.textContent = text;
    node.className = className;
    return node;
  }

  function link(text, href, className = 'job-action') {
    const node = element('a', text, className);
    node.href = href;
    return node;
  }

  function action(label, handler, primary = false) {
    const button = element('button', label, 'job-action' + (primary ? ' job-primary' : ''));
    button.type = 'button';
    button.addEventListener('click', handler);
    return button;
  }

  function title(text, action) {
    const head = element('div', '', 'job-page-head');
    head.append(element('h1', text));
    if (action) head.append(action);
    return head;
  }

  function panel(label) {
    const node = element('section', '', 'job-card');
    const header = element('header', '', 'job-head');
    header.append(element('h2', label));
    node.append(header);
    return node;
  }

  function summary(resume) {
    return [resume.company || '未关联职位', languages[resume.language], '最近修改 ' + resume.date].join(' · ');
  }

  function draftContent(resume, language = activeLanguage(resume)) {
    if (language === 'en') return [...englishCopy];
    return resume.excerpt.length === 4 ? [...resume.excerpt] : [...draftCopy];
  }

  function conversationKey(resume, language) {
    // Keep the existing Chinese and English-only conversations accessible.
    const suffix = resume.language === 'both' && language === 'en' ? '-en' : '';
    return storageKey + '-chat-' + resume.id + suffix;
  }

  function loadConversation(resume, language = activeLanguage(resume)) {
    try {
      const state = JSON.parse(localStorage.getItem(conversationKey(resume, language)));
      if (Array.isArray(state?.lines) && state.lines.length === 4 &&
          (Array.isArray(state.sessions) || Array.isArray(state.messages))) return state;
    } catch {}
    return null;
  }

  function createConversation(messages = []) {
    return {
      id: Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8),
      messages,
      updated: Date.now(),
    };
  }

  function conversationTitle(session) {
    const request = session.messages.find(message => message.role === 'user')?.text.trim();
    if (!request) return '新对话';
    const characters = Array.from(request);
    return characters.length > 20 ? characters.slice(0, 20).join('') + '…' : request;
  }

  function loadDraftWorkspace(resume, language, initial, seed) {
    const saved = loadConversation(resume, language);
    if (saved?.sessions?.length) return saved;
    const session = createConversation(saved?.messages ?? seed.messages);
    if (saved?.mode) session.mode = saved.mode;
    if (saved?.undo) session.undo = {index: 1, ...saved.undo};
    const pending = saved ? saved.pending : seed.pending;
    if (pending) session.pending = {index: 1, revision: 1, ...pending};
    return {lines: saved?.lines ?? initial, revision: 1, active: session.id, sessions: [session]};
  }

  function loadVersions(resume) {
    try {
      const versions = JSON.parse(localStorage.getItem(storageKey + '-versions-' + resume.id));
      if (Array.isArray(versions)) return versions;
    } catch {}
    return resume.confirmed ? [{ language: 'zh', number: 1, lines: draftContent(resume) }] : [];
  }

  function home(root, icon) {
    root.append(title('简历工作台', window.jobFitIconControl(link('新建简历', '#S05', 'job-action job-primary'), 'add')));
    const library = panel('我的简历');
    const filters = element('div', '', 'job-filters');
    const list = element('ul', '', 'job-list resume-list');
    const entries = [...drafts, ...samples];
    const primary = drafts[0] || samples[0];
    function render() {
      list.replaceChildren();
      for (const button of filters.children) button.setAttribute('aria-pressed', String(filter === button.value));
      for (const resume of entries) {
        const versions = loadVersions(resume);
        const confirmed = versions.length > 0;
        const availableLanguages = resume.language === 'both' ? ['zh', 'en'] : [resume.language];
        const hasDraft = availableLanguages.some(language => {
          const saved = versions.find(version => version.language === language);
          const lines = loadConversation(resume, language)?.lines || draftContent(resume, language);
          return !saved || lines.some((line, index) => line !== saved.lines[index]);
        });
        if ((filter === 'draft' && !hasDraft) || (filter === 'confirmed' && !confirmed)) continue;
        const row = element('li');
        const anchor = link('', address(hasDraft ? editScreen(resume, activeLanguage(resume)) : 'S11', resume), 'resume-row');
        const info = element('span', '', 'job-summary');
        info.append(element('strong', resume.title), element('small', summary(resume)));
        anchor.append(info, element('span', hasDraft ? '有草稿' : '已确认', 'resume-status' + (hasDraft ? '' : ' confirmed')));
        row.append(anchor);
        list.append(row);
      }
    }
    for (const [value, label] of [['all', '全部'], ['draft', '有草稿'], ['confirmed', '已确认']]) {
      const option = element('button', label, 'job-action');
      option.type = 'button';
      option.value = value;
      option.addEventListener('click', () => { filter = value; render(); });
      filters.append(option);
    }
    render();
    library.append(filters, list);
    const card = link('', address(editScreen(primary, activeLanguage(primary)), primary), 'resume-recent');
    card.setAttribute('aria-label', '继续编辑 ' + primary.title);
    const surface = element('div', '', 'resume-recent-surface');
    const pictogram = element('span', '', 'resume-recent-icon');
    pictogram.innerHTML = icon('resume', 42);
    const excerpt = element('div', '', 'resume-recent-excerpt');
    const info = element('div', '', 'resume-recent-info');
    info.append(element('span', '继续上次编辑'), element('h2', primary.title));
    for (const line of [primary.company || '未关联职位', languages[primary.language], '最近修改 ' + primary.date]) {
      info.append(element('p', line));
    }
    const body = element('div', '', 'resume-recent-body');
    const lines = loadConversation(primary)?.lines || (primary.excerpt.length === 2 &&
      primary.excerpt.every(line => draftCopy.includes(line)) ? draftCopy : primary.excerpt);
    for (const line of lines) body.append(element('p', line));
    excerpt.append(body);
    surface.append(excerpt, info, pictogram);
    card.append(surface);
    root.append(library, card);
  }

  function setup(root) {
    const backDraft = drafts.includes(current()) ? current() : null;
    const photoKey = backDraft?.id || photoSetup;
    const jobs = window.jobFitApplications.listJobs();
    const form = element('form', '', 'job-grid resume-setup');
    const reference = panel('关联职位');
    const field = element('label', '公司 / 职位', 'job-field');
    const select = element('select');
    select.name = 'job';
    select.append(element('option', '不关联职位（通用简历）'));
    select.firstElementChild.value = '';
    const groups = new Map();
    for (const job of jobs) {
      if (!groups.has(job.company)) {
        const group = element('optgroup');
        group.label = job.company;
        select.append(group);
        groups.set(job.company, group);
      }
      const option = element('option', job.name);
      option.value = job.id;
      groups.get(job.company).append(option);
    }
    select.value = jobs.some(job => job.id === backDraft?.job?.id) ? backDraft.job.id : '';
    field.append(select);
    const context = element('div', '', 'resume-job-context');
    const caption = element('label', '简历名称', 'job-field');
    const name = element('input');
    name.maxLength = 60;
    name.name = 'title';
    name.placeholder = '通用简历';
    name.value = backDraft?.title || '';
    caption.append(name);
    reference.append(field, context, caption);
    const settings = panel('生成设置');
    const language = element('fieldset', '', 'resume-languages');
    language.append(element('legend', '生成语言'));
    for (const [key, text] of Object.entries(languages)) {
      const label = element('label');
      const input = element('input');
      input.type = 'radio';
      input.name = 'language';
      input.value = key;
      input.checked = key === (backDraft?.language || 'zh');
      label.append(input, element('span', text));
      language.append(label);
    }
    settings.append(language);
    window.jobFitPhotos.mountResume(settings, photoKey);
    const experience = element('div', '', 'resume-settings-row');
    experience.append(element('strong', '经历'), element('p', '库存预警平台、订单事件处理服务'));
    const contact = element('div', '', 'resume-settings-row');
    contact.append(element('strong', '联系方式'), element('p', '显示邮箱，隐藏手机号和作品链接'));
    const scope = element('p', '', 'resume-scope');
    const submit = element('button', '', 'job-action job-primary');
    submit.type = 'submit';
    settings.append(experience, contact, scope, submit);
    function reflect() {
      const job = jobs.find(item => item.id === select.value);
      context.replaceChildren();
      if (job) {
        context.append(element('strong', [job.company, job.name, job.city].filter(Boolean).join(' · ')),
          element('p', job.description || '该职位暂无岗位描述。'));
      }
      name.placeholder = job?.name || '通用简历';
      submit.textContent = job ? '确认发送并分析' : '确认并生成草稿';
      scope.textContent = job ? '发送岗位描述与所选经历。' : '发送所选经历。';
    }
    reflect();
    select.addEventListener('change', reflect);
    form.addEventListener('submit', event => {
      event.preventDefault();
      const job = jobs.find(item => item.id === select.value);
      const resume = backDraft || { id: crypto.randomUUID() };
      Object.assign(resume, {
        title: name.value.trim() || job?.name || '通用简历',
        job, company: job?.company, language: new FormData(form).get('language'),
        date: new Date().toLocaleDateString('sv-SE'), excerpt: draftCopy, route: job ? 'S07' : 'S34',
      });
      if (!backDraft) window.jobFitPhotos.transferSelection(photoSetup, resume.id);
      drafts = [resume, ...drafts.filter(item => item !== resume)];
      try { localStorage.setItem(storageKey, JSON.stringify(drafts)); } catch {}
      location.hash = address(job ? 'S06' : editScreen(resume, activeLanguage(resume)), resume);
    });
    form.append(reference, settings);
    root.append(title('新建简历'), form);
  }

  function editDraft(root, resume, language) {
    const english = language === 'en';
    const sample = resume === samples[0] && !english;
    const firstRequest = '把库存项目放到最前，第一条再短一点。';
    const initial = draftContent(resume, language);
    const concise = english ? 'Used SQL to aggregate inventory data and integrate stock alerts.' : '用 SQL 聚合库存，接入缺货告警。';
    const state = loadDraftWorkspace(resume, language, initial, {
      messages: sample ? [
        {role: 'user', text: firstRequest},
        {role: 'assistant', text: '库存项目已经排在首位。我建议精简第一条，保留 SQL 和缺货告警两项事实。'},
      ] : [{role: 'assistant', text: '文字初稿已生成。你可以继续调整措辞或篇幅。'}],
      pending: sample ? {before: initial[1], after: concise} : null,
    });
    const requested = routeParams().get('conversation');
    let active = state.sessions.find(session => session.id === requested) ||
      state.sessions.find(session => session.id === state.active) || state.sessions[0];
    state.active = active.id;
    const grid = element('div', '', 'job-grid resume-editor');
    const paper = panel(english ? '英文草稿' : '中文草稿');
    const revisionBadge = element('span', '', 'job-meta resume-draft-revision');
    paper.firstElementChild.append(revisionBadge);
    const sheet = element('div', '', 'resume-draft-sheet');
    const photo = window.jobFitPhotos.photoFor(resume.id);
    if (photo) {
      const avatar = element('img', '', 'resume-result-photo');
      avatar.src = photo.url;
      avatar.alt = '已选简历照片';
      sheet.append(avatar);
    }
    sheet.append(element('h3', english ? 'Xiao Lin' : '林晓'),
      element('p', resume.title + ' / xiao@example.com', 'job-meta'));
    const paragraphs = new Map();
    for (const [index, heading] of [[1, english ? 'Projects' : '项目经历'], [3, english ? 'Internship' : '实习经历']]) {
      const block = element('section');
      const label = element('label', state.lines[index - 1]);
      const input = element('textarea');
      input.value = state.lines[index];
      input.rows = 3;
      input.maxLength = 4000;
      label.append(input);
      block.append(element('h4', heading), label);
      sheet.append(block);
      paragraphs.set(index, input);
      input.addEventListener('input', () => {
        if (state.lines[index] === input.value) return;
        state.lines[index] = input.value;
        state.revision++;
        save();
        render();
      });
    }
    paper.append(sheet);

    const chat = panel('简历对话');
    chat.classList.add('resume-chat');
    const conversationBar = element('div', '', 'resume-conversation-bar');
    const chooser = element('details', '', 'resume-conversation-menu');
    const selected = element('summary', '', 'job-action resume-conversation-title');
    const sessionList = element('div', '', 'resume-conversation-list');
    sessionList.setAttribute('aria-label', languages[language] + '会话');
    chooser.append(selected, sessionList);
    const add = window.jobFitIconControl(action('新建对话', () => {
      const session = createConversation();
      state.sessions.unshift(session);
      selectSession(session);
      input.focus();
    }), 'add');
    conversationBar.append(chooser, add);
    const messages = element('ol', '', 'resume-chat-log');
    messages.setAttribute('role', 'log');
    messages.setAttribute('aria-label', '改稿对话');
    const interaction = element('section', '', 'resume-chat-prompt');
    interaction.setAttribute('aria-label', '待处理的建议');
    const composer = element('form', '', 'resume-chat-composer');
    const input = element('textarea');
    input.rows = 1;
    input.maxLength = 800;
    const send = window.jobFitIconControl(element('button', '发送', 'job-action job-primary'), 'send');
    send.type = 'submit';
    composer.append(input, send);
    const status = element('span', '', 'resume-save-status');
    status.setAttribute('role', 'status');
    chat.append(conversationBar, messages, interaction, composer, status);
    grid.append(paper, chat);
    const toolbar = element('div', '', 'resume-editor-toolbar');
    toolbar.append(element('span', languages[language], 'resume-status'));
    if (resume.language === 'both') {
      const alternate = english ? 'zh' : 'en';
      const failed = sample && !loadConversation(resume, 'en');
      toolbar.append(link(failed ? '英文 · 失败' : languages[alternate], address(
        failed ? 'S08' : editScreen(resume, alternate), resume)));
    }
    if (loadVersions(resume).length) toolbar.append(link('定稿与版本', address('S11', resume)));
    toolbar.append(action('确认 Word 定稿', () => {
      const versions = loadVersions(resume);
      const latest = versions.find(version => version.language === language);
      if (!latest || state.lines.some((line, index) => line !== latest.lines[index])) {
        versions.unshift({language, number: (latest?.number || 0) + 1, lines: [...state.lines]});
      }
      try {
        localStorage.setItem(storageKey + '-versions-' + resume.id, JSON.stringify(versions));
        location.hash = address(english ? 'S11' : 'S37', resume);
      } catch {
        status.textContent = '浏览器无法保存本次定稿。';
      }
    }, true));
    root.append(title(resume.title), toolbar, grid);

    function save() {
      try { localStorage.setItem(conversationKey(resume, language), JSON.stringify(state)); }
      catch { status.textContent = '浏览器无法保存本次修改。'; }
    }

    function selectSession(session) {
      active = session;
      state.active = session.id;
      chooser.open = false;
      const params = routeParams();
      params.set('resume', resume.id);
      params.set('conversation', session.id);
      history.replaceState(null, '', address(editScreen(resume, language), resume, Object.fromEntries(params)));
      save();
      render();
    }

    function record(session, role, text, suggestion) {
      session.messages.push({role, text, suggestion});
      session.updated = Date.now();
    }

    function setLine(index, text) {
      state.lines[index] = text;
      paragraphs.get(index).value = text;
      state.revision++;
    }

    function prepare(text) {
      const index = active.mode?.index ?? (/实习|订单|internship/iu.test(text) ? 3 : 1);
      active.turn = {
        id: active.messages.length, text, index, mode: active.mode?.type ?? active.mode,
        before: state.lines[index], revision: state.revision, stage: 'preview',
        history: active.messages.slice(-12).map(message => ({...message})),
      };
      active.updated = Date.now();
      save();
      render();
    }

    function runTurn() {
      const turn = active.turn;
      turn.stage = 'running';
      turn.attempts = (turn.attempts || 0) + 1;
      turn.ends = Date.now() + 2500;
      if (turn.attempts === 1) record(active, 'user', turn.text);
      active.pending = null;
      save();
      render();
    }

    function settleTurn(session) {
      const turn = session.turn;
      if (turn.attempts === 1 && /模拟超时/u.test(turn.text)) {
        turn.stage = 'failed';
        record(session, 'assistant', '本轮生成失败，模型响应超时。');
        return;
      }
      const replacement = turn.mode === 'rewrite' ? turn.text :
        turn.text.match(/(?:改为|替换为)\s*[:：]\s*(.+)$/su)?.[1];
      let after = replacement;
      if (turn.mode === 'fact') {
        const separator = turn.before && !/[。！？.!?]$/u.test(turn.before) ? '。' : ' ';
        after = turn.before ? turn.before + separator + turn.text : turn.text;
      } else if (!after && (/精简|简短|短一点|缩短/u.test(turn.text))) {
        after = turn.index === 1 && turn.before === initial[1] ? concise : turn.before.split(/[。！？.!?]/u)[0];
      }
      session.turn = null;
      if (after && after !== turn.before) {
        session.mode = null;
        session.pending = {id: turn.id, index: turn.index, before: turn.before, after, revision: turn.revision, request: turn.text, mode: turn.mode};
        record(session, 'assistant', '已生成修改建议。', session.pending);
      } else {
        session.mode = {type: 'rewrite', index: turn.index};
        record(session, 'assistant', '请提供这段的完整新表述，我会展示改动供你确认。');
      }
      if (session !== active) session.unread = true;
    }

    let taskTimer;
    function syncTasks() {
      clearTimeout(taskTimer);
      const now = Date.now();
      const running = state.sessions.filter(session => session.turn?.stage === 'running');
      const due = running.filter(session => session.turn.ends <= now);
      due.forEach(settleTurn);
      if (due.length) save();
      const future = running.filter(session => session.turn?.stage === 'running');
      if (future.length) {
        taskTimer = setTimeout(() => {
          if (root.isConnected) render();
        }, Math.max(0, Math.min(...future.map(session => session.turn.ends)) - Date.now()));
      }
    }

    function renderSessions() {
      selected.textContent = conversationTitle(active);
      selected.setAttribute('aria-label', '切换会话，当前为' + conversationTitle(active));
      const sessions = [...state.sessions].sort((a, b) => b.updated - a.updated);
      sessionList.replaceChildren(...sessions.map(session => {
        const row = action('', () => {
          session.unread = false;
          selectSession(session);
          selected.focus();
        });
        row.className = 'resume-conversation-row';
        row.setAttribute('aria-current', String(session === active));
        const stages = {preview: '待确认', running: '生成中', failed: '生成失败'};
        const label = stages[session.turn?.stage] || (session.mode && '等待补充') ||
          (session.unread && '有新回复') || (!session.messages.length && '空白') ||
          new Date(session.updated).toLocaleString('zh-CN', {month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit'});
        row.append(element('strong', conversationTitle(session)), element('small', label));
        return row;
      }));
    }

    function finish(text) {
      active.pending = null;
      active.mode = null;
      record(active, 'assistant', text);
      save();
      render();
      input.focus();
    }

    function render() {
      syncTasks();
      renderSessions();
      revisionBadge.textContent = '修订 ' + state.revision;
      messages.replaceChildren(...active.messages.map(({role, text, suggestion}) => {
        const bubble = element('li', '', 'resume-chat-message ' + role);
        bubble.ariaLabel = role === 'user' ? '你的消息' : '简历助手的消息';
        bubble.append(element('p', text));
        if (suggestion && suggestion.id !== active.pending?.id) {
          const change = element('details', '', 'resume-chat-history-change');
          change.append(element('summary', '查看改动'),
            element('p', '修改前 · ' + suggestion.before),
            element('p', '修改后 · ' + suggestion.after));
          bubble.append(change);
        }
        return bubble;
      }));
      if (!active.messages.length) {
        const empty = element('li', '', 'resume-chat-empty');
        empty.append(element('span', '▤', 'resume-chat-empty-icon'),
          element('strong', '新对话'), element('p', '从左侧当前稿开始对话。'));
        empty.firstElementChild.setAttribute('aria-hidden', 'true');
        messages.append(empty);
      }
      if (!active.pending && !active.mode && !active.turn && active.undo) {
        const last = messages.lastElementChild;
        const undo = action('撤回本次修改', () => {
          const {index, before, after} = active.undo;
          if (state.lines[index] !== after) {
            status.textContent = '该段落已被再次修改，无法撤回。';
            return;
          }
          setLine(index, before);
          active.undo = null;
          finish('已撤回修改，左侧恢复为上一版。');
        });
        if (last?.classList.contains('assistant')) {
          last.append(window.jobFitIconControl(undo, 'undo'));
        }
      }
      interaction.replaceChildren();
      interaction.hidden = !active.pending && !active.mode && !active.turn;
      const turn = active.turn;
      if (turn) {
        const choices = element('div', '', 'resume-chat-choices');
        if (turn.stage === 'preview') {
          interaction.append(element('strong', '确认发送'),
            element('p', '示例文本模型 · 当前' + languages[language] + '稿（修订 ' + turn.revision + '）'),
            element('p', '本轮消息：' + turn.text),
            element('p', turn.history.length ? '本会话历史 · ' + turn.history.length + ' 条消息' : '历史对话 · 0 条消息'));
          choices.append(action('确认发送', runTurn, true), action('跳过本轮', () => {
            record(active, 'user', turn.text);
            record(active, 'assistant', '本轮已跳过。');
            active.turn = null;
            save();
            render();
            input.focus();
          }));
        } else if (turn.stage === 'running') {
          interaction.append(element('strong', '正在生成改稿建议'),
            element('p', '切换会话后，本轮仍会继续。'));
        } else {
          interaction.append(element('strong', '生成失败 · 模型响应超时'));
          choices.append(action('重试本轮', runTurn, true));
        }
        if (choices.childElementCount) interaction.append(choices);
      } else if (active.mode) {
        const close = action('跳过补充', () => {
          record(active, 'assistant', '本轮补充已跳过。');
          active.mode = null;
          save();
          render();
          input.focus();
        });
        const label = (active.mode?.type ?? active.mode) === 'fact' ? '补充已确认的事实' : '提供明确的修改内容';
        const heading = element('div', '', 'resume-chat-prompt-heading');
        heading.append(element('strong', label), close);
        interaction.append(heading, element('p', '修改「' + state.lines[(active.mode?.index ?? 1) - 1] + '」'));
      } else if (active.pending) {
        const {before, after, index, revision, request, mode} = active.pending;
        const stale = revision !== state.revision;
        interaction.append(element('strong', stale ? '建议已过期' : '确认这处修改'),
          element('p', '修改前 · ' + before, 'resume-chat-before'),
          element('p', '修改后 · ' + after, 'resume-chat-after'));
        const choices = element('div', '', 'resume-chat-choices');
        if (stale) {
          interaction.append(element('p', '建议基于修订 ' + revision + '，当前稿为修订 ' + state.revision + '。'));
          choices.append(action('基于当前稿重新生成', () => {
            if (mode) active.mode = {type: mode, index};
            prepare(request ?? firstRequest);
          }, true));
        } else choices.append(action('采纳建议', () => {
          if (revision !== state.revision) { render(); return; }
          setLine(index, after);
          active.undo = {index, before, after};
          record(active, 'user', '采纳建议');
          finish('已更新左侧草稿。');
        }, true), action('拒绝', () => {
          record(active, 'user', '拒绝建议');
          finish('已保留左侧的原稿。');
        }), action('补充事实', () => {
          active.mode = {type: 'fact', index};
          save();
          render();
          input.focus();
        }));
        interaction.append(choices);
      }
      const mode = active.mode?.type ?? active.mode;
      input.disabled = turn?.stage === 'preview' || turn?.stage === 'running';
      send.disabled = input.disabled;
      input.value = active.input ?? '';
      input.placeholder = input.disabled ? (turn.stage === 'preview' ? '请先处理发送确认' : '本轮生成中') :
        mode === 'fact' ? '输入可写进草稿的事实…' : mode === 'rewrite' ? '输入完整的新表述…' : '输入想修改的内容…';
      input.ariaLabel = input.placeholder;
      messages.scrollTop = messages.scrollHeight;
    }

    chooser.addEventListener('keydown', event => {
      if (event.key === 'Escape' && chooser.open) {
        chooser.open = false;
        selected.focus();
      }
      if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
      event.preventDefault();
      chooser.open = true;
      const rows = [...sessionList.children];
      const from = rows.indexOf(document.activeElement);
      const next = event.key === 'ArrowDown' ? Math.min(rows.length - 1, from + 1) : from < 0 ? rows.length - 1 : Math.max(0, from - 1);
      rows[next]?.focus();
    });
    conversationBar.addEventListener('focusout', event => {
      if (!conversationBar.contains(event.relatedTarget)) chooser.open = false;
    });
    input.addEventListener('input', () => {
      active.input = input.value;
      save();
    });
    composer.addEventListener('submit', event => {
      event.preventDefault();
      const text = input.value.trim();
      if (!text || input.disabled) return;
      active.input = '';
      prepare(text);
    });
    input.addEventListener('keydown', event => {
      if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
      event.preventDefault();
      composer.requestSubmit();
    });
    render();
    save();
  }

  function readOnlySheet(resume, lines, language, className) {
    const sheet = element('div', '', className);
    const english = language === 'en';
    sheet.append(element('h3', english ? 'Xiao Lin' : '林晓'), element('p', resume.title, 'job-meta'));
    for (const [index, heading] of [[0, english ? 'Projects' : '项目经历'], [2, english ? 'Internship' : '实习经历']]) {
      const block = element('section');
      block.append(element('h4', heading), element('strong', lines[index]), element('p', lines[index + 1]));
      sheet.append(block);
    }
    return sheet;
  }

  function versionsPage(root, screen, resume) {
    const versions = loadVersions(resume);
    const confirmed = screen === 'S37' && versions.find(version => version.language === 'zh');
    root.append(title(confirmed ? '中文 Word 已确认' : '定稿与版本'));
    const versionsList = panel(resume.title);
    const bar = element('div', '', 'resume-editor-toolbar');
    for (const language of resume.language === 'both' ? ['zh', 'en'] : [resume.language]) {
      bar.append(link('继续编辑' + languages[language] + '草稿', address(editScreen(resume, language), resume)));
    }
    versionsList.append(bar);
    if (!versions.length) versionsList.append(element('p', '请先在草稿中确认当前内容。'));
    for (const version of versions) {
      const entry = element('details', '', 'resume-version');
      entry.open = version === (confirmed || versions[0]);
      entry.append(element('summary', languages[version.language] + ' Word v' + version.number + ' · 已确认'),
        readOnlySheet(resume, version.lines, version.language, 'resume-draft-sheet'),
        link('选择 PDF 模板', address('S12', resume, {lang: version.language, version: version.number}), 'job-action job-primary'));
      versionsList.append(entry);
    }
    root.append(versionsList);
  }

  const pdfTemplates = [
    {id: 'single', language: 'zh', title: '简洁单栏'},
    {id: 'columns', language: 'zh', title: '双栏技能版'},
    {id: 'english', language: 'en', title: '英文单栏'},
  ];

  function selectedVersion(resume) {
    const params = routeParams();
    return loadVersions(resume).find(version => {
      const language = params.get('lang');
      const number = params.get('version');
      return (!language || version.language === language) && (!number || String(version.number) === number);
    });
  }

  function pdfPage(root, screen, resume) {
    const version = selectedVersion(resume);
    if (!version) {
      root.append(title('选择 PDF 模板'), link('查看定稿与版本', address('S11', resume)));
      return;
    }
    const params = {lang: version.language, version: version.number};
    const compatible = pdfTemplates.filter(template => template.language === version.language);
    const versionLabel = languages[version.language] + ' Word v' + version.number;
    if (screen === 'S12') {
      root.append(title('选择 PDF 模板'));
      const templates = panel('来源定稿 · ' + versionLabel);
      const bar = element('div', '', 'resume-editor-toolbar');
      for (const template of compatible) {
        bar.append(link(template.title, address('S13', resume, {...params, template: template.id})));
      }
      templates.append(bar);
      root.append(templates);
      return;
    }
    const template = compatible.find(candidate => candidate.id === routeParams().get('template')) || compatible[0];
    const key = storageKey + '-pdf-' + [resume.id, version.language, version.number, template.id].join('-');
    let state = {lines: [...version.lines], compact: false, reversed: false, messages: []};
    try {
      const previous = JSON.parse(localStorage.getItem(key));
      if (previous?.lines?.length === 4 && Array.isArray(previous.messages)) state = previous;
    } catch {}
    const output = panel('单页预览 · ' + template.title);
    const preview = element('div');
    output.append(preview);
    const chat = panel('和 Agent 调整文案与版式');
    const log = element('ol', '', 'resume-pdf-log');
    log.setAttribute('aria-label', 'PDF 改稿对话');
    const form = element('form');
    const label = element('label', '修改需求', 'job-field');
    const input = element('textarea');
    input.placeholder = '例如：项目改为：用 SQL 汇总库存。';
    input.maxLength = 800;
    input.rows = 3;
    label.append(input);
    const submit = element('button', '发送并重新预览', 'job-action');
    submit.type = 'submit';
    form.append(label, submit);
    const status = element('p', '', 'resume-save-status');
    status.setAttribute('role', 'status');
    const confirm = action('确认内容和版式', () => {
      state.confirmed = true;
      if (persist()) render();
    }, true);
    chat.append(element('p', '来源定稿 · ' + versionLabel),
      element('p', '可修改项目或实习文案、交换顺序、缩小段间距。'),
      log, form, confirm, status, link('切换模板', address('S12', resume, params)));
    const grid = element('div', '', 'job-grid resume-editor');
    grid.append(output, chat);
    root.append(title('PDF 排版预览'), grid);

    function persist() {
      try { localStorage.setItem(key, JSON.stringify(state)); }
      catch { status.textContent = '浏览器无法保存本次修改。'; return false; }
      return true;
    }

    function render() {
      const paper = readOnlySheet(resume, state.lines, version.language, 'resume-draft-sheet resume-pdf-paper');
      if (state.compact) paper.classList.add('compact');
      if (template.id === 'columns') paper.classList.add('columns');
      if (state.reversed) paper.append(paper.querySelector('section'));
      preview.replaceChildren(paper);
      log.replaceChildren(...state.messages.map(text => element('li', text)));
      function inspectLayout() {
        if (!paper.isConnected) return;
        const overflow = paper.scrollHeight > paper.clientHeight || paper.scrollWidth > paper.clientWidth;
        confirm.disabled = overflow;
        if (overflow) status.textContent = '当前内容超出单页，请缩短文案或调整间距。';
        else if (state.confirmed) status.textContent = '已确认当前内容和版式。原 Word 定稿已保留。';
        else status.textContent = '';
      }
      if (paper.isConnected) inspectLayout();
      else requestAnimationFrame(inspectLayout);
    }

    form.addEventListener('submit', event => {
      event.preventDefault();
      const request = input.value.trim();
      if (!request) return;
      const replacement = /^(项目|实习)?(?:文案)?\s*(?:改为|替换为)\s*[:：]\s*(.+)$/su.exec(request);
      if (replacement) state.lines[replacement[1] === '实习' ? 3 : 1] = replacement[2];
      else if (/交换.*顺序|对调/u.test(request)) state.reversed = !state.reversed;
      else if (/缩小|缩短|紧凑/u.test(request) && /间距/u.test(request)) state.compact = true;
      else {
        status.textContent = '请提供具体文案，或说明要调整的顺序、间距。';
        return;
      }
      state.messages.push(request);
      state.confirmed = false;
      input.value = '';
      render();
      persist();
    });
    render();
  }

  function result(root, screen, resume) {
    if (['S07', 'S25', 'S34'].includes(screen)) {
      resume ||= screen === 'S34' ? samples[1] : samples[0];
      editDraft(root, resume, activeLanguage(resume, screen));
      return;
    }
    if (screen === 'S06') {
      root.append(title('岗位分析与证据'));
      const card = panel('引用的职位');
      card.append(element('p', [resume.job.company, resume.job.name, resume.job.city].filter(Boolean).join(' · ')));
      if (resume.job.description) card.append(element('p', resume.job.description));
      card.append(link('生成文字初稿', address(editScreen(resume, activeLanguage(resume)), resume), 'job-action job-primary'));
      root.append(card);
      return;
    }
    if (['S11', 'S37'].includes(screen)) versionsPage(root, screen, resume);
    else pdfPage(root, screen, resume);
  }

  window.jobFitResumes = {
    canonical(hash) {
      return hash.replace(/^S(?:10|23|24|26|27)(?=\?|$)/u, 'S07')
        .replace(/^S35(?=\?|$)/u, 'S25');
    },
    handles(screen) {
      const resume = current();
      return ['S04', 'S05', 'S07', 'S25', 'S34'].includes(screen) ||
        Boolean(resume && ['S11', 'S12', 'S13', 'S28', 'S37'].includes(screen)) ||
        (drafts.includes(resume) && resume.job && screen === 'S06');
    },
    title(screen) {
      if (screen === 'S07') return (current() || samples[0]).title;
      if (screen === 'S34') return (current() || samples[1]).title;
      return '';
    },
    href(destination) {
      const resume = current();
      if (!resume) return '';
      if (['S12', 'S13', 'S28'].includes(destination)) {
        const params = routeParams();
        params.delete('resume');
        return address(destination, resume, Object.fromEntries(params));
      }
      if (['S07', 'S08', 'S11', 'S25', 'S34', 'S37'].includes(destination) ||
        ['S05', 'S06'].includes(destination) && drafts.includes(resume)) return address(destination, resume);
      return '';
    },
    parent(screen) {
      const resume = current();
      if (screen === 'S34') return 'S04';
      if (screen === 'S37' && resume) return editScreen(resume, 'zh');
      if (screen === 'S07' && resume?.job) return 'S06';
      if (screen === 'S25' && resume) return resume.language === 'both' ? editScreen(resume, 'zh') : 'S04';
    },
    mount(parent, screen, icon) {
      const root = element('main', '', 'job-workspace resume-workspace');
      parent.append(root);
      if (screen === 'S04') home(root, icon);
      else if (screen === 'S05') setup(root);
      else result(root, screen, current());
    },
  };
})();
