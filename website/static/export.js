import {request} from './ui.js';

// The API supports LIMIT but no offset. Each response replaces the previous
// prefix. A short response means we've reached the end, even with gaps in IDs.
async function readAllWorksnaps() {
  for (let limit = 1000; ; limit *= 2) {
    const {value} = await request('/worksnaps?limit=' + limit, {cache:'no-store', signal:AbortSignal.timeout(90000)});
    if (!Array.isArray(value)) throw new Error('Invalid feed');
    if (value.length < limit) return value.map(({heading, summary}) => ({heading, summary}));
  }
}

export async function allWorksnapsText() {
  const rows = await readAllWorksnaps().catch(() => {
    throw new Error('Couldn’t load all worksnaps. Try again.');
  });
  if (!rows.length) throw new Error('No worksnaps to copy yet.');
  return rows.map(({heading, summary}) => heading + '\n' + summary).join('\n\n');
}
