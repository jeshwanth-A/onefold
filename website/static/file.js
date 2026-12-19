import {$, copyButton} from './ui.js';

const path = new URLSearchParams(location.search).get('path') || '';
const reader = $('#reader'), source = $('#source'), mode = $('#mode');
document.title = path + ' · Onefold Demo';
$('#path').textContent = path || 'Project file';
function setMode(raw) {
  mode.textContent = raw ? 'Preview' : 'Source';
  source.hidden = !raw;
  reader.hidden = raw;
}
let blobUrl;
async function openFile() {
  $('#refresh').disabled = true;
  try {
    const url = '/api/file?' + new URLSearchParams({path});
    const response = await fetch(url, {signal:AbortSignal.timeout(14000)});
    if (blobUrl) URL.revokeObjectURL(blobUrl);
    const type = response.headers.get('content-type');
    if (response.ok && type === 'application/pdf') {
      // The browser's native document viewer handles zoom, page selection and search.
      blobUrl = URL.createObjectURL(await response.blob());
      location.replace(blobUrl);
      return;
    }
    if (response.ok && type.startsWith('image/')) {
      const img = new Image();
      img.alt = path;
      blobUrl = URL.createObjectURL(await response.blob());
      img.src = blobUrl;
      reader.replaceChildren(img);
      mode.hidden = true;
      $('#copy').hidden = true;
      setMode(false);
      return;
    }
    const value = await response.json();
    if (!response.ok) throw new Error(typeof value.detail === 'string' ? value.detail : 'File unavailable.');
    source.textContent = value.text;
    // Server-side Markdown has raw HTML and image embedding disabled.
    reader.innerHTML = value.rendered || '';
    for (const link of reader.querySelectorAll('a[href]')) {
      const href = link.getAttribute('href');
      if (/^https?:\/\//i.test(href)) {
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
      } else if (href && !href.startsWith('#') && !href.includes(':')) {
        const local = new URL(href,'https://project.invalid/' + path);
        link.href = '/file?' + new URLSearchParams({path:decodeURIComponent(local.pathname.slice(1))});
      } else link.removeAttribute('href');
    }
    $('#copy').hidden = false;
    mode.hidden = !value.rendered;
    setMode(!source.hidden || !value.rendered);
  } catch (error) {
    mode.hidden = true;
    $('#copy').hidden = true;
    reader.textContent = error.message;
    setMode(false);
  } finally {
    $('#refresh').disabled = false;
  }
}
copyButton($('#copy'), () => source.textContent);
mode.onclick = () => setMode(source.hidden);
$('#refresh').onclick = openFile;
openFile();
