import {$, make, icon, request, copyButton} from './ui.js';
import {showDiscussions} from './discussions.js';
import {loadOfferings} from './offerings.js';
import {loadConvo} from './convo.js';
import {loadContributors} from './contributors.js';

const POLL_INTERVAL_MS = 5000;
let author = '', search = '', limit = 50, previousLog;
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

const names = {agent:'Agent', onefold:'Onefold', handler:'Handler', handoff:'Handoff'};
const types = {
  command:'Command', memory:'Memory', set_memory:'Memory', handoff:'Handoff',
  discussions:'Discussion', offerings:'Offering', result:'Query result', error:'Error'
};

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
  if (row.author === 'agent') {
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
function logEntry(row, event) {
  const button = make('button','log-item');
  button.dataset.key = (row.source || 'activity') + '-' + row.id;
  button.title = 'Open activity details';
  const role = Object.hasOwn(names, row.author) ? row.author : 'onefold';
  const badge = make('span','identity ' + role);
  badge.append(icon(role));
  const body = make('span','entry-body');
  const header = make('span','entry-head');
  const kind = row.source === 'handoff' ? 'Handoff' :
    event.type === 'output' ? (event.code === '0' ? 'Output' : 'Exit ' + event.code) : types[event.type];
  header.append(make('span','author',names[row.author] || row.author));
  if (typeof kind === 'string') header.append(make('span','kind',kind));
  header.append(make('span','grow'),localTime(row.created_at));
  const text = make('span','entry-text');
  const git = row.content.match(/^Git ([a-f0-9]+) synced to VM$/i);
  if (git) text.append('Git ',make('code','',git[1]),' synced to VM');
  else {
    text.textContent = event.command || event.text || event.message || event.task || (event.type === 'stop' ? 'Run stopped.' : row.content);
    if (event.command || ['output','result'].includes(event.type)) text.classList.add('snippet');
    if (event.command && event.type !== 'command') text.classList.add('sql');
  }
  body.append(header, text);
  button.append(badge,body);
  button.onclick = () => showDetails(row);
  return button;
}
function handoffEntry(row) {
  const role = (row.author || '').trim().toLowerCase();
  const variant = role === 'handler' ? 'handler' : role === 'agent' ? 'agent' : 'other';
  const card = make('button', 'convo-msg ' + variant);
  card.type = 'button';
  card.dataset.key = 'handoff-' + row.id;
  card.title = 'Open handoff details';
  const head = make('span', 'convo-head');
  const authorLabel = names[role] || row.author || 'Unknown';
  const time = localTime(row.created_at);
  time.textContent = '#' + row.id + ' · ' + time.textContent;
  head.append(make('span', 'convo-author', authorLabel), time);
  card.append(head, make('span', 'convo-text', row.content || ''));
  card.onclick = () => showDetails(row);
  return card;
}
let detailVersion = 0;
async function showDetails(row) {
  const version = ++detailVersion;
  const title = (names[row.author] || row.author) + (row.source === 'handoff' ? ' · Handoff' : '');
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
    display(false);
    $('#copy').disabled = false;
    body.scrollTop = 0;
  } catch (error) {
    if (version === detailVersion) body.textContent = error.message;
  }
}
copyButton($('#copy'), () => $('.detail-content').textContent);

