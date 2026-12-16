// 마인드맵 편집기
import { computeLayout, measureNode, countDesc, radiusOf, THEMES, LAYOUTS, SHAPES } from './layout.js';
import { putMap, uid } from './store.js';
import { toast, exportPNG, exportMarkdown, exportJSON, nodesToMarkdown, parseOutline, cloneWithNewIds } from './io.js';

const $ = (id) => document.getElementById(id);
const vp = $('viewport'), world = $('world'), svg = $('edges'), nodesEl = $('nodes'), ime = $('ime');

let map = null, L = null;
let sel = [];
let editing = null; // { id, orig, fresh }
let zoom = 1, panX = 0, panY = 0;
let undoStack = [], redoStack = [];
let saveTimer = null;
const byId = new Map(), parentOf = new Map();

const NOTE_SVG = '<svg viewBox="0 0 14 14" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.3"><rect x="2" y="1.5" width="10" height="11" rx="1.5"/><path d="M4.5 5h5M4.5 7.5h5M4.5 10h3"/></svg>';
const COLORS = ['#ffffff', '#f3f4f6', '#c4c9d1', '#6b7280', '#16181d', '#ff7272', '#ffa36b', '#ffd479', '#97d3b4', '#8ae2d8', '#7cc8f8', '#dc94ea', '#ffe3e3', '#ffeddf', '#fff3d6', '#e6f5ed', '#e3f3fe', '#f7e6fa'];

export const isOpen = () => !!map;

// ---------- 열기/닫기 ----------
export function openEditor(m) {
  map = m;
  sel = [m.root.id];
  editing = null;
  undoStack = [];
  redoStack = [];
  $('mapTitle').value = m.title;
  render();
  const r = vp.getBoundingClientRect();
  if (L.bounds.w > r.width - 60 || L.bounds.h > r.height - 60) fit();
  else { zoom = 1; centerRoot(); }
  updatePanel();
  focusIme();
}

export function closeEditor() {
  if (!map) return;
  if (editing) commitEdit();
  flushSave();
  map = null;
  L = null;
  nodesEl.replaceChildren();
  svg.innerHTML = '';
}

// ---------- 저장 ----------
function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushSave, 350);
}
export function flushSave() {
  clearTimeout(saveTimer);
  saveTimer = null;
  if (!map) return;
  putMap(map).catch((e) => toast('저장하지 못했어요: ' + (e?.message || e)));
}

// ---------- 히스토리 ----------
const snapshot = () => JSON.stringify({ root: map.root, theme: map.theme, layout: map.layout });
function pushHistory() {
  undoStack.push(snapshot());
  if (undoStack.length > 300) undoStack.shift();
  redoStack = [];
}
function restore(s) {
  Object.assign(map, JSON.parse(s));
  render();
  updatePanel();
  scheduleSave();
}
function undo() {
  if (editing) commitEdit();
  if (!undoStack.length) return;
  redoStack.push(snapshot());
  restore(undoStack.pop());
}
function redo() {
  if (editing) commitEdit();
  if (!redoStack.length) return;
  undoStack.push(snapshot());
  restore(redoStack.pop());
}
function changed() {
  render();
  scheduleSave();
}

// ---------- 렌더링 ----------
function index() {
  byId.clear();
  parentOf.clear();
  (function walk(n, p) {
    byId.set(n.id, n);
    if (p) parentOf.set(n.id, p);
    for (const c of n.children) walk(c, n);
  })(map.root, null);
}

const primary = () => sel[sel.length - 1];
const nodeEl = (id) => nodesEl.querySelector(`.topic[data-id="${id}"]`);

