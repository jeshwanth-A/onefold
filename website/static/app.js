import {$, make, icon, request, copyButton} from './ui.js';
import {showDiscussions} from './discussions.js';
import {loadOfferings} from './offerings.js';
import {loadContributors} from './contributors.js';
import {loadFiles} from './files.js';
import {allActivityText, downloadProject} from './export.js';

const POLL_INTERVAL_MS = 5000;
let filter = '', search = '', limit = 50, previousLog;
let generation = 0, polling = false, queued = false, timer;
let lastSync = null, offline = false;

function closeMenus() {
  document.querySelectorAll('.dropdown button[aria-expanded=true]').forEach(button => {
    button.setAttribute('aria-expanded','false');
    document.getElementById(button.getAttribute('aria-controls')).hidden = true;
  });
}
document.querySelectorAll('.dropdown > button').forEach(button => {
  button.onclick = () => {
    const willOpen = button.getAttribute('aria-expanded') !== 'true';
    closeMenus();
    if (!willOpen) return;
    button.setAttribute('aria-expanded','true');
    document.getElementById(button.getAttribute('aria-controls')).hidden = false;
  };
});
document.addEventListener('click', e => { if (!e.target.closest('.dropdown') || e.target.closest('#refresh')) closeMenus(); });
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    $('.dropdown button[aria-expanded=true]')?.focus();
    closeMenus();
  }
});
document.querySelectorAll('dialog').forEach(dialog => {
  $('.close',dialog).onclick = () => dialog.close();
  dialog.addEventListener('click', e => {
    if (e.target !== dialog) return;
    const r = dialog.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dialog.close();
  });
});
$('#about').onclick = () => $('#about-dialog').showModal();
$('#download-all').onclick = downloadProject;
copyButton($('#copy-all'), allActivityText);

const names = {agent:'Agent', onefold:'Onefold', handler:'Handler', maintainer:'Maintainer'};
const chats = {
  handoff: {path:'/handoffs', label:'Handoff', empty:'No handoffs yet.'},
  convo: {path:'/convo', label:'Conversation', empty:'No conversation messages yet.'},
};
const isModelOutput = row => row.source === 'activity' && row.author === 'agent';

