// PDFKit's standalone browser build, served locally like the rest of the site.
importScripts('./vendor/pdfkit-0.21.0.js');

const sections = {
  activity:'Activity', handoffs:'Handoffs', convo:'Conversation',
  discussions:'Discussions', offerings:'Offerings', contributions:'Contributions',
};
const ink = '#20232b', muted = '#596271', accent = '#31634f';
const margin = 46;
const date = value => new Date(value).toISOString().slice(0, 19).replace('T', ' ') + ' UTC';

function record(feed, row, offerings) {
  const author = row.author?.toLowerCase() === 'onefold' ? 'System' : row.author;
  const detail = [author || row.user_name, '#' + row.id, date(row.created_at)];
  let text = row.content;
  if (feed === 'discussions') {
    if (row.parent_id != null) detail.push('Reply to #' + row.parent_id);
    detail.push(row.likes === 1 ? '1 like' : row.likes + ' likes');
    text = row.message;
  } else if (feed === 'offerings') {
    detail[0] = row.name;
    detail.push(row.status);
    text = `${row.reason}\nReceived ${row.received}   ·   Needed ${row.needed}`;
  } else if (feed === 'contributions') {
    detail.push(`${offerings.get(row.offerings_id) || 'Offering'} #${row.offerings_id}`);
  }
  return [detail.join('   ·   '), text];
}

async function createPDF({project, title, generated, feeds}) {
  const response = await fetch('./Inter-Regular.woff');
  if (!response.ok) throw new Error('Missing PDF font');
  const doc = new PDFDocument({
    size:'A4', autoFirstPage:false,
    margins:{left:margin, right:margin, top:66, bottom:56},
    info:{Title:`${project} · ${title}`, Author:'Onefold', Subject:'Public project data'},
  });
  const chunks = [];
  doc.on('data', chunk => chunks.push(chunk));
  doc.on('end', () => postMessage(new Blob(chunks, {type:'application/pdf'})));
  doc.registerFont('Inter', new Uint8Array(await response.arrayBuffer()));
  // Keep exact strings, IDs, timestamps and reply links, even after line wrapping.
  doc.file(new TextEncoder().encode(JSON.stringify(feeds)), {
    name:project + '.json', type:'application/json', description:'Original public records',
  });

  let page = 0, section = '', size = 10, color = ink;
  function style() {
    doc.font('Inter').fontSize(size).fillColor(color);
  }
  function rule(y) {
    doc.moveTo(margin, y).lineTo(doc.page.width - margin, y).lineWidth(.6).stroke('#d8dde2');
  }
  doc.on('pageAdded', () => {
    const right = doc.page.width - margin;
    const bottom = doc.page.height - 39;
    const fixed = {lineBreak:false};
    doc.font('Helvetica-Bold').fontSize(12).fillColor(ink).text('Onefold', margin, 29, fixed);
    doc.font('Helvetica').fontSize(10).fillColor(muted).text('/   ' + project, margin + 53, 30, fixed);
    doc.fillColor(accent).text(section, right - doc.widthOfString(section), 30, fixed);
    rule(48);
    rule(bottom - 11);
    doc.fontSize(8.5).fillColor(muted).text('Downloaded ' + date(generated), margin, bottom, fixed);
    const number = 'Page ' + (++page);
    doc.text(number, right - doc.widthOfString(number), bottom, fixed);
    style();
    doc.x = margin;
    doc.y = doc.page.margins.top;
  });
  doc.addPage();
  const width = doc.page.width - margin * 2;
  const font = doc._font.font;
  function reserve(height) {
    if (doc.y + height > doc.page.maxY()) doc.addPage();
  }

  async function paragraph(text, pointSize, fill) {
    size = pointSize;
    color = fill;
    style();
    // Break exceptionally long tokens before PDFKit measures them repeatedly.
    const normalized = text.replace(/\r\n?/g, '\n').replace(/\t/g, '    ')
      .replace(/(\S{256})(?=\S)/gu, '$1\n');
    for (const line of normalized.split('\n')) {
      if (!line) {
        reserve(size * 1.4);
        doc.y += size * 1.4;
      } else if (/[^ -~]/u.test(line) && Array.from(line).some(c => !font.hasGlyphForCodePoint(c.codePointAt(0)))) {
        await fallbackLine(doc, line, width, size, color, reserve);
      } else {
        doc.text(line, {width, lineGap:2.4});
      }
    }
  }

  doc.font('Helvetica-Bold').fontSize(23).fillColor(ink).text(title);
  doc.y += 6;
  const total = Object.values(feeds).reduce((sum, rows) => sum + rows.length, 0);
  const countLabel = total === 1 ? '1 public record' : total.toLocaleString('en-US') + ' public records';
  await paragraph(`${countLabel}   ·   Original data attached as ${project}.json`, 9, muted);
  const offerings = new Map(feeds.offerings.map(row => [row.id, row.name]));
  for (const [feed, label] of Object.entries(sections)) {
    section = label;
    const rows = feeds[feed].sort((a, b) => a.id - b.id);
    reserve(100);
    if (doc.y > doc.page.margins.top) doc.y += 18;
    doc.outline.addItem(label, {top:doc.y - 10});
    const top = doc.y;
    doc.rect(margin, top, 3, 16).fill('#669a81');
    doc.font('Helvetica-Bold').fontSize(15).fillColor(ink).text(label, margin + 10, top + 1);
    const count = rows.length.toLocaleString('en-US');
    doc.font('Helvetica').fontSize(11).fillColor(muted);
    doc.text(count, doc.page.width - margin - doc.widthOfString(count), top + 3, {lineBreak:false});
    doc.x = margin;
    doc.y = top + 25;
    if (!rows.length) await paragraph('No entries yet.', 10, muted);
    for (const row of rows) {
      reserve(54);
      rule(doc.y);
      doc.y += 8;
      const [meta, body] = record(feed, row, offerings);
      await paragraph(meta, 8.6, accent);
      doc.y += 2;
      await paragraph(body, 10, ink);
      doc.y += 10;
    }
  }
  doc.end();
}