function render() {
  index();
  L = computeLayout(map);
  sel = sel.filter((id) => L.info.has(id));
  vp.style.background = L.theme.bg;
  vp.classList.toggle('dark-bg', L.theme === THEMES.dark);

  let paths = '';
  for (const e of L.edges) paths += `<path d="${e.d}" stroke="${e.color}" stroke-width="${e.width}"/>`;
  svg.innerHTML = paths;

  const frag = document.createDocumentFragment();
  for (const it of L.items) {
    const s = it.s;
    const el = document.createElement('div');
    el.className = 'topic shape-' + s.shape + (it.depth === 0 ? ' root' : '');
    if (sel.includes(it.id)) el.classList.add('selected');
    el.dataset.id = it.id;
    const st = el.style;
    st.left = it.x + 'px';
    st.top = it.y + 'px';
    st.width = it.w + 'px';
    st.height = it.h + 'px';
    st.font = it.font;
    st.lineHeight = it.lh + 'px';
    st.color = s.color;
    st.padding = `${it.py}px ${it.px + it.noteW}px ${it.py}px ${it.px}px`;
    st.background = s.fill && s.fill !== 'none' ? s.fill : 'transparent';
    st.borderRadius = radiusOf(it) + 'px';
    if (s.border) st.border = `1.5px solid ${s.border}`;
    const t = document.createElement('span');
    t.className = 'txt';
    t.textContent = it.lines.join('\n');
    el.appendChild(t);
    if (it.node.note) {
      const n = document.createElement('span');
      n.className = 'note-ic';
      n.title = it.node.note;
      n.innerHTML = NOTE_SVG;
      n.style.right = Math.max(5, it.px - 6) + 'px';
      el.appendChild(n);
    }
    frag.appendChild(el);
    if (it.fold) {
      const f = document.createElement('button');
      f.className = 'fold ' + (it.node.collapsed ? 'collapsed' : 'expanded');
      if (sel.includes(it.id)) f.classList.add('show');
      f.dataset.id = it.id;
      f.style.left = it.fold.x + 'px';
      f.style.top = it.fold.y + 'px';
      f.style.borderColor = s.line;
      f.style.color = s.line;
      f.style.background = L.theme.bg;
      f.textContent = it.node.collapsed ? countDesc(it.node) : '−';
      f.title = it.node.collapsed ? '펼치기' : '접기';
      frag.appendChild(f);
    }
  }
  nodesEl.replaceChildren(frag);
  applyTransform();
  if (!editing) placeIme(primary());
  updateToolbar();
}

function refreshSel() {
  for (const el of nodesEl.children) {
    const on = sel.includes(el.dataset.id);
    el.classList.toggle(el.classList.contains('fold') ? 'show' : 'selected', on);
  }
  if (!editing) placeIme(primary());
  updateToolbar();
  updatePanel();
}
function setSel(ids) {
  sel = ids.filter((id) => L.info.has(id));
  refreshSel();
}

// ---------- 화면 이동/확대 ----------
function applyTransform() {
  world.style.transform = `translate(${panX}px, ${panY}px) scale(${zoom})`;
  $('zoomLabel').textContent = Math.round(zoom * 100) + '%';
}
function setZoom(z, cx, cy) {
  z = Math.min(3, Math.max(0.15, z));
  const r = vp.getBoundingClientRect();
  if (cx == null) { cx = r.width / 2; cy = r.height / 2; }
  const wx = (cx - panX) / zoom, wy = (cy - panY) / zoom;
  zoom = z;
  panX = cx - wx * z;
  panY = cy - wy * z;
  applyTransform();
}
const zoomBy = (f) => setZoom(zoom * f);
function fit() {
  const r = vp.getBoundingClientRect(), b = L.bounds;
  zoom = Math.min(1.5, Math.max(0.15, Math.min((r.width - 60) / b.w, (r.height - 60) / b.h)));
  panX = r.width / 2 - (b.x + b.w / 2) * zoom;
  panY = r.height / 2 - (b.y + b.h / 2) * zoom;
  applyTransform();
}
function centerRoot() {
  const r = vp.getBoundingClientRect();
  panX = r.width / 2;
  panY = r.height / 2;
  applyTransform();
}
function ensureVisible(id) {
  const it = L?.info.get(id);
  if (!it) return;
  const r = vp.getBoundingClientRect(), m = 40;
  const x1 = it.x * zoom + panX, y1 = it.y * zoom + panY;
  const x2 = (it.x + it.w) * zoom + panX, y2 = (it.y + it.h) * zoom + panY;
  if (x1 < m) panX += m - x1; else if (x2 > r.width - m) panX -= x2 - (r.width - m);
  if (y1 < m) panY += m - y1; else if (y2 > r.height - m) panY -= y2 - (r.height - m);
  applyTransform();
}
function toWorld(cx, cy) {
  const r = vp.getBoundingClientRect();
  return { x: (cx - r.left - panX) / zoom, y: (cy - r.top - panY) / zoom };
}

