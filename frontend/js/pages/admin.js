import { api } from '../api.js';
import { $, $$, esc, dialog, toast, pager, fmtDate, countUp } from '../ui.js';

// Shared by the admin page and the film page ("Edit film").
export async function movieForm(movie, onSaved) {
  const { allGenres } = await api('/movies/meta/facets');
  const m = movie || { title: '', year: new Date().getFullYear(), director: '', runtime: 100, genres: [], cast: [], synopsis: '', posterUrl: '' };
  const d = dialog(`<h2>${movie ? 'Edit film' : 'Add a film'}</h2>
    <form id="film-form" novalidate>
      <ul class="errors" id="film-errors" role="alert"></ul>
      <div class="field"><label for="t">Title</label><input id="t" value="${esc(m.title)}" maxlength="120" required></div>
      <div class="grid2"><div class="field"><label for="y">Year</label><input id="y" type="number" value="${m.year}" min="1888"></div>
        <div class="field"><label for="r">Runtime (min)</label><input id="r" type="number" value="${m.runtime}" min="1" max="600"></div></div>
      <div class="field"><label for="dir">Director</label><input id="dir" value="${esc(m.director)}" maxlength="80"></div>
      <div class="field"><label>Genres (pick up to 5)</label><div class="genre-pick" id="g">${allGenres.map((g) => `<label><input type="checkbox" value="${g}" ${m.genres.includes(g) ? 'checked' : ''}><span>${g}</span></label>`).join('')}</div></div>
      <div class="field"><label for="c">Cast (separate with commas)</label><input id="c" value="${esc((m.cast || []).join(', '))}"></div>
      <div class="field"><label for="s">Synopsis</label><textarea id="s" maxlength="800">${esc(m.synopsis)}</textarea></div>
      <div class="field"><label for="p">Poster link (optional)</label><input id="p" type="url" value="${esc(m.posterUrl || '')}" placeholder="https://…"></div>
      <div class="dialog-actions"><button type="button" class="btn white" data-close>Cancel</button><button class="btn" id="film-save">${movie ? 'Save changes' : 'Add film'}</button></div>
    </form>`);
  $('#film-form', d).addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = {
      title: $('#t', d).value, year: $('#y', d).value, runtime: $('#r', d).value, director: $('#dir', d).value,
      genres: $$('#g input:checked', d).map((i) => i.value), cast: $('#c', d).value.split(',').map((x) => x.trim()).filter(Boolean),
      synopsis: $('#s', d).value, posterUrl: $('#p', d).value.trim() || undefined
    };
    const btn = $('#film-save', d);
    btn.disabled = true;
    try {
      await api(movie ? `/movies/${movie.id}` : '/movies', { method: movie ? 'PUT' : 'POST', body });
      d.close();
      toast(movie ? 'Film updated.' : 'Film added.');
      if (onSaved) onSaved();
    } catch (err) {
      $('#film-errors', d).innerHTML = `<li>${esc(err.message)}</li>`;
      btn.disabled = false;
    }
  });
}

