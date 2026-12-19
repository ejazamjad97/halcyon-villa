// HALCYON: scroll-driven film. Frames are packed per chapter into .bin files (concatenated WebP) and
// described in frames/index.json, so the whole film is a handful of requests.

const LABELS = ['Arrival', 'Living', 'Dining', 'Suite', 'Bath', 'Night'];
const SPOTS = [
  [[0.45, 0.8, 'Infinity pool', '18 m · heated'], [0.62, 0.44, 'Master suite', 'Sea-facing, upper floor'], [0.5, 0.6, 'Living and dining', 'Opens fully to the terrace']],
  [[0.5, 0.6, 'Living room', '64 m² · linen and oak'], [0.06, 0.42, 'West glass wall', 'Sunset every evening'], [0.78, 0.33, 'Walnut library wall', 'Built in, lit from within']],
  [[0.22, 0.6, 'Dining for eight', 'Solid oak table'], [0.5, 0.55, 'Kitchen island', 'Honed limestone'], [0.84, 0.5, 'Floating staircase', 'To the master suite']],
  [[0.42, 0.7, 'Master bed', 'Walnut platform, linen'], [0.81, 0.45, 'Private ensuite', 'Through the walnut door'], [0.05, 0.5, 'Sea terrace', 'Sliding glass']],
  [[0.47, 0.75, 'Stone bathtub', 'Freestanding, facing west'], [0.4, 0.36, 'Picture window', 'The whole horizon'], [0.87, 0.62, 'Double vanity', 'Walnut and stone']],
  [],
];

const cv = document.getElementById('cv'), ctx = cv.getContext('2d');
const film = document.getElementById('film');
const copies = [...document.querySelectorAll('.copy')];
const scrim = document.getElementById('scrim'), nav = document.getElementById('nav');
const rail = document.getElementById('rail'), buf = document.getElementById('buf'), hsBox = document.getElementById('hs');

let index, chapters = [], frames = [], iw = 1600, ih = 900;
let segs = [], chapStart = [], chapLen = [], chapPlay = [], total = 0;

/* ---------- layout of the scroll ---------- */
function layout() {
  const vh = innerHeight, ppf = innerWidth < 820 ? 11 : 15, hold = vh * 0.85;
  segs = []; chapStart = []; chapLen = []; chapPlay = [];
  let y = vh * 0.35, g = 0;
  segs.push({ y0: 0, y1: y, f0: 0, f1: 0 });
  chapters.forEach((c, i) => {
    chapStart[i] = i === 0 ? 0 : y;
    const play = c.count * ppf;
    segs.push({ y0: y, y1: y + play, f0: g, f1: g + c.count - 1, c: i }); y += play;
    chapPlay[i] = y;
    segs.push({ y0: y, y1: y + hold, f0: g + c.count - 1, f1: g + c.count - 1, c: i, hold: true }); y += hold;
    chapLen[i] = y - chapStart[i];
    g += c.count;
  });
  total = y;
  film.style.height = total + vh + 'px';
  const dpr = Math.min(devicePixelRatio || 1, 2);
  cv.width = Math.round(innerWidth * dpr); cv.height = Math.round(innerHeight * dpr);
  lastDrawn = -1;
}
function at(s) {
  s = Math.max(0, Math.min(total, s));
  for (const g of segs) if (s <= g.y1) { const k = (s - g.y0) / Math.max(1, g.y1 - g.y0); return { frame: g.f0 + (g.f1 - g.f0) * k, hold: !!g.hold, c: g.c ?? 0 }; }
  const l = segs[segs.length - 1]; return { frame: l.f1, hold: true, c: chapters.length - 1 };
}

