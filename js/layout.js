// 레이아웃 엔진: 텍스트 측정 → 크기 계산 → 위치 배치 → 연결선 경로
// DOM 렌더링, PNG 내보내기, 홈 썸네일이 모두 같은 결과를 쓴다.

export const FONT = '"Pretendard","Malgun Gothic","맑은 고딕","Apple SD Gothic Neo","Noto Sans KR",system-ui,sans-serif';

export const THEMES = {
  classic: {
    name: '소프트', bg: '#ffffff',
    palette: ['#ff7272', '#ffa36b', '#97d3b4', '#8ae2d8', '#7cc8f8', '#dc94ea'],
    root: { fill: '#ffffff', color: '#16181d', shape: 'rounded', fontSize: 24, bold: true, border: '#c4c9d1' },
    main: { fill: '@branch', color: '#16181d', shape: 'rounded', fontSize: 17 },
    sub: { fill: '@tint', color: '@ink', shape: 'rounded', fontSize: 14 },
    line: '@branch',
  },
  pastel: {
    name: '모래', bg: '#fbf9f5',
    palette: ['#d99a86', '#e0b780', '#a9bb94', '#8fb5b3', '#94a9cb', '#b9a0c4'],
    root: { fill: '#4b4742', color: '#fbf9f5', shape: 'rounded', fontSize: 24, bold: true },
    main: { fill: '@branch', color: '#2b2825', shape: 'rounded', fontSize: 17 },
    sub: { fill: '@tint', color: '@ink', shape: 'rounded', fontSize: 14 },
    line: '@branch',
  },
  dark: {
    name: '다크', bg: '#1e2026',
    palette: ['#f58a8a', '#f5b183', '#9fd6b8', '#8bdad2', '#8ac6ee', '#d3a0e0'],
    root: { fill: '#f3f4f6', color: '#1e2026', shape: 'rounded', fontSize: 24, bold: true },
    main: { fill: '@branch', color: '#1e2026', shape: 'rounded', fontSize: 17 },
    sub: { fill: '@dim', color: '#e6e8ec', shape: 'rounded', fontSize: 14 },
    line: '@branch',
  },
  business: {
    name: '블루', bg: '#ffffff',
    palette: ['#7fa8d9'],
    root: { fill: '#2f4a6d', color: '#ffffff', shape: 'rounded', fontSize: 24, bold: true },
    main: { fill: '#a9c6e8', color: '#1b2c42', shape: 'rounded', fontSize: 17 },
    sub: { fill: '#edf3fa', color: '#2a4362', shape: 'rounded', fontSize: 14 },
    line: '@branch',
  },
  mono: {
    name: '모노', bg: '#ffffff',
    palette: ['#a3a8b0'],
    root: { fill: '#2b2e34', color: '#ffffff', shape: 'rounded', fontSize: 24, bold: true },
    main: { fill: '#d9dce1', color: '#1f2227', shape: 'rounded', fontSize: 17 },
    sub: { fill: '#f3f4f6', color: '#3a3e46', shape: 'rounded', fontSize: 14 },
    line: '@branch',
  },
};

export const LAYOUTS = { mindmap: '마인드맵', right: '오른쪽 트리', left: '왼쪽 트리', down: '조직도' };
export const SHAPES = { rect: '사각', rounded: '둥근', pill: '알약', underline: '밑줄', none: '없음' };

function hex2rgb(h) {
  h = String(h).replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h, 16) || 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export function mix(a, b, t) {
  const A = hex2rgb(a), B = hex2rgb(b);
  return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join('');
}

function resolveColor(v, bc, bg) {
  if (v === '@branch') return bc;
  if (v === '@tint') return mix(bc, '#ffffff', 0.79); // 연한 배경
  if (v === '@ink') return mix(bc, '#1a1216', 0.72); // 같은 계열의 진한 글자색
  if (v === '@dim') return mix(bc, bg, 0.8); // 어두운 테마의 배경
  return v;
}

