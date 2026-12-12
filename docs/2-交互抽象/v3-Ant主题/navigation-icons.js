window.jobFitNavigationIcons = {
  profile: '<circle cx="12" cy="8" r="3"/><path d="M5 20v-2a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v2"/>',
  resume: '<path d="M13 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V10Zm0 0v7h7M8 14h8m-8 3h6"/>',
  applications: '<rect x="3" y="7" width="18" height="14" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 13h18m-9 0v2"/>',
  collapse: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16m8-11-3 3 3 3"/>',
  expand: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16m5-11 3 3-3 3"/>',
  location: '<path d="M20 10c0 5-8 11-8 11s-8-6-8-11a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/>',
  settings: '<path d="M9.8 3h4.4l.6 2.2 1.4.8 2.2-.6 2.2 3.8-1.6 1.6v1.6l1.6 1.6-2.2 3.8-2.2-.6-1.4.8-.6 2.2H9.8L9.2 18l-1.4-.8-2.2.6-2.2-3.8L5 12.4v-1.6L3.4 9.2l2.2-3.8 2.2.6 1.4-.8z"/><circle cx="12" cy="11.6" r="3"/>',
};

window.jobFitActionIcons = {
  add: 'M12 5v14M5 12h14',
  edit: 'm14 5 5 5M4 20l4-.8L20 7l-4-4L4.8 15Z',
  close: 'm6 6 12 12M18 6 6 18',
  remove: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10v7m4-7v7',
  upload: 'M12 16V4m-5 5 5-5 5 5M4 15v5h16v-5',
  retry: 'M20 10a8 8 0 1 0-.9 6M20 4v6h-6',
  undo: 'M9 5 4 10l5 5m-5-5h10a5 5 0 0 1 0 10',
  chevron: 'm9 6 6 6-6 6',
  download: 'M12 4v12m-5-5 5 5 5-5M4 16v4h16v-4',
  audio: 'M9 7a3 3 0 0 1 6 0v4a3 3 0 0 1-6 0ZM5 11a7 7 0 0 0 14 0m-7 7v3m-4 0h8',
  video: 'M3 6h12v12H3zm12 4 6-4v12l-6-4',
  text: 'M5 4h14v16H5zm3 5h8m-8 3h8m-8 3h5',
  folder: 'M3 7V5h6l2 2h10v12H3z',
  search: 'M16.5 16.5 21 21M18 11a7 7 0 1 1-14 0 7 7 0 0 1 14 0Z',
  send: 'M12 20V4m-6 6 6-6 6 6',
};

window.jobFitActionIcon = name => {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  for (const [key, value] of Object.entries({
    viewBox: '0 0 24 24', width: 18, height: 18, fill: 'none', stroke: 'currentColor',
    'stroke-width': 1.75, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true',
  })) svg.setAttribute(key, value);
  const path = document.createElementNS(svg.namespaceURI, 'path');
  path.setAttribute('d', window.jobFitActionIcons[name]);
  svg.append(path);
  return svg;
};

window.jobFitStaticActionIcon = {
  '关闭': 'close',
  '选择文件': 'upload',
  '上传照片': 'upload',
  '仅重试英文版': 'retry',
  '重试分析': 'retry',
  '重新渲染': 'retry',
  '撤回本次修改': 'undo',
  '下载两份 Word': 'download',
  '导出 PDF': 'download',
};

window.jobFitIconControl = (node, name, label = node.textContent) => {
  node.replaceChildren(window.jobFitActionIcon(name));
  node.classList.add('icon-action');
  node.title = label;
  node.ariaLabel = label;
  return node;
};
