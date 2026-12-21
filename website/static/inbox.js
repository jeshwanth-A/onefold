import {$, make, request} from './ui.js';

const dialog = $('#inbox');
const identity = $('#inbox-identity');
const name = $('#inbox-name');
const peer = $('#inbox-peer');
const change = $('#inbox-switch');
const log = $('#inbox-log');
const form = $('#inbox-compose');
const message = $('#inbox-message');
const send = $('button', form);
const error = $('#inbox-error');
const drafts = new Map();
const maintainer = 'Maintainer';
let user = '', timer, version = 0, snapshot, conversation = [];

function report(text) {
  delete error.dataset.source;
  error.textContent = text;
  error.hidden = !text;
}

function render(rows) {
  conversation = rows.filter(row =>
    (row.from_user === user && row.to_user === maintainer) ||
    (row.to_user === user && row.from_user === maintainer)
  ).sort((a, b) => a.id - b.id);
  const key = JSON.stringify(conversation);
  if (key === snapshot) return;
  const follow = !snapshot || log.scrollHeight - log.scrollTop - log.clientHeight < 30;
  snapshot = key;
  const entries = conversation.map(row => {
    const mine = row.from_user === user;
    const item = make('article', mine ? 'inbox-item mine' : 'inbox-item');
    const header = make('div');
    const date = new Date(row.created_at);
    const time = make('time', '', date.toLocaleString(undefined, {
      month:'short', day:'numeric', hour:'numeric', minute:'2-digit'
    }));
    time.dateTime = row.created_at;
    header.append(make('strong', '', mine ? 'You' : maintainer), time);
    item.append(header, make('p', '', row.message));
    return item;
  });
  log.replaceChildren(...(entries.length ? entries : [make('p','empty','No messages yet.')]));
  if (follow) log.scrollTop = log.scrollHeight;
}

async function refresh() {
  clearTimeout(timer);
  if (!dialog.open || !user || document.hidden || send.disabled) return;
  const current = ++version;
  try {
    const {value} = await request('/getinbox?' + new URLSearchParams({user}), {cache:'no-store'});
    if (current !== version) return;
    render(value);
    if (error.dataset.source === 'refresh') report('');
  } catch {
    if (current !== version) return;
    if (!snapshot) log.replaceChildren();
    if (error.hidden || error.dataset.source === 'refresh') {
      report('Couldn’t load messages. Retrying…');
      error.dataset.source = 'refresh';
    }
  }
  timer = setTimeout(refresh, 5000);
}

function switchName(next = '') {
  clearTimeout(timer);
  version++;
  if (user) drafts.set(user, message.value);
  user = next;
  conversation = [];
  snapshot = undefined;
  report('');
  log.replaceChildren();
  identity.hidden = !!user;
  peer.hidden = log.hidden = form.hidden = !user;
  message.value = drafts.get(user) || '';
  if (!user) {
    name.focus();
    name.select();
    return;
  }
  name.value = user;
  $('#inbox-as').textContent = 'Messaging as ' + user;
  log.append(make('p','empty','Loading messages…'));
  message.focus();
  refresh();
}

export function openInbox(visitor) {
  if (!visitor) {
    try { visitor = localStorage.getItem('onefold-visitor'); } catch { /* Storage disabled. */ }
  }
  dialog.showModal();
  switchName(visitor && visitor.toLowerCase() !== 'maintainer' ? visitor : '');
}

$('#open-inbox').onclick = () => openInbox();
change.onclick = () => switchName();
dialog.addEventListener('close', () => switchName());
document.addEventListener('visibilitychange', refresh);
identity.onsubmit = event => {
  event.preventDefault();
  const next = name.value.trim();
  if (!next || next.toLowerCase() === 'maintainer') {
    report('Enter a visitor’s display name.');
    return;
  }
  try { localStorage.setItem('onefold-visitor', next); } catch { /* Storage disabled. */ }
  document.dispatchEvent(new Event('visitor-changed'));
  switchName(next);
};
form.onsubmit = async event => {
  event.preventDefault();
  const text = message.value.trim(), sender = user;
  if (!sender || send.disabled) return;
  if (!text) {
    report('Enter a message.');
    message.focus();
    return;
  }
  version++;
  clearTimeout(timer);
  report('');
  send.disabled = change.disabled = message.disabled = true;
  send.textContent = 'Sending…';
  try {
    const {value:sent} = await request('/postinbox', {
      method:'POST', headers:{'Content-Type':'application/json'},
      body:JSON.stringify({from_user:sender, to_user:maintainer, message:text}),
    });
    drafts.delete(sender);
    if (sender === user) {
      message.value = '';
      snapshot = undefined;
      render([...conversation, sent]);
    }
  } catch {
    if (sender === user) report('Couldn’t confirm delivery. Check the conversation before retrying.');
  } finally {
    send.disabled = change.disabled = message.disabled = false;
    send.textContent = 'Send';
    if (dialog.open) {
      message.focus();
      refresh();
    }
  }
};
message.oninput = () => {
  if (error.dataset.source !== 'refresh') report('');
};
message.onkeydown = event => {
  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) form.requestSubmit();
};
