(() => {
  const {sections, core, optional, sample, palette, layout} = window.jobFitProfileDesign;
  const storageKey = 'jobfit-v3-profile';
  const singleton = new Set(['identity', 'about']);
  const longFields = /^(简介|说明|.*成果|使用场景)$/u;
  let state = structuredClone(sample);
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    for (const key of Object.keys(sections)) {
      if (Array.isArray(saved?.[key]) && saved[key].every(row =>
        Array.isArray(row) && typeof row[0] === 'string' && row.every(value => typeof value === 'string'))) {
        state[key] = saved[key];
      }
    }
  } catch {}

  const colors = Object.keys(palette.light);
  const css = document.createElement('style');
  css.textContent = Object.entries(palette).map(([mode, values]) =>
    `:root[data-theme="${mode}"]{${colors.map(key => `--profile-${key}:${values[key]}`).join(';')}}`
  ).join('\n');
  document.head.append(css);
  const c = Object.fromEntries(colors.map(key => [key, 'var(--profile-' + key + ')']));

  function make(tag, text, className) {
    const element = document.createElement(tag);
    if (text) element.textContent = text;
    if (className) element.className = className;
    return element;
  }

  function control(text, action, primary = false) {
    const button = make('button', text, primary ? 'primary' : '');
    button.type = 'button';
    button.addEventListener('click', action);
    return button;
  }

  function modal(title, description, catalog = false) {
    const dialog = make('dialog', '', 'profile-modal' + (catalog ? ' catalog' : ''));
    dialog.ariaLabel = title;
    dialog.append(make('h2', title), make('p', description));
    dialog.addEventListener('close', () => dialog.remove(), {once: true});
    document.body.append(dialog);
    return dialog;
  }

  function mount(stage, savedAvatar, follow, announce, positionInWorkspace) {
    const surface = make('section');
    surface.ariaLabel = '求职资料板块';
    stage.append(surface);
    let feedbackTimer;

    function place(node, x, y, w, h) {
      node.classList.add('piece');
      node.style.top = y + 'px';
      positionInWorkspace(node, x, w, node.classList.contains('icon-action') ? x : undefined);
      if (h !== undefined) node.style.height = h + 'px';
      surface.append(node);
    }

    function render() {
      surface.replaceChildren();
      const box = (name, x, y, w, h, color = c.panel, radius = 8) => {
        const node = make('div');
        Object.assign(node.style, {background: color, borderRadius: radius + 'px',
          border: color === c.panel ? '1px solid ' + c.border : '0'});
        place(node, x, y, w, h);
      };
      const label = (text, x, y, size, weight, color = c.text) => {
        const node = make('span', text, 'profile-label');
        Object.assign(node.style, {fontSize: size + 'px', fontWeight: weight, color});
        place(node, x, y);
      };
      const button = (text, x, y, w, h, key, style = 'default', icon) => {
        const node = control(text, () => open(key, node));
        node.classList.add('profile-button', style);
        node.dataset.profileAction = key;
        if (icon) window.jobFitIconControl(node, icon);
        place(node, x, y, w, h);
      };
      const row = (text, x, y, w, h, key) => {
        const node = control('', () => open(key, node));
        node.classList.add('profile-button', 'profile-card-row');
        node.dataset.profileAction = key;
        node.ariaLabel = text;
        node.append(window.jobFitActionIcon('chevron'));
        place(node, x, y, w, h);
      };
      const empty = (kind, message, x, y, w, h) => {
        const node = window.jobFitEmptyState(kind, message);
        node.classList.add('profile-empty');
        place(node, x, y, w, h);
      };
      layout({box, label, button, row, empty, c}, state, savedAvatar);
    }

    function open(key, trigger) {
      if (key === 'import') {
        follow(['navigate-to', 'S02']);
      } else if (key === 'photos') {
        follow(['navigate-to', 'S39']);
      } else if (key === 'catalog') {
        catalog();
      } else if (singleton.has(key)) {
        edit(key, 0, trigger);
      } else {
        manage(key, trigger);
      }
    }

    function catalog() {
      const dialog = modal('添加板块', '按求职需要补充资料，保存后可在资料首页查看。', true);
      for (const [heading, keys] of [['常用经历', core], ['补充资料', optional]]) {
        const choices = make('div', '', 'profile-choices');
        for (const key of keys) {
          const existing = state[key]?.length;
          choices.append(control(sections[key][0] + (existing ? ' · ' + existing : ''),
            event => existing ? manage(key, event.currentTarget, dialog) : edit(key, 0, event.currentTarget, null, dialog)));
        }
        dialog.append(make('h3', heading), choices);
      }
      const actions = make('div', '', 'profile-actions');
      actions.append(window.jobFitIconControl(control('关闭', () => dialog.close()), 'close'));
      dialog.append(actions);
      dialog.showModal();
    }

    function manage(key, trigger, parent) {
      const rows = state[key] || [];
      if (!rows.length) {
        edit(key, 0, trigger, null, parent);
        return;
      }
      const [title, description] = sections[key];
      const dialog = modal(title, description);
      const list = make('ul', '', 'profile-rows');
      rows.forEach((row, index) => {
        const item = make('li');
        const entry = control(row[0], () => edit(key, index, trigger, dialog, parent));
        entry.ariaLabel = '编辑' + row[0];
        entry.append(window.jobFitActionIcon('chevron'));
        item.append(entry);
        list.append(item);
      });
      const actions = make('div', '', 'profile-actions');
      actions.append(window.jobFitIconControl(control('关闭', () => dialog.close()), 'close'),
        window.jobFitIconControl(control('新增条目', () => edit(key, rows.length, trigger, dialog, parent), true), 'add'));
      dialog.append(list, actions);
      dialog.showModal();
    }

    function edit(key, index, trigger, manager, parent) {
      const [title, description, fields] = sections[key];
      const values = state[key]?.[index] || [];
      const dialog = modal((values.length ? '编辑' : '添加') + title, description);
      const form = make('form');
      const controls = make('div', '', 'profile-fields');
      const inputs = fields.map((field, i) => {
        const label = make('label', field + (i === 0 ? '（必填）' : ''));
        const input = make(longFields.test(field) ? 'textarea' : 'input');
        if (field === '联系邮箱') input.type = 'email';
        if (field.endsWith('链接')) input.type = 'url';
        if (field.endsWith('时间')) input.placeholder = '例如 2025-03';
        input.required = i === 0;
        input.maxLength = input.tagName === 'TEXTAREA' ? 1200 : 240;
        input.value = values[i] || '';
        if (i === 0) input.autofocus = true;
        label.append(input);
        controls.append(label);
        return input;
      });
      const actions = make('div', '', 'profile-actions');
      const save = make('button', '保存资料', 'primary');
      save.type = 'submit';
      actions.append(control('取消', () => dialog.close()), save);
      form.append(controls, actions);
      dialog.append(form);
      inputs[0].addEventListener('input', () => inputs[0].setCustomValidity(''));
      form.addEventListener('submit', event => {
        event.preventDefault();
        const row = inputs.map(input => input.value.trim());
        if (!row[0]) {
          inputs[0].setCustomValidity('请填写' + fields[0]);
          inputs[0].reportValidity();
          return;
        }
        (state[key] ||= [])[index] = row;
        let message = title + '已保存';
        try { localStorage.setItem(storageKey, JSON.stringify(state)); }
        catch { message += '，当前浏览器无法跨刷新保存'; }
        dialog.close();
        manager?.close();
        parent?.close();
        render();
        (trigger?.isConnected && !parent ? trigger : surface.querySelector('[data-profile-action="' + key + '"]') ||
          surface.querySelector('[data-profile-action="catalog"]'))?.focus();
        stage.querySelector('.profile-feedback')?.remove();
        const feedback = make('div', message, 'piece profile-feedback');
        feedback.setAttribute('aria-hidden', 'true');
        stage.append(feedback);
        clearTimeout(feedbackTimer);
        feedbackTimer = setTimeout(() => feedback.remove(), 4000);
        announce(message);
      });
      dialog.showModal();
    }

    render();
  }

  window.jobFitProfile = {mount};
})();