function renderLog(data) {
  const key = JSON.stringify([data.activity,author,data.more]);
  if (key === previousLog) return;
  const isConvo = author === 'handoff';
  const list = $('#log'), scroll = $('.activity-scroll');
  const wasConvo = list.classList.contains('convo-mode');
  const wasFirst = previousLog === null;
  const stickBottom = isConvo && (wasFirst || !wasConvo || scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 48);
  previousLog = key;
  list.classList.toggle('convo-mode', isConvo);

  const anchor = !isConvo && scroll.scrollTop > 12 ? [...list.children].find(el => el.getBoundingClientRect().bottom > scroll.getBoundingClientRect().top) : null;
  const oldTop = anchor?.getBoundingClientRect().top;
  const oldFocus = document.activeElement?.dataset.key;
  const rows = [];
  if (isConvo) {
    const ordered = [...data.activity].sort((a,b) => Date.parse(a.created_at) - Date.parse(b.created_at) || a.id - b.id);
    for (const row of ordered) rows.push(handoffEntry(row));
  } else {
    const handoffs = data.activity.filter(row => row.source === 'handoff');
    for (const row of data.activity) {
      const event = parseEvent(row);
      // The agent logs the JSON request just before writing the actual handoff.
      if (event.type === 'handoff' && handoffs.some(h => h.content === (event.message || event.task) &&
          Math.abs(Date.parse(h.created_at)-Date.parse(row.created_at)) < 15000)) continue;
      rows.push(logEntry(row,event));
    }
  }
  const message = search ? 'No matching activity.' : isConvo ? 'No handoffs yet.' :
    author ? 'No activity from ' + names[author] + ' yet.' : 'No activity yet.';
  list.replaceChildren(...(rows.length ? rows : [make('p','empty',message)]));
  if (stickBottom) scroll.scrollTop = scroll.scrollHeight;
  else {
    const match = anchor && rows.find(node => node.dataset.key === anchor.dataset.key);
    if (match) scroll.scrollTop += match.getBoundingClientRect().top - oldTop;
  }
  if (oldFocus) rows.find(node => node.dataset.key === oldFocus)?.focus({preventScroll:true});
  $('#more-activity').hidden = !data.more || limit >= 2000;
}
$('.filters').onclick = e => {
  const button = e.target.closest('[data-source]');
  if (!button || author === button.dataset.source) return;
  author = button.dataset.source;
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
  $('#sync-time').textContent = offline ? 'Couldn’t reach the database' :
    lastSync ? 'Last refresh ' + clock(lastSync) : 'Connecting…';
}
async function loadFeed(version) {
  try {
    const activityQuery = new URLSearchParams({limit});
    if (author && author !== 'handoff') activityQuery.set('author', author);
    const handoffQuery = new URLSearchParams({limit});
    const fetchActivity = author !== 'handoff';
    const fetchHandoffs = !author || author === 'handoff';

    const [activityRes, handoffsRes, discussionsRes] = await Promise.all([
      fetchActivity ? request('/activity?' + activityQuery) : Promise.resolve({value:[]}),
      fetchHandoffs ? request('/handoffs?' + handoffQuery) : Promise.resolve({value:[]}),
      request('/discussions'),
    ]);
    if (version !== generation) return;

    const activities = activityRes.value.map(row => ({...row, source:'activity'}));
    const handoffs = handoffsRes.value.map(row => ({...row, source:'handoff'}));
    let combined = [...activities, ...handoffs];
    combined.sort((a,b) => Date.parse(b.created_at) - Date.parse(a.created_at) || b.id - a.id);
    if (search) {
      const needle = search.toLowerCase();
      combined = combined.filter(row =>
        row.content.toLowerCase().includes(needle) ||
        (row.author || '').toLowerCase().includes(needle)
      );
    }
    const more = activityRes.value.length === limit || handoffsRes.value.length === limit;

    renderLog({activity: combined.slice(0, limit), more});
    showDiscussions(discussionsRes.value);
    lastSync = new Date();
    offline = false;
    $('#notice').hidden = true;
  } catch (error) {
    if (version !== generation) return;
    offline = true;
    $('#notice').textContent = 'Couldn’t refresh from the database. Retrying automatically.';
    $('#notice').hidden = false;
    if (!lastSync || !previousLog) $('#log').replaceChildren(make('p','empty','Activity unavailable.'));
    if (!lastSync) $('#threads').replaceChildren(make('p','empty','Discussions unavailable.'));
  }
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
    loadConvo(),
    loadOfferings().then(() => loadContributors()),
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
