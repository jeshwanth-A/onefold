const drawings = {
  logout: '<path d="M10 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h5m6-14 5 5-5 5m5-5H9"/>',
  devices: '<path d="M11 16H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v1M8 16v4m-3 0h6"/><rect x="14" y="9" width="8" height="13" rx="1.5"/><path d="M17.5 19h1"/>',
  inbox: '<path d="M3 12.5 5.3 5a2 2 0 0 1 1.9-1.5h9.6A2 2 0 0 1 18.7 5l2.3 7.5v5.7a2.3 2.3 0 0 1-2.3 2.3H5.3A2.3 2.3 0 0 1 3 18.2z"/><path d="M3.1 12.5h5.4a3.5 3.5 0 0 0 7 0H21"/>',
  fileCode:'<path d="M6 2h8l5 5v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z"/><path d="M13 2v6h6m-9 4-2.5 2.5L10 17m4-5 2.5 2.5L14 17"/>',
  table:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M3 14.5h18M9 9v11"/>',
  chip:'<rect x="5" y="5" width="14" height="14" rx="2"/><path d="M9 2v3m6-3v3m-6 14v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3M10 10h4v4h-4z"/>',
  discussion:'<path d="M17 13a2 2 0 0 1-2 2H8l-5 3V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2Z"/><path d="M9 18a2 2 0 0 0 2 1h6l4 2.5V9a2 2 0 0 0-1.5-2"/>',
  arrowUpRight:'<path d="M5 19 19 5M6 5h13v13"/>',
  laptop:'<rect x="4" y="4" width="16" height="13" rx="2"/><path d="M2 20h20"/>',
  right:'<path d="m9 5 7 7-7 7"/>',
  review:'<path d="M5 3h14v18l-4-3-3 3-3-3-4 3zM8 8h8M8 12h5"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/>',
  mail: '<rect x="2.5" y="4.5" width="19" height="15" rx="2.5"/><path d="m4 6 8 6 8-6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  plus: '<path d="M5 12h14M12 5v14"/>',
  x: '<path d="M6 6l12 12M6 18 18 6"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  github: '<path fill="currentColor" stroke="none" d="M12 .7a11.6 11.6 0 0 0-3.67 22.6c.58.1.8-.25.8-.56v-2.16c-3.24.7-3.92-1.37-3.92-1.37-.53-1.35-1.3-1.7-1.3-1.7-1.06-.72.08-.7.08-.7 1.17.08 1.78 1.2 1.78 1.2 1.04 1.8 2.73 1.28 3.39.98.1-.75.41-1.27.74-1.56-2.58-.3-5.3-1.3-5.3-5.75 0-1.27.45-2.32 1.2-3.13-.11-.3-.52-1.48.12-3.08 0 0 .98-.31 3.2 1.2a11.16 11.16 0 0 1 5.81 0c2.23-1.51 3.2-1.2 3.2-1.2.64 1.6.24 2.78.12 3.08.75.81 1.2 1.86 1.2 3.13 0 4.47-2.72 5.45-5.31 5.74.41.36.78 1.07.78 2.16v3.16c0 .31.22.67.81.56A11.6 11.6 0 0 0 12 .7Z"/>',
  pulse: '<path d="M2 12h5l3-9 4 18 3-9h5"/>',
  messages: '<path d="M14 15H7l-4 3V6a2 2 0 0 1 2-2h11a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2Z"/><path d="M8 18h9l4 3V10"/>',
  message: '<path d="M21 11.5a8.6 8.6 0 0 1-9 8.5 10 10 0 0 1-4-.8L3 21l1.5-4.8a7.9 7.9 0 0 1-1.5-4.7 9 8.5 0 0 1 18 0Z"/>',
  heart: '<path d="M12 21 3.7 12.6A5.7 5.7 0 1 1 12 4.9a5.7 5.7 0 0 1 8.3 7.7Z"/>',
  folder: '<path d="M3 6a2 2 0 0 1 2-2h5l2.5 3H19a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/><path d="M3 10h18"/>',
  gift: '<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M5 12v8a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-8M12 8v13M12 8c-1-7-7-7-7-3 0 2 1 3 7 3 6 0 7-1 7-3 0-4-6-4-7 3Z"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.8"/><path d="m16 16 5 5"/>',
  expand: '<path d="M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5"/>',
  collapse: '<path d="M4 9h5V4m11 5h-5V4M9 20v-5H4m16 0h-5v5"/>',
  agent: '<rect x="3" y="7" width="18" height="13" rx="4"/><path d="M12 7V3h-2m-2 9v3m8-3v3"/>',
  maintainer: '<circle cx="12" cy="8" r="4"/><path d="M4.5 20a7.6 6.6 0 0 1 15 0"/>',
  handler: '<circle cx="10" cy="8" r="3.6"/><path d="M3.5 20a6.6 6.6 0 0 1 13 0M16 11l2 2 4-4"/>',
  onefold: '<path d="m5 6 6 6-6 6m8 0h6"/>',
  handoff: '<path d="M5 22V4q3-2 7 0t8 0v10q-4 2-8 0t-7 0"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  file: '<path d="M6 2h8l5 5v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z"/><path d="M13 2v6h6m-11 4h7m-7 4h5"/>',
  copy: '<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M15 5V4a1 1 0 0 0-1-1H5a2 2 0 0 0-2 2v10a1 1 0 0 0 1 1h1"/>',
  stop: '<rect x="5" y="5" width="14" height="14" fill="currentColor" rx="2"/>',
  play: '<path d="M6 4v16l13-8Z"/>',
  refresh: '<path d="M3 11A9 9 0 0 1 19 6l2 2V3m0 5h-5m5 5a9 9 0 0 1-16 5l-2-2v5m0-5h5"/>',
  window: '<rect x="3" y="6" width="15" height="15" rx="2"/><path d="M7 3h12a2 2 0 0 1 2 2v12M3 10h15"/>'
};