// Let the browser shape scripts and emoji missing from Inter. Only affected
// lines use a bitmap. The PDF's ActualText retains the corresponding characters.
async function fallbackLine(doc, line, width, size, color, reserve) {
  const scale = 3, height = size * 1.55;
  const canvas = new OffscreenCanvas(Math.ceil(width * scale), Math.ceil(height * scale));
  const ctx = canvas.getContext('2d', {alpha:false});
  ctx.scale(scale, scale);
  ctx.font = size + 'px sans-serif';
  async function draw(text) {
    reserve(height);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, width + 1, height + 1);
    ctx.fillStyle = color;
    ctx.fillText(text, 0, size * 1.12);
    const png = await canvas.convertToBlob();
    doc.image(await png.arrayBuffer(), margin, doc.y, {width, height});
    // Readers extract ActualText from a text run, not from an image alone.
    // Mark it in PDF coordinates, then return to PDFKit's top-left origin.
    const flip = [1, 0, 0, -1, 0, doc.page.height];
    doc.save().transform(...flip);
    doc.markContent('Span', {actual:text});
    doc.save().transform(...flip).text(' ', margin, doc.y, {
      lineBreak:false, horizontalScaling:100 * ctx.measureText(text).width / doc.widthOfString(' '),
    }).restore();
    doc.endMarkedContent();
    doc.restore();
    doc.x = margin;
    doc.y += height;
  }
  let part = '';
  for (const {segment} of new Intl.Segmenter().segment(line)) {
    if (part && ctx.measureText(part + segment).width > width - 2) {
      await draw(part);
      part = '';
    }
    part += segment;
  }
  if (part) await draw(part);
}

self.onmessage = event => createPDF(event.data).catch(error => {
  console.error('Project PDF failed', error);
  postMessage(null);
});
