'use strict';
const $ = id => document.getElementById(id);
const image = $('image'), overlay = $('overlay');
const context = image.getContext('2d', {willReadFrequently: true});
const guides = overlay.getContext('2d');
const layer = document.createElement('canvas');
const raster = layer.getContext('2d');
const selection = new Set();
let mask, state, lastPoint, generation = 0, active = 0;
let imports = Promise.resolve();
const undo = [], redo = [];
const status = message => { $('status').textContent = message; };

function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function reset() {
  generation++;
  state = mask = lastPoint = null;
  active = 0;
  $('imageLayer').replaceChildren();
  undo.length = redo.length = 0;
  selection.clear();
  $('file').value = '';
  $('asset').textContent = '当前无素材';
  $('audit').textContent = '尚无局部编辑记录。';
  $('caption').value = '';
  $('showText').checked = $('showImage').checked = true;
  $('showBg').checked = false;
  $('bg').value = '#192b43';
  for (const canvas of [image, overlay, layer]) canvas.width = canvas.height = 1;
  refresh();
  drawMask();
}

function refresh() {
  for (const id of ['layers', 'tools', 'original', 'export']) $(id).disabled = !state;
  $('board').hidden = !state;
  $('empty').hidden = !!state;
  $('undo').disabled = !undo.length;
  $('redo').disabled = !redo.length;
  if (!state) return;
  const {pictures, caption, showText, showBg, bg, audit} = state;
  active = Math.min(active, pictures.length - 1);
  const current = pictures[active];
  $('imageLayer').replaceChildren(...pictures.map((picture, i) =>
    new Option(`${i + 1}. ${picture.file.name}`, i, false, i === active)));
  $('asset').textContent = `${pictures.length} 张图片 · 画布 ${image.width} × ${image.height}`;
  $('caption').value = caption;
  $('showText').checked = showText;
  $('showImage').checked = current.visible;
  $('layerX').value = current.x;
  $('layerY').value = current.y;
  $('showBg').checked = showBg;
  $('bg').value = bg;
  $('audit').textContent = audit
    ? `最近局部操作 · 图片层：蒙版内 ${audit.layer.inside}，蒙版外 ${audit.layer.outside} 像素变化。合成图：蒙版内 ${audit.composite.inside}，蒙版外 ${audit.composite.outside}。`
    : '尚无局部编辑记录。';
  render();
}

function render() {
  const {width: w, height: h} = image;
  context.clearRect(0, 0, w, h);
  if (state.showBg) {
    context.fillStyle = state.bg;
    context.fillRect(0, 0, w, h);
  }
  for (const picture of state.pictures) {
    if (!picture.visible) continue;
    layer.width = picture.w;
    layer.height = picture.h;
    raster.putImageData(new ImageData(picture.pixels, picture.w, picture.h), 0, 0);
    context.drawImage(layer, picture.x, picture.y);
  }
  if (state.showText && state.caption) {
    const size = Math.max(8, Math.round(w / 14));
    context.font = `bold ${size}px system-ui, "Microsoft YaHei", sans-serif`;
    context.textBaseline = 'bottom';
    context.lineJoin = 'round';
    context.lineWidth = Math.max(1, size / 12);
    context.strokeStyle = '#181f2c';
    context.fillStyle = '#ffffff';
    context.strokeText(state.caption, w * .05, h * .94, w * .9);
    context.fillText(state.caption, w * .05, h * .94, w * .9);
  }
}

function commit(next) {
  undo.push(state);
  if (undo.length > 12) undo.shift();
  redo.length = 0;
  state = next;
  refresh();
}

function restore(from, to) {
  if (!from.length) return;
  to.push(state);
  state = from.pop();
  refresh();
  status('已恢复对应版本。蒙版草稿保留。');
}

async function importFile(file) {
  const ticket = generation;
  let bitmap;
  try {
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type))
      throw Error('请选用 PNG、JPEG 或 WebP。');
    bitmap = await createImageBitmap(file);
    if (ticket !== generation) return;
    if (bitmap.width > 4096 || bitmap.height > 4096 || bitmap.width * bitmap.height > 4000000)
      throw Error('图片上限为单边 4096 像素、总计 400 万像素。');
    if (state?.pictures.length >= 8) throw Error('每个任务最多八张图片。');
    const scale = state ? Math.min(1, image.width / bitmap.width, image.height / bitmap.height) : 1;
    const w = Math.max(1, Math.floor(bitmap.width * scale));
    const h = Math.max(1, Math.floor(bitmap.height * scale));
    const decoded = document.createElement('canvas');
    decoded.width = w;
    decoded.height = h;
    const reader = decoded.getContext('2d');
    reader.drawImage(bitmap, 0, 0, w, h);
    const pixels = reader.getImageData(0, 0, w, h).data;
    const picture = {file, pixels, w, h, x: 0, y: 0, visible: true};
    if (state) {
      active = state.pictures.length;
      commit({...state, pictures: [...state.pictures, picture], audit: null});
      mask.fill(0);
    } else {
      for (const canvas of [image, overlay]) {
        canvas.width = w;
        canvas.height = h;
      }
      mask = new Uint8Array(w * h);
      state = {pictures: [picture], caption: '', showText: true, showBg: false, bg: '#192b43', audit: null};
      refresh();
    }
    drawMask();
    status(`已添加 ${file.name}。${scale < 1 ? '工作图已等比缩小以适应画布。' : ''} 可继续粘贴或调整当前图片位置。`);
  } catch (error) {
    if (ticket === generation) status(`导入失败。 ${error.message}`);
  } finally {
    bitmap?.close();
  }
}

