const drawings = {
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
  el.innerHTML = drawings[name] || drawings.maintainer;
  return el;
}
document.querySelectorAll('[data-icon]').forEach(node => node.replaceWith(icon(node.dataset.icon)));

export async function request(path, options = {}) {
  const response = await fetch(path, {signal: AbortSignal.timeout(14000), ...options});
  if (response.status === 304) return {unchanged:true};
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(typeof data.detail === 'string' ? data.detail :
      response.status === 422 ? 'Check your name and message.' : 'Could not reach Onefold.');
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
