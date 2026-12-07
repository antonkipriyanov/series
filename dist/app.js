import { parseCSV, imageSKU, matchRows, defaultTemplate, validateTemplate, fieldText, fitText, makeZip, csvReport, FONT_FAMILIES } from './core.js';
import { initOnboarding } from './onboarding.js';

const $ = id => document.getElementById(id);
const state = { template: defaultTemplate(), rows: [], headers: [], skuColumn: '', photos: new Map(),
  selected: 'title', row: 0, results: [], bg: null, rawCSV: '', dataName: '', demoData: false,
  demoPhotos: false, customLayout: false, revision: 0, busy: false, pending: false, cancelled: false };
const measure = document.createElement('canvas').getContext('2d');
const cache = new Map(); let renderToken = 0, csvJob = 0, templateJob = 0;

function node(tag, className = '', text = '') { const el = document.createElement(tag); el.className = className; el.textContent = text; return el; }
function show(message, error = false) { const el = $('notice'); el.textContent = message; el.className = 'notice' + (error ? ' error' : ''); el.hidden = false; }
function download(blob, filename) {
  const url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = filename; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
function guard(fn) { return async (...args) => { if (state.busy || state.pending) return; state.pending=true; updateSummary(); try { await fn(...args); } catch (e) { show(e.message || 'Не удалось выполнить действие.', true); } finally { state.pending=false; updateSummary(); } }; }
function cleanPhotos() {
  for (const list of state.photos.values()) for (const p of list) if (p.url.startsWith('blob:')) URL.revokeObjectURL(p.url);
  state.photos.clear(); cache.clear(); state.demoPhotos = false;
}
function closeBitmap(image) { if (image && 'close' in image) image.close(); }
async function loadImage(url) {
  const img = new Image(); img.src = url;
  try { await img.decode(); } catch { throw new Error('Файл не удалось открыть как изображение'); }
  if (!img.naturalWidth || img.naturalWidth > 12000 || img.naturalHeight > 12000 || img.naturalWidth * img.naturalHeight > 40_000_000) throw new Error('Изображение слишком большое: максимум 40 Мп');
  return img;
}
async function photoImage(photo) {
  if (cache.has(photo.url)) return cache.get(photo.url);
  const img = await loadImage(photo.url);
  cache.set(photo.url, img);
  while (cache.size > 2) { const first = cache.keys().next().value; closeBitmap(cache.get(first)); cache.delete(first); }
  return img;
}
function fileData(file) { return new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = () => reject(new Error('Файл не удалось прочитать.')); r.readAsDataURL(file); }); }
function checkRaster(file) {
  if (!/\.(?:png|jpe?g)$/i.test(file.name) || !['image/png', 'image/jpeg', ''].includes(file.type)) throw new Error('Поддерживаются только фотографии JPG и PNG.');
  if (file.size > 8 * 1024 * 1024) throw new Error(`${file.name}: файл больше 8 МБ.`);
}
function setSelect(el, options, selected, emptyLabel) {
  el.replaceChildren();
  if (emptyLabel) el.append(new Option(emptyLabel, ''));
  options.forEach(value => el.append(new Option(value, value)));
  el.value = options.includes(selected) ? selected : '';
}
function selectedLayer() { return state.selected === 'image' ? state.template.image : state.template.fields.find(f => f.id === state.selected); }
function validGeometry(layer) { const t = state.template; return layer.x >= 0 && layer.y >= 0 && layer.w >= 10 && layer.h >= 10 && layer.x + layer.w <= t.width + .01 && layer.y + layer.h <= t.height + .01; }

