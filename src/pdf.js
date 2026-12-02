const PAGE_W = 595;
const PAGE_H = 842;
const MARGIN = 54;
const LINE = {
  h1: { font: 'F2', size: 18, leading: 24 },
  h2: { font: 'F2', size: 12, leading: 20 },
  body: { font: 'F1', size: 10, leading: 14 },
  meta: { font: 'F1', size: 9, leading: 13 },
};

function winAnsiByte(codePoint) {
  if (codePoint < 128 || (codePoint >= 0xa0 && codePoint <= 0xff)) return codePoint;
  const extras = {
    0x20ac: 0x80,
    0x201a: 0x82,
    0x0192: 0x83,
    0x201e: 0x84,
    0x2026: 0x85,
    0x2020: 0x86,
    0x2021: 0x87,
    0x02c6: 0x88,
    0x2030: 0x89,
    0x0160: 0x8a,
    0x2039: 0x8b,
    0x0152: 0x8c,
    0x017d: 0x8e,
    0x2018: 0x91,
    0x2019: 0x92,
    0x201c: 0x93,
    0x201d: 0x94,
    0x2022: 0x95,
    0x2013: 0x96,
    0x2014: 0x97,
    0x02dc: 0x98,
    0x2122: 0x99,
    0x0161: 0x9a,
    0x203a: 0x9b,
    0x0153: 0x9c,
    0x017e: 0x9e,
    0x0178: 0x9f,
  };
  return extras[codePoint] ?? 0x3f;
}

function pdfLiteral(text) {
  let out = '(';
  for (const char of String(text)) {
    if (char === '(' || char === ')' || char === '\\') {
      out += `\\${char}`;
      continue;
    }
    const byte = winAnsiByte(char.codePointAt(0));
    if (byte >= 32 && byte <= 126) out += String.fromCharCode(byte);
    else out += `\\${byte.toString(8).padStart(3, '0')}`;
  }
  return `${out})`;
}

function wrapLine(text, maxChars) {
  const words = String(text).split(/\s+/).filter(Boolean);
  if (!words.length) return [''];
  const lines = [];
  let current = '';
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (next.length <= maxChars) {
      current = next;
      continue;
    }
    if (current) lines.push(current);
    if (word.length <= maxChars) current = word;
    else {
      for (let i = 0; i < word.length; i += maxChars) {
        lines.push(word.slice(i, i + maxChars));
      }
      current = '';
    }
  }
  if (current) lines.push(current);
  return lines;
}

function maxCharsFor(style, indent = 0) {
  const width = PAGE_W - MARGIN * 2 - indent;
  const widthFactor = style === 'h1' ? 0.55 : style === 'h2' ? 0.5 : 0.47;
  return Math.max(20, Math.floor(width / (LINE[style].size * widthFactor)));
}

function paginate(items) {
  const pages = [];
  let y = PAGE_H - MARGIN;
  let stream = '';

  const flush = () => {
    pages.push(`BT\n${stream}ET\n`);
    stream = '';
    y = PAGE_H - MARGIN;
  };

  for (const item of items) {
    if (item.pageBreak) {
      if (stream) flush();
      continue;
    }
    const style = item.style ?? 'body';
    const indent = item.indent ?? 0;
    // Wrapped continuation lines are pushed right by `hang` so bullets stay readable.
    const hang = item.hang ?? 0;
    const gap = item.gap ?? 0;
    const wrapped = wrapLine(item.text ?? '', maxCharsFor(style, indent + hang));
    for (const [index, line] of wrapped.entries()) {
      const leading = LINE[style].leading + (index === 0 ? gap : 0);
      if (y - leading < MARGIN) flush();
      y -= leading;
      const spec = LINE[style];
      const x = MARGIN + indent + (index === 0 ? 0 : hang);
      stream += `/${spec.font} ${spec.size} Tf\n1 0 0 1 ${x} ${y.toFixed(2)} Tm\n${pdfLiteral(line)} Tj\n`;
    }
  }

  if (stream) flush();
  return pages.length ? pages : ['BT\nET\n'];
}

function asciiBytes(value) {
  const bytes = new Uint8Array(value.length);
  for (let i = 0; i < value.length; i += 1) bytes[i] = value.charCodeAt(i) & 0xff;
  return bytes;
}

export function buildPdf(items) {
  const streams = paginate(items);
  const objects = [
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
  ];

  const contentIds = streams.map((stream) => {
    objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}endstream`);
    return objects.length;
  });

  const pagesId = 3 + contentIds.length * 2;
  const pageIds = contentIds.map((contentId) => {
    objects.push(
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 1 0 R /F2 2 0 R >> >> /Contents ${contentId} 0 R >>`,
    );
    return objects.length;
  });

  objects.push(
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`,
  );
  const catalogId = objects.length + 1;
  objects.push(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`);

  let body = '%PDF-1.4\n';
  const offsets = [0];
  for (let i = 0; i < objects.length; i += 1) {
    offsets.push(body.length);
    body += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
  }

  const startxref = body.length;
  const xref = [
    'xref',
    `0 ${objects.length + 1}`,
    '0000000000 65535 f ',
    ...offsets.slice(1).map((offset) => `${String(offset).padStart(10, '0')} 00000 n `),
    `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>`,
    'startxref',
    String(startxref),
    '%%EOF',
    '',
  ].join('\n');

  return asciiBytes(body + xref);
}
