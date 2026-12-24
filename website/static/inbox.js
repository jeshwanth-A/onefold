import {$, make, request} from './ui.js';
import {accountChanges, requireAccount, sessionExpired} from './user.js';

const dialog = $('#inbox'), threads = $('#inbox-threads'), log = $('#inbox-log');
const form = $('#inbox-compose'), message = $('#inbox-message'), send = $('button', form);
const error = $('#inbox-error'), notice = $('#inbox-notice');
const drafts = new Map();
let account, peer, rows = [], timer, version = 0, snapshot;

const MAINTAINER = {id: null, user_name: 'Onefold maintainer'};

function maintainer() {
  // Non-maintainers post without recipient fields; the server resolves role = 'maintainer'.
  return account.role === 'maintainer' ? account : MAINTAINER;
}

function report(text = '') {
  delete error.dataset.source;
  error.textContent = text;
  error.hidden = !text;
}

function selectPeer(contact) {
  if (peer) drafts.set(peer.id, message.value);
  peer = contact;
  snapshot = undefined;
  message.value = drafts.get(peer?.id) || '';
  form.hidden = !peer || peer.id === account.id;
  const label = peer ? 'Message ' + peer.user_name : 'Message';
  message.setAttribute('aria-label', label);
  message.placeholder = label + '…';
  report();
}

function render() {
  const owner = account.id;
  const contacts = new Map();
  for (const row of rows) {
    const mine = row.from_user === owner;
    const id = mine ? row.to_user : row.from_user;
    const name = mine ? row.receiver_name : row.user_name;
    if (id && !contacts.has(id)) contacts.set(id, {id, user_name:name || 'User ' + id});
  }
  if (account.role !== 'maintainer' && !contacts.size) contacts.set(MAINTAINER.id, MAINTAINER);
  if (peer?.id === null && contacts.size && !contacts.has(null)) {
    const typed = message.value;
    selectPeer(contacts.values().next().value);
    if (typed && !message.value) message.value = typed;
  } else if (!peer && contacts.size) {
    selectPeer(contacts.values().next().value);
  }
  const conversation = rows.filter(row =>
    (row.from_user === owner && row.to_user === peer?.id) ||
    (row.to_user === owner && row.from_user === peer?.id)
  ).sort((a, b) => a.id - b.id);
  const key = JSON.stringify([peer?.id, [...contacts], conversation]);
  if (key === snapshot) return;
  const follow = !snapshot || log.scrollHeight - log.scrollTop - log.clientHeight < 30;
  snapshot = key;
  threads.hidden = !contacts.size || (contacts.size === 1 && account.role !== 'maintainer');
  threads.replaceChildren(...[...contacts.values()].map(contact => {
    const tab = make('button', '', contact.id === owner ? 'My offers' : contact.user_name);
    tab.setAttribute('aria-pressed', contact.id === peer?.id);
    tab.onclick = () => {
      if (contact.id !== peer?.id) {
        selectPeer(contact);
        render();
        $('button[aria-pressed=true]', threads)?.focus();
      }
    };
    return tab;
  }));
  notice.hidden = account.role === 'maintainer';
  if (!notice.hidden) {
    notice.textContent = !peer || peer.id === null
      ? 'Messages with the Onefold maintainer' : 'Messages with ' + peer.user_name;
  }
  const entries = conversation.map(row => {
    const mine = row.from_user === owner;
    const item = make('article', mine ? 'inbox-item mine' : 'inbox-item');
    const header = make('div');
    const date = new Date(row.created_at);
    const time = make('time', '', date.toLocaleString(undefined, {
      month:'short', day:'numeric', hour:'numeric', minute:'2-digit',
    }));
    time.dateTime = row.created_at;
    header.append(make('strong', '', mine ? 'You' : peer.user_name), time);
    item.append(header, make('p', '', row.message));
    return item;
  });
  log.replaceChildren(...(entries.length ? entries : [make('p','empty','No messages yet.')]));
  if (follow) log.scrollTop = log.scrollHeight;
}

async function refresh(interactive = false) {
  clearTimeout(timer);
  if (!dialog.open || !account || document.hidden || send.disabled) return;
  const current = ++version;
  try {
    const {value} = await request('/getinbox', {cache:'no-store'});
    if (current !== version) return;
    rows = value;
    render();
    if (error.dataset.source === 'refresh') report();
  } catch (problem) {
    if (current !== version || sessionExpired(problem, interactive)) return;
    if (!snapshot) log.replaceChildren();
    if (error.hidden || error.dataset.source === 'refresh') {
      report('Couldn’t load messages. Retrying…');
      error.dataset.source = 'refresh';
    }
  }
  timer = setTimeout(refresh, 5000);
}

export async function openInbox(ownOffers = false) {
  const user = await requireAccount('Sign in to open your inbox.');
  if (!user || dialog.open) return;
  account = user;
  dialog.showModal();
  selectPeer(user.role === 'maintainer' && !ownOffers ? null : maintainer());
  notice.hidden = true;
  threads.hidden = true;
  log.replaceChildren(make('p','empty','Loading messages…'));
  if (!form.hidden) message.focus();
  refresh(true);
}

async function sendMessage(recipient, text) {
  const body = recipient?.id != null
    ? {to_user:recipient.id, receiver_name:recipient.user_name, message:text}
    : {message:text};
  const {value} = await request('/postinbox', {
    method:'POST', headers:{'Content-Type':'application/json'},
    body:JSON.stringify(body),
  });
  return value;
}

export function sendToMaintainer(contact, text) {
  return sendMessage(contact, text);
}

$('#open-inbox').onclick = () => openInbox();
function clearInbox() {
  clearTimeout(timer);
  version++;
  account = peer = snapshot = undefined;
  rows = [];
  log.replaceChildren();
  threads.replaceChildren();
  message.value = '';
  message.placeholder = '';
  message.removeAttribute('aria-label');
  notice.textContent = '';
  report();
}
dialog.addEventListener('close', () => {
  if (peer) drafts.set(peer.id, message.value);
  clearInbox();
});
accountChanges.addEventListener('change', () => {
  drafts.clear();
  clearInbox();
  dialog.close();
});
document.addEventListener('visibilitychange', () => refresh());

form.onsubmit = async event => {
  event.preventDefault();
  const text = message.value.trim(), sender = account?.id, recipient = peer;
  if (!sender || !recipient || sender === recipient.id || send.disabled) return;
  if (!text) {
    report('Enter a message.');
    message.focus();
    return;
  }
  version++;
  clearTimeout(timer);
  report();
  send.disabled = message.disabled = threads.inert = true;
  send.textContent = 'Sending…';
  try {
    const sent = await sendMessage(account?.role === 'maintainer' ? recipient : null, text);
    if (sender !== account?.id) return;
    drafts.delete(recipient.id);
    if (recipient.id === peer?.id) {
      message.value = '';
      snapshot = undefined;
      rows.unshift(sent);
      render();
    }
  } catch (problem) {
    if (sender === account?.id && recipient.id === peer?.id && !sessionExpired(problem)) {
      report('Couldn’t confirm delivery. Check the conversation before retrying.');
    }
  } finally {
    send.disabled = message.disabled = threads.inert = false;
    send.textContent = 'Send';
    if (dialog.open) {
      message.focus();
      refresh();
    }
  }
};
message.oninput = () => {
  if (error.dataset.source !== 'refresh') report();
};
message.onkeydown = event => {
  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) form.requestSubmit();
};