// ---------- 글자 편집 (보이지 않는 textarea 하나를 계속 포커스해 두고, 편집할 때 주제 위에 띄운다)
// 이렇게 하면 한글 IME로 바로 타이핑해도 첫 글자가 깨지지 않는다.
function focusIme() {
  if (!map) return;
  if (!editing) ime.value = '';
  ime.focus({ preventScroll: true });
}
function placeIme(id) {
  const it = id && L?.info.get(id);
  if (!it) { ime.style.left = '0px'; ime.style.top = '0px'; return; }
  const s = it.s;
  Object.assign(ime.style, {
    left: it.x + 'px', top: it.y + 'px', width: it.w + 'px', height: it.h + 'px',
    font: it.font, lineHeight: it.lh + 'px', color: s.color,
    padding: `${it.py}px ${it.px}px`,
    background: s.fill && s.fill !== 'none' ? s.fill : L.theme.bg,
    borderRadius: radiusOf(it) + 'px',
  });
}
function autosize() {
  if (!editing) return;
  const it = L.info.get(editing.id);
  if (!it) return;
  const m = measureNode({ text: ime.value || ' ' }, it.s, it.depth);
  const w = Math.max(it.w, m.w + 6), h = Math.max(it.h, m.h);
  let left = it.x;
  if (L.mode === 'down' || it.depth === 0) left = it.x + (it.w - w) / 2;
  else if (it.dir < 0) left = it.x + it.w - w;
  Object.assign(ime.style, { width: w + 'px', height: h + 'px', left: left + 'px', top: it.y + (it.h - h) / 2 + 'px' });
}
function beginEdit(id, mode = 'select', fresh = false) {
  if (editing) commitEdit();
  const node = byId.get(id);
  if (!node || !L.info.has(id)) return;
  editing = { id, orig: node.text, fresh };
  sel = [id];
  refreshSel();
  placeIme(id);
  nodeEl(id)?.classList.add('editing');
  ime.classList.add('active');
  if (mode !== 'typed') {
    ime.value = node.text;
    ime.focus({ preventScroll: true });
    if (mode === 'select') ime.select();
    else ime.setSelectionRange(ime.value.length, ime.value.length);
  }
  autosize();
  ensureVisible(id);
}
function commitEdit() {
  if (!editing) return;
  const { id, orig, fresh } = editing;
  editing = null;
  const text = ime.value.replace(/\n+$/, '');
  ime.classList.remove('active');
  ime.value = '';
  const node = byId.get(id);
  if (node && text !== orig) {
    if (!fresh) pushHistory();
    node.text = text;
    changed();
  } else render();
}
function cancelEdit() {
  if (!editing) return;
  editing = null;
  ime.classList.remove('active');
  ime.value = '';
  render();
  focusIme();
}

ime.addEventListener('keydown', (e) => {
  if (!editing) return;
  e.stopPropagation();
  if (e.isComposing || e.keyCode === 229) return;
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); commitEdit(); focusIme(); }
  else if (e.key === 'Escape') { e.preventDefault(); cancelEdit(); }
  else if (e.key === 'Tab') { e.preventDefault(); commitEdit(); addChild(); }
});
ime.addEventListener('compositionstart', () => {
  if (!editing && map && primary()) beginEdit(primary(), 'typed');
});
ime.addEventListener('input', (e) => {
  if (editing) { autosize(); return; }
  if (e.isComposing) return;
  if (map && primary() && ime.value) beginEdit(primary(), 'typed');
  else ime.value = '';
});
ime.addEventListener('blur', () => {
  if (editing) commitEdit();
});

// ---------- 편집 동작 ----------
function depthOf(id) {
  let d = 0, p = parentOf.get(id);
  while (p) { d++; p = parentOf.get(p.id); }
  return d;
}
const newTopic = (depth) => ({ id: uid(), text: depth === 1 ? '주요 주제' : '하위 주제', children: [] });