function recompute({ properties = false } = {}) {
  state.revision++;
  state.results = matchRows(state.rows, state.skuColumn, state.photos).map((result, i) => {
    if (!validGeometry(state.template.image)) result.errors.push('Фотография выходит за макет');
    for (const f of state.template.fields) {
      if (!validGeometry(f)) { result.errors.push(`${f.label}: область выходит за макет`); continue; }
      if (!f.column || !state.headers.includes(f.column)) { result.errors.push(`${f.label}: выберите колонку`); continue; }
      const text = fieldText(f, state.rows[i]);
      if (!text) { result.errors.push(`${f.label}: пустое значение`); continue; }
      const fit = fitText(measure, text, f);
      if (!fit.fits) result.errors.push(`${f.label}: ${fit.reason}`);
    }
    return result;
  });
  state.row = Math.max(0, Math.min(state.row, state.rows.length - 1));
  updateSummary(); updateRows(); updateLayers();
  if (properties) updateProperties();
  renderPreview();
}
function updateSummary() {
  const locked = state.busy || state.pending;
  for (const selector of ['.data-panel', '#properties', '#layers']) document.querySelector(selector).inert=locked;
  $('overlay').style.pointerEvents=locked?'none':'';
  $('demo').disabled=locked;
  for (const id of ['tour','start-tour','own-data']) $(id).disabled=locked;
  $('mode-note').textContent=state.demoData ? `Учебный пример · ${state.rows.length} товаров` : state.rows.length ? `Ваша серия · ${state.rows.length} товаров` : 'Начните с таблицы и фотографий или загрузите пример.';
  const ready = state.results.filter(r => !r.errors.length).length;
  $('data-badge').textContent = state.demoData ? 'Пример' : state.rows.length ? `${state.rows.length} строк` : 'Нет таблицы';
  $('csv-info').textContent = state.dataName || 'До 200 строк · UTF-8 или Windows-1251';
  $('photo-count').textContent = [...state.photos.values()].reduce((s, list) => s + list.length, 0);
  $('photo-info').textContent = state.demoPhotos ? 'Иллюстрации для примера. Товары вымышлены.' : 'Имя файла должно совпадать с артикулом. Регистр букв не важен.';
  $('ready-count').textContent = ready;
  $('ready-label').textContent = `из ${state.rows.length} товаров без ошибок`;
  $('export-hint').textContent = !state.rows.length ? 'Добавьте таблицу и фотографии.' : ready === state.rows.length ? 'Файлы сопоставлены. Перед выгрузкой проверьте макет.' : `Нужно исправить ошибок в товарах: ${state.rows.length - ready}. Подробности — в таблице ниже.`;
  $('export').disabled = locked || !state.rows.length || ready !== state.rows.length;
  $('download-one').disabled = locked || !state.results[state.row] || !!state.results[state.row].errors.length;
  $('error-report').disabled = !state.results.some(r => r.errors.length);
  $('previous').disabled = state.row === 0 || locked;
  $('next').disabled = state.row >= state.rows.length - 1 || locked;
  $('table-count').textContent = state.rows.length;
  $('canvas-size').textContent = `${state.template.width} × ${state.template.height} px`;
  $('field-count').textContent = `${state.template.fields.length} / 4`;
  $('add-field').disabled = state.template.fields.length >= 4 || locked;
}
function updateRows() {
  const body = $('rows'), frag = document.createDocumentFragment(), onlyErrors = $('only-errors').checked;
  let visible = 0;
  state.results.forEach((result, i) => {
    if (onlyErrors && !result.errors.length) return;
    visible++;
    const tr = node('tr', i === state.row ? 'selected' : '');
    const choose = () => { if (state.busy || state.pending) return; state.row = i; updateSummary(); updateRows(); renderPreview(); };
    tr.addEventListener('click', choose);
    const sku = node('td'); const button = node('button', 'text-button', result.sku || `Строка ${i + 2}`); button.addEventListener('click', e => { e.stopPropagation(); choose(); }); sku.append(button);
    const titleField = state.template.fields.find(f => f.id === 'title') || state.template.fields[0];
    const title = titleField ? state.rows[i][titleField.column] || '—' : '—';
    const status = node('td'); status.append(node('span', 'status ' + (result.errors.length ? 'error' : 'ok'), result.errors.length ? result.errors.join(' · ') : 'Готово'));
    tr.append(sku, node('td', '', title.slice(0,100)), node('td', '', result.photo?.name || '—'), status); frag.append(tr);
  });
  body.replaceChildren(frag); $('empty-table').hidden = visible > 0;
  $('empty-table').textContent = state.rows.length ? 'В этой серии ошибок нет.' : 'Загрузите таблицу или откройте пример.';
}
function updateLayers() {
  const list = $('layers'); list.replaceChildren();
  const all = [{ ...state.template.image, label: 'Фотография' }, ...state.template.fields];
  for (const layer of all) {
    const b = node('button', 'layer' + (layer.id === state.selected ? ' active' : ''));
    b.setAttribute('aria-pressed', String(layer.id === state.selected));
    b.append(node('span', 'layer-symbol', layer.id === 'image' ? '▧' : 'T'), node('span', '', layer.label));
    if (layer.id !== 'image' && !state.headers.includes(layer.column)) b.append(node('span', 'layer-note', 'Колонка?'));
    b.onclick = () => { if (state.busy || state.pending) return; state.selected = layer.id; updateLayers(); updateProperties(); drawOverlay(); };
    list.append(b);
  }
}
function labeledInput(label, input) { const l = node('label', '', label); l.append(input); return l; }
function numeric(label, key, min, max, layer, onChange = recompute) {
  const input = document.createElement('input'); input.type = 'number'; input.min = min; input.max = max; input.step = 1; input.value = Math.round(layer[key]); input.dataset.prop = key;
  input.addEventListener('change', () => {
    if (state.busy || state.pending) return;
    let v = Number(input.value); if (!Number.isFinite(v) || input.value.trim() === '') v = layer[key];
    layer[key] = Math.max(min, Math.min(max, Math.round(v))); input.value = layer[key];
    if (key === 'size' && layer.minSize > layer.size) { layer.minSize = layer.size; const smaller = $('properties').querySelector('[data-prop=minSize]'); if (smaller) smaller.value = layer.minSize; }
    if (key === 'minSize' && layer.minSize > layer.size) { layer.minSize = layer.size; input.value = layer.minSize; }
    onChange();
  });
  return labeledInput(label, input);
}
function updateProperties() {
  const root = $('properties'), layer = selectedLayer(); root.replaceChildren(); if (!layer) return;
  const header = node('div', 'property-header'); header.append(node('h2', '', layer.id === 'image' ? 'Фотография' : 'Текстовое поле'));
  if (layer.id !== 'image') { const remove = node('button', 'text-button danger', 'Удалить'); remove.onclick = () => { if (state.busy || state.pending) return; state.customLayout=true; state.template.fields = state.template.fields.filter(f => f.id !== layer.id); state.selected = 'image'; recompute({ properties: true }); }; header.append(remove); }
  root.append(header);
  const stack = node('div', 'property-stack');
  if (layer.id !== 'image') {
    const column = document.createElement('select'); column.dataset.prop = 'column'; setSelect(column, state.headers, layer.column, 'Выберите колонку');
    column.onchange = () => { layer.column = column.value; layer.label = column.value || 'Текст'; recompute(); };
    stack.append(labeledInput('Данные из колонки', column));
    const font = document.createElement('select'); setSelect(font, FONT_FAMILIES, layer.font); font.onchange = () => { layer.font = font.value; recompute(); };
    stack.append(labeledInput('Шрифт', font));
    for (const [label, key] of [['Перед значением', 'prefix'], ['После значения', 'suffix']]) {
      const input = document.createElement('input'); input.value = layer[key]; input.maxLength = 120; input.dataset.prop = key; input.oninput = () => { layer[key] = input.value; recompute(); }; stack.append(labeledInput(label, input));
    }
    root.append(stack);
    const sizes = node('div', 'two-controls'); sizes.append(numeric('Размер, px', 'size', 12, 250, layer), numeric('Минимум, px', 'minSize', 8, 250, layer)); root.append(sizes);
    const color = document.createElement('input'); color.type = 'color'; color.value = layer.color; color.oninput = () => { layer.color = color.value; recompute(); }; const colorLabel = labeledInput('Цвет текста', color); colorLabel.className = 'color-control'; root.append(colorLabel);
    const aligns = document.createElement('select'); for (const [v, text] of [['left', 'По левому краю'], ['center','По центру'], ['right','По правому краю']]) aligns.append(new Option(text,v)); aligns.value = layer.align; aligns.onchange = () => { layer.align = aligns.value; recompute(); };
    const line = node('div','two-controls'); line.append(labeledInput('Выравнивание', aligns)); const bold = document.createElement('input'); bold.type = 'checkbox'; bold.checked = layer.bold; bold.onchange = () => { layer.bold = bold.checked; recompute(); }; const bl = node('label','checkbox-label'); bl.append(bold, document.createTextNode('Жирный')); line.append(bl); root.append(line);
  } else {
    const fit = document.createElement('select'); fit.append(new Option('Вписать целиком', 'contain'), new Option('Заполнить с обрезкой', 'cover')); fit.value = layer.fit; fit.onchange = () => { layer.fit = fit.value; recompute(); }; root.append(labeledInput('Размещение фотографии', fit));
    root.append(node('p','file-note','В режиме «Вписать целиком» пропорции сохраняются, фотография не обрезается.'));
  }
  root.append(node('div','property-divider','ОБЛАСТЬ НА МАКЕТЕ, PX'));
  const grid = node('div','position-grid'); grid.append(numeric('X', 'x', 0, state.template.width - 10, layer), numeric('Y', 'y', 0, state.template.height - 10, layer), numeric('Ширина', 'w', 10, state.template.width, layer), numeric('Высота', 'h', 10, state.template.height, layer)); root.append(grid);
  if (layer.id !== 'image') root.append(node('p','file-note','Текст переносится и уменьшается до минимального размера. Если он не помещается, экспорт остановится.'));
}

