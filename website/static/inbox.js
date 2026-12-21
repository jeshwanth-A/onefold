import {$, make, request} from './ui.js';
import {userSelect, maintainer, visitors, addVisitor} from './user.js';

const dialog = $('#inbox');
const threads = $('#inbox-threads');
const log = $('#inbox-log');
const form = $('#inbox-compose');
const message = $('#inbox-message');
const send = $('button', form);
const error = $('#inbox-error');
const drafts = new Map();
let user = '', peer = '', timer, version = 0, snapshot, conversation = [];
let lastPeer = userSelect.value === maintainer ? [...visitors][0] : userSelect.value;
let ownOffers = false;

userSelect.addEventListener('change', () => {
  if (userSelect.value !== maintainer) lastPeer = userSelect.value;
});

function showThreads() {
  threads.hidden = user !== maintainer;
  if (threads.hidden) return;
  const contacts = [...visitors];
  if (ownOffers) contacts.push(maintainer);
  threads.replaceChildren(...contacts.map(contact => {
    const tab = make('button', '', contact === maintainer ? 'My offers' : contact);
    tab.setAttribute('aria-pressed', contact === peer);
    tab.onclick = () => {
      if (contact !== peer) switchThread(contact);
    };
    return tab;
  }));
  $('button[aria-pressed=true]', threads)?.scrollIntoView({block:'nearest', inline:'nearest'});
}

function saveDraft() {
  if (user) drafts.set(JSON.stringify([user, peer]), message.value);
}

function report(text) {
  delete error.dataset.source;
  error.textContent = text;
  error.hidden = !text;
}

function render(rows) {
  if (user === maintainer) {
    for (const row of rows) {
      const contact = row.from_user === maintainer ? row.to_user : row.from_user;
      if (contact === maintainer) ownOffers = true;
      else addVisitor(contact);
    }
    if (threads.childElementCount !== visitors.size + (ownOffers ? 1 : 0)) showThreads();
  }
  conversation = rows.filter(row =>
    (row.from_user === user && row.to_user === peer) ||
    (row.to_user === user && row.from_user === peer)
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
    header.append(make('strong', '', mine ? 'You' : peer), time);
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

function switchThread(recipient) {
  clearTimeout(timer);
  version++;
  saveDraft();
  user = userSelect.value;
  peer = recipient;
  if (user === maintainer) lastPeer = peer;
  showThreads();
  form.hidden = user === peer;
  conversation = [];
  snapshot = undefined;
  report('');
  message.value = drafts.get(JSON.stringify([user, peer])) || '';
  message.setAttribute('aria-label', 'Message to ' + peer);
  message.placeholder = 'Message ' + peer + '…';
  log.replaceChildren(make('p','empty','Loading messages…'));
  refresh();
}

export function openInbox(preferredPeer) {
  dialog.showModal();
  if (userSelect.value === maintainer && preferredPeer === maintainer) ownOffers = true;
  switchThread(userSelect.value === maintainer ? preferredPeer || lastPeer : maintainer);
}

async function sendMessage(sender, recipient, text) {
  const {value} = await request('/postinbox', {
    method:'POST', headers:{'Content-Type':'application/json'},
    body:JSON.stringify({from_user:sender, to_user:recipient, message:text}),
  });
  return value;
}

export function sendToMaintainer(sender, text) {
  return sendMessage(sender, maintainer, text);
}

$('#open-inbox').onclick = () => openInbox();
dialog.addEventListener('close', () => {
  clearTimeout(timer);
  version++;
  saveDraft();
  user = peer = '';
});
document.addEventListener('visibilitychange', refresh);
form.onsubmit = async event => {
  event.preventDefault();
  const text = message.value.trim(), sender = user, recipient = peer;
  if (!sender || !recipient || sender === recipient || send.disabled) return;
  if (!text) {
    report('Enter a message.');
    message.focus();
    return;
  }
  version++;
  clearTimeout(timer);
  report('');
  send.disabled = message.disabled = true;
  threads.inert = true;
  send.textContent = 'Sending…';
  try {
    const sent = await sendMessage(sender, recipient, text);
    drafts.delete(JSON.stringify([sender, recipient]));
    if (sender === user && recipient === peer) {
      message.value = '';
      snapshot = undefined;
      render([...conversation, sent]);
    }
  } catch {
    if (sender === user && recipient === peer) report('Couldn’t confirm delivery. Check the conversation before retrying.');
  } finally {
    send.disabled = message.disabled = false;
    threads.inert = false;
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