/* ---------- loading ---------- */
async function loadPack(ci, size, onProgress) {
  const p = chapters[ci].packs[size];
  if (p.dir) { // one image per frame
    const base = chapters[ci].base, n = p.frames.length; let done = 0, next = 0;
    const worker = async () => { while (next < n) { const k = next++; const r = await fetch(`${p.dir}/${String(k).padStart(3, '0')}.webp`); frames[base + k].blob = await r.blob(); done++; onProgress && onProgress(done / n); } };
    await Promise.all(Array.from({ length: 8 }, worker));
    chapters[ci].ready = true; return;
  }
  const res = await fetch(p.file);
  let buf8;
  if (res.body && res.body.getReader) {
    const reader = res.body.getReader(), parts = []; let got = 0;
    for (;;) { const { done, value } = await reader.read(); if (done) break; parts.push(value); got += value.length; onProgress && onProgress(got / p.bytes); }
    buf8 = new Uint8Array(got); let o = 0; for (const x of parts) { buf8.set(x, o); o += x.length; }
  } else buf8 = new Uint8Array(await res.arrayBuffer());
  const base = chapters[ci].base;
  p.frames.forEach(([o, n], k) => { frames[base + k].blob = new Blob([buf8.subarray(o, o + n)], { type: 'image/webp' }); });
  chapters[ci].ready = true;
}

/* ---------- decoding with a small cache ---------- */
const cache = new Map(), pending = new Set(), CAP = 70;
function want(i) {
  const f = frames[i]; if (!f || !f.blob || cache.has(i) || pending.has(i)) return;
  pending.add(i);
  createImageBitmap(f.blob).then(bmp => {
    pending.delete(i); cache.set(i, bmp);
    if (cache.size > CAP) for (const [k, b] of cache) { if (Math.abs(k - curI) > 20) { b.close(); cache.delete(k); if (cache.size <= CAP) break; } }
  }).catch(() => pending.delete(i));
}
function nearest(i) {
  if (cache.has(i)) return i;
  for (let d = 1; d < 25; d++) { if (cache.has(i - d)) return i - d; if (cache.has(i + d)) return i + d; }
  return -1;
}

/* ---------- draw ---------- */
let curF = 0, curI = 0, lastDrawn = -1, dir = 1;
function cover() { const s = Math.max(cv.width / iw, cv.height / ih); return { s, dx: (cv.width - iw * s) / 2, dy: (cv.height - ih * s) / 2 }; }
function draw(i) {
  const k = nearest(i); if (k < 0 || k === lastDrawn) return;
  const b = cache.get(k), { s, dx, dy } = cover();
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(b, dx, dy, iw * s, ih * s); lastDrawn = k;
}

/* ---------- overlays ---------- */
const spotEls = SPOTS.map(list => list.map(([x, y, t, sub]) => {
  const el = document.createElement('div'); el.className = 'spot';
  const lab = document.createElement('span'); lab.textContent = t;
  const sm = document.createElement('small'); sm.textContent = sub; lab.appendChild(sm);
  el.append(document.createElement('i'), lab); hsBox.appendChild(el); return { el, x, y };
}));
LABELS.forEach((l, i) => {
  const b = document.createElement('button'); b.type = 'button'; b.setAttribute('aria-label', 'Go to ' + l);
  const sp = document.createElement('span'); sp.textContent = l; b.append(sp, document.createElement('i'));
  b.onclick = () => go(i); rail.appendChild(b);
});
document.querySelectorAll('[data-go]').forEach(a => a.onclick = e => { e.preventDefault(); go(+a.dataset.go); });
function go(i) { scrollTo({ top: film.offsetTop + chapPlay[i] + 4, behavior: 'smooth' }); }

