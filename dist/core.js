export const MAX_ROWS = 200;
export const FONT_FAMILIES = ['Arial', 'Verdana', 'Georgia'];

export function guessDelimiter(text) {
  const counts = { ',': 0, ';': 0, '\t': 0 };
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') { if (quoted && text[i + 1] === '"') i++; else quoted = !quoted; }
    else if (!quoted && /[\r\n]/.test(c)) break;
    else if (!quoted && c in counts) counts[c]++;
  }
  return Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0];
}

export function parseCSV(input, delimiter = 'auto') {
  const text = input.replace(/^\uFEFF/, '');
  if (!text.trim()) throw new Error('Таблица пуста.');
  if (text.includes('\0')) throw new Error('Не удалось прочитать CSV. Сохраните таблицу в UTF-8.');
  const sep = delimiter === 'auto' ? guessDelimiter(text) : delimiter;
  if (![',', ';', '\t'].includes(sep)) throw new Error('Неизвестный разделитель CSV.');
  const records = [];
  let fields = [], field = '', quoted = false, afterQuote = false;
  const pushField = () => { fields.push(field); field = ''; afterQuote = false; };
  const pushRow = () => { pushField(); if (fields.some(v => v.trim())) records.push(fields); fields = []; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else { quoted = false; afterQuote = true; } }
      else if (c === '\r') { field += '\n'; if (text[i + 1] === '\n') i++; }
      else field += c;
      continue;
    }
    if (c === sep) pushField();
    else if (c === '\r' || c === '\n') { pushRow(); if (c === '\r' && text[i + 1] === '\n') i++; }
    else if (c === '"' && field === '' && !afterQuote) quoted = true;
    else if (afterQuote && /\s/.test(c)) continue;
    else if (c === '"' || afterQuote) throw new Error('Некорректные кавычки в CSV. Пересохраните файл из Excel.');
    else field += c;
  }
  if (quoted) throw new Error('В CSV не закрыты кавычки.');
  if (field || fields.length || afterQuote) pushRow();
  const headers = (records.shift() || []).map(v => v.trim());
  if (!headers.length || headers.some(v => !v)) throw new Error('В первой строке нужны названия всех колонок.');
  if (headers.length > 40) throw new Error('В таблице больше 40 колонок. Оставьте данные для изображений.');
  if (new Set(headers.map(v => v.toLocaleLowerCase('ru'))).size !== headers.length) throw new Error('Названия колонок повторяются. Сделайте их уникальными.');
  if (!records.length) throw new Error('В таблице есть заголовки, но нет товаров.');
  if (records.length > MAX_ROWS) throw new Error(`В этой версии можно обработать до ${MAX_ROWS} товаров за запуск.`);
  const rows = records.map((values, i) => {
    if (values.length !== headers.length) throw new Error(`Строка ${i + 2}: ${values.length} полей вместо ${headers.length}. Проверьте разделитель.`);
    return Object.fromEntries(headers.map((h, j) => [h, values[j].trim()]));
  });
  return { headers, rows, delimiter: sep };
}