function enqueueFiles(files) {
  const ticket = generation;
  for (const file of files) {
    imports = imports.then(() => {
      if (ticket === generation) return importFile(file);
    });
  }
}

for (let i = 0; i < 12; i++) {
  const button = document.createElement('button');
  button.textContent = i + 1;
  button.setAttribute('aria-pressed', 'false');
  button.onclick = () => {
    if (!selection.delete(i)) selection.add(i);
    const {width: w, height: h} = image;
    for (let p = 0; p < mask.length; p++) {
      if (mask[p] && !selection.has(Pixels.cell(p % w, Math.floor(p / w), w, h))) mask[p] = 0;
    }
    drawMask();
  };
  $('grid').append(button);
}

function drawMask() {
  [...$('grid').children].forEach((button, i) => button.setAttribute('aria-pressed', selection.has(i)));
  const {width: w, height: h} = overlay;
  guides.clearRect(0, 0, w, h);
  if (!mask) return;
  const preview = guides.createImageData(w, h);
  for (let i = 0; i < mask.length; i++) {
    if (mask[i]) preview.data.set([33, 240, 209, 120], i * 4);
  }
  guides.putImageData(preview, 0, 0);
  for (let i = 0; i < 12; i++) {
    const x = Math.ceil(i % 4 * w / 4), y = Math.ceil(Math.floor(i / 4) * h / 3);
    const right = Math.ceil((i % 4 + 1) * w / 4), bottom = Math.ceil((Math.floor(i / 4) + 1) * h / 3);
    guides.strokeStyle = selection.has(i) ? '#83e6d1' : '#ffffff80';
    guides.strokeRect(x, y, right - x, bottom - y);
  }
}

function stroke(event) {
  const box = overlay.getBoundingClientRect();
  const {width: w, height: h} = overlay;
  const x = (event.clientX - box.left) * w / box.width;
  const y = (event.clientY - box.top) * h / box.height;
  const [oldX, oldY] = lastPoint ?? [x, y];
  const dx = x - oldX, dy = y - oldY;
  const lengthSquared = dx * dx + dy * dy;
  const radius = Number($('radius').value);
  for (let py = Math.max(0, Math.floor(Math.min(y, oldY) - radius)); py < Math.min(h, Math.ceil(Math.max(y, oldY) + radius)); py++) {
    for (let px = Math.max(0, Math.floor(Math.min(x, oldX) - radius)); px < Math.min(w, Math.ceil(Math.max(x, oldX) + radius)); px++) {
      const t = lengthSquared ? Math.max(0, Math.min(1, ((px+.5-oldX)*dx + (py+.5-oldY)*dy) / lengthSquared)) : 0;
      if ((px+.5-oldX-t*dx)**2 + (py+.5-oldY-t*dy)**2 <= radius**2 &&
          selection.has(Pixels.cell(px, py, w, h))) mask[py*w+px] = 1;
    }
  }
  lastPoint = [x, y];
  drawMask();
}

overlay.onpointerdown = event => {
  if (!event.isPrimary || event.button !== 0) return;
  if (!selection.size) { status('请先选择至少一个宫格。'); return; }
  overlay.setPointerCapture(event.pointerId);
  stroke(event);
};
overlay.onpointermove = event => { if (lastPoint && overlay.hasPointerCapture(event.pointerId)) stroke(event); };
overlay.onlostpointercapture = () => { lastPoint = null; };

function composite() {
  return context.getImageData(0, 0, image.width, image.height).data;
}

