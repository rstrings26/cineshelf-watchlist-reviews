// "Spin the reel": picks a random film (optionally for a mood) with a slot-machine animation.
import { api, session } from './api.js';
import { $, esc, dialog, poster, burst, confetti, toast, STATUS_LABEL, sticker } from './ui.js';

export function openSpin(mood = { label: 'Anything goes', genres: [] }) {
  const d = dialog(`<div class="spin">
    <h2>Spin the reel</h2>
    <span class="chip pink">${esc(mood.label)}</span>
    <div class="slot rolling" id="slot"><b id="slot-text">…</b></div>
    <div id="spin-result" aria-live="polite"></div>
  </div>`);
  const slotBox = $('#slot', d), slot = $('#slot-text', d), result = $('#spin-result', d);
  let alive = true;
  d.addEventListener('close', () => { alive = false; });

  async function roll() {
    result.innerHTML = '';
    slotBox.classList.add('rolling');
    try {
      const qs = `count=14${mood.genres.length ? `&genre=${encodeURIComponent(mood.genres.join(','))}` : ''}`;
      const { data } = await api(`/movies/meta/random?${qs}`);
      play(data);
    } catch (e) {
      slotBox.classList.remove('rolling');
      slot.textContent = e.message;
    }
  }

  function play(list) {
    let i = 0, delay = 55;
    (function step() {
      if (!alive) return;
      if (i < 24) {
        slot.textContent = list[i % list.length].title;
        i++; delay *= 1.08;
        setTimeout(step, delay);
      } else land(list[0]);
    })();
  }

  function land(film) {
    slotBox.classList.remove('rolling');
    slot.textContent = film.title;
    confetti(innerWidth / 2, innerHeight / 3, 110);
    const mine = film.mine;
    result.innerHTML = `<div class="winner">${poster(film)}<div>
        <h3>${esc(film.title)}</h3>
        <p class="muted" style="margin:0 0 .6rem">${film.year} · ${film.runtime} min · ${esc(film.genres.join(', '))}</p>
        <p style="margin:0">${esc(film.synopsis.slice(0, 130))}${film.synopsis.length > 130 ? '…' : ''}</p></div></div>
      <div class="dialog-actions" style="justify-content:center">
        <a class="btn" href="#/movie/${film.id}" data-close>Open film</a>
        ${mine ? `<span class="chip ${mine.status}">${STATUS_LABEL[mine.status]}</span>` : '<button class="btn pink" id="spin-add">Add to my shelf</button>'}
        <button class="btn white" id="spin-again">Spin again</button>
      </div>`;
    $('#spin-again', d).onclick = roll;
    const add = $('#spin-add', d);
    if (add) add.onclick = async () => {
      if (!session.user) { d.close(); toast('Sign in to build your shelf.'); location.hash = '#/login'; return; }
      add.disabled = true;
      try { await api(`/watchlist/${film.id}`, { method: 'PUT', body: { status: 'plan' } }); add.outerHTML = `<span class="chip plan">${STATUS_LABEL.plan}</span>`; toast('Added to your shelf!'); }
      catch (e) { toast(e.message, 'error'); add.disabled = false; }
    };
  }

  roll();
  return d;
}