function paintImage(ctx, img, area) {
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
  const factor = (area.fit === 'cover' ? Math.max : Math.min)(area.w / iw, area.h / ih), w = iw * factor, h = ih * factor;
  ctx.save(); ctx.beginPath(); ctx.rect(area.x, area.y, area.w, area.h); ctx.clip(); ctx.drawImage(img, area.x + (area.w - w)/2, area.y + (area.h - h)/2, w, h); ctx.restore();
}
async function drawCard(index, template = state.template) {
  const canvas = document.createElement('canvas'); canvas.width = template.width; canvas.height = template.height;
  const ctx = canvas.getContext('2d'); ctx.fillStyle = template.backgroundColor; ctx.fillRect(0,0,canvas.width,canvas.height);
  if (state.bg) ctx.drawImage(state.bg,0,0,canvas.width,canvas.height);
  const result = state.results[index], row = state.rows[index];
  if (result?.photo && !result.photo.error) {
    try { paintImage(ctx, await photoImage(result.photo), template.image); }
    catch (e) { result.photo.error = e.message; throw e; }
  } else {
    const a = template.image; ctx.fillStyle = '#dfe5ec'; ctx.fillRect(a.x,a.y,a.w,a.h); ctx.fillStyle = '#7b8ba0'; ctx.font = '26px Arial'; ctx.textAlign = 'center'; ctx.fillText('Фотография товара',a.x+a.w/2,a.y+a.h/2);
  }
  for (const f of template.fields) {
    const text = fieldText(f,row), fit = fitText(ctx,text,f);
    if (!fit.fits || !text) continue;
    ctx.save(); ctx.beginPath(); ctx.rect(f.x,f.y,f.w,f.h); ctx.clip(); ctx.fillStyle=f.color; ctx.font=`${f.bold?'700':'400'} ${fit.size}px ${f.font}`; ctx.textAlign=f.align; ctx.textBaseline='top';
    const x = f.align === 'left' ? f.x : f.align === 'right' ? f.x+f.w : f.x+f.w/2;
    fit.lines.forEach((line,i) => ctx.fillText(line,x,f.y+i*fit.lineHeight)); ctx.restore();
  }
  return canvas;
}
async function renderPreview() {
  const token = ++renderToken;
  $('current-sku').textContent = state.results[state.row]?.sku || 'Макет';
  $('row-position').textContent = state.rows.length ? `${state.row+1} / ${state.rows.length}` : '0 / 0';
  $('row-issues').textContent = state.results[state.row]?.errors.join(' · ') || '';
  const t = structuredClone(state.template);
  try {
    const rendered = await drawCard(state.row,t); if (token !== renderToken) return;
    const canvas = $('preview'); canvas.width=t.width; canvas.height=t.height; canvas.getContext('2d').drawImage(rendered,0,0);
    $('canvas-wrap').style.aspectRatio = `${t.width} / ${t.height}`;
    drawOverlay();
  } catch(e) { if (token !== renderToken) return; show(e.message,true); recompute(); }
}
function drawOverlay() {
  const overlay = $('overlay'); overlay.width=state.template.width; overlay.height=state.template.height;
  const ctx = overlay.getContext('2d'), layer=selectedLayer(); if (!layer) return;
  const scale = state.template.width / Math.max(300,overlay.clientWidth);
  ctx.strokeStyle='#315de2'; ctx.lineWidth=1.5*scale; ctx.setLineDash([5*scale,4*scale]); ctx.strokeRect(layer.x,layer.y,layer.w,layer.h);
  ctx.setLineDash([]); ctx.fillStyle='#fff';
  for(const [x,y] of [[layer.x,layer.y],[layer.x+layer.w,layer.y],[layer.x,layer.y+layer.h],[layer.x+layer.w,layer.y+layer.h]]){ctx.fillRect(x-3*scale,y-3*scale,6*scale,6*scale);ctx.strokeRect(x-3*scale,y-3*scale,6*scale,6*scale);}
}
let drag = null;
const point = e => { const r=$('overlay').getBoundingClientRect();return {x:(e.clientX-r.left)*state.template.width/r.width,y:(e.clientY-r.top)*state.template.height/r.height}; };
$('overlay').onpointerdown = e => {
  if(state.busy||state.pending)return; const p=point(e), selected=selectedLayer();
  const layers=[...state.template.fields].reverse().concat(state.template.image);
  const hit = selected && p.x>=selected.x&&p.x<=selected.x+selected.w&&p.y>=selected.y&&p.y<=selected.y+selected.h ? selected : layers.find(l=>p.x>=l.x&&p.x<=l.x+l.w&&p.y>=l.y&&p.y<=l.y+l.h);
  if(!hit)return; state.selected=hit.id;updateLayers();updateProperties();drawOverlay();
  state.customLayout=true;drag={id:e.pointerId,x:p.x,y:p.y,originalX:hit.x,originalY:hit.y,layer:hit};$('overlay').setPointerCapture(e.pointerId);
};
$('overlay').onpointermove = e => {if(!drag||drag.id!==e.pointerId)return;const p=point(e),l=drag.layer;l.x=Math.round(Math.max(0,Math.min(state.template.width-l.w,drag.originalX+p.x-drag.x)));l.y=Math.round(Math.max(0,Math.min(state.template.height-l.h,drag.originalY+p.y-drag.y)));for(const k of ['x','y']){const el=$('properties').querySelector(`[data-prop=${k}]`);if(el)el.value=l[k];}renderPreview();};
const stopDrag=()=>{if(drag){drag=null;recompute();}};$('overlay').onpointerup=stopDrag;$('overlay').onpointercancel=stopDrag;

