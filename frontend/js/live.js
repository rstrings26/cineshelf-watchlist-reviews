import { api } from './api.js';
import { $, esc, poster } from './ui.js';

const VERB = {
  plan: (r) => `added <b>${esc(r.title)}</b> to their plan`,
  watching: (r) => `started watching <b>${esc(r.title)}</b>`,
  watched: (r) => `watched <b>${esc(r.title)}</b>`,
  reviewed: (r) => `reviewed <b>${esc(r.title)}</b>`
};

function ago(iso) {
  const s = Math.max(0, Math.round((Date.now() - new Date(iso)) / 1000));
  if (s < 10) return 'just now';
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

const row = (r, fresh) => `<li class="feed-row ${fresh ? 'fresh' : ''}" data-id="${r.id}" data-at="${r.at}">
  <a class="feed-poster" href="#/movie/${r.movieId}" tabindex="-1" aria-hidden="true">${poster({ title: r.title, year: r.year, posterUrl: r.posterUrl })}</a>
  <div class="feed-text"><span><b class="feed-user">${esc(r.user)}</b> ${VERB[r.type] ? VERB[r.type](r) : esc(r.type)}</span>
    <small>${ago(r.at)}</small></div>
  ${r.rating ? `<span class="feed-score" title="Score given">${r.rating}<i>/10</i></span>` : ''}
  <a class="feed-link" href="#/movie/${r.movieId}" aria-label="Open ${esc(r.title)}"></a>
</li>`;

// The "Live on CineShelf" panel: loads the latest rows, then listens for new ones as they happen.
export async function mountFeed(box) {
  const first = await api('/discover/activity?limit=8');
  box.innerHTML = `<div class="feed-head">
      <h2>Live on CineShelf</h2>
      <span class="live-pill" id="live-state" title="Updates arrive without refreshing"><i></i>Live</span>
    </div>
    <ul class="feed-list" id="feed-list" aria-live="polite">${first.data.map((r) => row(r, false)).join('')}</ul>
    <p class="feed-note">Powered by MongoDB ${first.mode === 'change-stream' ? '<b>change streams</b>' : '<b>polling</b>'}: new activity appears here by itself.</p>`;
  const list = $('#feed-list', box);
  if (!first.data.length) list.innerHTML = '<li class="feed-empty">Nothing yet. Add a film to your shelf and watch it appear here.</li>';

  const alive = () => document.body.contains(list);
  const es = new EventSource('/api/discover/activity/stream');
  es.onmessage = (e) => {
    if (!alive()) { es.close(); return; }
    const r = JSON.parse(e.data);
    if (list.querySelector(`[data-id="${r.id}"]`)) return;
    list.querySelector('.feed-empty')?.remove();
    list.insertAdjacentHTML('afterbegin', row(r, true));
    while (list.children.length > 8) list.lastElementChild.remove();
  };
  es.onerror = () => { $('#live-state', box)?.classList.add('off'); };
  es.onopen = () => { $('#live-state', box)?.classList.remove('off'); };

  // Keep the "2m ago" labels fresh; stops by itself when the panel leaves the page.
  const tick = setInterval(() => {
    if (!alive()) { clearInterval(tick); es.close(); return; }
    list.querySelectorAll('.feed-row').forEach((li) => { li.querySelector('small').textContent = ago(li.dataset.at); });
  }, 15000);
}
