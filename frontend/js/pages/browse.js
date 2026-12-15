import { api } from '../api.js';
import { $, $$, esc, movieCard, pager, sticker, reveal } from '../ui.js';
import { openSpin } from '../spin.js';

const SORTS = [['popular', 'Most popular'], ['rating', 'Highest rated'], ['newest', 'Newest'], ['oldest', 'Oldest'], ['title', 'A to Z']];

export async function render(app, { query }) {
  const facets = await api('/movies/meta/facets');
  const state = {
    q: query.get('q') || '', genre: query.get('genre') || '', sort: query.get('sort') || '',
    minRating: query.get('minRating') || '', page: Number(query.get('page')) || 1
  };

  app.innerHTML = `<div class="wrap">
    <div class="page-title"><h1>Browse <span class="tag">films</span></h1></div>
    <div class="sticker-card filterbar">
      <div class="row">
        <div><label for="f-q">Search</label><input id="f-q" type="search" placeholder="Title, director or actor" value="${esc(state.q)}"></div>
        <div><label for="f-sort">Sort by</label><select id="f-sort">${state.q ? '<option value="">Best match</option>' : ''}${SORTS.map(([v, t]) => `<option value="${v}" ${state.sort === v ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
        <div><label for="f-min">Minimum rating</label><select id="f-min">${['', '5', '6', '7', '8', '9'].map((v) => `<option value="${v}" ${state.minRating === v ? 'selected' : ''}>${v ? v + '+' : 'Any'}</option>`).join('')}</select></div>
      </div>
      <div class="pills" id="genres" role="group" aria-label="Genre">
        <button class="pill ${state.genre ? '' : 'on'}" data-genre="">All</button>
        ${facets.genres.map((g) => `<button class="pill ${state.genre === g.name ? 'on' : ''}" data-genre="${esc(g.name)}">${esc(g.name)}<span class="n">${g.count}</span></button>`).join('')}
      </div>
    </div>
    <p class="muted" id="count" aria-live="polite"></p>
    <div id="results"></div>
  </div>`;

  const results = $('#results', app);

  function syncHash() {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(state)) if (v && !(k === 'page' && v === 1)) p.set(k, v);
    history.replaceState(null, '', `#/browse${p.toString() ? '?' + p : ''}`);
  }

  async function load() {
    syncHash();
    results.innerHTML = `<div class="grid">${'<div class="skeleton"></div>'.repeat(8)}</div>`;
    const p = new URLSearchParams({ page: state.page, limit: 12 });
    if (state.q) p.set('q', state.q);
    if (state.genre) p.set('genre', state.genre);
    if (state.sort) p.set('sort', state.sort);
    if (state.minRating) p.set('minRating', state.minRating);
    let data;
    try { data = await api('/movies?' + p); } catch (e) { results.innerHTML = `<p class="errors">${esc(e.message)}</p>`; return; }

    $('#count', app).textContent = `${data.total} film${data.total === 1 ? '' : 's'} found`;
    if (!data.data.length) {
      results.innerHTML = `<div class="sticker-card empty">${sticker('alien')}<h3>Nothing here yet</h3><p>Try a different word or clear a filter.</p><button class="btn" id="clear">Clear filters</button><button class="btn pink" id="surprise" style="margin-left:.5rem">Surprise me</button></div>`;
      $('#clear', app).onclick = () => { Object.assign(state, { q: '', genre: '', sort: '', minRating: '', page: 1 }); app.querySelector('#f-q').value = ''; load(); };
      $('#surprise', app).onclick = () => openSpin();
      return;
    }
    results.innerHTML = `<div class="grid">${data.data.map((m, i) => movieCard(m, i)).join('')}</div>${pager(data.page, data.totalPages)}`;
    reveal(results);
  }

  let timer;
  $('#f-q', app).addEventListener('input', (e) => { clearTimeout(timer); timer = setTimeout(() => { state.q = e.target.value.trim(); state.page = 1; load(); }, 300); });
  $('#f-sort', app).addEventListener('change', (e) => { state.sort = e.target.value; state.page = 1; load(); });
  $('#f-min', app).addEventListener('change', (e) => { state.minRating = e.target.value; state.page = 1; load(); });
  $('#genres', app).addEventListener('click', (e) => {
    const b = e.target.closest('[data-genre]'); if (!b) return;
    state.genre = b.dataset.genre; state.page = 1;
    $$('#genres .pill', app).forEach((p) => p.classList.toggle('on', p === b));
    load();
  });
  results.addEventListener('click', (e) => {
    const b = e.target.closest('[data-page]'); if (!b || b.disabled) return;
    state.page = Number(b.dataset.page); load(); window.scrollTo({ top: 0, behavior: 'smooth' });
  });
  await load();
}