function mapTable(parsed, preserve = false) {
  state.rows=parsed.rows; state.headers=parsed.headers; state.row=0;
  const sku=state.headers.find(h=>/^(sku|артикул|код|артикул товара)$/i.test(h))||state.headers[0];
  state.skuColumn=preserve&&state.headers.includes(state.skuColumn)?state.skuColumn:sku;
  setSelect($('sku-column'),state.headers,state.skuColumn);
  if(!state.customLayout && (!preserve || state.template.fields.some(f=>!state.headers.includes(f.column)))){
    const defaults=defaultTemplate().fields, others=state.headers.filter(h=>h!==state.skuColumn).slice(0,3);
    state.template.fields=others.map((col,i)=>({...defaults[i],column:col,label:col,suffix:/^(volume|объем|объём)$/i.test(col)?' мл':''}));
    state.template.fields.push({...defaults[3],column:state.skuColumn}); state.selected=state.template.fields[0].id;
  }
}
async function readCSV(file) {
  const job=++csvJob;if(file.size>2*1024*1024)throw new Error('CSV больше 2 МБ. Уменьшите таблицу.');
  const bytes=await file.arrayBuffer();let text,encoding='UTF-8';
  try{text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{text=new TextDecoder('windows-1251').decode(bytes);encoding='Windows-1251';}
  const sep=$('delimiter').value==='tab'?'\t':$('delimiter').value, parsed=parseCSV(text,sep);if(job!==csvJob)return;
  const wasDemo=state.demoData;if(state.demoPhotos)cleanPhotos();
  state.rawCSV=text;state.dataName=`${file.name} · ${encoding} · ${parsed.rows.length} строк`;state.demoData=false;
  mapTable(parsed,!wasDemo);recompute({properties:true});show('Таблица загружена. Проверьте колонку артикула и добавьте фотографии.');
}
$('csv-file').onchange=guard(async e=>{const file=e.target.files[0];e.target.value='';if(file)await readCSV(file);});
$('delimiter').onchange=guard(()=>{if(!state.rawCSV)return;const parsed=parseCSV(state.rawCSV,$('delimiter').value==='tab'?'\t':$('delimiter').value);mapTable(parsed,true);recompute({properties:true});});
$('sku-column').onchange=()=>{if(state.busy||state.pending)return;state.skuColumn=$('sku-column').value;const f=state.template.fields.find(x=>x.id==='sku');if(f)f.column=state.skuColumn;recompute({properties:true});};

function addPhotos(files) {
  const accepted=[...files].filter(f=>/\.(png|jpe?g)$/i.test(f.name));if(!accepted.length)throw new Error('В выбранных файлах нет JPG или PNG.');
  accepted.forEach(checkRaster);
  const current=state.demoPhotos?[]:[...state.photos.values()].flat();
  if(current.length+accepted.length>200)throw new Error('Можно добавить до 200 фотографий. Очистите список перед новой серией.');
  if(current.reduce((s,p)=>s+(p.size||0),0)+accepted.reduce((s,f)=>s+f.size,0)>100*1024*1024)throw new Error('Общий размер фотографий больше 100 МБ. Уменьшите фотографии или размер серии.');
  if(state.demoPhotos)cleanPhotos();
  for(const file of accepted){const key=imageSKU(file.name),list=state.photos.get(key)||[];list.push({name:file.name,url:URL.createObjectURL(file),size:file.size});state.photos.set(key,list);}
  recompute();show(`Добавлено фотографий: ${accepted.length}. Имена сопоставлены с артикулами.`);
}
for(const id of ['photo-files','photo-folder'])$(id).onchange=guard(e=>{const files=[...e.target.files];e.target.value='';if(files.length)addPhotos(files);});
$('clear-photos').onclick=guard(()=>{cleanPhotos();recompute();show('Фотографии очищены. Таблица и макет сохранены.');});

function resizeTemplate(width,height) {
  const t=state.template, rx=width/t.width, ry=height/t.height;
  for(const layer of [t.image,...t.fields]){layer.x=Math.round(layer.x*rx);layer.y=Math.round(layer.y*ry);layer.w=Math.max(10,Math.round(layer.w*rx));layer.h=Math.max(10,Math.round(layer.h*ry));layer.x=Math.min(layer.x,width-layer.w);layer.y=Math.min(layer.y,height-layer.h);}
  t.width=width;t.height=height;
}
function syncTemplateControls(){const t=state.template;$('canvas-width').value=t.width;$('canvas-height').value=t.height;$('background-color').value=t.backgroundColor;$('clear-background').hidden=!t.backgroundData;$('background-info').textContent=t.backgroundData?'Фон загружен и сохраняется вместе с макетом.':'Фон без переменных текстов и фото товара.';}
for(const id of ['canvas-width','canvas-height'])$(id).onchange=guard(()=>{const w=Number($('canvas-width').value),h=Number($('canvas-height').value);if(!Number.isInteger(w)||!Number.isInteger(h)||w<320||w>2000||h<320||h>2400){syncTemplateControls();throw new Error('Размер: ширина 320–2000 px, высота 320–2400 px.');}resizeTemplate(w,h);recompute({properties:true});});
$('background-color').oninput=()=>{if(state.busy||state.pending)return;state.template.backgroundColor=$('background-color').value;renderPreview();};
$('background-file').onchange=guard(async e=>{const file=e.target.files[0];e.target.value='';if(!file)return;checkRaster(file);const job=++templateJob;const data=await fileData(file),img=await loadImage(data);if(job!==templateJob)return;state.template.backgroundData=data;state.bg=img;syncTemplateControls();recompute();const same=Math.abs(img.naturalWidth/img.naturalHeight-state.template.width/state.template.height)<.01;show(same?'Фон загружен. Разместите переменные элементы поверх него.':'Пропорции фона отличаются от макета. Он растянут на весь холст; при необходимости измените размеры макета.');});
$('clear-background').onclick=guard(()=>{templateJob++;state.template.backgroundData=null;state.bg=null;syncTemplateControls();recompute();});
$('save-template').onclick=guard(()=>{validateTemplate(state.template);download(new Blob([JSON.stringify(state.template,null,2)],{type:'application/json'}),'seriya-template.json');show('Макет сохранен. Таблица и фотографии товаров в JSON не входят.');});
$('template-file').onchange=guard(async e=>{const file=e.target.files[0];e.target.value='';if(!file)return;if(file.size>13*1024*1024)throw new Error('Файл макета больше 13 МБ.');const job=++templateJob;let parsed;try{parsed=JSON.parse(await file.text());}catch{throw new Error('Файл не является корректным JSON.');}const template=validateTemplate(parsed),bg=template.backgroundData?await loadImage(template.backgroundData):null;if(job!==templateJob)return;state.template=template;state.customLayout=true;state.bg=bg;state.selected='image';syncTemplateControls();recompute({properties:true});show('Макет открыт. Проверьте соответствие колонок вашей таблице.');});
$('add-field').onclick=guard(()=>{if(state.template.fields.length>=4)return;const base=defaultTemplate().fields[1];const next={...base,id:'text_'+Date.now().toString(36),label:'Новое поле',column:state.headers.find(h=>!state.template.fields.some(f=>f.column===h))||state.headers[0]||'',x:40,y:40,w:Math.min(600,state.template.width-80),h:Math.min(100,state.template.height-80),suffix:''};state.customLayout=true;state.template.fields.push(next);state.selected=next.id;recompute({properties:true});});

$('previous').onclick=()=>{if(state.row>0&&!state.busy&&!state.pending){state.row--;updateSummary();updateRows();renderPreview();}};
$('next').onclick=()=>{if(state.row<state.rows.length-1&&!state.busy&&!state.pending){state.row++;updateSummary();updateRows();renderPreview();}};
$('only-errors').onchange=updateRows;
$('error-report').onclick=()=>{const rows=[['Строка CSV','Артикул','Ошибка'],...state.results.flatMap((r,i)=>r.errors.map(e=>[i+2,r.sku,e]))];download(new Blob([csvReport(rows)],{type:'text/csv;charset=utf-8'}),'seriya-errors.csv');};

function canvasBlob(canvas){return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('Браузер не смог создать PNG.')),'image/png'));}
function setBusy(value){state.busy=value;document.body.classList.toggle('exporting',value);$('demo').disabled=value;$('cancel-export').hidden=!value;$('export-progress').hidden=!value;updateSummary();}
$('download-one').onclick=guard(async()=>{if(state.results[state.row]?.errors.length)return;setBusy(true);try{const canvas=await drawCard(state.row);download(await canvasBlob(canvas),state.results[state.row].sku+'.png');show('PNG подготовлен.');}finally{setBusy(false);recompute();}});
$('cancel-export').onclick=()=>{state.cancelled=true;$('cancel-export').disabled=true;};
$('export').onclick=guard(async()=>{
  if(!state.results.length||state.results.some(r=>r.errors.length))return;
  setBusy(true);state.cancelled=false;$('cancel-export').disabled=false;$('export-progress').value=0;
  const files=[];let total=0;
  try{
    for(let i=0;i<state.rows.length;i++){
      if(state.cancelled){show('Экспорт остановлен. Неполный архив не скачивался.');return;}
      const canvas=await drawCard(i),blob=await canvasBlob(canvas);total+=blob.size;
      if(total>100*1024*1024)throw new Error('Серия PNG превышает 100 МБ. Уменьшите размер макета или разделите таблицу.');
      files.push({name:state.results[i].sku+'.png',data:new Uint8Array(await blob.arrayBuffer())});canvas.width=1;canvas.height=1;
      $('export-progress').value=Math.round((i+1)/state.rows.length*100);$('export-hint').textContent=`Подготовлено ${i+1} из ${state.rows.length}`;
      await new Promise(resolve=>setTimeout(resolve,0));
    }
    if(state.cancelled){show('Экспорт остановлен. Неполный архив не скачивался.');return;}
    download(makeZip(files),'seriya-images.zip');show(`Готово: ${files.length} PNG в архиве. Проверьте несколько изображений перед использованием.`);
  }finally{setBusy(false);recompute();}
});

