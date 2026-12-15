import { initStore, getMap } from './store.js';
import { initHome, renderHome } from './home.js';
import { openEditor, closeEditor, onKey, flushSave, isOpen } from './editor.js';

const $ = (id) => document.getElementById(id);

function route() {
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