function addChild() {
  if (editing) commitEdit();
  const id = primary() || map.root.id;
  const n = byId.get(id);
  pushHistory();
  n.collapsed = false;
  const c = newTopic(depthOf(id) + 1);
  n.children.push(c);
  sel = [c.id];
  changed();
  beginEdit(c.id, 'select', true);
}
function addSibling(before = false) {
  if (editing) commitEdit();
  const id = primary();
  if (!id) return;
  const p = parentOf.get(id);
  if (!p) return addChild();
  pushHistory();
  const c = newTopic(depthOf(id));
  const i = p.children.findIndex((x) => x.id === id);
  p.children.splice(before ? i : i + 1, 0, c);
  sel = [c.id];
  changed();
  beginEdit(c.id, 'select', true);
}
function addParent() {
  if (editing) commitEdit();
  const id = primary();
  const p = id && parentOf.get(id);
  if (!p) return;
  pushHistory();
  const i = p.children.findIndex((x) => x.id === id);
  const c = newTopic(depthOf(id));
  c.children = [p.children[i]];
  p.children[i] = c;
  sel = [c.id];
  changed();
  beginEdit(c.id, 'select', true);
}
function topSelected() {
  // 선택된 것 중 조상이 함께 선택된 것은 제외
  const set = new Set(sel);
  return sel.filter((id) => {
    let p = parentOf.get(id);
    while (p) { if (set.has(p.id)) return false; p = parentOf.get(p.id); }
    return true;
  });
}
function deleteSel() {
  if (editing) return;
  const ids = topSelected().filter((id) => id !== map.root.id);
  if (!ids.length) return;
  const last = ids[ids.length - 1];
  const lp = parentOf.get(last);
  const li = lp.children.findIndex((x) => x.id === last);
  const del = new Set(ids);
  const next = lp.children.slice(li + 1).find((x) => !del.has(x.id))
    || lp.children.slice(0, li).reverse().find((x) => !del.has(x.id)) || lp;
  pushHistory();
  for (const id of ids) {
    const p = parentOf.get(id);
    p.children = p.children.filter((x) => x.id !== id);
  }
  sel = [next.id];
  changed();
}
function toggleFold(ids = sel) {
  const targets = ids.map((id) => byId.get(id)).filter((n) => n && n !== map.root && n.children.length);
  if (!targets.length) return;
  pushHistory();
  const collapse = !targets[0].collapsed;
  for (const n of targets) n.collapsed = collapse;
  changed();
}
function moveSibling(delta) {
  const id = primary();
  const p = id && parentOf.get(id);
  if (!p) return;
  const i = p.children.findIndex((x) => x.id === id), j = i + delta;
  if (j < 0 || j >= p.children.length) return;
  pushHistory();
  [p.children[i], p.children[j]] = [p.children[j], p.children[i]];
  changed();
}
function duplicate() {
  const ids = topSelected().filter((id) => id !== map.root.id);
  if (!ids.length) return;
  pushHistory();
  const made = [];
  for (const id of ids) {
    const p = parentOf.get(id);
    const i = p.children.findIndex((x) => x.id === id);
    const c = cloneWithNewIds(byId.get(id));
    p.children.splice(i + 1, 0, c);
    made.push(c.id);
  }
  sel = made;
  changed();
}
function selectAll() {
  setSel(L.items.map((it) => it.id));
}
function moveNode(id, tid, zone) {
  const node = byId.get(id), target = byId.get(tid);
  if (!node || !target || id === map.root.id) return;
  pushHistory();
  const op = parentOf.get(id);
  op.children = op.children.filter((x) => x.id !== id);
  if (zone === 'child') {
    target.collapsed = false;
    target.children.push(node);
  } else {
    const tp = parentOf.get(tid);
    const i = tp.children.findIndex((x) => x.id === tid);
    tp.children.splice(zone === 'before' ? i : i + 1, 0, node);
  }
  sel = [id];
  changed();
}

// ---------- 복사/붙여넣기 ----------
const CLIP_KEY = 'saenggakjido:clip';
function copySel() {
  const ids = topSelected();
  if (!ids.length) return null;
  const nodes = ids.map((id) => JSON.parse(JSON.stringify(byId.get(id))));
  const text = nodesToMarkdown(nodes).trimEnd();
  try { localStorage.setItem(CLIP_KEY, JSON.stringify({ text, nodes })); } catch { /* 무시 */ }
  return text;
}
function pasteText(text) {
  let nodes = null;
  try {
    const clip = JSON.parse(localStorage.getItem(CLIP_KEY) || 'null');
    if (clip && clip.text.trim() === String(text).trim()) nodes = clip.nodes;
  } catch { /* 무시 */ }
  if (!nodes) nodes = parseOutline(text);
  if (!nodes.length) return;
  const target = byId.get(primary()) || map.root;
  pushHistory();
  target.collapsed = false;
  const made = nodes.map(cloneWithNewIds);
  target.children.push(...made);
  sel = made.map((n) => n.id);
  changed();
  ensureVisible(sel[0]);
}

// ---------- 방향키 이동 ----------
function navigate(key) {
  const id = primary();
  if (!id) { setSel([map.root.id]); return; }
  const a = L.info.get(id);
  const ax = a.x + a.w / 2, ay = a.y + a.h / 2;
  let best = null, bs = Infinity;
  for (const it of L.items) {
    if (it.id === id) continue;
    const dx = it.x + it.w / 2 - ax, dy = it.y + it.h / 2 - ay;
    let main, cross;
    if (key === 'ArrowRight') { main = dx; cross = dy; }
    else if (key === 'ArrowLeft') { main = -dx; cross = dy; }
    else if (key === 'ArrowDown') { main = dy; cross = dx; }
    else { main = -dy; cross = dx; }
    if (main <= 2) continue;
    const score = main + Math.abs(cross) * 2.5;
    if (score < bs) { bs = score; best = it; }
  }
  if (best) { setSel([best.id]); ensureVisible(best.id); }
}