export function resolveStyle(theme, node, depth, bc) {
  const base = depth === 0 ? theme.root : depth === 1 ? theme.main : theme.sub;
  const s = {
    fill: resolveColor(base.fill, bc, theme.bg),
    color: resolveColor(base.color, bc, theme.bg),
    shape: base.shape,
    fontSize: base.fontSize,
    bold: !!base.bold,
    italic: false,
    border: base.border ? resolveColor(base.border, bc, theme.bg) : null,
    line: resolveColor(theme.line, bc, theme.bg),
  };
  const o = node.style || {};
  for (const k of Object.keys(s)) if (o[k] !== undefined && o[k] !== null && o[k] !== '') s[k] = o[k];
  return s;
}

const mctx = document.createElement('canvas').getContext('2d');
export function fontOf(s) {
  return `${s.italic ? 'italic ' : ''}${s.bold ? 700 : 400} ${s.fontSize}px ${FONT}`;
}

function wrapText(text, font, maxW) {
  mctx.font = font;
  const W = (s) => mctx.measureText(s).width;
  const out = [];
  for (const para of String(text ?? '').split('\n')) {
    let line = '';
    for (const tok of para.match(/\S+|\s+/g) || []) {
      if (W(line + tok) <= maxW) { line += tok; continue; }
      if (/^\s+$/.test(tok)) { if (line) out.push(line); line = ''; continue; }
      if (line.trim()) { out.push(line.trimEnd()); line = ''; }
      if (W(tok) <= maxW) { line = tok; continue; }
      for (const ch of tok) {
        if (line && W(line + ch) > maxW) { out.push(line); line = ch; } else line += ch;
      }
    }
    out.push(line.trimEnd());
  }
  return out;
}

const PAD = { rect: [14, 8], rounded: [14, 8], pill: [18, 8], underline: [6, 5], none: [6, 5] };

export function measureNode(node, s, depth) {
  const font = fontOf(s);
  const maxW = depth === 0 ? 340 : 280;
  const lines = wrapText(node.text, font, maxW);
  mctx.font = font;
  let tw = 0;
  for (const l of lines) tw = Math.max(tw, mctx.measureText(l).width);
  tw = Math.ceil(tw) + 4;
  const lh = Math.round(s.fontSize * 1.4);
  let [px, py] = PAD[s.shape] || PAD.rounded;
  if (depth === 0) { px += 14; py += 8; }
  else if (depth > 1 && s.shape !== 'underline' && s.shape !== 'none') { px -= 5; py -= 3; }
  const noteW = node.note ? 20 : 0;
  const w = Math.round(Math.max(tw, s.fontSize * 1.6) + px * 2 + noteW);
  const h = Math.round(lines.length * lh + py * 2);
  return { font, lines, lh, px, py, w, h, noteW };
}

