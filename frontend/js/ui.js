// Small helpers shared by every page: escaping, posters, cards, toasts, dialogs, confetti.
import { api, session } from './api.js';

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const STATUS_LABEL = { plan: 'Plan to watch', watching: 'Watching', watched: 'Watched' };
export const fmtDate = (iso) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------- icons and posters ----------
// Simple line icons used on empty states and the persona card (the old sticker names still work).
const ICON = '<path d="M4 8h16v11a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z"/><path d="M4 8 3 4l16 -1.5 1 3.5"/><path d="m8 3.2 2 4M13 2.6l2 4"/><path d="m10 12.5 5 2.5-5 2.5z"/>';
export const sticker = (name, cls = '') => (name === 'burst' ? '' : `<svg class="ico ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICON}</svg>`);

const PALETTE = [['#0B3B30', '#1E7A62'], ['#1F5FBF', '#69B7F2'], ['#5E6B00', '#CBD500'], ['#0F4C5C', '#3FA7A0'], ['#2F4858', '#6B8CA3'], ['#25503A', '#8BC34A']];
const hash = (s) => { let h = 7; for (const ch of String(s)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h; };
export function look(m) {
  const [bg, bg2] = PALETTE[hash(`${m.title}${m.year}`) % PALETTE.length];
  return { bg, bg2 };
}

function fallbackHtml(m) {
  const size = m.title.length > 24 ? 'xs' : m.title.length > 10 ? 'sm' : '';
  return `<span class="poster-year">${esc(m.year)}</span><span class="poster-title ${size}">${esc(m.title)}</span>`;
}

// Real poster when we have a link; a typographic card when we do not or the image fails to load.
export function poster(m, cls = '', eager = false) {
  const l = look(m);
  const inner = m.posterUrl
    ? `<img src="${esc(m.posterUrl)}" alt="Poster of ${esc(m.title)}" ${eager ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async">`
    : fallbackHtml(m);
  return `<div class="poster ${cls} ${m.posterUrl ? '' : 'fallback'}" style="--bg:${l.bg};--bg2:${l.bg2}" data-title="${esc(m.title)}" data-year="${esc(m.year)}">${inner}</div>`;
}

// Image errors do not bubble, so listen in the capture phase.
document.addEventListener('error', (e) => {
  const img = e.target;
  if (!(img instanceof HTMLImageElement)) return;
  const p = img.closest('.poster');
  if (!p) return;
  p.classList.add('fallback');
  p.innerHTML = fallbackHtml({ title: p.dataset.title || '', year: p.dataset.year || '' });
}, true);

// Gentle 3D tilt when the mouse moves over a film card.
document.addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'mouse') return;
  const card = e.target.closest && e.target.closest('.mcard');
  if (!card) return;
  const r = card.getBoundingClientRect();
  card.style.setProperty('--ry', `${((e.clientX - r.left) / r.width - .5) * 10}deg`);
  card.style.setProperty('--rx', `${(.5 - (e.clientY - r.top) / r.height) * 10}deg`);
});
document.addEventListener('pointerout', (e) => {
  const card = e.target.closest && e.target.closest('.mcard');
  if (card && !card.contains(e.relatedTarget)) { card.style.setProperty('--rx', '0deg'); card.style.setProperty('--ry', '0deg'); }
});

export function burst(avg, count) {
  if (!count) return `<span class="burst new" title="No ratings yet">${sticker('burst')}<b>NEW</b></span>`;
  return `<span class="burst" title="${avg.toFixed(1)} out of 10 from ${count} rating${count === 1 ? '' : 's'}">${sticker('burst')}<b>${avg.toFixed(1)}</b></span>`;
}

export function movieCard(m, i = 0) {
  const mine = m.mine;
  return `<a class="mcard reveal" style="--d:${Math.min(i, 10) * 45}ms" href="#/movie/${m.id}">
    ${poster(m)}${burst(m.ratingAvg, m.ratingCount)}
    <div class="mcard-body"><h3>${esc(m.title)}</h3><p>${m.year} · ${esc(m.genres.slice(0, 2).join(' / '))}</p></div>
    ${mine
      ? `<span class="chip state-chip ${mine.status}">${STATUS_LABEL[mine.status]}</span>`
      : `<button class="quick" type="button" data-quick="${m.id}" aria-label="Add ${esc(m.title)} to plan to watch" title="Add to plan to watch">+</button>`}
  </a>`;
}

export function ribbons(words, { foot = false } = {}) {
  const half = Array(8).fill(words.map((w) => `${esc(w)} ✦`).join(' ')).map((t) => `<span>${t}</span>`).join('');
  const track = `<div class="track">${half}${half}</div>`;
  return foot ? `<div class="ribbon blue">${track}</div>` : `<div class="ribbons" aria-hidden="true"><div class="ribbon">${track}</div><div class="ribbon blue">${track}</div></div>`;
}

export const skeletons = (n = 8) => `<div class="wrap" style="padding-top:2.5rem"><div class="grid">${'<div class="skeleton"></div>'.repeat(n)}</div></div>`;

// ---------- feedback ----------
export function toast(message, type = 'ok') {
  const el = document.createElement('div');
  el.className = `toast ${type === 'error' ? 'error' : ''}`;
  el.textContent = message;
  $('#toasts').append(el);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 350); }, 3400);
}