// ---------- 마우스 ----------
vp.addEventListener('pointerdown', (e) => {
  if (!map || (e.button !== 0 && e.button !== 1)) return;
  const foldBtn = e.target.closest('.fold');
  if (foldBtn) {
    e.preventDefault();
    if (editing) commitEdit();
    toggleFold([foldBtn.dataset.id]);
    focusIme();
    return;
  }
  if (e.target === ime) return; // 편집 중 글자 선택
  e.preventDefault();
  const tEl = e.button === 0 && e.target.closest('.topic');
  const id = tEl && tEl.dataset.id;
  if (editing) commitEdit();
  if (id) {
    const multi = e.ctrlKey || e.metaKey || e.shiftKey;
    if (multi) {
      setSel(sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id]);
    } else if (!sel.includes(id)) setSel([id]);
    else setSel([...sel.filter((x) => x !== id), id]);
    startNodeDrag(e, id, multi);
  } else startPan(e);
  focusIme();
});

vp.addEventListener('dblclick', (e) => {
  const tEl = e.target.closest('.topic');
  if (tEl) beginEdit(tEl.dataset.id, 'select');
});

function startPan(e) {
  const sx = e.clientX, sy = e.clientY, px = panX, py = panY;
  let moved = false;
  vp.setPointerCapture(e.pointerId);
  vp.classList.add('panning');
  const move = (ev) => {
    const dx = ev.clientX - sx, dy = ev.clientY - sy;
    if (Math.abs(dx) + Math.abs(dy) > 3) moved = true;
    panX = px + dx;
    panY = py + dy;
    applyTransform();
  };
  const up = () => {
    vp.removeEventListener('pointermove', move);
    vp.removeEventListener('pointerup', up);
    vp.removeEventListener('pointercancel', up);
    vp.classList.remove('panning');
    if (!moved) setSel([]);
  };
  vp.addEventListener('pointermove', move);
  vp.addEventListener('pointerup', up);
  vp.addEventListener('pointercancel', up);
}

function startNodeDrag(e, id, multi) {
  const sx = e.clientX, sy = e.clientY;
  const isRoot = id === map.root.id;
  let dragging = false, ghost = null, target = null, zone = null, off = null;
  const sub = new Set();
  (function walk(n) { sub.add(n.id); n.children.forEach(walk); })(byId.get(id));
  const clearMarks = () => nodesEl.querySelectorAll('.drop-child,.drop-before,.drop-after').forEach((el) => {
    el.classList.remove('drop-child', 'drop-before', 'drop-after', 'h');
  });

  const move = (ev) => {
    if (!dragging) {
      if (isRoot || Math.hypot(ev.clientX - sx, ev.clientY - sy) < 5) return;
      dragging = true;
      const src = nodeEl(id), it = L.info.get(id), w0 = toWorld(sx, sy);
      off = { x: w0.x - it.x, y: w0.y - it.y };
      ghost = src.cloneNode(true);
      ghost.classList.remove('selected');
      ghost.classList.add('ghost');
      nodesEl.appendChild(ghost);
      for (const sid of sub) nodeEl(sid)?.classList.add('dragging-src');
      vp.classList.add('dragging');
    }
    const w = toWorld(ev.clientX, ev.clientY);
    ghost.style.left = w.x - off.x + 'px';
    ghost.style.top = w.y - off.y + 'px';
    clearMarks();
    target = null;
    const el = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.topic');
    if (el && !el.classList.contains('ghost') && !sub.has(el.dataset.id)) {
      const tid = el.dataset.id, r = el.getBoundingClientRect();
      let z = 'child';
      if (tid !== map.root.id) {
        if (L.mode === 'down') {
          const f = (ev.clientX - r.left) / r.width;
          z = f < 0.25 ? 'before' : f > 0.75 ? 'after' : 'child';
          if (z !== 'child') el.classList.add('h');
        } else {
          const f = (ev.clientY - r.top) / r.height;
          z = f < 0.3 ? 'before' : f > 0.7 ? 'after' : 'child';
        }
      }
      target = tid;
      // 왼쪽 주요 주제는 아래→위 순서라서 화면의 위/아래와 앞/뒤가 반대
      zone = L.info.get(tid).flip && z !== 'child' ? (z === 'before' ? 'after' : 'before') : z;
      el.classList.add('drop-' + z);
    }
  };
  const up = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    if (!dragging) {
      if (!multi) setSel([id]);
      return;
    }
    ghost.remove();
    clearMarks();
    vp.classList.remove('dragging');
    for (const sid of sub) nodeEl(sid)?.classList.remove('dragging-src');
    if (target) moveNode(id, target, zone);
    focusIme();
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
}