export const normalizeSKU = value => String(value || '').trim().normalize('NFC').toLocaleLowerCase('ru');
export const imageSKU = filename => normalizeSKU(filename.replace(/\.(?:jpe?g|png)$/i, ''));
export function safeSKU(value) {
  const sku = String(value || '').trim();
  return !!sku && sku.length <= 100 && !/[\x00-\x1f\x7f/\\:*?"<>|]/.test(sku)
    && !/[. ]$/.test(sku) && !/^\.{1,2}$/.test(sku)
    && !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(sku);
}

export function matchRows(rows, skuColumn, photos) {
  const counts = new Map();
  rows.forEach(row => { const key = normalizeSKU(row[skuColumn]); counts.set(key, (counts.get(key) || 0) + 1); });
  return rows.map(row => {
    const sku = String(row[skuColumn] || '').trim(), key = normalizeSKU(sku);
    const errors = [], candidates = photos.get(key) || [];
    if (!skuColumn) errors.push('Выберите колонку артикула');
    else if (!sku) errors.push('Артикул не заполнен');
    else if (!safeSKU(sku)) errors.push('Артикул нельзя использовать как имя файла');
    if (key && counts.get(key) > 1) errors.push('Артикул повторяется в таблице');
    if (sku && !candidates.length) errors.push('Нет фотографии');
    if (candidates.length > 1) errors.push('Несколько фотографий с этим артикулом');
    const photo = candidates.length === 1 ? candidates[0] : null;
    if (photo?.error) errors.push(photo.error);
    return { sku, key, photo, errors };
  });
}

export function fieldText(field, row) {
  const value = String(row?.[field.column] || '');
  return value ? `${field.prefix || ''}${value}${field.suffix || ''}` : '';
}

function wrap(ctx, text, width) {
  const lines = []; let line = '';
  for (const word of text.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width <= width) { line = next; continue; }
    if (line) { lines.push(line); line = ''; }
    for (const char of word) {
      if (line && ctx.measureText(line + char).width > width) { lines.push(line); line = ''; }
      if (ctx.measureText(char).width > width) return null;
      line += char;
    }
  }
  if (line) lines.push(line);
  return lines;
}

export function fitText(ctx, text, field) {
  if (!text) return { lines: [], size: field.size, fits: true, lineHeight: field.size * 1.18 };
  if (text.length > 300) return { lines: [], size: field.size, fits: false, reason: 'больше 300 символов' };
  const start = Math.round(field.size), end = Math.min(start, field.minSize);
  for (let size = start; size >= end; size--) {
    ctx.font = `${field.bold ? '700' : '400'} ${size}px ${field.font}`;
    const lines = wrap(ctx, text.trim(), field.w), lineHeight = size * 1.18;
    if (lines && lines.length * lineHeight <= field.h) return { lines, size, fits: true, lineHeight };
  }
  return { lines: [], size: end, fits: false, reason: 'не помещается в область' };
}

export function defaultTemplate() {
  return { version: 1, width: 900, height: 1200, backgroundColor: '#f2f4f8', backgroundData: null,
    image: { id: 'image', x: 120, y: 290, w: 660, h: 720, fit: 'contain' },
    fields: [
      { id: 'title', label: 'Название', column: 'title', x: 64, y: 80, w: 772, h: 150, size: 64, minSize: 28, color: '#223a53', font: 'Arial', bold: true, align: 'left', prefix: '', suffix: '' },
      { id: 'color', label: 'Цвет', column: 'color', x: 64, y: 240, w: 772, h: 50, size: 32, minSize: 22, color: '#65768a', font: 'Arial', bold: false, align: 'left', prefix: '', suffix: '' },
      { id: 'volume', label: 'Объём', column: 'volume', x: 64, y: 1020, w: 400, h: 65, size: 44, minSize: 26, color: '#223a53', font: 'Arial', bold: true, align: 'left', prefix: '', suffix: ' мл' },
      { id: 'sku', label: 'Артикул', column: 'sku', x: 64, y: 1120, w: 772, h: 40, size: 24, minSize: 18, color: '#65768a', font: 'Arial', bold: false, align: 'left', prefix: '', suffix: '' }
    ] };
}

