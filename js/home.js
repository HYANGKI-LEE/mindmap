// 홈: 마인드맵 목록
import { allMaps, getMap, putMap, removeMap, createMap } from './store.js';
import { toast, drawThumb, exportJSON, importFile, cloneWithNewIds } from './io.js';

const $ = (id) => document.getElementById(id);
let tab = 'all';
let menuEl = null;

function fmtDate(t) {
  const d = new Date(t), now = new Date();
  const diff = (now - d) / 1000;
  if (diff < 60) return '방금 전';
  if (diff < 3600) return Math.floor(diff / 60) + '분 전';
  if (d.toDateString() === now.toDateString()) return '오늘 ' + d.toTimeString().slice(0, 5);
  const y = d.getFullYear() === now.getFullYear() ? '' : d.getFullYear() + '. ';
  return `${y}${d.getMonth() + 1}. ${d.getDate()}.`;
}
function countNodes(n) {
  let c = 1;
  for (const k of n.children) c += countNodes(k);
  return c;
}
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function renderHome() {
  closeMenu();
  document.title = '생각지도';
  const maps = allMaps();
  const live = maps.filter((m) => !m.deleted), trash = maps.filter((m) => m.deleted);
  $('cntAll').textContent = live.length;
  $('cntTrash').textContent = trash.length || '';
  document.querySelectorAll('.tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  $('btnEmptyTrash').hidden = tab !== 'trash' || !trash.length;

  const q = $('search').value.trim().toLowerCase();
  let list = (tab === 'trash' ? trash : live).filter((m) => !q || m.title.toLowerCase().includes(q) || m.root.text.toLowerCase().includes(q));
  const sort = $('sort').value;
  list.sort(sort === 'name' ? (a, b) => a.title.localeCompare(b.title, 'ko')
    : sort === 'created' ? (a, b) => b.created - a.created
    : (a, b) => b.modified - a.modified);

  const grid = $('grid');
  grid.innerHTML = '';
  if (tab === 'all' && !q) {
    const nc = document.createElement('button');
    nc.className = 'card new-card';
    nc.innerHTML = '<span class="plus">+</span><span>새 마인드맵</span>';
    nc.onclick = newMap;
    grid.appendChild(nc);
  }
  for (const m of list) {
    const card = document.createElement('div');
    card.className = 'card';
    card.dataset.id = m.id;
    card.innerHTML = `<div class="thumb"><canvas></canvas></div>
      <div class="meta"><div class="ttl" title="${esc(m.title)}">${esc(m.title)}</div>
      <div class="date">${tab === 'trash' ? '삭제 ' + fmtDate(m.deleted) : fmtDate(m.modified)} · 주제 ${countNodes(m.root)}개</div></div>
      <button class="more" title="더보기">⋯</button>`;
    grid.appendChild(card);
  }
  const empty = $('empty');
  empty.hidden = list.length > 0 || (tab === 'all' && !q);
  empty.textContent = q ? '검색 결과가 없어요' : tab === 'trash' ? '휴지통이 비어 있어요' : '';
  // 썸네일은 화면 배치 후 그린다
  requestAnimationFrame(() => {
    for (const card of grid.querySelectorAll('.card[data-id]')) {
      const m = getMap(card.dataset.id);
      if (m) try { drawThumb(card.querySelector('canvas'), m); } catch { /* 무시 */ }
    }
  });
  updateStorageInfo();
}

async function updateStorageInfo() {
  let s = '모든 마인드맵은 이 브라우저(IndexedDB)에 저장돼요. 가끔 "전체 백업"으로 파일을 받아 두세요.';
  try {
    const est = await navigator.storage?.estimate?.();
    if (est?.usage != null) s += ` · 사용량 ${(est.usage / 1048576).toFixed(1)}MB`;
  } catch { /* 무시 */ }
  $('storageInfo').textContent = s;
}

export function newMap() {
  const m = createMap();
  location.hash = '#/map/' + m.id;
}

function closeMenu() {
  menuEl?.remove();
  menuEl = null;
}
function openMenu(btn, m) {
  closeMenu();
  menuEl = document.createElement('div');
  menuEl.className = 'popmenu';
  const items = m.deleted
    ? [['restore', '복원'], ['purge', '영구 삭제', 'danger']]
    : [['open', '열기'], ['rename', '이름 바꾸기'], ['dup', '복제'], ['export', '파일로 내보내기 (.json)'], ['trash', '휴지통으로 이동', 'danger']];
  menuEl.innerHTML = items.map(([a, t, c]) => `<button data-act="${a}" class="${c || ''}">${t}</button>`).join('');
  document.body.appendChild(menuEl);
  const r = btn.getBoundingClientRect();
  const mw = menuEl.offsetWidth, mh = menuEl.offsetHeight;
  menuEl.style.left = Math.min(window.innerWidth - mw - 8, r.right - mw) + 'px';
  menuEl.style.top = (r.bottom + mh + 8 > window.innerHeight ? r.top - mh - 4 : r.bottom + 4) + 'px';
  menuEl.onclick = async (e) => {
    const act = e.target.closest('button')?.dataset.act;
    if (!act) return;
    closeMenu();
    if (act === 'open') location.hash = '#/map/' + m.id;
    else if (act === 'rename') {
      const t = prompt('새 이름', m.title);
      if (t && t.trim()) { m.title = t.trim(); await putMap(m); renderHome(); }
    } else if (act === 'dup') {
      createMap({ title: m.title + ' 사본', theme: m.theme, layout: m.layout, root: cloneWithNewIds(m.root) });
      renderHome();
      toast('복제했어요');
    } else if (act === 'export') exportJSON([m], m.title);
    else if (act === 'trash') {
      m.deleted = Date.now();
      await putMap(m, { touch: false });
      renderHome();
      toast('휴지통으로 옮겼어요');
    } else if (act === 'restore') {
      m.deleted = null;
      await putMap(m, { touch: false });
      renderHome();
      toast('복원했어요');
    } else if (act === 'purge') {
      if (confirm(`"${m.title}"을(를) 영구 삭제할까요? 되돌릴 수 없어요.`)) { await removeMap(m.id); renderHome(); }
    }
  };
}

export function initHome() {
  $('btnNew').onclick = newMap;
  $('btnImport').onclick = () => $('fileImport').click();
  $('fileImport').onchange = async (e) => {
    const files = [...e.target.files];
    e.target.value = '';
    let made = 0;
    for (const f of files) {
      try { made += (await importFile(f)).length; }
      catch (err) { toast(`${f.name}: ${err.message || err}`); }
    }
    if (made) { toast(`${made}개를 가져왔어요`); tab = 'all'; renderHome(); }
  };
  $('btnBackup').onclick = () => {
    const maps = allMaps().filter((m) => !m.deleted);
    if (!maps.length) return toast('백업할 마인드맵이 없어요');
    const d = new Date();
    exportJSON(maps, `생각지도_백업_${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`);
  };
  $('btnEmptyTrash').onclick = async () => {
    const trash = allMaps().filter((m) => m.deleted);
    if (!trash.length || !confirm(`휴지통의 ${trash.length}개를 영구 삭제할까요? 되돌릴 수 없어요.`)) return;
    for (const m of trash) await removeMap(m.id);
    renderHome();
  };
  document.querySelectorAll('.tab').forEach((b) => { b.onclick = () => { tab = b.dataset.tab; renderHome(); }; });
  $('search').oninput = renderHome;
  $('sort').onchange = renderHome;
  $('grid').addEventListener('click', (e) => {
    const card = e.target.closest('.card[data-id]');
    if (!card) return;
    const m = getMap(card.dataset.id);
    if (!m) return;
    if (e.target.closest('.more')) { e.stopPropagation(); openMenu(e.target.closest('.more'), m); return; }
    if (m.deleted) openMenu(card.querySelector('.more'), m);
    else location.hash = '#/map/' + m.id;
  });
  document.addEventListener('pointerdown', (e) => {
    if (menuEl && !e.target.closest('.popmenu,.more')) closeMenu();
  });
  window.addEventListener('resize', () => { if (!$('home').hidden) renderHome(); });
}