export function computeLayout(map) {
  const theme = THEMES[map.theme] || THEMES.classic;
  const mode = LAYOUTS[map.layout] ? map.layout : 'mindmap';
  const vert = mode === 'down';
  const info = new Map();
  const items = [];

  function prep(node, depth, bc, parentId) {
    const s = resolveStyle(theme, node, depth, bc);
    const it = { node, id: node.id, depth, parentId, s, ...measureNode(node, s, depth), x: 0, y: 0, dir: 1, kids: [] };
    info.set(node.id, it);
    items.push(it);
    if (!node.collapsed) {
      node.children.forEach((c, i) => {
        const cbc = depth === 0 ? theme.palette[i % theme.palette.length] : s.line;
        it.kids.push(prep(c, depth + 1, cbc, node.id));
      });
    }
    return it;
  }
  const root = prep(map.root, 0, theme.palette[0], null);

  const gapSib = (d) => (vert ? 18 : d <= 1 ? 18 : 8);
  const gapLvl = (d) => (vert ? 46 : d === 0 ? 60 : 34);

  function breadth(it) {
    if (it._b != null) return it._b;
    const own = vert ? it.w : it.h;
    if (!it.kids.length) return (it._b = own);
    let sum = 0;
    it.kids.forEach((k, i) => { sum += breadth(k) + (i ? gapSib(k.depth) : 0); });
    return (it._b = Math.max(own, sum));
  }

  function placeH(it, dir, edgeX, cy) {
    it.dir = dir;
    it.x = dir > 0 ? edgeX : edgeX - it.w;
    it.y = cy - it.h / 2;
    placeKidsH(it, it.kids, dir);
  }
  function placeKidsH(it, kids, dir) {
    if (!kids.length) return;
    const g = gapSib(it.depth + 1);
    const total = kids.reduce((a, k, i) => a + breadth(k) + (i ? g : 0), 0);
    let y = it.y + it.h / 2 - total / 2;
    const ex = dir > 0 ? it.x + it.w + gapLvl(it.depth) : it.x - gapLvl(it.depth);
    for (const k of kids) {
      const b = breadth(k);
      placeH(k, dir, ex, y + b / 2);
      y += b + g;
    }
  }
  function placeD(it, cx, top) {
    it.dir = 0;
    it.x = cx - it.w / 2;
    it.y = top;
    if (!it.kids.length) return;
    const g = gapSib();
    const total = it.kids.reduce((a, k, i) => a + breadth(k) + (i ? g : 0), 0);
    let x = cx - total / 2;
    const ny = it.y + it.h + gapLvl();
    for (const k of it.kids) {
      const b = breadth(k);
      placeD(k, x + b / 2, ny);
      x += b + g;
    }
  }

  root.x = -root.w / 2;
  root.y = -root.h / 2;
  if (mode === 'down') placeD(root, 0, -root.h / 2);
  else if (mode === 'right') placeKidsH(root, root.kids, 1);
  else if (mode === 'left') placeKidsH(root, root.kids, -1);
  else {
    const total = root.kids.reduce((a, k) => a + breadth(k), 0);
    const right = [], left = [];
    let acc = 0, toLeft = false;
    for (const k of root.kids) {
      if (!toLeft && (right.length === 0 || acc + breadth(k) / 2 <= total / 2)) { right.push(k); acc += breadth(k); }
      else { toLeft = true; left.push(k); }
    }
    placeKidsH(root, right, 1);
    // 시계방향: 오른쪽은 위→아래, 왼쪽은 아래→위
    for (const k of left) k.flip = true;
    placeKidsH(root, left.reverse(), -1);
  }

  const anchorY = (it) => (it.s.shape === 'underline' ? it.y + it.h : it.y + it.h / 2);
  const r1 = (n) => Math.round(n * 10) / 10;
  const edges = [];
  for (const it of items) {
    if (it.s.shape === 'underline') {
      edges.push({ d: `M${r1(it.x)},${r1(it.y + it.h)} H${r1(it.x + it.w)}`, color: it.s.line, width: it.depth <= 1 ? 2.6 : 1.6 });
    }
    if (!it.parentId) continue;
    const p = info.get(it.parentId);
    let d;
    if (vert) {
      const x1 = p.x + p.w / 2, y1 = p.y + p.h, x2 = it.x + it.w / 2, y2 = it.y;
      const my = y1 + (y2 - y1) / 2;
      d = Math.abs(x1 - x2) < 0.5
        ? `M${r1(x1)},${r1(y1)} V${r1(y2)}`
        : `M${r1(x1)},${r1(y1)} V${r1(my - 6)} Q${r1(x1)},${r1(my)} ${r1(x1 + Math.sign(x2 - x1) * 6)},${r1(my)} H${r1(x2 - Math.sign(x2 - x1) * 6)} Q${r1(x2)},${r1(my)} ${r1(x2)},${r1(my + 6)} V${r1(y2)}`;
    } else {
      const dir = it.dir;
      let x1, y1;
      if (p.depth === 0) { x1 = p.x + p.w / 2; y1 = p.y + p.h / 2; }
      else { x1 = dir > 0 ? p.x + p.w : p.x; y1 = anchorY(p); }
      const x2 = dir > 0 ? it.x : it.x + it.w;
      const y2 = anchorY(it);
      const dx = x2 - x1;
      d = p.depth === 0
        ? `M${r1(x1)},${r1(y1)} C${r1(x1 + dx * 0.55)},${r1(y1)} ${r1(x1 + dx * 0.6)},${r1(y2)} ${r1(x2)},${r1(y2)}`
        : `M${r1(x1)},${r1(y1)} C${r1(x1 + dx / 2)},${r1(y1)} ${r1(x1 + dx / 2)},${r1(y2)} ${r1(x2)},${r1(y2)}`;
    }
    edges.push({ d, color: it.s.line, width: it.depth === 1 ? 2.6 : 1.6 });
  }

  // 접기 버튼 위치 (자식이 있는 비-루트 주제)
  for (const it of items) {
    if (it.depth === 0 || !it.node.children.length) continue;
    if (vert) it.fold = { x: it.x + it.w / 2, y: it.y + it.h + 10 };
    else it.fold = { x: it.dir > 0 ? it.x + it.w + 11 : it.x - 11, y: anchorY(it) };
  }

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const it of items) {
    minX = Math.min(minX, it.x - 14); minY = Math.min(minY, it.y - 14);
    maxX = Math.max(maxX, it.x + it.w + 14); maxY = Math.max(maxY, it.y + it.h + 14);
  }
  return { theme, mode, items, info, edges, bounds: { x: minX, y: minY, w: maxX - minX, h: maxY - minY } };
}