vp.addEventListener('wheel', (e) => {
  if (!map) return;
  e.preventDefault();
  if (e.ctrlKey || e.metaKey) {
    const r = vp.getBoundingClientRect();
    setZoom(zoom * Math.exp(-e.deltaY * 0.0022), e.clientX - r.left, e.clientY - r.top);
  } else {
    panX -= e.deltaX;
    panY -= e.deltaY;
    applyTransform();
  }
}, { passive: false });

// ---------- 키보드 ----------
function inOtherField() {
  const a = document.activeElement;
  if (!a || a === ime || a === document.body) return false;
  return ['INPUT', 'TEXTAREA', 'SELECT'].includes(a.tagName) || a.isContentEditable;
}

export function onKey(e) {
  if (!map || editing) return;
  if (!$('help').hidden) { if (e.key === 'Escape' || e.key === '?') { e.preventDefault(); $('help').hidden = true; } return; }
  if (inOtherField()) return;
  const k = e.key;
  const stop = () => e.preventDefault();
  if (e.ctrlKey || e.metaKey) {
    switch (k.toLowerCase()) {
      case 'z': stop(); e.shiftKey ? redo() : undo(); return;
      case 'y': stop(); redo(); return;
      case '/': stop(); toggleFold(); return;
      case 'd': stop(); duplicate(); return;
      case 'a': stop(); selectAll(); return;
      case 's': stop(); flushSave(); toast('저장했어요'); return;
      case '=': case '+': stop(); zoomBy(1.2); return;
      case '-': stop(); zoomBy(1 / 1.2); return;
      case '0': stop(); fit(); return;
      case 'enter': stop(); addParent(); return;
      // 복사/붙여넣기: 브라우저 copy/paste 이벤트가 오지 않는 환경을 위한 보조 처리
      case 'c': case 'x': {
        const t = copySel();
        if (t != null) {
          navigator.clipboard?.writeText?.(t).catch(() => {});
          if (k.toLowerCase() === 'x') { stop(); deleteSel(); } else toast('복사했어요');
        }
        return;
      }
      case 'v': {
        pasteSeen = false;
        setTimeout(() => {
          if (pasteSeen || !map) return;
          try {
            const clip = JSON.parse(localStorage.getItem(CLIP_KEY) || 'null');
            if (clip) pasteText(clip.text);
          } catch { /* 무시 */ }
        }, 120);
        return;
      }
    }
    return;
  }
  if (e.altKey) {
    const flip = L.info.get(primary())?.flip;
    if (k === 'ArrowUp') { stop(); moveSibling(flip ? 1 : -1); }
    else if (k === 'ArrowDown') { stop(); moveSibling(flip ? -1 : 1); }
    else if (k === 'ArrowLeft') { stop(); moveSibling(-1); }
    else if (k === 'ArrowRight') { stop(); moveSibling(1); }
    return;
  }
  switch (k) {
    case 'Tab': case 'Insert': stop(); addChild(); return;
    case 'Enter': stop(); if (sel.length) addSibling(e.shiftKey); return;
    case 'Delete': case 'Backspace': stop(); deleteSel(); return;
    case 'F2': case ' ': stop(); if (primary()) beginEdit(primary(), k === ' ' ? 'end' : 'select'); return;
    case 'ArrowUp': case 'ArrowDown': case 'ArrowLeft': case 'ArrowRight': stop(); navigate(k); return;
    case 'Escape': setSel([]); return;
    case 'Home': stop(); centerRoot(); return;
    case '?': stop(); $('help').hidden = false; return;
  }
  // 그 밖의 글자 키는 textarea로 들어가 input 이벤트에서 편집이 시작된다
  if (document.activeElement !== ime && k.length === 1) focusIme();
}

let pasteSeen = false;
document.addEventListener('copy', (e) => {
  if (!map || editing || inOtherField()) return;
  const t = copySel();
  if (t == null) return;
  e.preventDefault();
  e.clipboardData.setData('text/plain', t);
});
document.addEventListener('cut', (e) => {
  if (!map || editing || inOtherField()) return;
  // 노드 삭제는 keydown에서 이미 처리
  const raw = localStorage.getItem(CLIP_KEY);
  const t = raw && JSON.parse(raw).text;
  if (!t) return;
  e.preventDefault();
  e.clipboardData.setData('text/plain', t);
});
document.addEventListener('paste', (e) => {
  if (!map || editing || inOtherField()) return;
  pasteSeen = true;
  const t = e.clipboardData.getData('text/plain');
  if (!t) return;
  e.preventDefault();
  pasteText(t);
});

