import {$, make, icon, request} from './ui.js';
import {userSelect} from './user.js';

const dialog = $('#discussion');
const thread = $('#thread');
const form = $('#composer');
const message = $('#message');
const send = $('#send');
let posts = [], byId = new Map(), childrenByParent = new Map(), roots = [], snapshot, current, target, toastTimer;
const drafts = new Map();
let activeDraft;
const pending = new Set();
const isRoot = post => post.parent_id == null || !byId.has(post.parent_id);
function flattenReplies(root) {
  const result = [];
  const seen = new Set([root.id]);
  const walk = (parentId, depth) => {
    const kids = (childrenByParent.get(parentId) || [])
      .slice()
      .sort((a,b) => Date.parse(a.created_at)-Date.parse(b.created_at) || a.id-b.id);
    for (const child of kids) {
      if (seen.has(child.id)) continue;
      seen.add(child.id);
      result.push({post:child, depth});
      walk(child.id, depth + 1);
    }
  };
  walk(root.id, 1);
  return result;
}
const likeKey = post => 'onefold-like-' + post.id + '-' + post.created_at + '-' + userSelect.value;
const remember = (key, value) => {
  try { localStorage.setItem(key, value); } catch { /* Storage disabled */ }
};
const saved = key => {
  try { return localStorage.getItem(key); } catch { return ''; }
};
const postComment = data => request('/discuss', {
  method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(data),
});
const likeComment = id => request('/discussions/like?' + new URLSearchParams({target_id:id}), {
  method:'POST',
});
function toast(text) {
  $('#toast').textContent = text;
  $('#toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('#toast').hidden = true; },2600);
}

// Each display name produces a stable, locally drawn pixel portrait.
function portrait(name) {
  const role = name.toLowerCase();
  if (['agent','maintainer','onefold'].includes(role)) {
    const badge = make('span','identity ' + role);
    badge.append(icon(role));
    return badge;
  }
  const badge = make('span','identity avatar');
  let seed = 5381;
  for (const char of name) seed = (seed*33 ^ char.charCodeAt(0)) >>> 0;
  const palette = [
    ['#4b3350','#eface4'], ['#28443b','#8adab8'], ['#40335a','#c1a6fd'],
    ['#483927','#f6c687'], ['#2b3e55','#94c6fa'], ['#513334','#ffaaa1']
  ];
  const [base, color] = palette[seed%palette.length];
  const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','0 0 14 14');
  svg.setAttribute('aria-hidden','true');
  let path = '';
  const pattern = ['0010','0111','1111','1011','1111','0100','1010'];
  for (let y=0;y<7;y++) for (let x=0;x<4;x++) {
    const bit = (seed >> ((y*4+x)%19)) & 1;
    const pixel = (y<2 || y>4 || x===0) ? bit : Number(pattern[y][x]);
    if (pixel) path += 'M'+(3+x)+' '+(3+y)+'h1v1h-1ZM'+(10-x)+' '+(3+y)+'h1v1h-1Z';
  }
  svg.innerHTML = '<circle cx="7" cy="7" r="7" fill="'+base+'"/><path d="'+path+'" fill="'+color+'"/>';
  badge.append(svg);
  return badge;
}

function stamp(value) {
  const d = new Date(value);
  const el = make('time');
  el.dateTime = value;
  el.title = d.toLocaleString();
  const today = d.toDateString() === new Date().toDateString();
  el.textContent = today ? d.toLocaleTimeString('en-GB') :
    d.toLocaleDateString('en-US',{month:'short',day:'numeric',year:d.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined});
  return el;
}

function applyLike(post) {
  const liked = saved(likeKey(post)) === '1';
  for (const button of document.querySelectorAll('[data-like="' + post.id + '"]')) {
    button.classList.toggle('liked', liked);
    button.setAttribute('aria-pressed',liked);
    button.setAttribute('aria-label',(liked ? 'Liked ' : 'Like ') + post.user_name + ' · ' + post.likes);
    button.replaceChildren(icon('heart'),String(post.likes));
    button.disabled = pending.has(post.id) || liked;
  }
}
userSelect.addEventListener('change', () => roots.forEach(applyLike));
async function like(post) {
  const key = likeKey(post);
  if (pending.has(post.id) || saved(key) === '1') return;
  pending.add(post.id);
  applyLike(post);
  try {
    const {value} = await likeComment(post.id);
    remember(key,'1');
    post.likes = value.likes;
    document.dispatchEvent(new Event('discussion-saved'));
  } catch (error) {
    if (dialog.open) $('#form-error').textContent = error.message;
    else toast(error.message);
  } finally {
    pending.delete(post.id);
    applyLike(post);
  }
}

function comment(post, depth) {
  const inThread = depth !== undefined;
  const item = make('article','comment' + (inThread ? ' depth' + Math.min(depth,3) : ''));
  item.dataset.id = post.id;
  const body = make('div','entry-body');
  const header = make('div','entry-head');
  header.append(make('span','author',post.user_name),stamp(post.created_at));
  const actions = make('div','actions');
  const likeButton = make('button','like');
  likeButton.dataset.like = post.id;
  likeButton.onclick = () => like(post);
  actions.append(likeButton);
  if (!inThread) {
    const count = flattenReplies(post).length;
    const open = make('button');
    open.append(icon('message'),count === 1 ? '1 reply' : count + ' replies');
    open.setAttribute('aria-label','Open discussion by ' + post.user_name + ', ' + count + ' replies');
    open.onclick = () => openThread(post);
    actions.append(open);
    item.onclick = e => {
      if (!e.composedPath().some(node => node.tagName === 'BUTTON') && !getSelection().toString()) openThread(post);
    };
  }
  const reply = make('button','reply','Reply');
  reply.onclick = () => inThread ? replyTo(post) : openThread(post,true);
  actions.append(reply);
  body.append(header,make('p','entry-text',post.message),actions);
  item.append(portrait(post.user_name),body);
  return item;
}

function renderThread() {
  if (!current) return;
  const root = byId.get(current.id);
  if (!root) {
    thread.replaceChildren(make('p','empty','This thread is no longer available.'));
    send.disabled = true;
    return;
  }
  current = root;
  const entries = [{post:root, depth:0}, ...flattenReplies(root)];
  const oldTop = thread.scrollTop;
  thread.replaceChildren(...entries.map(({post, depth}) => comment(post, depth)));
  thread.scrollTop = oldTop;
  entries.forEach(({post}) => applyLike(post));
}

export function showDiscussions(rows) {
  const next = JSON.stringify(rows);
  if (snapshot === next) return;
  snapshot = next;
  posts = rows;
  byId = new Map(rows.map(post => [post.id, post]));
  childrenByParent = new Map();
  for (const post of rows) {
    if (post.parent_id == null) continue;
    const list = childrenByParent.get(post.parent_id) || [];
    list.push(post);
    childrenByParent.set(post.parent_id, list);
  }
  roots = rows.filter(isRoot);
  roots.sort((a,b) => Date.parse(b.created_at)-Date.parse(a.created_at) || b.id-a.id);
  $('#thread-count').hidden = false;
  $('#thread-count').textContent = roots.length;
  $('#thread-count').title = roots.length === 1 ? '1 thread' : roots.length+' threads';
  $('#threads').replaceChildren(...(roots.length ? roots.map(row => comment(row)) :
    [make('p','empty','No discussions yet. Start the first thread.')]));
  roots.forEach(applyLike);
  if (dialog.open && current) renderThread();
}

function replyTo(post, focus = true) {
  target = post;
  $('.reply-heading').hidden = !post || post.id === current?.id;
  $('.reply-heading span').textContent = post ? 'Replying to ' + post.user_name : '';
  message.placeholder = post ? 'Reply to ' + post.user_name + '…' : 'Start a discussion…';
  if (focus) message.focus();
}

function openThread(post, focus = false) {
  current = post;
  $('#form-error').textContent = '';
  $('#discussion-title').textContent = post ? 'Discussion' : 'New thread';
  send.textContent = post ? 'Post reply' : 'Post thread';
  send.disabled = false;
  thread.replaceChildren();
  activeDraft = JSON.stringify([userSelect.value, post?.id]);
  const draft = drafts.get(activeDraft);
  message.value = draft?.message || '';
  message.rows = post ? 2 : 5;
  if (post) renderThread();
  replyTo(draft?.target || post,false);
  dialog.showModal();
  thread.scrollTop = 0;
  if (!post || focus) message.focus();
}

dialog.addEventListener('close', () => {
  if (message.value.trim()) drafts.set(activeDraft,{target,message:message.value});
  else drafts.delete(activeDraft);
});
$('#new-thread').onclick = () => openThread(null);
$('#cancel-target').onclick = () => replyTo(current);
message.onkeydown = e => {
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !send.disabled) form.requestSubmit();
};
form.onsubmit = async e => {
  e.preventDefault();
  if (send.disabled) return;
  const user_name = userSelect.value, text = message.value.trim();
  if (!text) {
    $('#form-error').textContent = 'Enter a message.';
    return;
  }
  const original = current;
  const key = activeDraft;
  $('#form-error').textContent = '';
  send.disabled = true;
  send.textContent = 'Posting…';
  try {
    const {value} = await postComment({user_name, message:text, parent_id:target?.id || null});
    drafts.delete(key);
    if (dialog.open && key === activeDraft) {
      message.value = '';
      if (!original) dialog.close();
      else replyTo(current,false);
    }
    showDiscussions([...posts.filter(p => p.id !== value.id), value]);
    if (original && dialog.open) {
      const added = $('[data-id="' + value.id + '"]',thread);
      added?.scrollIntoView({block:'nearest'});
    } else toast(original ? 'Reply posted' : 'Thread posted');
    document.dispatchEvent(new Event('discussion-saved'));
  } catch (error) {
    if (dialog.open) $('#form-error').textContent = error.message;
    else toast(error.message);
  } finally {
    send.disabled = false;
    send.textContent = current ? 'Post reply' : 'Post thread';
  }
};
