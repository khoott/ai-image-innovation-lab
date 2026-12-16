const {createServer} = require('node:http');
const {readFileSync, mkdtempSync, rmSync} = require('node:fs');
const {spawn} = require('node:child_process');
const {tmpdir} = require('node:os');
const {join} = require('node:path');

async function browserCheck() {
  const $ = id => document.getElementById(id);
  const expect = (condition, message) => { if (!condition) throw Error(message); };
  const wait = async (predicate, message) => {
    for (let i = 0; i < 120; i++) {
      if (predicate()) return;
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    throw Error(message);
  };
  const click = id => $(id).click();
  const pixel = (x, y) => [...$('image').getContext('2d').getImageData(x, y, 1, 1).data].join();
  const downloads = [];
  const originalCreate = URL.createObjectURL.bind(URL);
  URL.createObjectURL = blob => { downloads.push(blob); return originalCreate(blob); };
  HTMLAnchorElement.prototype.click = function () {};
  window.confirm = () => true;
  const source = document.createElement('canvas');
  source.width = 81;
  source.height = 61;
  const ctx = source.getContext('2d');
  ctx.fillStyle = '#123456';
  ctx.fillRect(0, 0, 81, 61);
  const blob = await new Promise(resolve => source.toBlob(resolve));
  const transfer = new DataTransfer();
  transfer.items.add(new File([blob], 'fixture.png', {type: 'image/png'}));
  $('file').files = transfer.files;
  $('file').dispatchEvent(new Event('change'));
  await wait(() => !$('export').disabled, 'PNG import');
  expect(pixel(3, 3) === '18,52,86,255', 'imported pixel');
  click('fill');
  expect($('status').textContent.includes('授权蒙版'), 'empty mask refused');
  $('grid').children[0].click();
  const surface = $('overlay'), box = surface.getBoundingClientRect();
  surface.setPointerCapture = () => {};
  surface.dispatchEvent(new PointerEvent('pointerdown', {button: 0, isPrimary: true, clientX: box.left+10, clientY: box.top+10}));
  click('fill');
  expect(pixel(3, 3) === '255,131,91,255', 'masked fill');
  expect(pixel(21, 3) === '18,52,86,255', 'outside selected cell');
  click('erase');
  expect(pixel(3, 3) === '0,0,0,0', 'masked erase');
  click('undo');
  expect(pixel(3, 3) === '255,131,91,255', 'undo erase');
  click('redo');
  expect(pixel(3, 3) === '0,0,0,0', 'redo erase');
  click('showBg');
  expect(pixel(3, 3) === '25,43,67,255', 'independent background');
  const before = $('image').toDataURL();
  $('caption').value = '标题';
  $('caption').dispatchEvent(new Event('change'));
  expect($('image').toDataURL() !== before, 'text layer renders');
  click('showText');
  expect($('image').toDataURL() === before, 'text layer visible toggle');
  click('showImage');
  expect(pixel(60, 10) === '25,43,67,255', 'image layer visible toggle');
  click('showImage');
  click('original');
  const original = downloads[0];
  const expected = new Uint8Array(await blob.arrayBuffer());
  const actual = new Uint8Array(await original.arrayBuffer());
  expect(expected.length === actual.length && expected.every((v,i) => v === actual[i]), 'original bytes');
  click('showBg');
  expect(pixel(3, 3) === '0,0,0,0', 'transparent export input');
  click('export');
  await wait(() => downloads.length === 2, 'PNG encoding and readback');
  expect($('status').textContent.includes('0 像素'), 'PNG round-trip equality');
  click('reset');
  expect($('original').disabled && $('export').disabled && $('undo').disabled &&
    !document.querySelector('[aria-pressed=true]'), 'task isolation');
  document.dispatchEvent(new ClipboardEvent('paste', {clipboardData: transfer, cancelable: true}));
  await wait(() => !$('export').disabled, 'clipboard import');
  expect(pixel(3, 3) === '18,52,86,255', 'pasted image pixels');
  source.width = source.height = 10;
  ctx.fillStyle = '#00ff00';
  ctx.fillRect(0, 0, 10, 10);
  const second = new DataTransfer();
  second.items.add(new File([await new Promise(resolve => source.toBlob(resolve))], 'second.png', {type: 'image/png'}));
  document.dispatchEvent(new ClipboardEvent('paste', {clipboardData: second, cancelable: true}));
  await wait(() => $('imageLayer').options.length === 2, 'second image appended');
  expect(pixel(3, 3) === '0,255,0,255' && pixel(30, 3) === '18,52,86,255', 'two images composed');
  $('layerX').value = 20;
  $('layerX').dispatchEvent(new Event('change'));
  expect(pixel(3, 3) === '18,52,86,255' && pixel(23, 3) === '0,255,0,255', 'only active image moves');
  click('undo');
  expect(pixel(3, 3) === '0,255,0,255', 'undo layer movement');
  click('redo');
  $('grid').children[1].click();
  surface.dispatchEvent(new PointerEvent('pointerdown', {button: 0, isPrimary: true, clientX: box.left+24, clientY: box.top+4}));
  click('erase');
  expect(pixel(23, 3) === '18,52,86,255', 'masked edit reveals unmodified lower image');
  expect($('audit').textContent.includes('蒙版外 0'), 'offset mask audit');
  click('undo');
  click('export');
  await wait(() => downloads.length === 3, 'composite PNG export');
}

const assets = {
  '/': ['text/html; charset=utf-8', readFileSync('index.html', 'utf8') + '<script defer src="/check.js"></script>'],
  '/style.css': ['text/css', readFileSync('style.css')],
  '/pixels.js': ['text/javascript', readFileSync('pixels.js')],
  '/app.js': ['text/javascript', readFileSync('app.js')],
  '/check.js': ['text/javascript', `(${browserCheck})().then(() => fetch('/result?pass'), error => fetch('/result?' + encodeURIComponent(error.stack)))`]
};
assets['/'][1] = assets['/'][1].replace("img-src blob:", "img-src blob:; connect-src 'self'");
const profile = mkdtempSync(join(tmpdir(), 'image-lab-edge-'));
let edge, cleanup;
const outcome = new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(Error('Edge test timed out')), 20000);
  const server = createServer((req, res) => {
    if (req.url.startsWith('/result?')) {
      res.end('ok');
      const result = decodeURIComponent(req.url.slice(8));
      result === 'pass' ? resolve() : reject(Error(result));
      return;
    }
    const asset = assets[req.url];
    if (!asset) { res.writeHead(404).end(); return; }
    res.writeHead(200, {'Content-Type': asset[0]}).end(asset[1]);
  });
  server.on('error', reject);
  server.listen(0, '127.0.0.1', () => {
    edge = spawn(process.env.IMAGE_LAB_EDGE || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', [
      '--headless=new', '--disable-gpu', '--disable-background-networking', '--no-first-run',
      `--user-data-dir=${profile}`, `http://127.0.0.1:${server.address().port}/`
    ], {stdio: ['ignore', 'ignore', 'inherit'], windowsHide: true});
    edge.on('error', reject);
    edge.on('exit', code => reject(Error(`Edge exited before reporting the test result (${code})`)));
  });
  cleanup = () => { clearTimeout(timer); server.closeAllConnections(); server.close(); edge?.kill(); };
});
outcome.then(() => {
  console.log('PASS: import, mask fill/erase, undo/redo, independent layers, original bytes, PNG round-trip, new task');
}).catch(error => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => {
  cleanup();
  try { rmSync(profile, {recursive: true, force: true}); } catch { /* Edge may still hold profile files. */ }
});