// ---------- 도구모음 ----------
function updateToolbar() {
  $('tbUndo').disabled = !undoStack.length;
  $('tbRedo').disabled = !redoStack.length;
  const has = sel.length > 0;
  const nonRoot = sel.some((id) => id !== map.root.id);
  $('tbChild').disabled = !has;
  $('tbSibling').disabled = !has;
  $('tbDelete').disabled = !nonRoot;
  $('tbFold').disabled = !sel.some((id) => id !== map.root.id && byId.get(id)?.children.length);
}

$('tbUndo').onclick = () => { undo(); focusIme(); };
$('tbRedo').onclick = () => { redo(); focusIme(); };
$('tbChild').onclick = () => addChild();
$('tbSibling').onclick = () => addSibling(false);
$('tbDelete').onclick = () => { deleteSel(); focusIme(); };
$('tbFold').onclick = () => { toggleFold(); focusIme(); };
$('tbZoomIn').onclick = () => zoomBy(1.2);
$('tbZoomOut').onclick = () => zoomBy(1 / 1.2);
$('zoomLabel').onclick = () => setZoom(1);
$('tbFit').onclick = () => fit();
$('tbHelp').onclick = () => { $('help').hidden = false; };
$('tbPanel').onclick = () => {
  const p = $('panel');
  p.hidden = !p.hidden;
  $('tbPanel').classList.toggle('on', !p.hidden);
};
$('mapTitle').addEventListener('input', () => {
  if (!map) return;
  map.title = $('mapTitle').value.trim() || '제목 없는 마인드맵';
  document.title = map.title + ' - 생각지도';
  scheduleSave();
});
$('mapTitle').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); focusIme(); }
});

const exportMenu = $('exportMenu');
$('tbExport').onclick = (e) => { e.stopPropagation(); exportMenu.hidden = !exportMenu.hidden; };
document.addEventListener('pointerdown', (e) => {
  if (!exportMenu.hidden && !e.target.closest('#exportMenu,#tbExport')) exportMenu.hidden = true;
});
exportMenu.onclick = (e) => {
  const b = e.target.closest('button[data-ex]');
  if (!b || !map) return;
  exportMenu.hidden = true;
  flushSave();
  if (b.dataset.ex === 'png') exportPNG(map);
  else if (b.dataset.ex === 'md') exportMarkdown(map);
  else if (b.dataset.ex === 'json') exportJSON([map], map.title);
};

// ---------- 스타일 패널 ----------
const panel = $('panel');
function swatches(prop, withNone) {
  let h = `<button class="sw sw-default" data-prop="${prop}" data-val="" title="기본">기본</button>`;
  if (withNone) h += `<button class="sw sw-none" data-prop="${prop}" data-val="none" title="없음"></button>`;
  for (const c of COLORS) h += `<button class="sw" data-prop="${prop}" data-val="${c}" style="background:${c}" title="${c}"></button>`;
  h += `<label class="sw sw-custom" title="직접 선택"><input type="color" data-prop="${prop}"></label>`;
  return `<div class="swatches">${h}</div>`;
}
function buildPanel() {
  const sizes = [10, 12, 13, 14, 16, 18, 20, 22, 24, 28, 32, 40];
  panel.innerHTML = `
    <section id="pnTopic">
      <h4>주제</h4>
      <div class="pn-label">모양</div>
      <div class="seg">${Object.entries(SHAPES).map(([k, v]) => `<button data-prop="shape" data-val="${k}">${v}</button>`).join('')}</div>
      <div class="pn-label">채우기</div>${swatches('fill', true)}
      <div class="pn-label">글자 색</div>${swatches('color')}
      <div class="pn-label">선 색</div>${swatches('line')}
      <div class="pn-label">글자</div>
      <div class="pn-row">
        <select id="pnSize"><option value="">기본 크기</option>${sizes.map((s) => `<option value="${s}">${s}px</option>`).join('')}</select>
        <button class="tgl" data-tgl="bold"><b>B</b></button>
        <button class="tgl" data-tgl="italic"><i>I</i></button>
      </div>
      <button id="pnReset" class="link">스타일 초기화</button>
      <div class="pn-label">메모</div>
      <textarea id="pnNote" rows="4" placeholder="선택한 주제에 메모를 남겨요"></textarea>
    </section>
    <section>
      <h4>테마</h4>
      <div class="themes">${Object.entries(THEMES).map(([k, t]) => `
        <button class="theme" data-theme="${k}" style="background:${t.bg}">
          <span class="dots">${(t.palette.length > 1 ? t.palette.slice(0, 5) : [t.root.fill, t.main.fill, t.sub.fill]).map((c) => `<i style="background:${c}"></i>`).join('')}</span>
          <span class="tname" style="color:${k === 'dark' ? '#eee' : '#333'}">${t.name}</span>
        </button>`).join('')}
      </div>
      <h4>구조</h4>
      <div class="layouts">${Object.entries(LAYOUTS).map(([k, v]) => `<button data-layout="${k}">${v}</button>`).join('')}</div>
    </section>`;
}
buildPanel();

