import {$, request} from './ui.js';

const activityFeeds = ['activity', 'handoffs', 'convo'];
const publicFeeds = [...activityFeeds, 'discussions', 'offerings', 'contributions'];

// The API supports LIMIT but no offset. Each response replaces the previous
// prefix. A short response means we've reached the end, even with gaps in IDs.
async function readAll(feed) {
  const limited = activityFeeds.includes(feed) || feed === 'contributions';
  for (let limit = 1000; ; limit *= 2) {
    const path = '/' + feed + (limited ? '?limit=' + limit : '');
    const {value} = await request(path, {cache:'no-store', signal:AbortSignal.timeout(90000)});
    if (!Array.isArray(value)) throw new Error('Invalid feed');
    if (!limited || value.length < limit) return value;
  }
}

async function loadFeeds(feeds) {
  const rows = await Promise.all(feeds.map(readAll));
  return Object.fromEntries(feeds.map((feed, i) => [feed, rows[i]]));
}

export async function allActivityText() {
  const data = await loadFeeds(activityFeeds).catch(() => {
    throw new Error('Couldn’t load all activity. Try again.');
  });
  const labels = {activity:'Activity', handoffs:'Handoff', convo:'Conversation'};
  const entries = activityFeeds.flatMap(feed => data[feed].map(row => ({
    time:Date.parse(row.created_at), id:row.id,
    text:`[${row.created_at}] ${labels[feed]} #${row.id} · ${row.author.toLowerCase()==='onefold'?'System':row.author}\n${row.content}`,
  })));
  if (!entries.length) throw new Error('No activity to copy yet.');
  entries.sort((a, b) => a.time - b.time || a.id - b.id);
  return entries.map(entry => entry.text).join('\n\n');
}

// Load the PDF engine only on download. Long runs can span hundreds of pages.
async function renderPDF(data) {
  const worker = new Worker(new URL('./project-pdf.js', import.meta.url));
  try {
    return await new Promise((resolve, reject) => {
      worker.onmessage = e => e.data instanceof Blob ? resolve(e.data) : reject();
      worker.onerror = worker.onmessageerror = reject;
      worker.postMessage(data);
    });
  } finally {
    worker.terminate();
  }
}

export async function downloadProject() {
  const button = $('#download-all');
  const label = $('span', button);
  const original = label.textContent;
  $('#pdf-error').hidden = true;
  button.disabled = true;
  label.textContent = 'Fetching all data…';
  try {
    const feeds = await loadFeeds(publicFeeds);
    label.textContent = 'Creating PDF…';
    const generated = new Date().toISOString();
    const project = 'MUB';
    const pdf = await renderPDF({project, title:'Most Useful Benchmark', generated, feeds});
    const link = document.createElement('a');
    link.href = URL.createObjectURL(pdf);
    link.download = `Onefold-${project}-${generated.slice(0, 10)}.pdf`;
    document.body.append(link);
    link.click();
    $('#pdf-dialog').close();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  } catch {
    $('#pdf-error').hidden=false;
    $('#pdf-error').textContent='Couldn’t download the full project. Try again.';
  } finally {
    label.textContent = original;
    button.disabled = false;
  }
}
