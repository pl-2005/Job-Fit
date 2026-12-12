(() => {
  const supported = /\.(docx?|md|txt|pdf|pptx?|xlsx?)$/iu;
  const readable = /\.(md|txt)$/iu;
  const draft = {files: [], text: ''};
  let batch = [];
  let refreshImport = () => {};

  function element(tag, text = '', className = '') {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = text;
    return node;
  }

  function button(text, action, primary = false) {
    const node = element('button', text, 'profile-button' + (primary ? ' primary' : ''));
    node.type = 'button';
    node.addEventListener('click', action);
    return node;
  }

  function importPage(workspace, follow) {
    const columns = element('div', '', 'import-stack');
    const files = element('section', '', 'import-panel');
    const drop = element('div', '', 'import-sub import-drop');
    const picker = document.createElement('input');
    picker.type = 'file';
    picker.multiple = true;
    picker.accept = '.doc,.docx,.md,.txt,.pdf,.ppt,.pptx,.xls,.xlsx';
    picker.hidden = true;
    const fileList = element('ul', '', 'import-list import-files');
    const feedback = element('small', '', 'import-hint');
    feedback.setAttribute('role', 'status');
    drop.append(window.jobFitEmptyState('folder', '拖放文件，或从本机选择'),
      element('strong', '拖放文件，或从本机选择'),
      element('p', 'DOC、DOCX、MD、TXT、PDF、PPT、PPTX、XLS、XLSX'),
      window.jobFitIconControl(button('选择文件', () => picker.click()), 'upload'), picker);
    files.append(element('h2', '文件导入'), drop, fileList, feedback);

    const paste = element('section', '', 'import-panel');
    const pasteLabel = element('label', '粘贴文本');
    pasteLabel.htmlFor = 'import-text';
    const pasteHeading = element('h2');
    pasteHeading.append(pasteLabel);
    const input = document.createElement('textarea');
    input.id = 'import-text';
    input.placeholder = '粘贴旧简历片段、笔记，或补录扫描页文字';
    input.value = draft.text;
    paste.append(pasteHeading, input);

    const confirm = element('section', '', 'import-panel');
    const summary = element('div', '', 'import-summary');
    const actions = element('div', '', 'import-actions');
    const submit = button('确认发送并整理', () => {
      batch = sources();
      if (batch.length) follow(['navigate-to', 'S03']);
    }, true);
    actions.append(submit);
    confirm.append(element('h2', '整理前确认'), summary, actions);
    columns.append(files, paste);
    workspace.append(columns, confirm);

    const sources = () => [
      ...draft.files.filter(row => row.ready).map(row => ({
        source: '文件 · ' + row.file.name,
        detail: row.text || '示例原型仅记录此文件的来源。',
        kind: 'file',
      })),
      ...(draft.text.trim() ? [{source: '粘贴文本', detail: draft.text.trim(), kind: 'text'}] : []),
    ];
    const snippet = text => text.length > 400 ? text.slice(0, 400) + '…' : text;

    function refresh() {
      drop.toggleAttribute('data-empty', draft.files.length === 0);
      fileList.replaceChildren(...draft.files.map(row => {
        const li = element('li');
        const label = element('div');
        label.append(element('strong', row.file.name),
          element('small', row.status, 'import-hint'));
        const remove = button('移除', () => {
          draft.files = draft.files.filter(entry => entry !== row);
          refresh();
          drop.querySelector('button').focus();
        });
        window.jobFitIconControl(remove, 'remove', '移除 ' + row.file.name);
        li.append(label, remove);
        return li;
      }));
      const ready = sources();
      summary.replaceChildren(...ready.map(entry => {
        const card = element('div', '', 'import-sub');
        card.append(element('strong', entry.source), element('p', snippet(entry.detail)));
        return card;
      }));
      if (!ready.length) summary.append(window.jobFitEmptyState('file', '请选择文件或粘贴文本。'));
      submit.disabled = !ready.length || draft.files.some(row => row.loading);
    }

    async function addFiles(fileSelection) {
      const rejected = [];
      const pending = [];
      for (const file of fileSelection) {
        if (!supported.test(file.name)) {
          rejected.push(file.name);
          continue;
        }
        if (draft.files.some(row => row.file.name === file.name &&
          row.file.size === file.size && row.file.lastModified === file.lastModified)) continue;
        const loading = readable.test(file.name);
        const row = {file, loading, ready: !loading, status: loading ? '正在读取' : '已选文件 · 示例来源'};
        draft.files.push(row);
        if (loading) pending.push(row);
      }
      feedback.textContent = rejected.length ? '格式不受支持：' + rejected.join('、') : '';
      refresh();
      await Promise.all(pending.map(async row => {
        try {
          row.text = (await row.file.text()).trim();
          row.ready = Boolean(row.text);
          row.status = row.ready ? '已读取 · 可预览' : '文件没有可用文字';
        } catch {
          row.status = '读取失败，可重新选择或粘贴补录';
        } finally {
          row.loading = false;
          refreshImport();
        }
      }));
    }

    picker.addEventListener('change', () => {
      addFiles(Array.from(picker.files));
      picker.value = '';
    });
    drop.addEventListener('dragover', event => {
      event.preventDefault();
      drop.dataset.active = '';
    });
    drop.addEventListener('dragleave', event => {
      if (!drop.contains(event.relatedTarget)) delete drop.dataset.active;
    });
    drop.addEventListener('drop', event => {
      event.preventDefault();
      delete drop.dataset.active;
      addFiles(Array.from(event.dataTransfer.files));
    });
    input.addEventListener('input', () => {
      draft.text = input.value;
      refresh();
    });
    refreshImport = refresh;
    refresh();
  }

  function reviewPage(workspace, follow) {
    const candidates = element('section', '', 'import-panel');
    const list = element('div', '', 'import-review-list');
    const options = element('section', '', 'import-panel');
    const counts = element('p');
    const actions = element('div', '', 'import-actions');
    const save = button('保存所选', () => {
      draft.files = [];
      draft.text = '';
      batch = [];
      follow(['navigate-to', 'S01']);
    }, true);
    const selected = batch.map(() => true);
    const updateCount = () => {
      const count = selected.filter(Boolean).length;
      counts.textContent = `已选 ${count} 项，跳过 ${selected.length - count} 项`;
      save.disabled = !count;
    };
    batch.forEach((entry, i) => {
      const card = element('label', '', 'import-sub');
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.checked = true;
      checkbox.addEventListener('change', () => {
        selected[i] = checkbox.checked;
        updateCount();
      });
      card.append(checkbox, element('strong', ' ' + entry.source), element('p', entry.detail));
      list.append(card);
    });
    candidates.append(element('h2', '候选资料'), counts, list);
    actions.append(save);
    options.append(element('h2', '确认选用'), element('p', '按来源核对本批次资料。保存按钮演示完成流程。'), actions);
    workspace.append(candidates, options);
    updateCount();
  }

  window.jobFitImport = {
    hasBatch: () => Boolean(batch.length),
    mount(stage, screen, follow) {
      const workspace = element('div', '', 'import-workspace');
      if (screen === 'S02') {
        importPage(workspace, follow);
      } else {
        refreshImport = () => {};
        reviewPage(workspace, follow);
      }
      stage.append(workspace);
    },
  };
})();
