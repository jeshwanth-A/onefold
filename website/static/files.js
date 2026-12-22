import {$, make, icon, request, copyButton} from './ui.js';

const list = $('#file-list');
const count = $('#file-count');
const error = $('#files-error');
const viewer = $('#file-viewer');
const viewerTitle = $('#file-viewer-title');
const viewerMeta = $('#file-viewer-meta');
const viewerContent = $('#file-viewer-content');
const copyBtn = $('#file-copy');

let snapshot = null;
let currentContent = '';
let openId = 0;

function formatSize(bytes) {
  if (typeof bytes !== 'number' || Number.isNaN(bytes)) return '';
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}

async function openFile(path) {
  const id = ++openId;
  currentContent = '';
  viewerTitle.textContent = path;
  viewerMeta.textContent = 'Loading…';
  viewerContent.textContent = '';
  copyBtn.disabled = true;
  if (!viewer.open) viewer.showModal();

  try {
    const {value} = await request('/file?' + new URLSearchParams({file_path: path}), {cache: 'no-store'});
    if (id !== openId) return;
    currentContent = value?.content ?? '';
    viewerContent.textContent = currentContent;
    const size = value?.size;
    viewerMeta.textContent = size != null ? formatSize(size) : '';
    viewerMeta.title = size != null ? size.toLocaleString() + ' bytes' : '';
    copyBtn.disabled = false;
  } catch (err) {
    if (id !== openId) return;
    viewerMeta.textContent = 'Unavailable';
    viewerContent.textContent = err.message || 'Could not load file.';
  }
}

copyButton(copyBtn, () => currentContent);
viewer.addEventListener('close', () => { openId++; });

function showFiles(files) {
  const key = JSON.stringify(files);
  if (snapshot === key) return;
  snapshot = key;

  count.textContent = files.length;
  count.hidden = false;

  if (!files.length) {
    list.replaceChildren(make('p', 'empty', 'No files yet.'));
    return;
  }

  const rows = files.map(file => {
    const slash = file.path.lastIndexOf('/');
    const name = slash === -1 ? file.path : file.path.slice(slash + 1);
    const folder = slash === -1 ? '' : file.path.slice(0, slash + 1);
    const row = make('button', 'file-row');
    row.type = 'button';
    row.title = file.path;
    row.append(icon('file'), make('span', '', name));
    if (folder) row.append(make('span', 'folder-path', folder));
    if (file.size != null) row.append(make('span', 'meta', formatSize(file.size)));
    row.onclick = () => openFile(file.path);
    return row;
  });

  list.replaceChildren(...rows);
}

export async function loadFiles() {
  try {
    const {value} = await request('/files', {cache: 'no-store'});
    showFiles(value?.files || []);
    error.hidden = true;
  } catch (err) {
    if (snapshot === null) list.replaceChildren();
    error.textContent = err.message || 'Couldn’t refresh files. Retrying…';
    error.hidden = false;
  }
}
