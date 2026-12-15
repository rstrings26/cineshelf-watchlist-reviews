import { api, session, loadSession, onSession, signOut } from './api.js';
import { $, $$, esc, ribbons, skeletons, errorBox, reveal, bindQuickAdd, toast } from './ui.js';

const ROUTES = [
  { re: /^$/, nav: 'home', page: () => import('./pages/home.js') },
  { re: /^browse$/, nav: 'browse', page: () => import('./pages/browse.js') },
  { re: /^movie\/([a-f0-9]{24})$/, nav: 'browse', params: ['id'], page: () => import('./pages/movie.js') },
  { re: /^watchlist$/, nav: 'watchlist', auth: true, page: () => import('./pages/watchlist.js') },
  { re: /^stats$/, nav: 'stats', auth: true, page: () => import('./pages/stats.js') },
  { re: /^(login|register)$/, nav: '', params: ['mode'], page: () => import('./pages/auth.js') },
  { re: /^admin$/, nav: 'admin', auth: 'admin', page: () => import('./pages/admin.js') }
];

const app = $('#app');
let token = 0;

function parseHash() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [path, qs = ''] = raw.split('?');
  return { path: path.replace(/\/$/, ''), query: new URLSearchParams(qs), raw };
}

async function route() {
  const mine = ++token;
  const { path, query, raw } = parseHash();
  const match = ROUTES.map((r) => ({ r, m: r.re.exec(path) })).find((x) => x.m);
  const def = match ? match.r : { nav: '', page: null };

  $$('[data-nav]').forEach((a) => a.classList.toggle('active', a.dataset.nav === def.nav));

  if (def.auth && !session.user) { location.replace(`#/login?next=${encodeURIComponent(raw)}`); return; }
  if (def.auth === 'admin' && session.user.role !== 'admin') { toast('That page is for admins only.', 'error'); location.replace('#/'); return; }

  app.innerHTML = skeletons();
  window.scrollTo({ top: 0, behavior: 'instant' });
  try {
    if (!def.page) {
      const { sticker } = await import('./ui.js');
      app.innerHTML = `<div class="wrap"><div class="sticker-card empty" style="margin:3rem auto;max-width:560px">${sticker('alien')}<h3>Lost in space</h3><p>We could not find that page.</p><a class="btn" href="#/">Take me home</a></div></div>`;
      return;
    }
    const mod = await def.page();
    if (mine !== token) return; // a newer navigation started meanwhile
    const params = Object.fromEntries((def.params || []).map((name, i) => [name, match.m[i + 1]]));
    // The skeleton stays on screen while the page fetches its data; the page then replaces
    // it in one go and fades in (no blank frame in between).
    await mod.render(app, { params, query });
    if (mine !== token) return;
    app.classList.remove('page-enter');
    void app.offsetWidth;
    app.classList.add('page-enter');
    reveal(app);
  } catch (e) {
    if (mine === token) app.innerHTML = errorBox(e.message);
  }
}

function drawAccount() {
  const user = session.user;
  $('#nav-admin').hidden = !(user && user.role === 'admin');
  $('#account').innerHTML = user
    ? `<span class="me"><span class="avatar" aria-hidden="true">${esc(user.name.split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase())}</span><span>${esc(user.name.split(' ')[0])}</span></span><button class="btn sm white" id="logout" type="button">Log out</button>`
    : '<a class="btn sm white" href="#/login">Log in</a><a class="btn sm pink" href="#/register">Join</a>';
}

document.addEventListener('click', (e) => {
  if (e.target.closest('#logout')) { signOut(); toast('See you soon!'); location.hash = '#/'; }
});

$('#search').addEventListener('submit', (e) => {
  e.preventDefault();
  const q = $('#q').value.trim();
  location.hash = q ? `#/browse?q=${encodeURIComponent(q)}` : '#/browse';
});
document.addEventListener('keydown', (e) => {
  if (e.key === '/' && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName) && !document.querySelector('dialog[open]')) {
    e.preventDefault();
    $('#q').focus();
  }
});

onSession(() => { drawAccount(); });

(async function start() {
  bindQuickAdd();
  $('.ribbons-foot').innerHTML = ribbons(['Pick it', 'Watch it', 'Rate it', 'Review it'], { foot: true });
  $('#theme').addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('cineshelf_theme', next); } catch { /* ignore */ }
  });
  await loadSession();
  drawAccount();
  window.addEventListener('hashchange', route);
  route();
})();

export { api };