export const $ = (selector, parent = document) => parent.querySelector(selector);
export function make(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
}
export function icon(name) {
  const el = document.createElementNS('http://www.w3.org/2000/svg','svg');
  for (const [k,v] of Object.entries({viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':1.8,'stroke-linejoin':'round','stroke-linecap':'round','aria-hidden':true})) el.setAttribute(k,v);
  el.classList.add('icon');
  el.innerHTML = drawings[name] || drawings.maintainer;
  return el;
}
document.querySelectorAll('[data-icon]').forEach(node => node.replaceWith(icon(node.dataset.icon)));

export async function request(path, options = {}) {
  const response = await fetch(path, {signal: AbortSignal.timeout(14000), ...options});
  if (response.status === 304) return {unchanged:true};
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    const error = new Error(typeof data.detail === 'string' ? data.detail :
      response.status === 422 ? 'Check the fields and try again.' : 'Could not reach Onefold.');
    error.status = response.status;
    throw error;
  }
  return {value:await response.json(), etag:response.headers.get('etag')};
}

let toastTimer;
export function toast(text) {
  $('#toast').textContent = text;
  $('#toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('#toast').hidden = true; }, 3200);
}

export function copyButton(button, getText) {
  let reset;
  const label = button.textContent.trim();
  function show(symbol, message) {
    button.replaceChildren(icon(symbol));
    if (label) button.append(make('span', '', message));
  }
  button.onclick = async () => {
    clearTimeout(reset);
    button.disabled = true;
    try {
      const text = getText();
      if (typeof text === 'string') {
        await navigator.clipboard.writeText(text);
      } else {
        show('refresh', 'Copying…');
        // Start the clipboard write during the click, even while the feeds load.
        if (window.ClipboardItem && navigator.clipboard?.write) {
          const data = text.then(value => new Blob([value], {type:'text/plain'}));
          await navigator.clipboard.write([new ClipboardItem({'text/plain':data})]);
        } else {
          const value = await text;
          await navigator.clipboard.writeText(value);
        }
      }
      show('check', 'Copied');
    } catch (error) {
      show('x', 'Copy failed');
      if ($('#toast') && !button.closest('dialog')) {
        toast(error.name === 'Error' ? error.message : 'Couldn’t copy. Check clipboard access and try again.');
      }
    } finally {
      button.disabled = false;
      reset = setTimeout(() => show('copy', label), 1600);
    }
  };
}

const palettes = [
  ['#769389','#c3dbc7','#f1f0cf','#6f9888','#43675d','#273f3d'],
  ['#6185c2','#a7f3da','#ecffdd','#438697','#175473','#142a48'],
  ['#956fb0','#ffd0bc','#ffeacb','#aa739a','#61476d','#2a2040'],
  ['#839bbb','#dce4e4','#fbfbdb','#7989aa','#425372','#202e48'],
  ['#4a8f8f','#f2e4ad','#fffae9','#629578','#2b5f59','#153c44'],
  ['#8582ce','#fed1ac','#fff2cf','#8176b5','#494579','#1c203f']
];
function landscape(name) {
  let seed = 0;
  for (const char of name) seed = (seed * 31 + char.codePointAt(0)) >>> 0;
  const v=seed%palettes.length, [a,b,c,d,e,f]=palettes[v];
  const sky=Array.from({length:30},(_,n)=>'<path fill="'+b+'" opacity="'+n/30+'" d="M0 '+n+'h48v1.2H0z"/>').join('');
  const peak = v%2 ? 'M-3 31 8 23 12 24 28 10 31 14 33 13 51 30V50H0Z':'M-1 21 6 24 16 17 23 22 28 21 43 28 51 23V50H-2Z';
  const detail = v%2 ? `<path fill="${c}" opacity=".85" d="m18 19 10-9 3 4 2-1 6 7-6-3-1 2-4-5-1 3-2-1z"/>`:'';
  return `<span class="avatar"><svg viewBox="0 0 48 48" aria-hidden="true"><rect width="48" height="48" fill="${a}"/>${sky}<circle cx="${v%2?14:31}" cy="${v%2?15:16}" r="${v%2?5:8}" fill="${c}"/><path d="${peak}" fill="${d}"/>${detail}<path d="M-1 29 7 25 14 29 18 26 22 29 32 21 38 24 50 18V50H-1Z" fill="${e}"/><path d="M-1 28 9 33 18 30 28 36 38 31 50 29V50H-1Z" fill="${f}"/><path d="M0 36H48L45 41H5Z" fill="${b}" opacity=".59"/><path d="M0 35 24 39 14 40 43 44 50 39 49 49H0ZM48 30 27 35 49 37Z" fill="${f}"/></svg></span>`;
}


export function avatar(name) {
  const node=make('span');
  // Only drawing coordinates and palette constants enter this SVG.
  node.innerHTML=landscape(name);
  return node.firstElementChild;
}
export function identity(name, date) {
  const row=make('div','of-row threadline');
  row.append(avatar(name),make('span','author',name));
  if(date)row.append(stamp(date));
  return row;
}
export function stamp(value) {
  const time=make('time'), date=new Date(value);
  time.dateTime=value;
  time.title=date.toLocaleString();
  const mins=Math.max(0,Math.floor((Date.now()-date)/60000));
  time.textContent=mins<1?'Just now':mins<60?mins+'m ago':mins<1440?Math.floor(mins/60)+'h ago':
    date.toLocaleDateString('en-GB',{day:'numeric',month:'short'});
  return time;
}

export function showIssue(container, message) {
  let issue=$('.issue',container);
  if (!message) { issue?.remove(); return; }
  if (!issue) {
    issue=make('p','issue');
    issue.setAttribute('role','status');
    container.prepend(issue);
  }
  issue.textContent=message;
}
