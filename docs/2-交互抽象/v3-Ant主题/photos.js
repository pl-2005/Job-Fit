(() => {
  const formats = 'JPG、PNG 或 WebP';
  const state = {photos: [], avatar: null, selections: {}};
  let db;
  let activeLibrary;
  const ready = new Promise(resolve => {
    const open = indexedDB.open('jobfit-profile-photos', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('profile');
    open.onerror = open.onblocked = () => resolve();
    open.onsuccess = () => {
      db = open.result;
      const read = db.transaction('profile').objectStore('profile').get('photos');
      read.onsuccess = () => { Object.assign(state, read.result); resolve(); };
      read.onerror = () => resolve();
    };
  }).catch(() => {});

  function persist() {
    if (!db) return;
    db.transaction('profile', 'readwrite').objectStore('profile').put(state, 'photos');
  }

  const element = (tag, text = '', className = '') => {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = text;
    return node;
  };
  const button = (text, run, primary = false) => {
    const node = element('button', text, 'profile-button' + (primary ? ' primary' : ''));
    node.type = 'button';
    node.addEventListener('click', run);
    return node;
  };
  const svg = path => '<svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="' + path + '"/></svg>';
  function image(photo, alt) {
    const img = element('img');
    img.src = photo.url;
    img.alt = alt;
    return img;
  }

  async function readPhoto(file) {
    if (!file || !/\.(jpe?g|png|webp)$/iu.test(file.name)) throw Error('请选择 ' + formats + ' 图片');
    const url = await new Promise((resolve, reject) => {
      const read = new FileReader();
      read.onload = () => resolve(read.result);
      read.onerror = () => reject(Error('图片读取失败'));
      read.readAsDataURL(file);
    });
    const img = await new Promise((resolve, reject) => {
      const probe = new Image();
      probe.onload = () => resolve(probe);
      probe.onerror = () => reject(Error('图片无法打开'));
      probe.src = url;
    });
    return {id: crypto.randomUUID(), name: file.name, url, width: img.naturalWidth, height: img.naturalHeight};
  }

  function filePicker(multiple, select) {
    const input = element('input');
    input.type = 'file';
    input.accept = '.jpg,.jpeg,.png,.webp';
    input.multiple = multiple;
    input.hidden = true;
    input.addEventListener('change', () => {
      const files = [...input.files];
      input.value = '';
      if (files.length) select(files);
    });
    return input;
  }

  function dialog(title, wide = false) {
    const node = element('dialog', '', 'profile-modal photo-dialog' + (wide ? ' photo-wide' : ''));
    node.ariaLabel = title;
    node.addEventListener('close', () => node.remove(), {once: true});
    document.body.append(node);
    node.showModal();
    return node;
  }

  function renderAvatar(target, initials) {
    if (!target) return;
    target.querySelector('img')?.remove();
    const text = target.parentElement.querySelector('[data-avatar-initials]');
    if (text) text.hidden = Boolean(state.avatar);
    if (state.avatar) {
      target.append(image(state.avatar, ''));
      target.style.overflow = 'hidden';
    }
    target.dataset.initials = initials;
  }

  function portrait(photo, initials, alt) {
    const node = element('span', '', 'photo-portrait');
    if (photo) node.append(image(photo, alt));
    else node.textContent = initials;
    return node;
  }

  function openAvatar(initials = 'JF', chosen = null) {
    const modal = dialog('我的头像');
    let mode = chosen ? 'edit' : 'view';
    let candidate = chosen;
    let issue = '';
    function render() {
      modal.classList.toggle('photo-wide', mode === 'edit');
      const body = element('div', '', 'photo-dialog-body');
      const close = button('', () => modal.close());
      close.className = 'photo-close';
      close.ariaLabel = '关闭';
      close.innerHTML = svg('m6 6 12 12M18 6 6 18');
      modal.replaceChildren(element('h2', '我的头像'), close, body);
      if (mode === 'view') {
        const controls = element('div', '', 'photo-avatar-control');
        const preview = button('', () => {mode = 'zoom';render();});
        preview.className = 'photo-avatar-preview';
        preview.ariaLabel = '放大预览头像';
        preview.append(portrait(state.avatar, initials, '当前头像'));
        const edit = button('', () => {mode = 'edit';render();});
        edit.className = 'photo-avatar-edit';
        edit.ariaLabel = '编辑头像';
        edit.innerHTML = svg('m4 20 4-1 11-11-3-3L5 16ZM14 7l3 3');
        controls.append(preview, edit);
        body.append(controls, element('small', formats, 'photo-format'));
      } else if (mode === 'zoom') {
        const large = button('', () => {mode = 'view';render();});
        large.className = 'photo-zoom';
        large.ariaLabel = '退出放大预览';
        large.append(portrait(state.avatar, initials, '当前头像'));
        body.append(large);
      } else {
        const pair = element('div', '', 'photo-pair');
        const current = element('div', '', 'photo-slot');
        current.append(portrait(state.avatar, initials, '当前头像'), element('small', '当前头像'));
        const arrow = element('span', '', 'photo-arrow');
        arrow.innerHTML = svg('M4 12h15m-6-6 6 6-6 6');
        const next = element('div', '', 'photo-slot');
        const setCandidate = async ([file]) => {
          try { candidate = await readPhoto(file); issue = ''; }
          catch (e) { issue = e.message; }
          if (modal.open && mode === 'edit') render();
        };
        const pick = filePicker(false, setCandidate);
        const target = button('', () => pick.click());
        target.className = 'photo-drop';
        target.ariaLabel = '选择新头像';
        if (candidate) target.append(portrait(candidate, '', '待更换头像'));
        else target.innerHTML = svg('M12 5v14M5 12h14');
        target.addEventListener('dragover', event => {event.preventDefault();target.dataset.active = '';});
        target.addEventListener('dragleave', () => delete target.dataset.active);
        target.addEventListener('drop', event => {event.preventDefault();setCandidate([...event.dataTransfer.files]);});
        next.append(target, pick, element('small', candidate ? '新头像' : '拖拽或选择图片'));
        pair.append(current, arrow, next);
        const actions = element('div', '', 'photo-actions photo-avatar-actions');
        const confirm = button('确认更换', () => {
          if (!candidate) return;
          state.avatar = candidate;
          persist();
          document.querySelectorAll('[data-avatar-target]').forEach(target => renderAvatar(target, target.dataset.initials || initials));
          modal.close();
          if (activeLibrary?.region.isConnected) activeLibrary.render();
        }, true);
        confirm.disabled = !candidate;
        const library = element('a', '从个人照片中选择', 'photo-text-link');
        library.href = '#S39';
        library.addEventListener('click', () => modal.close());
        actions.append(library, confirm);
        body.append(pair, element('small', issue || formats, 'photo-format'), actions);
      }
      body.querySelector('button')?.focus();
    }
    render();
  }

  function mountLibrary(parent) {
    const region = element('section', '', 'photo-library');
    let status = '';
    function render() {
      const bar = element('div', '', 'photo-library-bar');
      const pick = filePicker(true, async files => {
        const read = await Promise.allSettled(files.map(readPhoto));
        state.photos.push(...read.filter(r => r.status === 'fulfilled').map(r => r.value));
        persist();
        status = read.some(r => r.status === 'rejected') ? '部分图片无法读取，请使用 ' + formats : '';
        render();
      });
      bar.append(element('small', formats), window.jobFitIconControl(button('上传照片', () => pick.click(), true), 'upload'), pick);
      const grid = element('div', '', 'photo-grid');
      for (const photo of state.photos) {
        const card = element('article', '', 'photo-card');
        if (state.avatar?.id === photo.id) {
          card.append(image(photo, photo.name), element('strong', photo.name), element('small', '当前头像'));
        } else {
          const choose = button('', () => openAvatar('JF', photo));
          choose.classList.add('photo-card-action');
          choose.ariaLabel = '设为头像：' + photo.name;
          choose.title = '设为头像';
          choose.append(image(photo, ''), element('strong', photo.name));
          card.append(choose);
        }
        grid.append(card);
      }
      if (!state.photos.length) grid.append(window.jobFitEmptyState('photo', '暂无个人照片，上传后可用于头像或简历。'));
      region.replaceChildren(bar, grid);
      if (status) region.append(element('p', status));
    }
    render();
    parent.append(region);
    activeLibrary = {region, render};
  }

  function mountResume(parent, key) {
    const region = button('', () => chooseResume(key, render));
    region.classList.add('photo-resume');
    region.setAttribute('aria-haspopup', 'dialog');
    const render = () => {
      const selected = state.photos.find(p => p.id === state.selections[key]);
      const current = selected?.name || '不使用照片';
      region.ariaLabel = '选择简历照片，当前' + current;
      region.replaceChildren(element('strong', '简历照片'), element('span', current), window.jobFitActionIcon('chevron'));
    };
    render();
    parent.append(region);
  }

  function chooseResume(screen, refresh) {
    const modal = dialog('选择简历照片', true);
    const selected = state.selections[screen] || '';
    let choice = selected;
    const group = element('div', '', 'photo-choice');
    const recommendation = state.photos.filter(p => p.width < p.height)
      .sort((a, b) => Math.abs(a.width / a.height - 0.73) - Math.abs(b.width / b.height - 0.73))[0];
    for (const [id, label, photo] of [['', '不使用照片', null], ...state.photos.map(p => [p.id, p.name, p])]) {
      const card = element('label', '', 'photo-card');
      const radio = element('input');
      radio.type = 'radio';radio.name = 'resume-photo';radio.checked = id === selected;
      radio.addEventListener('change', () => {choice = id;});
      card.append(radio);
      if (photo) card.append(image(photo, ''));
      card.append(element('span', label));
      if (photo?.id && photo.id === recommendation?.id) card.append(element('small', 'Agent 推荐'));
      group.append(card);
    }
    const actions = element('div', '', 'photo-actions');
    const library = element('a', '管理个人照片', 'photo-text-link');
    library.href = '#S39';
    library.addEventListener('click', () => modal.close());
    actions.append(button('确认选择', () => {
      state.selections[screen] = choice;
      persist();
      refresh();
      modal.close();
    }, true), library);
    modal.append(element('h2', '选择简历照片'));
    if (!state.photos.length) modal.append(window.jobFitEmptyState('photo', '暂无个人照片，请先上传寸照。'));
    modal.append(group, actions);
    group.querySelector('input')?.focus();
  }

  function mountDraft(parent, screen, position) {
    const source = {S07: 'S05', S34: 'S22'}[screen];
    if (!source) return;
    const photo = state.photos.find(p => p.id === state.selections[source]);
    if (!photo) return;
    const img = image(photo, '已选简历照片');
    img.className = 'photo-draft-thumbnail';
    img.style.top = (screen === 'S07' ? 342 : 247) + 'px';
    position(img, screen === 'S07' ? 825 : 1117, 48, 275);
    parent.append(img);
  }
  window.jobFitPhotos = {
    ready, openAvatar, renderAvatar, mountLibrary, mountResume, mountDraft,
    photoFor: key => state.photos.find(photo => photo.id === state.selections[key]),
    transferSelection(from, to) {
      state.selections[to] = state.selections[from] || '';
      delete state.selections[from];
      persist();
    },
  };
})();
