import {$, make, icon, request, copyButton, showIssue} from './ui.js';

const list = $('#file-rows');
const filter=$('#fileterm'), download=$('#file-download');
let files=[];
const collapsed=new Set(), searchClosed=new Set();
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
  copyBtn.disabled = download.disabled = true;
  if (!viewer.open) viewer.showModal();

  try {
    const {value} = await request('/file?' + new URLSearchParams({file_path: path}), {cache: 'no-store'});
    if (id !== openId) return;
    currentContent = value?.content ?? '';
    viewerContent.textContent = currentContent;
    const size = value?.size;
    viewerMeta.textContent = size != null ? formatSize(size) : '';
    viewerMeta.title = size != null ? size.toLocaleString() + ' bytes' : '';
    copyBtn.disabled = download.disabled = false;
    download.onclick=()=>{
      const url=URL.createObjectURL(new Blob([currentContent],{type:'text/plain;charset=utf-8'}));
      const link=make('a');
      link.href=url;
      link.download=path.split('/').pop();
      link.click();
      setTimeout(()=>URL.revokeObjectURL(url),60000);
    };
  } catch (err) {
    if (id !== openId) return;
    viewerMeta.textContent = 'Unavailable';
    viewerContent.textContent = err.message || 'Could not load file.';
  }
}

copyButton(copyBtn, () => currentContent);
viewer.addEventListener('close', () => { openId++; });


function renderFiles() {
  const query=filter.value.trim().toLowerCase();
  const closed=query?searchClosed:collapsed;
  const branch=()=>({children:new Map(),files:[]}),root=branch();
  for(const file of files){
    if(!file.path.toLowerCase().includes(query))continue;
    const parts=['mub',...file.path.split('/')],name=parts.pop();
    let node=root;
    for(const part of parts){
      if(!node.children.has(part))node.children.set(part,branch());
      node=node.children.get(part);
    }
    node.files.push({...file,name});
  }
  let id=0;
  function renderBranch(node,path,depth) {
    const tree=make('ul','tree-list');
    tree.style.setProperty('--level',depth-1);
    function row(){
      const li=make('li'),button=make('button','file-row');
      button.style.setProperty('--level',depth);
      li.append(button);tree.append(li);
      return button;
    }
    for(const [name,dir] of [...node.children].sort(([a],[b])=>a.localeCompare(b))){
      const key=path+name,button=row(),caret=icon('right'),folder=icon('folder');
      caret.classList.add('caret');folder.classList.add('folder-symbol');
      button.append(caret,folder,make('span','file-name',name));
      button.dataset.folder=key;
      const children=renderBranch(dir,key+'/',depth+1);
      children.id='branch-'+(++id);
      button.after(children);
      button.setAttribute('aria-controls',children.id);
      function update(){
        children.hidden=closed.has(key);
        button.setAttribute('aria-expanded',!children.hidden);
      }
      update();
      button.onclick=()=>{
        if(children.hidden)closed.delete(key);else closed.add(key);
        update();
      };
    }
    for(const file of node.files.sort((a,b)=>a.name.localeCompare(b.name))){
      const button=row();
      button.dataset.file=file.path;
      button.title=file.path;
      button.append(icon('file'),make('span','file-name',file.name),make('span','meta right',formatSize(file.size)));
      button.onclick=()=>openFile(file.path);
    }
    return tree;
  }
  list.replaceChildren(root.children.size?renderBranch(root,'',0):
    make('p','empty',query?'No matching files.':'No files yet.'));
}
filter.oninput=()=>{searchClosed.clear();renderFiles();list.scrollTop=0};
list.onkeydown=event=>{
  const button=event.target.closest('.file-row');
  if(!button||!['ArrowLeft','ArrowRight','ArrowDown','ArrowUp','Home','End'].includes(event.key))return;
  event.preventDefault();
  const rows=[...list.querySelectorAll('button')].filter(row=>row.getClientRects().length);
  const index=rows.indexOf(button), expanded=button.getAttribute('aria-expanded');
  if(event.key==='ArrowLeft'){
    if(expanded==='true')button.click();
    else button.closest('ul').previousElementSibling?.focus();
  }else if(event.key==='ArrowRight'){
    if(expanded==='false')button.click();
    else if(expanded==='true')rows[index+1]?.focus();
  }else rows[{ArrowDown:index+1,ArrowUp:index-1,Home:0,End:rows.length-1}[event.key]]?.focus();
};
export async function loadFiles() {
  try{
    const {value}=await request('/files',{cache:'no-store'});
    const key=JSON.stringify(value.files);
    if(snapshot!==key){
      files=value.files;
      renderFiles();
      snapshot=key;
    }
    showIssue(list,'');
  }catch{
    if(!snapshot)list.replaceChildren();
    showIssue(list,'Can’t refresh files. Retrying…');
  }
}
