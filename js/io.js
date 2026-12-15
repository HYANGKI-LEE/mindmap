// 내보내기·가져오기·공용 유틸
import { computeLayout, drawMap } from './layout.js';
import { uid, createMap } from './store.js';

export const APP_ID = 'saenggakjido';

let toastTimer = null;
export function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
}

export function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export const safeName = (s) => (String(s || '마인드맵').replace(/[\\/:*?"<>|]+/g, '_').trim() || '마인드맵').slice(0, 80);

export function cloneWithNewIds(n) {
  const c = { id: uid(), text: String(n.text ?? ''), children: (n.children || []).map(cloneWithNewIds) };
  if (n.collapsed) c.collapsed = true;
  if (n.style && Object.keys(n.style).length) c.style = { ...n.style };
  if (n.note) c.note = String(n.note);
  return c;
}

// ---- PNG / 썸네일 ----
export function renderToCanvas(map, { scale = 2, pad = 40 } = {}) {
  const L = computeLayout(map);
  const b = L.bounds;
  const W = b.w + pad * 2, H = b.h + pad * 2;
  scale = Math.min(scale, 16000 / W, 16000 / H);
  const cv = document.createElement('canvas');
  cv.width = Math.ceil(W * scale);
  cv.height = Math.ceil(H * scale);
  const ctx = cv.getContext('2d');
  ctx.scale(scale, scale);
  ctx.fillStyle = L.theme.bg;
  ctx.fillRect(0, 0, W, H);
  ctx.translate(pad - b.x, pad - b.y);
  drawMap(ctx, L);
  return cv;
}

export function exportPNG(map) {
  renderToCanvas(map).toBlob((blob) => {
    if (!blob) return toast('이미지가 너무 커서 만들 수 없어요');
    download(blob, safeName(map.title) + '.png');
  }, 'image/png');
}

export function drawThumb(canvas, map) {
  const dpr = window.devicePixelRatio || 1;
  const cw = canvas.clientWidth || 260, ch = canvas.clientHeight || 150;
  canvas.width = cw * dpr;
  canvas.height = ch * dpr;
  const L = computeLayout(map);
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  ctx.fillStyle = L.theme.bg;
  ctx.fillRect(0, 0, cw, ch);
  const b = L.bounds;
  const s = Math.min((cw - 24) / b.w, (ch - 24) / b.h, 0.55);
  ctx.translate(cw / 2, ch / 2);
  ctx.scale(s, s);
  ctx.translate(-(b.x + b.w / 2), -(b.y + b.h / 2));
  drawMap(ctx, L, { simple: s < 0.32 });
}

// ---- Markdown ----
export function nodesToMarkdown(nodes, level = 0) {
  let out = '';
  for (const n of nodes) {
    out += '  '.repeat(level) + '- ' + String(n.text ?? '').replace(/\n+/g, ' ') + '\n';
    out += nodesToMarkdown(n.children || [], level + 1);
  }
  return out;
}
export function mapToMarkdown(map) {
  return '# ' + String(map.root.text).replace(/\n+/g, ' ') + '\n\n' + nodesToMarkdown(map.root.children);
}
export function exportMarkdown(map) {
  download(new Blob([mapToMarkdown(map)], { type: 'text/markdown;charset=utf-8' }), safeName(map.title) + '.md');
}

// ---- JSON (백업) ----
export function exportJSON(maps, name) {
  const data = { app: APP_ID, version: 1, exported: new Date().toISOString(), maps };
  download(new Blob([JSON.stringify(data)], { type: 'application/json' }), safeName(name) + '.json');
}

// 들여쓰기 목록·마크다운 제목·일반 텍스트 → 주제 배열
export function parseOutline(text) {
  const roots = [];
  const stack = [];
  for (const raw of String(text).replace(/\r/g, '').split('\n')) {
    if (!raw.trim()) continue;
    let level, t;
    const h = raw.match(/^\s*(#{1,6})\s+(.*)$/);
    if (h) { level = h[1].length - 1; t = h[2]; }
    else {
      const m = raw.match(/^([ \t]*)(?:[-*+•]|\d+[.)])?\s*(.*)$/);
      level = 10 + m[1].replace(/\t/g, '    ').length;
      t = m[2];
    }
    t = t.replace(/^\[[ xX]\]\s*/, '').replace(/\*\*(.+?)\*\*/g, '$1').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').trim();
    const node = { id: uid(), text: t, children: [] };
    while (stack.length && stack[stack.length - 1].level >= level) stack.pop();
    if (stack.length) stack[stack.length - 1].node.children.push(node);
    else roots.push(node);
    stack.push({ level, node });
  }
  return roots;
}

// ---- XMind 파일 (.xmind = zip) ----
async function unzip(buf) {
  const dv = new DataView(buf);
  let eocd = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('zip 형식이 아니에요');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const files = {};
  const dec = new TextDecoder();
  for (let n = 0; n < count; n++) {
    const method = dv.getUint16(p + 10, true);
    const csize = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true), extraLen = dv.getUint16(p + 30, true), commLen = dv.getUint16(p + 32, true);
    const lho = dv.getUint32(p + 42, true);
    files[dec.decode(new Uint8Array(buf, p + 46, nameLen))] = { method, csize, lho };
    p += 46 + nameLen + extraLen + commLen;
  }
  return async (name) => {
    const f = files[name];
    if (!f) return null;
    const start = f.lho + 30 + dv.getUint16(f.lho + 26, true) + dv.getUint16(f.lho + 28, true);
    const data = new Uint8Array(buf, start, f.csize);
    if (f.method === 0) return dec.decode(data);
    const out = await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer();
    return dec.decode(out);
  };
}

function fromXmindJson(t) {
  const n = { id: uid(), text: t.title ?? '', children: [] };
  for (const c of t.children?.attached || []) n.children.push(fromXmindJson(c));
  for (const c of t.children?.detached || []) n.children.push(fromXmindJson(c));
  if (t.branch === 'folded' && n.children.length) n.collapsed = true;
  const note = t.notes?.plain?.content;
  if (note) n.note = note;
  return n;
}
function kidsByName(el, name) {
  return [...el.children].filter((c) => c.localName === name);
}
function fromXmindXml(el) {
  const n = { id: uid(), text: kidsByName(el, 'title')[0]?.textContent ?? '', children: [] };
  for (const ch of kidsByName(el, 'children')) {
    for (const topics of kidsByName(ch, 'topics')) {
      for (const t of kidsByName(topics, 'topic')) n.children.push(fromXmindXml(t));
    }
  }
  if (el.getAttribute('branch') === 'folded' && n.children.length) n.collapsed = true;
  const plain = kidsByName(el, 'notes')[0] && kidsByName(kidsByName(el, 'notes')[0], 'plain')[0];
  if (plain?.textContent) n.note = plain.textContent;
  return n;
}

async function importXmind(file) {
  const read = await unzip(await file.arrayBuffer());
  const base = file.name.replace(/\.xmind$/i, '');
  const json = await read('content.json');
  const made = [];
  if (json) {
    const sheets = JSON.parse(json);
    sheets.forEach((sh, i) => {
      const title = sheets.length > 1 ? `${base} - ${sh.title || '시트 ' + (i + 1)}` : base;
      made.push(createMap({ title, root: fromXmindJson(sh.rootTopic) }));
    });
    return made;
  }
  const xml = await read('content.xml');
  if (!xml) throw new Error('XMind 내용을 찾지 못했어요');
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const sheets = [...doc.documentElement.children].filter((c) => c.localName === 'sheet');
  sheets.forEach((sh, i) => {
    const topic = kidsByName(sh, 'topic')[0];
    if (!topic) return;
    const st = kidsByName(sh, 'title')[0]?.textContent;
    const title = sheets.length > 1 ? `${base} - ${st || '시트 ' + (i + 1)}` : base;
    made.push(createMap({ title, root: fromXmindXml(topic) }));
  });
  return made;
}

// 파일 하나 가져오기 → 만들어진 맵 배열
export async function importFile(file) {
  const name = file.name;
  if (/\.xmind$/i.test(name)) return importXmind(file);
  const text = await file.text();
  const base = name.replace(/\.[^.]+$/, '');
  if (/\.json$/i.test(name)) {
    const data = JSON.parse(text);
    const list = Array.isArray(data?.maps) ? data.maps : data?.root ? [data] : null;
    if (!list) throw new Error('알 수 없는 JSON 형식이에요');
    return list.map((m) => createMap({
      title: m.title || base, theme: m.theme, layout: m.layout, root: cloneWithNewIds(m.root),
    }));
  }
  const nodes = parseOutline(text);
  if (!nodes.length) throw new Error('내용이 비어 있어요');
  const root = nodes.length === 1 ? nodes[0] : { id: uid(), text: base, children: nodes };
  return [createMap({ title: base, root })];
}