function applyEdit(rgba) {
  const picture = state.pictures[active];
  if (!picture.visible) { status('请先显示图片图层。'); return; }
  if (!mask.includes(1)) { status('请先绘制授权蒙版。'); return; }
  const localMask = new Uint8Array(picture.w * picture.h);
  for (let y = Math.max(0, -picture.y); y < Math.min(picture.h, image.height - picture.y); y++) {
    for (let x = Math.max(0, -picture.x); x < Math.min(picture.w, image.width - picture.x); x++) {
      localMask[y * picture.w + x] = mask[(y + picture.y) * image.width + x + picture.x];
    }
  }
  if (!localMask.includes(1)) { status('蒙版未覆盖当前图片图层。'); return; }
  const previous = state;
  const before = composite();
  const pixels = Pixels.edit(picture.pixels, localMask, rgba);
  const layerDiff = Pixels.diff(picture.pixels, pixels, localMask);
  if (!layerDiff.inside) { status('授权区像素已是目标值。'); return; }
  const pictures = state.pictures.map((entry, i) => i === active ? {...entry, pixels} : entry);
  state = {...state, pictures};
  render();
  const outputDiff = Pixels.diff(before, composite(), mask);
  state = previous;
  if (layerDiff.outside || outputDiff.outside) {
    render();
    status('检测到蒙版外差异，本次编辑已拒绝。');
    return;
  }
  commit({...previous, pictures, audit: {layer: layerDiff, composite: outputDiff}});
  status('局部编辑已应用。蒙版外变化为 0 像素。');
}

$('reset').onclick = () => {
  if (!state || confirm('清空当前任务的素材和编辑记录？')) {
    reset();
    status('新任务已清空。请导入本次素材。');
  }
};
$('file').onchange = event => {
  const files = Array.from(event.target.files);
  event.target.value = '';
  enqueueFiles(files);
};
document.addEventListener('paste', event => {
  const items = Array.from(event.clipboardData?.items ?? []);
  const files = items.filter(entry => entry.kind === 'file' && entry.type.startsWith('image/'))
    .map(item => item.getAsFile()).filter(Boolean);
  if (!files.length) {
    if (!event.target.closest?.('input, textarea, [contenteditable]')) {
      status('剪贴板里没有图片。请在原网页右键选择「复制图片」。');
    }
    return;
  }
  event.preventDefault();
  enqueueFiles(files);
});
$('original').onclick = () => {
  const {file} = state.pictures[active];
  download(file, file.name);
};
$('imageLayer').onchange = () => {
  active = Number($('imageLayer').value);
  mask.fill(0);
  drawMask();
  refresh();
};
for (const [id, key] of [['layerX', 'x'], ['layerY', 'y'], ['showImage', 'visible']]) {
  $(id).onchange = () => {
    const picture = state.pictures[active];
    const limit = key === 'x' ? image.width : image.height;
    const value = key === 'visible' ? $(id).checked
      : Math.max(-limit, Math.min(limit, Math.round($(id).valueAsNumber || 0)));
    if (picture[key] === value) { refresh(); return; }
    mask.fill(0);
    drawMask();
    commit({...state, audit: null, pictures: state.pictures.map((entry, i) =>
      i === active ? {...entry, [key]: value} : entry)});
  };
}
$('undo').onclick = () => restore(undo, redo);
$('redo').onclick = () => restore(redo, undo);
$('clear').onclick = () => { mask.fill(0); drawMask(); status('授权蒙版已清空。'); };
$('fill').onclick = () => applyEdit([...$('paint').value.slice(1).match(/../g).map(hex => parseInt(hex, 16)), 255]);
$('erase').onclick = () => applyEdit([0, 0, 0, 0]);
for (const id of ['caption', 'showText', 'showBg', 'bg']) {
  $(id).onchange = () => {
    const value = $(id).type === 'checkbox' ? $(id).checked : $(id).value;
    if (value !== state[id]) commit({...state, [id]: value});
  };
}
$('caption').onkeydown = event => { if (event.key === 'Enter') event.target.blur(); };

$('export').onclick = async () => {
  const ticket = generation;
  const version = state;
  const name = state.pictures[0].file.name.replace(/\.[^.]+$/, '');
  const {width: w, height: h} = image;
  const before = composite();
  try {
    const blob = await new Promise(resolve => image.toBlob(resolve, 'image/png'));
    if (!blob) throw Error('无法编码 PNG。');
    const bitmap = await createImageBitmap(blob);
    const decoded = document.createElement('canvas');
    decoded.width = w;
    decoded.height = h;
    const reader = decoded.getContext('2d');
    try { reader.drawImage(bitmap, 0, 0); } finally { bitmap.close(); }
    const {outside} = Pixels.diff(before, reader.getImageData(0, 0, w, h).data, new Uint8Array(w*h));
    if (ticket !== generation || state !== version) return;
    if (outside) throw Error(`PNG 回读与画布有 ${outside} 个像素不一致。`);
    download(blob, `${name}-lab.png`);
    status('PNG 已交给浏览器下载。回读与导出前画布的 RGBA 差异为 0 像素。');
  } catch (error) {
    if (ticket === generation && state === version) status(`导出失败。 ${error.message}`);
  }
};