export function countDesc(node) {
  let n = 0;
  for (const c of node.children) n += 1 + countDesc(c);
  return n;
}

// ---- 캔버스 그리기 (PNG 내보내기·썸네일 공용) ----
function rrect(ctx, x, y, w, h, r) {
  r = Math.min(r, h / 2, w / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
export function radiusOf(it) {
  return it.s.shape === 'pill' ? it.h / 2 : it.s.shape === 'rounded' ? 7 : it.s.shape === 'rect' ? 2 : 3;
}

export function drawMap(ctx, L, { simple = false } = {}) {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const e of L.edges) {
    ctx.strokeStyle = e.color;
    ctx.lineWidth = e.width;
    ctx.stroke(new Path2D(e.d));
  }
  for (const it of L.items) {
    const s = it.s, r = radiusOf(it);
    if (s.fill && s.fill !== 'none') { ctx.fillStyle = s.fill; rrect(ctx, it.x, it.y, it.w, it.h, r); ctx.fill(); }
    if (s.border) { ctx.strokeStyle = s.border; ctx.lineWidth = 1.5; rrect(ctx, it.x + 0.75, it.y + 0.75, it.w - 1.5, it.h - 1.5, r); ctx.stroke(); }
    if (simple) {
      // 썸네일: 글자 대신 막대
      ctx.fillStyle = s.color;
      ctx.globalAlpha = 0.55;
      const tw = it.w - it.px * 2 - it.noteW;
      ctx.fillRect(it.x + it.px, it.y + it.h / 2 - s.fontSize * 0.22, Math.max(4, tw), s.fontSize * 0.44);
      ctx.globalAlpha = 1;
    } else {
      ctx.fillStyle = s.color;
      ctx.font = it.font;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'center';
      const cx = it.x + (it.w - it.noteW) / 2;
      it.lines.forEach((l, i) => ctx.fillText(l, cx, it.y + it.py + it.lh * (i + 0.5) + 0.5));
      if (it.node.note) {
        const nx = it.x + it.w - it.px - 12, ny = it.y + it.h / 2 - 6;
        ctx.strokeStyle = s.color; ctx.lineWidth = 1.2; ctx.globalAlpha = 0.7;
        rrect(ctx, nx, ny, 11, 12, 2); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(nx + 3, ny + 4); ctx.lineTo(nx + 8, ny + 4); ctx.moveTo(nx + 3, ny + 7); ctx.lineTo(nx + 8, ny + 7); ctx.stroke();
        ctx.globalAlpha = 1;
      }
    }
    if (it.fold && it.node.collapsed) {
      const label = String(countDesc(it.node));
      ctx.font = `600 10px ${FONT}`;
      const bw = Math.max(18, ctx.measureText(label).width + 8);
      ctx.fillStyle = L.theme.bg; ctx.strokeStyle = s.line; ctx.lineWidth = 1.5;
      rrect(ctx, it.fold.x - bw / 2, it.fold.y - 9, bw, 18, 9); ctx.fill(); ctx.stroke();
      if (!simple) {
        ctx.fillStyle = s.line; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(label, it.fold.x, it.fold.y + 0.5);
      }
    }
  }
}