function overlays(s, st) {
  let lightMax = 0;
  copies.forEach(el => {
    const c = +el.dataset.c, a = +el.dataset.a, b = +el.dataset.b;
    const f = (s - chapStart[c]) / chapLen[c], w = 0.06;
    const op = Math.max(0, Math.min(1, (f - a) / w, (b - f) / w));
    el.style.opacity = op;
    el.style.transform = (el.classList.contains('center') ? 'translateX(-50%) ' : '') + `translateY(${(1 - op) * 24}px)`;
    if (el.classList.contains('light')) lightMax = Math.max(lightMax, op);
  });
  scrim.style.opacity = lightMax;
  const creamy = st.c === 0 && st.frame < chapters[0].count * 0.8;
  nav.classList.toggle('dark', creamy); rail.classList.toggle('dark', creamy);
  [...rail.children].forEach((b, i) => b.classList.toggle('on', i === st.c));
  const { s: sc, dx, dy } = cover(), dpr = cv.width / innerWidth;
  spotEls.forEach((list, ci) => list.forEach(({ el, x, y }) => {
    const on = st.hold && st.c === ci;
    if (!on) { el.classList.remove('on'); return; }
    const px = (dx + x * iw * sc) / dpr, py = (dy + y * ih * sc) / dpr;
    const mob = innerWidth < 820, textZone = mob ? py > innerHeight * 0.6 : (px < innerWidth * 0.4 && py > innerHeight * 0.5);
    const inside = !textZone && px > innerWidth * 0.04 && px < innerWidth * 0.92 && py > 70 && py < innerHeight - 40;
    el.classList.toggle('on', inside);
    el.classList.toggle('flip', px > innerWidth * 0.62);
    el.style.transform = `translate(${px}px,${py}px)`;
  }));
}

/* ---------- loop ---------- */
let lastT = performance.now();
function tick(t) {
  const dt = Math.min(0.05, (t - lastT) / 1000); lastT = t;
  const s = scrollY - film.offsetTop, st = at(s);
  const prev = curF;
  curF += (st.frame - curF) * Math.min(1, dt * 9);
  if (Math.abs(st.frame - curF) < 0.02) curF = st.frame;
  dir = curF >= prev ? 1 : -1;
  curI = Math.round(curF);
  want(curI); for (let d = 1; d <= 8; d++) want(curI + d * dir); for (let d = 1; d <= 2; d++) want(curI - d * dir);
  draw(curI);
  const target = Math.round(st.frame), chap = chapters.findIndex(c => target >= c.base && target < c.base + c.count);
  buf.classList.toggle('on', chap >= 0 && !chapters[chap].ready);
  overlays(s, st);
  requestAnimationFrame(tick);
}

/* ---------- boot ---------- */
(async () => {
  index = await (await fetch('frames/index.json')).json();
  const size = index.chapters[0].packs.lg && innerWidth >= 820 && innerWidth * Math.min(devicePixelRatio || 1, 2) > 1300 ? 'lg' : 'sm';
  let base = 0;
  chapters = index.chapters.map(c => { const o = { ...c, base, ready: false }; base += c.count; return o; });
  frames = Array.from({ length: base }, () => ({ blob: null }));
  const pk = chapters[0].packs[size]; iw = size === 'lg' ? 1600 : 960; ih = Math.round(iw * 9 / 16);
  layout();
  const fill = document.getElementById('lfill'), pct = document.getElementById('lpct');
  await loadPack(0, size, p => { fill.style.width = p * 100 + '%'; pct.textContent = Math.round(p * 100) + '%'; });
  want(0);
  const wait = () => cache.has(0) ? Promise.resolve() : new Promise(r => setTimeout(() => r(wait()), 30));
  await wait(); draw(0);
  document.getElementById('loader').classList.add('done');
  requestAnimationFrame(tick);
  for (let i = 1; i < chapters.length; i++) await loadPack(i, size);
})();

addEventListener('resize', () => { const p = (scrollY - film.offsetTop) / total; layout(); if (p > 0 && p < 1) scrollTo(0, film.offsetTop + p * total); });
document.getElementById('enq').addEventListener('submit', e => { e.preventDefault(); document.getElementById('note').textContent = 'Thank you. This is a demo, so nothing was sent.'; e.target.reset(); });