export async function render(app) {
  const o = await api('/admin/overview');
  const state = { q: '', page: 1, upage: 1 };

  app.innerHTML = `<div class="wrap">
    <div class="page-title"><h1>Admin <span class="tag pink">desk</span></h1></div>
    <div class="tiles">
      ${[['Films', o.movies, 'var(--yellow)'], ['Members', o.members, 'var(--pink)'], ['Shelf entries', o.watchlistEntries, 'var(--mint)'], ['Reviews', o.reviews, 'var(--violet)']]
        .map(([t, n, c]) => `<div class="tile" style="--c:${c}"><b data-count="${n}">0</b><span>${t}</span></div>`).join('')}
    </div>

    <section class="block"><div class="head"><h2>Films</h2>
      <div style="display:flex;gap:.6rem;flex-wrap:wrap"><input id="aq" type="search" placeholder="Search films" style="width:220px" aria-label="Search films"><button class="btn" id="add-film">+ Add film</button></div></div>
      <div id="films"></div></section>

    <section class="block"><div class="head"><h2>Members</h2></div><div id="users"></div></section>
  </div>`;
  $$('[data-count]', app).forEach((el) => countUp(el, Number(el.dataset.count)));

  async function loadFilms() {
    const p = new URLSearchParams({ page: state.page, limit: 10, sort: 'title' });
    if (state.q) p.set('q', state.q);
    const data = await api('/movies?' + p);
    $('#films', app).innerHTML = `<div class="table-wrap"><table class="t"><thead><tr><th>Title</th><th>Year</th><th>Director</th><th class="num">Rating</th><th class="num">On shelves</th><th></th></tr></thead><tbody>
      ${data.data.map((m) => `<tr><td><a href="#/movie/${m.id}"><b>${esc(m.title)}</b></a></td><td>${m.year}</td><td>${esc(m.director)}</td><td class="num">${m.ratingCount ? m.ratingAvg.toFixed(1) : '·'}</td><td class="num">${m.listCount}</td>
        <td style="white-space:nowrap"><button class="btn sm white" data-edit="${m.id}">Edit</button> <button class="btn sm red" data-del="${m.id}" data-title="${esc(m.title)}">Delete</button></td></tr>`).join('') || '<tr><td colspan="6">No films found.</td></tr>'}
      </tbody></table></div>${pager(data.page, data.totalPages)}`;
    $('#films', app)._films = data.data;
  }

  async function loadUsers() {
    const data = await api(`/admin/users?page=${state.upage}&limit=8`);
    $('#users', app).innerHTML = `<div class="table-wrap"><table class="t"><thead><tr><th>Name</th><th>Email</th><th>Role</th><th class="num">Films on shelf</th><th>Joined</th></tr></thead><tbody>
      ${data.data.map((u) => `<tr><td><b>${esc(u.name)}</b></td><td>${esc(u.email)}</td><td><span class="chip ${u.role === 'admin' ? 'pink' : ''}">${u.role}</span></td><td class="num">${u.films}</td><td>${fmtDate(u.createdAt)}</td></tr>`).join('')}
      </tbody></table></div>${pager(data.page, data.totalPages).replaceAll('data-page', 'data-upage')}`;
  }

  $('#add-film', app).onclick = () => movieForm(null, loadFilms);
  let timer;
  $('#aq', app).addEventListener('input', (e) => { clearTimeout(timer); timer = setTimeout(() => { state.q = e.target.value.trim(); state.page = 1; loadFilms(); }, 300); });

  $('.wrap', app).addEventListener('click', async (e) => { // listener lives on this page's own element
    const pg = e.target.closest('[data-page]');
    if (pg && !pg.disabled) { state.page = Number(pg.dataset.page); return loadFilms(); }
    const up = e.target.closest('[data-upage]');
    if (up && !up.disabled) { state.upage = Number(up.dataset.upage); return loadUsers(); }
    const edit = e.target.closest('[data-edit]');
    if (edit) { const film = $('#films', app)._films.find((m) => m.id === edit.dataset.edit); return movieForm(film, loadFilms); }
    const del = e.target.closest('[data-del]');
    if (del) {
      const d = dialog(`<h2>Delete film?</h2><p>"${esc(del.dataset.title)}" and all shelf entries and reviews for it will be removed.</p>
        <div class="dialog-actions"><button class="btn white" data-close>Cancel</button><button class="btn red" id="yes">Delete</button></div>`);
      $('#yes', d).onclick = async () => { try { await api(`/movies/${del.dataset.del}`, { method: 'DELETE' }); d.close(); toast('Film deleted.'); loadFilms(); } catch (err) { toast(err.message, 'error'); } };
    }
  });

  await Promise.all([loadFilms(), loadUsers()]);
}
