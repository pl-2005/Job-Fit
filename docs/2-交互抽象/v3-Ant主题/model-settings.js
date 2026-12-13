(() => {
  const storageKey = 'jobfit-v3-model-settings';
  const protocols = [
    ['openai_responses', 'OpenAI Responses', 'https://api.openai.com/v1'],
    ['openai_chat_completions', 'OpenAI Chat Completions', 'https://api.openai.com/v1'],
    ['anthropic_messages', 'Anthropic Messages', 'https://api.anthropic.com/v1'],
  ];
  const checks = [
    ['text', '文本', '结构化输出与工具调用'],
    ['ocr', '扫描页 OCR', '图像输入、识别文字与难辨片段'],
    ['media', '面试音视频', '从音频和带声视频中提取问题与追问'],
  ];
  const tasks = [
    ['profile.ocr', '扫描页识别', 'multimodal', ['ocr']],
    ['profile.extract', '提取资料候选', 'text', ['text']],
    ['resume.analyze_jd', '分析岗位描述', 'text', ['text']],
    ['resume.find_evidence', '补查经历证据', 'text', ['text']],
    ['resume.generate', '生成简历', 'text', ['text']],
    ['resume.revise', '修改简历草稿', 'text', ['text']],
    ['resume.adjust_pdf', '调整 PDF 排版', 'text', ['text']],
    ['interview.analyze_media', '分析面试音视频', 'multimodal', ['media']],
    ['interview.extract_questions', '整理面试文本', 'text', ['text']],
  ];
  const defaults = [
    ['text', '默认文本模型', ['text']],
    ['multimodal', '默认视觉模型', ['ocr']],
  ];

  function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function button(label, handler, { primary = false, icon } = {}) {
    const node = element('button', label, 'job-action' + (primary ? ' job-primary' : ''));
    node.type = 'button';
    if (icon) window.jobFitIconControl(node, icon, label);
    node.addEventListener('click', handler);
    return node;
  }

  function field(label, input) {
    const wrapper = element('label', '', 'model-field');
    wrapper.append(element('span', label), input);
    return wrapper;
  }

  function select(name, choices, value) {
    const node = element('select');
    node.name = name;
    for (const [key, label] of choices) node.add(new Option(label, key));
    node.value = value || '';
    return node;
  }

  function input(name, value = '', placeholder = '') {
    const node = element('input');
    Object.assign(node, { name, value, required: true, placeholder });
    return node;
  }

  function panel(title, accessory) {
    const card = element('section', '', 'job-card model-panel');
    const head = element('div', '', 'job-head');
    head.append(element('h2', title));
    if (accessory) head.append(accessory);
    card.append(head);
    return card;
  }

  function read() {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey));
      if (saved?.version === 1) {
        const currentTasks = tasks.filter(([key]) => Object.hasOwn(saved.tasks || {}, key));
        const providers = saved.providers.map(({id, preset, name, baseUrl, protocol}) => (
          {id, preset, name, baseUrl, protocol}
        ));
        return {...saved, providers, tasks: Object.fromEntries(currentTasks.map(([key]) => [key, saved.tasks[key]]))};
      }
    } catch {}
    return { version: 1, providers: [], models: [], defaults: {}, tasks: {} };
  }

  function mount(parent) {
    let active = read();
    const draft = structuredClone(active);
    const root = element('main', '', 'job-workspace model-workspace');
    const head = element('header', '', 'job-page-head');
    const feedback = element('p', '', 'model-feedback');
    feedback.setAttribute('role', 'status');
    const content = element('div', '', 'model-content');
    parent.append(root);
    root.append(head, feedback, content);
    const findProvider = id => draft.providers.find(item => item.id === id);
    const findModel = id => draft.models.find(item => item.id === id);

    function options(required) {
      return draft.models.filter(model => required.every(check => model.checks.includes(check)))
        .map(model => [model.id, model.name + ' · ' + findProvider(model.providerId).name]);
    }

    function announce(text) {
      feedback.textContent = text;
    }

    function editDialog(title, fill, onSubmit, origin) {
      const dialog = element('dialog', '', 'model-dialog');
      const form = element('form');
      const heading = element('div', '', 'job-head');
      const titleNode = element('h2', title);
      titleNode.id = 'model-dialog-title';
      dialog.setAttribute('aria-labelledby', titleNode.id);
      heading.append(titleNode, button('关闭', () => dialog.close(), { icon: 'close' }));
      const fields = element('div', '', 'model-form');
      const notice = element('p', '', 'model-feedback');
      notice.setAttribute('role', 'status');
      const footer = element('div', '', 'model-dialog-actions');
      const submit = element('button', '保存', 'job-action job-primary');
      submit.type = 'submit';
      footer.append(button('取消', () => dialog.close()), submit);
      fill(fields, notice);
      form.append(heading, fields, notice, footer);
      dialog.append(form);
      root.append(dialog);
      form.addEventListener('submit', event => {
        event.preventDefault();
        const message = onSubmit(new FormData(form));
        if (message) {
          notice.textContent = message;
          return;
        }
        dialog.close();
        render();
      });
      dialog.addEventListener('close', () => {
        dialog.remove();
        if (origin?.isConnected) origin.focus();
        else root.querySelector('[aria-label="添加供应商"]')?.focus();
      });
      dialog.showModal();
    }

    function modelPicker(fields, notice, provider) {
      const known = new Set(draft.models.filter(m => m.providerId === provider?.id).map(m => m.upstreamModelId));
      const search = input('search', '', '搜索样例模型');
      search.required = false;
      const list = element('fieldset', '', 'model-checks');
      list.append(element('legend', '可用模型（可多选）'));
      const filter = () => {
        for (const row of list.querySelectorAll('label')) {
          row.style.display = row.textContent.toLowerCase().includes(search.value.toLowerCase()) ? '' : 'none';
        }
      };
      const add = (id, checked = false) => {
        const box = element('input');
        Object.assign(box, { type:'checkbox', name:'models', value:id, checked, disabled:known.has(id) });
        list.append(field(id + (box.disabled ? '（已添加）' : ''), box));
        known.add(id);
      };
      ['example-text', 'example-vision', 'example-multimodal'].forEach(id => add(id));
      search.addEventListener('input', filter);
      const manual = input('alias', '', '输入模型名称或别名');
      manual.required = false;
      manual.maxLength = 200;
      fields.append(field('搜索模型', search), list, button('刷新列表', () => {
        search.value = '';
        filter();
        notice.textContent = '样例列表已刷新，保留已选模型。';
      }), field('手动添加模型', manual), button('加入选择', () => {
        const id = manual.value.trim();
        if (!id || known.has(id)) {
          notice.textContent = '请输入未添加的模型名称。';
          return;
        }
        add(id, true);
        manual.value = search.value = notice.textContent = '';
        filter();
      }));
      return () => list.querySelectorAll('input').forEach(box => { box.checked = false; });
    }

    function addSelected(values, providerId) {
      for (const id of values.getAll('models')) {
        draft.models.push({ id:crypto.randomUUID(), providerId, name:id.slice(0,120), upstreamModelId:id, checks:[] });
      }
    }

    function pickModels(origin, provider) {
      editDialog('添加模型', (fields, notice) => modelPicker(fields, notice, provider), values => {
        if (!values.has('models')) return '请选择模型。';
        addSelected(values, provider.id);
        announce('模型已加入草稿，请编辑模型并验证能力。');
      }, origin);
    }

    function editProvider(origin, provider) {
      editDialog(provider ? '编辑供应商' : '添加供应商', (fields, notice) => {
        const preset = select('preset', protocols, provider?.preset || 'openai_responses');
        const name = input('name', provider?.name, '服务显示名称');
        const endpoint = input('baseUrl', provider?.baseUrl, 'https://example.com/v1');
        endpoint.type = 'url';
        const protocol = input('protocol', provider?.protocol, '适配器 ID');
        protocol.readOnly = true;
        const key = input('apiKey', '', '接入后端后填写');
        key.type = 'password';
        key.required = false;
        key.disabled = true;
        function applyPreset() {
          const [value, , url] = protocols.find(([id]) => id === preset.value);
          protocol.value = value;
          endpoint.value = url;
        }
        if (!provider) applyPreset();
        preset.addEventListener('change', applyPreset);
        const test = button('测试连接', () => {
          if (!fields.closest('form').reportValidity()) return;
          notice.textContent = '预览状态 · 接入后端后可填写 API Key 并测试连接。';
        });
        fields.append(field('协议预设', preset), field('供应商名称', name), field('API 地址', endpoint),
          field('接口协议', protocol), field('API Key', key), test);
        const clear = modelPicker(fields, notice, provider);
        endpoint.addEventListener('input', clear);
        preset.addEventListener('change', clear);
      }, values => {
        const connectionFields = ['preset', 'name', 'baseUrl', 'protocol'];
        const entry = Object.fromEntries(connectionFields.map(name => [name, values.get(name).trim()]));
        if (!entry.name || !entry.protocol) return '请填写供应商名称与接口协议。';
        if (!/^https?:\/\//iu.test(entry.baseUrl)) return 'API 地址需使用 HTTP 或 HTTPS。';
        if (provider) {
          const changedConnection = ['baseUrl', 'protocol'].some(key => provider[key] !== entry[key]);
          Object.assign(provider, entry);
          if (changedConnection) {
            for (const model of draft.models.filter(item => item.providerId === provider.id)) model.checks = [];
          }
        } else {
          provider = { id: crypto.randomUUID(), ...entry };
          draft.providers.push(provider);
        }
        addSelected(values, provider.id);
        announce('供应商配置已更新，保存并启用后生效。');
      }, origin);
    }

    function editModel(origin, provider, model) {
      let validated = [...(model?.checks || [])];
      editDialog('编辑模型', (fields, notice) => {
        const name = input('name', model?.name, '模型显示名称');
        const validation = element('fieldset', '', 'model-checks');
        validation.append(element('legend', '能力样例'));
        const inputs = checks.map(([id, caption, hint]) => {
          const box = element('input');
          Object.assign(box, { type: 'checkbox', value: id, checked: validated.includes(id) });
          validation.append(field(caption + ' · ' + hint, box));
          return box;
        });
        fields.append(field('显示名称', name), element('small', model.upstreamModelId), validation,
          button('验证能力', () => {
            if (!fields.closest('form').reportValidity()) return;
            validated = inputs.filter(box => box.checked).map(box => box.value);
            notice.textContent = validated.length ? '已应用所选样例能力，用于预览模型兼容性。' : '请选择要验证的能力。';
          }));
      }, values => {
        const name = values.get('name').trim();
        if (!name) return '请填写显示名称。';
        Object.assign(model, { name, checks:validated });
        announce('模型配置已更新，保存并启用后生效。');
      }, origin);
    }

    function removeModel(model) {
      const uses = defaults.filter(([key]) => draft.defaults[key] === model.id).map(([, name]) => name)
        .concat(tasks.filter(([key]) => draft.tasks[key] === model.id).map(([, name]) => name));
      if (uses.length) {
        announce('请先重新分配 ' + uses.join('、') + '，再删除该模型。');
        return;
      }
      draft.models = draft.models.filter(item => item !== model);
      announce('模型将在保存并启用后移除。');
      render();
    }

    function enable() {
      const incompatibleDefault = defaults.find(([key, , needs]) =>
        draft.defaults[key] && !options(needs).some(([id]) => id === draft.defaults[key]));
      const incompatibleTask = tasks.find(([key, , , needs]) =>
        draft.tasks[key] && !options(needs).some(([id]) => id === draft.tasks[key]));
      if (incompatibleDefault || incompatibleTask) {
        announce('请重新分配「' + (incompatibleDefault || incompatibleTask)[1] + '」或验证所需能力。');
        return;
      }
      try {
        localStorage.setItem(storageKey, JSON.stringify(draft));
      } catch {
        announce('浏览器无法保存预览配置，请重试。');
        return;
      }
      active = structuredClone(draft);
      announce('预览配置已保存并启用。');
      render();
    }

    function modelSelect(name, required, value, empty) {
      const choices = options(required);
      if (value && !choices.some(([id]) => id === value)) choices.push([value, '需重新验证 · ' + findModel(value)?.name]);
      return select(name, [['', empty], ...choices], value);
    }

    function modelName(config, id) {
      const model = config.models.find(item => item.id === id);
      const provider = config.providers.find(item => item.id === model?.providerId);
      return model ? model.name + ' · ' + provider.name : '未配置';
    }

    function render() {
      const addProvider = button('添加供应商', event => editProvider(event.currentTarget), { icon: 'add' });
      const registry = panel('供应商与模型', addProvider);
      if (!draft.providers.length) {
        const empty = element('div', '', 'model-empty');
        empty.append(window.jobFitActionIcon('folder'), element('span', '暂无供应商'));
        registry.append(empty);
      }
      for (const provider of draft.providers) {
        const section = element('div', '', 'model-provider');
        const row = element('div', '', 'model-row');
        const summary = element('div', '', 'model-row-copy');
        summary.append(element('strong', provider.name), element('small', provider.protocol + ' · ' + provider.baseUrl),
          element('small', '交互预览不保存 API Key'));
        row.append(summary, button('编辑供应商', event => editProvider(event.currentTarget, provider), { icon: 'edit' }),
          button('添加模型', event => pickModels(event.currentTarget, provider), { icon: 'add' }));
        section.append(row);
        for (const model of draft.models.filter(item => item.providerId === provider.id)) {
          const modelRow = element('div', '', 'model-row model-item');
          const name = element('div', '', 'model-row-copy');
          const capabilities = checks.filter(([id]) => model.checks.includes(id)).map(([, label]) => label);
          name.append(element('strong', model.name), element('small', model.upstreamModelId),
            element('small', capabilities.length ? capabilities.join(' · ') : '待验证能力'));
          modelRow.append(name, button('编辑模型', event => editModel(event.currentTarget, provider, model), { icon: 'edit' }),
            button('删除模型', () => removeModel(model), { icon: 'remove' }));
          section.append(modelRow);
        }
        registry.append(section);
      }

      const routing = panel('默认模型');
      const activeTasks = [];
      for (const [key, label, needs] of defaults) {
        const picker = modelSelect(key, needs, draft.defaults[key], '未配置');
        const current = element('small', '当前生效 · ' + modelName(active, active.defaults[key]));
        picker.addEventListener('change', () => {
          draft.defaults[key] = picker.value;
          activeTasks.forEach(refresh => refresh());
        });
        routing.append(field(label, picker), current);
      }
      const distribution = element('details', '', 'job-card model-tasks');
      distribution.open = content.querySelector('details')?.open || false;
      distribution.append(element('summary', '按任务配置'));
      for (const [key, label, slot, needs] of tasks) {
        const picker = modelSelect(key, needs, draft.tasks[key], '跟随默认');
        const row = element('div', '', 'model-task');
        const current = element('small');
        function refresh() {
          const selected = draft.tasks[key];
          current.textContent = (selected ? '单独指定 · ' : '跟随默认 · ') + modelName(draft, selected || draft.defaults[slot]);
        }
        activeTasks.push(refresh);
        picker.addEventListener('change', () => { draft.tasks[key] = picker.value; refresh(); });
        refresh();
        row.append(field(label, picker), current, element('small', '当前生效 · ' + modelName(active, active.tasks[key] || active.defaults[slot])));
        distribution.append(row);
      }
      const top = element('div', '', 'model-grid');
      top.append(registry, routing);
      content.replaceChildren(top, distribution);
    }

    head.append(element('h1', '模型服务'), button('保存并启用', enable, { primary: true }));
    announce('交互预览 · 能力验证使用样例，连接测试需接入后端。');
    render();
  }

  window.jobFitModelSettings = { mount };
})();
