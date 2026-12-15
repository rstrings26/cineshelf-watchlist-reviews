import { api } from '../api.js';
import { $, $$, esc, poster, burst, pager, sticker, toast, reveal, fmtDate, STATUS_LABEL } from '../ui.js';

const TABS = [['all', 'All'], ['plan', 'Plan to watch'], ['watching', 'Watching'], ['watched', 'Watched'], ['favorites', 'Favourites']];

export async function render(app, { query }) {
  const state = { tab: query.get('tab') || 'all', sort: 'recent', page: 1 };

  app.innerHTML = `<div class="wrap">
    <div class="page-title"><h1>My <span class="tag pink">shelf</span></h1></div>
    <div class="head" style="margin-top:1rem">
      <div class="pills" id="tabs" role="tablist"></div>
      <div style="min-width:180px"><label for="sort" class="sr">Sort</label>
        <select id="sort"><option value="recent">Recently updated</option><option value="rating">My rating</option><option value="title">A to Z</option><option value="year">Release year</option></select></div>
    </div>
    <div id="list"></div></div>`;

  async function drawTabs() {
    const c = await api('/watchlist/counts');
    $('#tabs', app).innerHTML = TABS.map(([k, v]) => `<button class="pill ${state.tab === k ? 'on' : ''}" data-tab="${k}" role="tab">${v}<span class="n">${c[k] ?? 0}</span></button>`).join('');
  }

  async function load() {
    const list = $('#list', app);
    const p = new URLSearchParams({ page: state.page, limit: 10, sort: state.sort });
    if (state.tab === 'favorites') p.set('favorite', 'true');
    else if (state.tab !== 'all') p.set('status', state.tab);
    const data = await api('/watchlist?' + p);

    if (!data.data.length) {
      list.innerHTML = `<div class="sticker-card empty">${sticker('flower')}<h3>Nothing here yet</h3><p>${state.tab === 'all' ? 'Your shelf is empty. Find a film you like and hit the + button.' : 'No films in this tab yet.'}</p><a class="btn" href="#/browse">Browse films</a></div>`;
      return;
    }
    list.innerHTML = `<div class="rows">${data.data.map((m, i) => `
      <article class="row-card reveal" style="--d:${i * 40}ms" data-id="${m.id}">
        <a href="#/movie/${m.id}" aria-label="${esc(m.title)}">${poster(m)}</a>
        <div>
          <h3><a href="#/movie/${m.id}">${esc(m.title)}</a> ${m.entry.favorite ? '<span class="chip pink">♥ Fav</span>' : ''}</h3>
          <div class="chips"><span class="chip">${m.year}</span>${m.genres.slice(0, 2).map((g) => `<span class="chip white">${esc(g)}</span>`).join('')}</div>
          ${m.entry.review ? `<p>“${esc(m.entry.review.length > 140 ? m.entry.review.slice(0, 140) + '…' : m.entry.review)}”</p>` : m.entry.notes ? `<p class="muted">Note: ${esc(m.entry.notes)}</p>` : ''}
          ${m.entry.watchedOn ? `<p class="muted">Watched ${fmtDate(m.entry.watchedOn)}</p>` : ''}
        </div>
        <div class="row-side">
          ${m.entry.rating ? `<span class="burst">${sticker('burst')}<b>${m.entry.rating}</b></span>` : ''}
          <select data-status aria-label="Status for ${esc(m.title)}">${Object.entries(STATUS_LABEL).map(([k, v]) => `<option value="${k}" ${m.entry.status === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
          <button class="btn sm white" data-remove aria-label="Remove ${esc(m.title)} from shelf">Remove</button>
        </div>
      </article>`).join('')}</div>${pager(data.page, data.totalPages)}`;
    reveal(list);
  }

  $('#tabs', app).addEventListener('click', async (e) => {
    const b = e.target.closest('[data-tab]'); if (!b) return;
    state.tab = b.dataset.tab; state.page = 1;
    $$('#tabs .pill', app).forEach((p) => p.classList.toggle('on', p === b));
    await load();
  });
  $('#sort', app).addEventListener('change', (e) => { state.sort = e.target.value; state.page = 1; load(); });

  $('#list', app).addEventListener('click', async (e) => {
    const pg = e.target.closest('[data-page]');
    if (pg && !pg.disabled) { state.page = Number(pg.dataset.page); await load(); window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
    const rm = e.target.closest('[data-remove]');
    if (rm) {
      const id = rm.closest('[data-id]').dataset.id;
      try { await api(`/watchlist/${id}`, { method: 'DELETE' }); toast('Removed from your shelf.'); await Promise.all([drawTabs(), load()]); } catch (err) { toast(err.message, 'error'); }
    }
  });
  $('#list', app).addEventListener('change', async (e) => {
    const sel = e.target.closest('[data-status]'); if (!sel) return;
    const id = sel.closest('[data-id]').dataset.id;
    try { await api(`/watchlist/${id}`, { method: 'PUT', body: { status: sel.value } }); toast(`Moved to "${STATUS_LABEL[sel.value]}".`); await Promise.all([drawTabs(), load()]); }
    catch (err) { toast(err.message, 'error'); }
  });

  await Promise.all([drawTabs(), load()]);
}