function selNodes() {
  return sel.map((id) => byId.get(id)).filter(Boolean);
}
function applyStyle(prop, val) {
  const nodes = selNodes();
  if (!nodes.length) return;
  pushHistory();
  for (const n of nodes) {
    n.style = { ...(n.style || {}) };
    if (val === '' || val == null) delete n.style[prop];
    else n.style[prop] = val;
    if (!Object.keys(n.style).length) delete n.style;
  }
  changed();
  updatePanel();
}

panel.addEventListener('click', (e) => {
  if (!map) return;
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.prop) applyStyle(b.dataset.prop, b.dataset.val);
  else if (b.dataset.tgl) {
    const p = b.dataset.tgl, it = L.info.get(primary());
    if (it) applyStyle(p, !it.s[p]);
  } else if (b.id === 'pnReset') {
    const nodes = selNodes();
    if (!nodes.length) return;
    pushHistory();
    for (const n of nodes) delete n.style;
    changed();
    updatePanel();
  } else if (b.dataset.theme) {
    if (map.theme === b.dataset.theme) return;
    pushHistory();
    map.theme = b.dataset.theme;
    changed();
    updatePanel();
  } else if (b.dataset.layout) {
    if (map.layout === b.dataset.layout) return;
    pushHistory();
    map.layout = b.dataset.layout;
    changed();
    fit();
    updatePanel();
  }
});
panel.addEventListener('change', (e) => {
  if (!map) return;
  if (e.target.type === 'color') applyStyle(e.target.dataset.prop, e.target.value);
  else if (e.target.id === 'pnSize') applyStyle('fontSize', e.target.value ? Number(e.target.value) : '');
});

let noteSnap = null, noteNode = null;
panel.addEventListener('focusin', (e) => {
  if (e.target.id === 'pnNote' && map) { noteSnap = snapshot(); noteNode = byId.get(primary()) || null; }
});
panel.addEventListener('input', (e) => {
  if (e.target.id !== 'pnNote' || !noteNode) return;
  const v = e.target.value;
  if (v.trim()) noteNode.note = v; else delete noteNode.note;
  scheduleSave();
});
panel.addEventListener('focusout', (e) => {
  if (e.target.id !== 'pnNote' || !map) return;
  if (noteSnap && noteSnap !== snapshot()) {
    undoStack.push(noteSnap);
    redoStack = [];
    render();
  }
  noteSnap = null;
  noteNode = null;
});

function updatePanel() {
  if (!map) return;
  const it = L?.info.get(primary());
  const sec = $('pnTopic');
  sec.classList.toggle('disabled', !it);
  panel.querySelectorAll('.seg button').forEach((b) => b.classList.toggle('on', !!it && it.s.shape === b.dataset.val));
  panel.querySelectorAll('.tgl').forEach((b) => b.classList.toggle('on', !!it && !!it.s[b.dataset.tgl]));
  panel.querySelectorAll('.sw[data-val]').forEach((b) => {
    const p = b.dataset.prop, own = it?.node.style?.[p];
    b.classList.toggle('on', !!it && (b.dataset.val === '' ? own == null : own === b.dataset.val));
  });
  $('pnSize').value = it?.node.style?.fontSize ? String(it.node.style.fontSize) : '';
  const note = $('pnNote');
  if (document.activeElement !== note) note.value = it?.node.note || '';
  note.disabled = !it;
  panel.querySelectorAll('[data-theme]').forEach((b) => b.classList.toggle('on', b.dataset.theme === (map.theme || 'classic')));
  panel.querySelectorAll('[data-layout]').forEach((b) => b.classList.toggle('on', b.dataset.layout === (map.layout || 'mindmap')));
}