export function dialog(html, { onClose } = {}) {
  const d = document.createElement('dialog');
  d.innerHTML = `<div class="dlg"><button class="btn sm white close-x" type="button" aria-label="Close" data-close>✕</button>${html}</div>`;
  document.body.append(d);
  d.addEventListener('click', (e) => { if (e.target === d || e.target.closest('[data-close]')) d.close(); });
  d.addEventListener('close', () => { d.remove(); if (onClose) onClose(); });
  d.showModal();
  return d;
}

let particles = [];
let running = false;
export function confetti(x = innerWidth / 2, y = innerHeight / 3, n = 90) {
  if (reduced()) return;
  const canvas = $('#confetti');
  canvas.width = innerWidth;
  canvas.height = innerHeight;
  const colours = ['#FFD60A', '#FF7AE0', '#2F7BFF', '#FF4B2B', '#3DDC97', '#B38CFF', '#111'];
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, s = 4 + Math.random() * 9;
    particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 6, w: 6 + Math.random() * 8, h: 4 + Math.random() * 6, r: Math.random() * 6, vr: (Math.random() - .5) * .4, c: colours[i % colours.length], life: 90 + Math.random() * 40 });
  }
  if (running) return;
  running = true;
  const ctx = canvas.getContext('2d');
  (function frame() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    particles = particles.filter((p) => p.life-- > 0 && p.y < canvas.height + 30);
    for (const p of particles) {
      p.vy += .34; p.vx *= .985; p.x += p.vx; p.y += p.vy; p.r += p.vr;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.fillStyle = p.c;
      ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); ctx.restore();
    }
    if (particles.length) requestAnimationFrame(frame);
    else { running = false; ctx.clearRect(0, 0, canvas.width, canvas.height); }
  })();
}

export function countUp(el, to, { decimals = 0, ms = 1100 } = {}) {
  if (reduced() || !Number.isFinite(to)) { el.textContent = Number(to).toLocaleString(undefined, { maximumFractionDigits: decimals, minimumFractionDigits: decimals }); return; }
  const start = performance.now();
  (function tick(now) {
    const t = Math.min(1, (now - start) / ms), eased = 1 - Math.pow(1 - t, 3);
    el.textContent = (to * eased).toLocaleString(undefined, { maximumFractionDigits: decimals, minimumFractionDigits: decimals });
    if (t < 1) requestAnimationFrame(tick);
  })(start);
}

let observer;
export function reveal(root = document) {
  const items = $$('.reveal:not(.in)', root);
  if (!('IntersectionObserver' in window)) return items.forEach((el) => el.classList.add('in'));
  observer ??= new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) { e.target.classList.add('in'); observer.unobserve(e.target); }
  }, { rootMargin: '0px 0px -8% 0px' });
  items.forEach((el) => observer.observe(el));
}

// One click on the "+" button of any film card: add it to "plan to watch".
export function bindQuickAdd() {
  document.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-quick]');
    if (!btn) return;
    e.preventDefault();
    e.stopPropagation();
    if (!session.user) { toast('Sign in to build your shelf.'); location.hash = '#/login'; return; }
    btn.disabled = true;
    try {
      await api(`/watchlist/${btn.dataset.quick}`, { method: 'PUT', body: { status: 'plan' } });
      const r = btn.getBoundingClientRect();
      confetti(r.left + r.width / 2, r.top + r.height / 2, 36);
      btn.outerHTML = `<span class="chip state-chip plan">${STATUS_LABEL.plan}</span>`;
      toast('Added to your shelf!');
    } catch (err) {
      toast(err.message, 'error');
      btn.disabled = false;
    }
  });
}

export function errorBox(message, retry = true) {
  return `<div class="wrap"><div class="sticker-card empty" style="margin:3rem auto;max-width:560px">${sticker('alien')}<h3>Oops!</h3><p>${esc(message)}</p>${retry ? '<button class="btn" onclick="location.reload()">Try again</button>' : ''}</div></div>`;
}

export function pager(page, totalPages) {
  if (totalPages <= 1) return '';
  return `<div class="pager"><button class="btn sm white" data-page="${page - 1}" ${page <= 1 ? 'disabled' : ''}>← Prev</button><span>Page ${page} of ${totalPages}</span><button class="btn sm white" data-page="${page + 1}" ${page >= totalPages ? 'disabled' : ''}>Next →</button></div>`;
}


// ---------- horizontal film rails with scroll arrows ----------
export const rail = (list) => `<div class="rail-wrap"><button class="rail-btn prev" type="button" aria-label="Scroll left">‹</button><div class="rail">${list.map((m, i) => movieCard(m, i)).join('')}</div><button class="rail-btn next" type="button" aria-label="Scroll right">›</button></div>`;

export function wireRails(scope) {
  $$('.rail-wrap', scope).forEach((w) => {
    const r = w.querySelector('.rail'), prev = w.querySelector('.prev'), next = w.querySelector('.next');
    const sync = () => { prev.hidden = r.scrollLeft < 8; next.hidden = r.scrollLeft + r.clientWidth >= r.scrollWidth - 8; };
    prev.onclick = () => r.scrollBy({ left: -r.clientWidth * .8, behavior: 'smooth' });
    next.onclick = () => r.scrollBy({ left: r.clientWidth * .8, behavior: 'smooth' });
    r.addEventListener('scroll', sync, { passive: true });
    sync();
  });
}