function decodeOutput(text) {
  // The agent logs stdout and stderr as the Python representation of bytes.
  // Decode the common escapes as text, without evaluating any logged input.
  const bytes = text.match(/^b(['"])([\s\S]*)\1$/);
  if (!bytes) return text;
  const chars = bytes[2].replace(/\\(x[0-9a-f]{2}|[nrt'"\\])/gi, (_, key) =>
    key.length === 3 ? String.fromCharCode(parseInt(key.slice(1),16)) :
    ({n:'\n',r:'\r',t:'\t'}[key] ?? key));
  return new TextDecoder().decode(Uint8Array.from(chars,c=>c.charCodeAt(0)));
}

function parseEvent(row) {
  if (chats[row.source]) return {};
  if (isModelOutput(row)) {
    try {
      const event = JSON.parse(row.content);
      if (event && typeof event.type === 'string') return event;
    } catch {
      // Long commands don't fit in the preview. The dialog fetches them on demand.
      const type = row.content.match(/"type"\s*:\s*"(\w+)"/)?.[1];
      if (row.clipped && type) return {type,text:'Open to read the full entry.'};
    }
  }
  if (row.author !== 'onefold') return {};
  const output = row.content.match(/^returncode:(-?\d+)\nstdout:([\s\S]*)/);
  if (output) {
    const [stdout,stderr] = output[2].split('\nstderr:').map(decodeOutput);
    return {type:'output', code:output[1], text:[stdout,stderr].filter(Boolean).join('\n').trim() || 'No output'};
  }
  if (row.content.startsWith('SQL Error:')) return {type:'error'};
  if (row.content === '[]') return {type:'result',text:'No rows returned.'};
  if (row.content.startsWith('[(')) {
    // Simplify timezone-aware PostgreSQL timestamps in the list, keeping the
    // original result intact in the detail view.
    const text = row.content.replace(
      /datetime\.datetime\((\d{4}), (\d+), (\d+), (\d+), (\d+)(?:, (\d+))?(?:, \d+)?, tzinfo=zoneinfo\.ZoneInfo\(key='(?:GMT|UTC)'\)\)/g,
      (_,y,m,d,h,min,sec) => new Date(Date.UTC(+y,+m-1,+d,+h,+min,+(sec||0))).toLocaleString('en-GB',
        {month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit'}));
    return {type:'result',text};
  }
  return {};
}
function localTime(value) {
  const d = new Date(value);
  const time = make('time');
  time.dateTime = value;
  time.title = d.toLocaleString();
  const day = d.toDateString() === new Date().toDateString() ? '' :
    d.toLocaleDateString('en-US',{month:'short',day:'numeric'}) + ' · ';
  time.textContent = day + d.toLocaleTimeString('en-GB',{hour12:false});
  return time;
}
function activityEntry(row, button, variant = '') {
  const item = make('div', 'activity-entry ' + variant);
  item.dataset.key = row.source + '-' + row.id;
  button.onclick = () => showDetails(row);
  const copy = make('button', 'icon-button copy-message');
  copy.title = 'Copy message';
  copy.setAttribute('aria-label', 'Copy message from ' + row.author + ' #' + row.id);
  copy.append(icon('copy'));
  copyButton(copy, () => row.content);
  item.append(button, copy);
  return item;
}
function logEntry(row, event) {
  const button = make('button','log-item');
  button.title = 'Open activity details';
  const role = Object.hasOwn(names, row.author) ? row.author : 'onefold';
  const badge = make('span','identity ' + role);
  badge.append(icon(role));
  const body = make('span','entry-body');
  const header = make('span','entry-head');
  let kind = chats[row.source]?.label;
  if (isModelOutput(row)) kind = event.type;
  else if (event.type === 'output') kind = event.code === '0' ? 'Output' : 'Exit ' + event.code;
  else if (event.type === 'result') kind = 'Query result';
  else if (event.type === 'error') kind = 'Error';
  header.append(make('span','author',names[row.author] || row.author));
  if (kind) header.append(make('span','kind',kind));
  header.append(make('span','grow'),localTime(row.created_at));
  const text = make('span','entry-text');
  const git = row.content.match(/^Git ([a-f0-9]+) synced to VM$/i);
  if (isModelOutput(row)) {
    text.textContent = row.content;
    text.classList.add('snippet');
  } else if (git) text.append('Git ',make('code','',git[1]),' synced to VM');
  else {
    text.textContent = event.text || row.content;
    if (['output','result'].includes(event.type)) text.classList.add('snippet');
  }
  body.append(header, text);
  button.append(badge,body);
  return activityEntry(row, button);
}
function chatEntry(row) {
  const role = (row.author || '').trim().toLowerCase();
  const variant = Object.hasOwn(names, role) ? role : 'other';
  const card = make('button', 'convo-reader');
  card.title = 'Open ' + chats[row.source].label.toLowerCase() + ' details';
  const head = make('span', 'convo-head');
  const authorLabel = names[role] || row.author || 'Unknown';
  const time = localTime(row.created_at);
  time.textContent = '#' + row.id + ' · ' + time.textContent;
  head.append(make('span', 'convo-author', authorLabel), time);
  card.append(head, make('span', 'convo-text', row.content || ''));
  return activityEntry(row, card, 'convo-msg ' + variant);
}
let detailVersion = 0;
async function showDetails(row) {
  const version = ++detailVersion;
  const chat = chats[row.source];
  const title = (names[row.author] || row.author) + (chat ? ' · ' + chat.label : '');
  $('#detail-title').textContent = title + ' #' + row.id;
  $('.detail-info').textContent = new Date(row.created_at).toLocaleString();
  const body = $('.detail-content');
  body.textContent = 'Loading…';
  $('#copy').disabled = true;
  $('#raw').hidden = true;
  $('#detail').showModal();
  try {
    if (row.clipped) {
      const query = row.source === 'handoff' ? '?handoff=true' : '';
      row = (await request('/api/activity/' + row.id + query)).value;
    }
    if (version !== detailVersion) return;
    const event = parseEvent(row);
    const readable = event.type === 'output' ? 'Exit code ' + event.code + '\n\n' + event.text :
      event.command || event.task || (event.type === 'set_memory' && event.text) || row.content;
    const toggle = $('#raw');
    function display(raw) {
      body.textContent = raw ? row.content : readable;
      if (row.clipped) body.append('\n\n[Showing the first 150,000 characters]');
      toggle.textContent = raw ? 'Preview' : 'Raw';
      toggle.onclick = () => display(!raw);
      body.scrollTop = 0;
    }
    toggle.hidden = readable === row.content;
    display(isModelOutput(row));
    $('#copy').disabled = false;
    body.scrollTop = 0;
  } catch (error) {
    if (version === detailVersion) body.textContent = error.message;
  }
}
copyButton($('#copy'), () => $('.detail-content').textContent);

function renderLog(data) {
  const key = JSON.stringify([data.activity,filter,data.more]);
  if (key === previousLog) return;
  const isConvo = !!chats[filter];
  const list = $('#log'), scroll = $('.activity-scroll');
  const wasConvo = list.classList.contains('convo-mode');
  const wasFirst = previousLog === null;
  const stickBottom = isConvo && (wasFirst || !wasConvo || scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 48);
  previousLog = key;
  list.classList.toggle('convo-mode', isConvo);

  const anchor = !isConvo && scroll.scrollTop > 12 ? [...list.children].find(el => el.getBoundingClientRect().bottom > scroll.getBoundingClientRect().top) : null;
  const oldTop = anchor?.getBoundingClientRect().top;
  const focused = document.activeElement;
  const oldFocus = focused.closest('.activity-entry')?.dataset.key;
  const rows = [];
  if (isConvo) {
    const ordered = [...data.activity].sort((a,b) => Date.parse(a.created_at) - Date.parse(b.created_at) || a.id - b.id);
    for (const row of ordered) rows.push(chatEntry(row));
  } else {
    const entries = data.activity.map(row => ({row, event:parseEvent(row)}));
    // In All, keep the original JSON when the agent also saved a plain chat copy.
    const actions = entries.filter(({event}) => event.type === 'handoff' || event.type === 'respond');
    for (const {row, event} of entries) {
      if (chats[row.source] && row.author === 'agent' && actions.some(action =>
          action.event.type === (row.source === 'handoff' ? 'handoff' : 'respond') &&
          (action.event.message || action.event.task) === row.content &&
          Math.abs(Date.parse(action.row.created_at) - Date.parse(row.created_at)) < 15000)) continue;
      rows.push(logEntry(row,event));
    }
  }
  const message = search ? 'No matching activity.' : isConvo ? chats[filter].empty :
    filter ? 'No activity from ' + names[filter] + ' yet.' : 'No activity yet.';
  list.replaceChildren(...(rows.length ? rows : [make('p','empty',message)]));
  if (stickBottom) scroll.scrollTop = scroll.scrollHeight;
  else {
    const match = anchor && rows.find(node => node.dataset.key === anchor.dataset.key);
    if (match) scroll.scrollTop += match.getBoundingClientRect().top - oldTop;
  }
  if (oldFocus) {
    const item = rows.find(node => node.dataset.key === oldFocus);
    item?.querySelector(focused.matches('.copy-message') ? '.copy-message' : 'button')?.focus({preventScroll:true});
  }
  $('#more-activity').hidden = !data.more || limit >= 2000;
}
$('.filters').onclick = e => {
  const button = e.target.closest('[data-source]');
  if (!button || filter === button.dataset.source) return;
  filter = button.dataset.source;
  for (const tab of $('.filters').children) tab.setAttribute('aria-pressed',tab === button);
  resetLog();
};
function resetLog() {
  limit = 50;
  previousLog = null;
  $('.activity-scroll').scrollTop = 0;
  $('#log').replaceChildren(make('p','empty','Loading activity…'));
  $('#more-activity').hidden = true;
  poll(true);
}
let typing;
function applySearch() {
  const value = $('#term').value.trim();
  if (value === search) return;
  search = value;
  resetLog();
}
function toggleSearch() {
  const box = $('#search');
  box.hidden = !box.hidden;
  $('#find').setAttribute('aria-expanded', !box.hidden);
  if (box.hidden) {
    $('#term').value = '';
    applySearch();
    $('#find').focus();
  } else $('#term').focus();
}
$('#term').oninput = () => { clearTimeout(typing); typing = setTimeout(applySearch,260); };
$('#term').onkeydown = e => {
  if (e.key === 'Escape') toggleSearch();
  if (e.key === 'Enter') applySearch();
};
$('#find').onclick = $('#clear-search').onclick = toggleSearch;
$('#expand').onclick = () => {
  const expanded = $('#activity').classList.toggle('expanded');
  const button = $('#expand');
  button.setAttribute('aria-pressed',expanded);
  button.title = expanded ? 'Collapse activity' : 'Expand activity';
  button.setAttribute('aria-label',button.title);
  button.replaceChildren(icon(expanded ? 'collapse' : 'expand'));
  $('#activity').scrollIntoView({block:'nearest'});
};
$('#more-activity').onclick = () => {
  limit = Math.min(limit+50,2000);
  poll(true);
};

const clock = date => new Date(date).toLocaleTimeString('en-GB');
function status() {
  const state = offline ? 'offline' : lastSync ? 'live' : 'connecting';
  $('#status').dataset.state = state;
  $('#status-label').textContent = {offline:'Retrying', live:'Live', connecting:'Connecting'}[state];
  $('#sync-state').textContent = 'Refreshing every 5 seconds';
  $('#sync-time').textContent = offline ? 'Some updates are unavailable' :
    lastSync ? 'Last refresh ' + clock(lastSync) : 'Connecting…';
}
async function loadSource(source) {
  const query = new URLSearchParams({limit});
  if (source === 'activity' && filter) query.set('author', filter);
  const path = chats[source]?.path || '/activity';
  const {value} = await request(path + '?' + query, {cache:'no-store'});
  return value.map(row => ({...row, source}));
}

async function loadFeed(version) {
  try {
    const sources = !filter ? ['activity', ...Object.keys(chats)] : [chats[filter] ? filter : 'activity'];
    const [discussions, ...results] = await Promise.allSettled([
      request('/discussions').then(({value}) => value), ...sources.map(loadSource),
    ]);
    if (version !== generation) return;

    // Keep the other feeds usable if one endpoint is temporarily unavailable.
    if (discussions.status === 'fulfilled') showDiscussions(discussions.value);
    else if (!lastSync) $('#threads').replaceChildren(make('p','empty','Discussions unavailable.'));
    const feeds = results.filter(result => result.status === 'fulfilled').map(result => result.value);
    if (!feeds.length) throw new Error('Activity unavailable.');
    let combined = feeds.flat();
    combined.sort((a,b) => Date.parse(b.created_at) - Date.parse(a.created_at) || b.id - a.id);
    if (search) {
      const needle = search.toLowerCase();
      combined = combined.filter(row =>
        row.content.toLowerCase().includes(needle) ||
        (row.author || '').toLowerCase().includes(needle)
      );
    }
    const more = combined.length > limit || feeds.some(rows => rows.length === limit);

    renderLog({activity: combined.slice(0, limit), more});
    offline = feeds.length !== sources.length || discussions.status === 'rejected';
    if (!offline) lastSync = new Date();
  } catch {
    if (version !== generation) return;
    offline = true;
    if (!previousLog) $('#log').replaceChildren(make('p','empty','Activity unavailable.'));
  }
  $('#notice').textContent = offline ? 'Couldn’t refresh all updates. Retrying automatically.' : '';
  $('#notice').hidden = !offline;
  status();
}

async function poll(force = false) {
  if (force) generation++;
  clearTimeout(timer);
  if (!force && document.hidden) return;
  if (polling) { queued = true; return; }
  polling = true;
  const start = Date.now();
  await Promise.all([
    loadFeed(generation),
    loadOfferings().then(() => loadContributors()),
    loadFiles(),
  ]);
  polling = false;
  if (queued) {
    queued = false;
    return poll(true);
  }
  if (!document.hidden) timer = setTimeout(poll,Math.max(500,POLL_INTERVAL_MS-(Date.now()-start)));
}

$('#refresh').onclick = () => poll(true);
document.addEventListener('visibilitychange', () => document.hidden ? clearTimeout(timer) : poll());
document.addEventListener('discussion-saved', () => poll(true));
status();
poll().then(() => {
  // The activity panel above the form grows when the first rows arrive.
  if (location.hash === '#offerings' && document.activeElement === document.body) {
    $('#offerings').scrollIntoView();
  }
});
