import { initStore, getMap, allMaps, putMap } from './store.js';
import { importFile, toast } from './io.js';
import { initHome, renderHome } from './home.js';
import { openEditor, closeEditor, onKey, flushSave, isOpen } from './editor.js';

const $ = (id) => document.getElementById(id);

// #/open/<이름> : 사이트의 maps/<이름>.json 을 이 브라우저에 추가하고 연다.
// 같은 내용을 이미 추가했다면 새로 만들지 않고 그 맵(고친 내용 포함)을 연다.
let opening = false;
async function openShared(name) {
  if (opening) return;
  opening = true;
  try {
    const res = await fetch(`maps/${name}.json`, { cache: 'no-cache' });
    if (!res.ok) throw new Error(res.status === 404 ? '없는 맵 링크예요' : `맵을 불러오지 못했어요 (${res.status})`);
    const text = await res.text();
    let h = 5381;
    for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
    const shared = `${name}@${h.toString(36)}`;
    let map = allMaps().find((m) => m.shared === shared && !m.deleted);
    if (!map) {
      [map] = await importFile(new File([text], `${name}.json`));
      map.shared = shared;
      await putMap(map, { touch: false });
      toast('마인드맵을 추가했어요');
    }
    location.replace('#/map/' + map.id);
  } catch (e) {
    toast(e?.message || '맵을 불러오지 못했어요');
    location.replace('#/');
  } finally { opening = false; }
}

function route() {
  const o = location.hash.match(/^#\/open\/([\w-]+)$/);
  if (o) { openShared(o[1]); return; }
  const m = location.hash.match(/^#\/map\/([\w-]+)$/);
  if (m) {
    const map = getMap(m[1]);
    if (!map || map.deleted) { location.replace('#/'); return; }
    closeEditor();
    $('home').hidden = true;
    $('editor').hidden = false;
    document.title = map.title + ' - 생각지도';
    openEditor(map);
  } else {
    closeEditor();
    $('editor').hidden = true;
    $('home').hidden = false;
    renderHome();
  }
}

async function main() {
  try {
    await initStore();
  } catch (e) {
    document.body.innerHTML = `<p style="padding:40px;font-family:sans-serif">브라우저 저장소를 열 수 없어요. 시크릿 모드라면 일반 창에서 열어 주세요.<br><small>${e?.message || e}</small></p>`;
    return;
  }
  initHome();
  $('tbHome').onclick = () => { location.hash = '#/'; };
  $('help').addEventListener('click', (e) => { if (e.target === $('help') || e.target.closest('.close')) $('help').hidden = true; });
  document.addEventListener('keydown', (e) => { if (isOpen()) onKey(e); });
  window.addEventListener('hashchange', route);
  window.addEventListener('beforeunload', flushSave);
  document.addEventListener('visibilitychange', () => { if (document.hidden) flushSave(); });
  route();
}
main();