export function validateTemplate(value) {
  if (!value || value.version !== 1) throw new Error('Неизвестный формат макета. Нужен JSON, сохраненный в Серии.');
  const isNum = (v, min, max) => Number.isFinite(v) && v >= min && v <= max;
  const color = v => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
  if (!isNum(value.width, 320, 2000) || !isNum(value.height, 320, 2400) || !Number.isInteger(value.width) || !Number.isInteger(value.height)) throw new Error('Недопустимый размер макета.');
  if (!color(value.backgroundColor)) throw new Error('Некорректный цвет фона.');
  if (value.backgroundData !== null && (typeof value.backgroundData !== 'string' || value.backgroundData.length > 12_000_000 || !/^data:image\/(?:png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(value.backgroundData))) throw new Error('Некорректный фон в макете.');
  if (!Array.isArray(value.fields) || value.fields.length > 4) throw new Error('В макете допустимо до четырех текстовых полей.');
  const geometry = layer => layer && isNum(layer.x, 0, value.width) && isNum(layer.y, 0, value.height)
    && isNum(layer.w, 10, value.width) && isNum(layer.h, 10, value.height)
    && layer.x + layer.w <= value.width + .01 && layer.y + layer.h <= value.height + .01;
  if (!geometry(value.image) || value.image.id !== 'image' || !['contain', 'cover'].includes(value.image.fit)) throw new Error('Некорректная область фотографии.');
  const ids = new Set(['image']);
  for (const field of value.fields) {
    if (!geometry(field) || typeof field.id !== 'string' || !/^[a-zA-Z0-9_-]{1,30}$/.test(field.id) || ids.has(field.id)) throw new Error('Некорректное текстовое поле.');
    ids.add(field.id);
    if (!isNum(field.size, 12, 250) || !isNum(field.minSize, 8, field.size) || !color(field.color)
      || !FONT_FAMILIES.includes(field.font) || !['left', 'center', 'right'].includes(field.align) || typeof field.bold !== 'boolean') throw new Error('Некорректные настройки текста.');
    for (const key of ['label', 'column', 'prefix', 'suffix']) if (typeof field[key] !== 'string' || field[key].length > 120) throw new Error('Некорректное название или значение текстового поля.');
  }
  return JSON.parse(JSON.stringify(value));
}

export function csvReport(rows) {
  return '\ufeff' + rows.map(row => row.map(v => {
    let s = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return '"' + s.replaceAll('"', '""') + '"';
  }).join(';')).join('\r\n');
}

const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n; for (let j = 0; j < 8; j++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
export function crc32(data) {
  let c = 0xffffffff; for (const byte of data) c = crcTable[(c ^ byte) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// Stored ZIP: PNG is already compressed. UTF-8 file names, CRC32, no dependencies.
export function makeZip(entries) {
  if (entries.length > 65535) throw new Error('Слишком много файлов в архиве.');
  const encoder = new TextEncoder(), locals = [], central = []; let offset = 0;
  const filenames = new Set();
  for (const entry of entries) {
    if (filenames.has(entry.name)) throw new Error('Повторяющееся имя файла в архиве.');
    filenames.add(entry.name);
    const name = encoder.encode(entry.name), data = entry.data;
    if (!(data instanceof Uint8Array) || name.length > 65535) throw new Error('Некорректный файл для архива.');
    const crc = crc32(data), header = new Uint8Array(30 + name.length), view = new DataView(header.buffer);
    view.setUint32(0, 0x04034b50, true); view.setUint16(4, 20, true); view.setUint16(6, 0x800, true);
    view.setUint16(12, 0x21, true); view.setUint32(14, crc, true); view.setUint32(18, data.length, true);
    view.setUint32(22, data.length, true); view.setUint16(26, name.length, true); header.set(name, 30);
    const dir = new Uint8Array(46 + name.length), dv = new DataView(dir.buffer);
    dv.setUint32(0, 0x02014b50, true); dv.setUint16(4, 20, true); dv.setUint16(6, 20, true); dv.setUint16(8, 0x800, true);
    dv.setUint16(14, 0x21, true); dv.setUint32(16, crc, true); dv.setUint32(20, data.length, true); dv.setUint32(24, data.length, true);
    dv.setUint16(28, name.length, true); dv.setUint32(42, offset, true); dir.set(name, 46);
    locals.push(header, data); central.push(dir); offset += header.length + data.length;
  }
  const centralSize = central.reduce((sum, item) => sum + item.length, 0), end = new Uint8Array(22), ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, entries.length, true); ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true); ev.setUint32(16, offset, true);
  return new Blob([...locals, ...central, end], { type: 'application/zip' });
}
