// 저장소: IndexedDB (개수 제한 없음). 시작할 때 전부 메모리로 읽고, 쓰기는 비동기로 반영.

const DB_NAME = 'saenggakjido';
let db = null;
const cache = new Map();

export function uid() {
  return Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-5);
}

function req(r) {
  return new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
}

export async function initStore() {
  db = await new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('maps', { keyPath: 'id' });
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  const all = await req(db.transaction('maps').objectStore('maps').getAll());
  for (const m of all) cache.set(m.id, m);
  try { navigator.storage?.persist?.(); } catch { /* 무시 */ }
}

export const allMaps = () => [...cache.values()];
export const getMap = (id) => cache.get(id) || null;

export function putMap(map, { touch = true } = {}) {
  if (touch) map.modified = Date.now();
  cache.set(map.id, map);
  return new Promise((res, rej) => {
    const tx = db.transaction('maps', 'readwrite');
    tx.objectStore('maps').put(map);
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
    tx.onabort = () => rej(tx.error);
  });
}

export function removeMap(id) {
  cache.delete(id);
  return new Promise((res, rej) => {
    const tx = db.transaction('maps', 'readwrite');
    tx.objectStore('maps').delete(id);
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
  });
}

export function newRoot(text = '중심 주제', mains = 4) {
  return {
    id: uid(), text,
    children: Array.from({ length: mains }, (_, i) => ({ id: uid(), text: `주요 주제 ${i + 1}`, children: [] })),
  };
}

export function createMap({ title, root, theme, layout } = {}) {
  const now = Date.now();
  const map = {
    id: uid(),
    title: title || '제목 없는 마인드맵',
    created: now, modified: now,
    theme: theme || 'classic',
    layout: layout || 'mindmap',
    root: root || newRoot(),
    deleted: null,
  };
  putMap(map, { touch: false });
  return map;
}