function demoTemplate(){
  const template=defaultTemplate(), columns={title:'Название',color:'Цвет',volume:'Объём',sku:'Артикул'};
  for(const field of template.fields)field.column=columns[field.id];
  return template;
}
async function loadDemo(){
  const revision=state.revision;
  const response=await fetch('./assets/demo.json');if(!response.ok)throw new Error('Не удалось загрузить пример. Можно использовать свои файлы.');
  const data=await response.json();if(revision!==state.revision)return;
  cleanPhotos();state.template=demoTemplate();state.customLayout=false;state.bg=null;state.selected='title';
  state.rows=data.map(({sku,title,color,volume})=>({'Артикул':sku,'Название':title,'Цвет':color,'Объём':String(volume)}));state.headers=['Артикул','Название','Цвет','Объём'];state.skuColumn='Артикул';state.row=0;state.rawCSV='';
  for(const row of data){state.photos.set(imageSKU(row.image),[{name:row.image,url:new URL('./assets/'+row.image,location.href).href,size:0}]);}
  state.demoData=true;state.demoPhotos=true;state.dataName='Пример · 12 вымышленных товаров';setSelect($('sku-column'),state.headers,'Артикул');syncTemplateControls();recompute({properties:true});
}
$('demo').onclick=guard(async()=>{
  if(state.rows.length && (!state.demoData || !state.demoPhotos || JSON.stringify(state.template)!==JSON.stringify(demoTemplate()))){$('reset-demo-dialog').showModal();return;}
  await loadDemo();show('Учебный пример загружен. Скачайте серию ZIP или начните со своей таблицы.');
});
$('cancel-reset-demo').onclick=()=>$('reset-demo-dialog').close();
$('confirm-reset-demo').onclick=guard(async()=>{$('reset-demo-dialog').close();await loadDemo();show('Учебный пример загружен.');});
$('own-data').onclick=()=>{if(state.busy||state.pending)return;$('csv-upload').scrollIntoView({block:'center'});$('csv-file').click();};
$('help').onclick=()=>$('help-dialog').showModal();$('close-help').onclick=()=>$('help-dialog').close();
$('help-dialog').addEventListener('click',e=>{if(e.target===$('help-dialog')){const r=e.target.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)e.target.close();}});
for(const event of ['input','change']) $('properties').addEventListener(event,()=>{state.customLayout=true;});
window.addEventListener('resize',drawOverlay);
syncTemplateControls();recompute({properties:true});
initOnboarding({canStart:()=>!state.busy&&!state.pending});
guard(loadDemo)();
