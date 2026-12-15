import { api, session } from '../api.js';
import { $, $$, esc, poster, burst, look, movieCard, sticker, toast, confetti, dialog, fmtDate, reveal, STATUS_LABEL } from '../ui.js';
import { movieForm } from './admin.js';

const today = () => new Date().toISOString().slice(0, 10);

export async function render(app, { params }) {
  let film = await api(`/movies/${params.id}`);
  const l = look(film);
  const isAdmin = session.user && session.user.role === 'admin';
  let draft = null;           // what the member is editing
  let saved = film.mine;      // what is stored

  const newDraft = () => ({
    status: saved ? saved.status : 'plan', rating: saved ? saved.rating : null, review: saved ? saved.review : '',
    isPublic: saved ? saved.isPublic : true, favorite: saved ? saved.favorite : false,
    watchedOn: saved && saved.watchedOn ? saved.watchedOn : today(), notes: saved ? saved.notes : ''
  });
  draft = newDraft();

  app.innerHTML = `<div class="wrap">
    <a href="#/browse" class="link-arrow" style="display:inline-block;margin-top:1.4rem">← All films</a>
    <section class="film-head" style="--backdrop:url(&quot;${esc(film.posterUrl || '')}&quot;)">
      <span id="head-burst" class="head-burst"></span>
      ${poster(film)}
      <div>
        <div class="facts">
          <span class="chip ink">${film.year}</span><span class="chip">${film.runtime} min</span>
          ${film.genres.map((g) => `<span class="chip white">${esc(g)}</span>`).join('')}
        </div>
        <h1>${esc(film.title)}</h1>
        <p>${esc(film.synopsis)}</p>
        <p class="cast"><b>Directed by</b> ${esc(film.director)}<br><b>Starring</b> ${esc(film.cast.join(', ') || 'n/a')}</p>
        <div class="chips" style="margin-top:.8rem"><span class="chip yellow" id="head-counts"></span></div>
        ${isAdmin ? '<div class="admin-tools"><button class="btn sm white" id="edit-film">Edit film</button><button class="btn sm red" id="delete-film">Delete film</button></div>' : ''}
      </div>
    </section>

    <div class="cols">
      <section class="sticker-card" id="shelf" aria-label="Your shelf"></section>
      <section class="sticker-card">
        <h2 style="font-size:1.4rem;margin-bottom:1rem">How people scored it</h2>
        <div class="spread" id="spread"></div>
        <p class="hint" id="spread-note"></p>
      </section>
    </div>

    <section class="block">
      <div class="head"><h2>Community reviews</h2>
        <div class="pills" id="review-sort"><button class="pill on" data-sort="recent">Newest</button><button class="pill" data-sort="helpful">Most helpful</button></div></div>
      <div id="reviews"></div>
    </section>

    <section class="block" id="fans" hidden><div class="head"><div><h2>Fans also liked</h2><p class="sub">People who scored this 7 or higher also loved these.</p></div></div><div class="rail" id="fans-rail"></div></section>

    ${film.related.length ? `<section class="block"><div class="head"><h2>If you liked this</h2></div><div class="rail">${film.related.map((m, i) => movieCard(m, i)).join('')}</div></section>` : ''}
  </div>`;

  // Collaborative filtering: computed by MongoDB from other members' scores.
  api(`/discover/similar/${film.id}`).then((r) => {
    if (!r.data.length || !document.body.contains(app)) return;
    $('#fans-rail', app).innerHTML = r.data.map((x, i) => movieCard(x, i)).join('');
    $('#fans', app).hidden = false;
    reveal($('#fans', app));
  }).catch(() => {});

  // ---------- parts that change when the film is rated ----------
  function drawStats() {
    $('#head-burst', app).innerHTML = `<span class="burst" style="position:absolute;right:1.4rem;top:1.2rem;width:84px;height:84px;font-size:1.5rem">${sticker('burst')}<b style="font-size:${film.ratingCount ? '1.8rem' : '1rem'}">${film.ratingCount ? film.ratingAvg.toFixed(1) : 'NEW'}</b></span>`;
    $('#head-counts', app).textContent = `${film.ratingCount} rating${film.ratingCount === 1 ? '' : 's'} · on ${film.listCount} shelf${film.listCount === 1 ? '' : 's'}`;
    const max = Math.max(1, ...film.distribution.map((d) => d.count));
    $('#spread', app).innerHTML = film.distribution.map((d) => `<div title="${d.count} people gave ${d.rating}"><i style="height:${(d.count / max) * 100}%;animation-delay:${d.rating * 40}ms"></i><span>${d.rating}</span></div>`).join('');
    $('#spread-note', app).textContent = film.ratingCount ? 'Scores from 1 to 10. Taller bars mean more people gave that score.' : 'No scores yet. Be the first!';
  }

  // ---------- your shelf ----------
  const shelf = $('#shelf', app);

  function readInputs() {
    if (!$('#review', shelf)) return;
    draft.review = $('#review', shelf).value;
    draft.notes = $('#notes', shelf).value;
    draft.watchedOn = $('#watchedOn', shelf).value;
    draft.isPublic = $('#isPublic', shelf).checked;
  }

  function drawShelf() {
    if (!session.user) {
      shelf.innerHTML = `<h2 style="font-size:1.4rem;margin-bottom:.6rem">Your shelf</h2><p>Sign in to save this film, give it a score and write a review.</p>
        <div class="actions"><a class="btn" href="#/login?next=${encodeURIComponent(location.hash.slice(1))}">Log in</a><a class="btn pink" href="#/register">Join free</a></div>`;
      return;
    }
    const watched = draft.status === 'watched';
    shelf.innerHTML = `<h2 style="font-size:1.4rem;margin-bottom:1rem">Your shelf</h2>
      <div class="statuses" role="group" aria-label="Status">
        ${Object.entries(STATUS_LABEL).map(([k, v]) => `<button type="button" class="pill ${draft.status === k ? 'on' : ''}" data-status="${k}">${v}</button>`).join('')}
      </div>
      <div class="${watched ? '' : 'locked'}" id="watched-box" ${watched ? '' : 'aria-hidden="true"'}>
        <label>Your score</label>
        <div class="rate" role="group" aria-label="Score from 1 to 10">${Array.from({ length: 10 }, (_, i) => `<button type="button" data-rate="${i + 1}" class="${draft.rating === i + 1 ? 'on' : ''}" aria-label="${i + 1} out of 10">${i + 1}</button>`).join('')}</div>
        <p class="hint" id="rate-hint">${draft.rating ? `You gave it ${draft.rating}/10` : 'Tap a number to score it'}</p>
        <div class="field"><label for="review">Review</label><textarea id="review" maxlength="1500" placeholder="What did you think? Keep it short and honest.">${esc(draft.review)}</textarea></div>
        <div class="grid2"><div class="field"><label for="watchedOn">Date watched</label><input id="watchedOn" type="date" max="${today()}" value="${esc(draft.watchedOn)}"></div>
          <div class="checks" style="align-self:center"><label><input id="isPublic" type="checkbox" ${draft.isPublic ? 'checked' : ''}> Share my review</label></div></div>
      </div>
      <div class="field"><label for="notes">Private note</label><input id="notes" maxlength="500" value="${esc(draft.notes)}" placeholder="Only you can see this"></div>
      <ul class="errors" id="shelf-errors"></ul>
      <div class="actions">
        <button type="button" class="fav ${draft.favorite ? 'on' : ''}" id="fav" aria-pressed="${draft.favorite}"><span class="heart">♥</span> Favourite</button>
        <button type="button" class="btn" id="save">${saved ? 'Update shelf' : 'Save to shelf'}</button>
        ${saved ? '<button type="button" class="btn sm white" id="remove">Remove</button>' : ''}
      </div>`;
  }

  shelf.addEventListener('click', async (e) => {
    const statusBtn = e.target.closest('[data-status]');
    if (statusBtn) { readInputs(); draft.status = statusBtn.dataset.status; drawShelf(); return; }

    const rate = e.target.closest('[data-rate]');
    if (rate) {
      const n = Number(rate.dataset.rate);
      draft.rating = draft.rating === n ? null : n;
      $$('[data-rate]', shelf).forEach((b) => b.classList.toggle('on', Number(b.dataset.rate) === draft.rating));
      rate.classList.remove('pop'); void rate.offsetWidth; rate.classList.add('pop');
      $('#rate-hint', shelf).textContent = draft.rating ? `You gave it ${draft.rating}/10` : 'Tap a number to score it';
      return;
    }
    if (e.target.closest('#fav')) {
      draft.favorite = !draft.favorite;
      const f = $('#fav', shelf); f.classList.toggle('on', draft.favorite); f.setAttribute('aria-pressed', draft.favorite);
      if (draft.favorite) { const r = f.getBoundingClientRect(); confetti(r.left + 30, r.top, 30); }
      return;
    }
    if (e.target.closest('#save')) return save(e.target.closest('#save'));
    if (e.target.closest('#remove')) {
      try {
        await api(`/watchlist/${film.id}`, { method: 'DELETE' });
        saved = null; draft = newDraft(); drawShelf(); await refresh(); toast('Removed from your shelf.');
      } catch (err) { toast(err.message, 'error'); }
    }
  });

  async function save(btn) {
    readInputs();
    const errors = $('#shelf-errors', shelf);
    errors.innerHTML = '';
    const body = { status: draft.status, favorite: draft.favorite, notes: draft.notes };
    if (draft.status === 'watched') {
      Object.assign(body, { rating: draft.rating, review: draft.review, isPublic: draft.isPublic });
      if (draft.watchedOn) body.watchedOn = draft.watchedOn;
    }
    btn.disabled = true;
    try {
      const wasNew = !saved;
      await api(`/watchlist/${film.id}`, { method: 'PUT', body });
      const fresh = await api(`/movies/${film.id}`);
      saved = fresh.mine; film = fresh; draft = newDraft(); drawShelf(); drawStats(); loadReviews(true);
      toast(wasNew ? 'Saved to your shelf!' : 'Shelf updated!');
      if (body.status === 'watched') confetti(innerWidth / 2, innerHeight / 2.6, body.rating >= 9 ? 160 : 80);
    } catch (err) {
      errors.innerHTML = `<li>${esc(err.message)}</li>`;
      btn.disabled = false;
    }
  }

  async function refresh() { film = await api(`/movies/${film.id}`); drawStats(); loadReviews(true); }

  // ---------- reviews ----------
  let sort = 'recent', page = 1;
  const box = $('#reviews', app);

  async function loadReviews(reset = false) {
    if (reset) { page = 1; box.innerHTML = ''; }
    const data = await api(`/movies/${film.id}/reviews?sort=${sort}&page=${page}`);
    if (reset && !data.data.length) {
      box.innerHTML = `<div class="sticker-card empty">${sticker('smiley')}<h3>No reviews yet</h3><p>Watch it and write the first one.</p></div>`;
      return;
    }
    $('#more', box)?.remove();
    let grid = $('.bubbles', box);
    if (!grid) { box.innerHTML = '<div class="bubbles"></div>'; grid = $('.bubbles', box); }
    grid.insertAdjacentHTML('beforeend', data.data.map((r, i) => `
      <article class="bubble reveal" style="--d:${i * 60}ms">
        <header><span class="avatar" aria-hidden="true">${esc(r.user.name[0])}</span>
          <span class="who">${esc(r.user.name)}${r.mine ? ' (you)' : ''}<small>${fmtDate(r.watchedOn || r.updatedAt)}</small></span>
          ${r.rating ? `<span class="burst">${sticker('burst')}<b>${r.rating}</b></span>` : ''}</header>
        <q>${esc(r.review)}</q>
        <footer>
          <button class="btn sm helpful ${r.likedByMe ? 'on' : ''}" data-like="${r.id}" ${r.mine ? 'disabled' : ''}>Helpful · <span>${r.likes}</span></button>
          ${isAdmin ? `<button class="btn sm red" data-remove-review="${r.id}">Remove</button>` : ''}
        </footer>
      </article>`).join(''));
    if (data.page < data.totalPages) grid.insertAdjacentHTML('afterend', '<div class="pager" id="more"><button class="btn white" id="more-btn">Show more</button></div>');
    reveal(box);
  }

  $('#review-sort', app).addEventListener('click', (e) => {
    const b = e.target.closest('[data-sort]'); if (!b) return;
    sort = b.dataset.sort;
    $$('#review-sort .pill', app).forEach((p) => p.classList.toggle('on', p === b));
    loadReviews(true);
  });
  box.addEventListener('click', async (e) => {
    if (e.target.closest('#more-btn')) { page++; return loadReviews(); }
    const like = e.target.closest('[data-like]');
    if (like) {
      if (!session.user) { toast('Sign in to mark reviews as helpful.'); return; }
      try {
        const r = await api(`/reviews/${like.dataset.like}/like`, { method: 'POST' });
        like.classList.toggle('on', r.liked); $('span', like).textContent = r.likes;
      } catch (err) { toast(err.message, 'error'); }
    }
    const rm = e.target.closest('[data-remove-review]');
    if (rm && confirm('Remove this review? The rating stays.')) {
      try { await api(`/admin/reviews/${rm.dataset.removeReview}`, { method: 'DELETE' }); toast('Review removed.'); await refresh(); } catch (err) { toast(err.message, 'error'); }
    }
  });

  // ---------- admin tools ----------
  if (isAdmin) {
    $('#edit-film', app).onclick = () => movieForm(film, () => location.reload());
    $('#delete-film', app).onclick = () => {
      const d = dialog(`<h2>Delete this film?</h2><p>"${esc(film.title)}" and every shelf entry and review for it will be removed. This cannot be undone.</p>
        <div class="dialog-actions"><button class="btn white" data-close>Cancel</button><button class="btn red" id="confirm-delete">Delete</button></div>`);
      $('#confirm-delete', d).onclick = async () => {
        try { await api(`/movies/${film.id}`, { method: 'DELETE' }); d.close(); toast('Film deleted.'); location.hash = '#/browse'; } catch (err) { toast(err.message, 'error'); }
      };
    };
  }

  drawStats();
  drawShelf();
  await loadReviews(true);
}
