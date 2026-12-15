import { api, session } from '../api.js';
import { $, $$, esc, poster, burst, movieCard, ribbons, countUp, fmtDate, reveal } from '../ui.js';
import { openSpin } from '../spin.js';
import { mountFeed } from '../live.js';

const MOODS = [
  { label: 'Cozy', cls: 'yellow', genres: ['Animation', 'Family', 'Comedy'] },
  { label: 'Hyped', cls: 'red', genres: ['Action', 'Adventure', 'Sci-Fi'] },
  { label: 'Brainy', cls: 'blue', genres: ['Mystery', 'Thriller', 'Sci-Fi'] },
  { label: 'Spooky', cls: 'ink', genres: ['Horror', 'Thriller'] },
  { label: 'Feels', cls: 'pink', genres: ['Drama', 'Romance', 'Music'] },
  { label: 'Laugh riot', cls: 'mint', genres: ['Comedy'] }
];

// A scalloped lime badge (like a bottle cap) with text running round it.
function badge() {
  const pts = [];
  for (let i = 0; i < 180; i++) {
    const a = (i / 180) * Math.PI * 2, r = 62 + 3.2 * Math.sin(a * 16);
    pts.push(`${(70 + r * Math.cos(a)).toFixed(1)},${(70 + r * Math.sin(a)).toFixed(1)}`);
  }
  return `<a class="badge-spin" href="#/browse" aria-label="Browse films">
    <svg class="shape" viewBox="0 0 140 140" aria-hidden="true"><polygon points="${pts.join(' ')}" fill="var(--lime)"/>
      <defs><path id="circ" d="M70,70 m-47,0 a47,47 0 1,1 94,0 a47,47 0 1,1 -94,0"/></defs>
      <g class="rot"><text><textPath href="#circ">CineShelf • Pick it • Watch it • Rate it • </textPath></text></g></svg>
    <span class="arrow" aria-hidden="true">→</span></a>`;
}

const rail = (list) => `<div class="rail-wrap"><button class="rail-btn prev" type="button" aria-label="Scroll left">‹</button><div class="rail">${list.map((m, i) => movieCard(m, i)).join('')}</div><button class="rail-btn next" type="button" aria-label="Scroll right">›</button></div>`;

function wireRails(scope) {
  $$('.rail-wrap', scope).forEach((w) => {
    const r = w.querySelector('.rail'), prev = w.querySelector('.prev'), next = w.querySelector('.next');
    const sync = () => { prev.hidden = r.scrollLeft < 8; next.hidden = r.scrollLeft + r.clientWidth >= r.scrollWidth - 8; };
    prev.onclick = () => r.scrollBy({ left: -r.clientWidth * .8, behavior: 'smooth' });
    next.onclick = () => r.scrollBy({ left: r.clientWidth * .8, behavior: 'smooth' });
    r.addEventListener('scroll', sync, { passive: true });
    sync();
  });
}

export async function render(app) {
  const c = await api('/stats/community');
  // Hero posters: the server sends the featured trio (Mad Max in the middle); top rated fills any gap.
  const stars = [...c.featured];
  for (const m of c.topRated) if (stars.length < 3 && !stars.some((x) => x.id === m.id)) stars.push(m);
  const words = ['Watch', 'Rate', 'Review'];
  const wordRow = Array(4).fill(words.map((w) => `<span>${w}</span>`).join('')).join('');

  app.innerHTML = `
  <section class="hero">
    <div class="hero-clip" aria-hidden="true"><div class="hero-words">${wordRow}</div></div>
    <div class="hero-copy">
      <p>A modern way to keep track of the films you love. Save what you plan to watch, score what you finished and see what everybody else is raving about.</p>
      <div class="cta">
        <a class="btn" href="#/browse">Browse films</a>
        <button class="btn white" id="spin-any" type="button">Spin the reel</button>
      </div>
    </div>
    <div class="hero-posters">
      ${stars.map((m, i) => `<a class="hp hp${i + 1}" href="#/movie/${m.id}" aria-label="${esc(m.title)}">${poster(m, '', true)}${i === 0 ? burst(m.ratingAvg, m.ratingCount) : ''}</a>`).join('')}
    </div>
    ${badge()}
    <a class="scroll-down" href="#/" id="scroll-down" aria-label="Scroll down">↓</a>
    <span class="scroll-label">Scroll down</span>
  </section>

  <div class="wrap">
    <div class="counters">
      <div class="counter" style="--c:var(--yellow)"><b data-count="${c.totals.movies}">0</b><span>Films to explore</span></div>
      <div class="counter" style="--c:var(--blue)"><b data-count="${c.totals.members}">0</b><span>Members on CineShelf</span></div>
      <div class="counter" style="--c:var(--mint)"><b data-count="${c.totals.reviews}">0</b><span>Public reviews</span></div>
    </div>

    <section class="block reveal live-block">
      <div class="sticker-card feed" id="feed"><p class="feed-note">Loading the live feed…</p></div>
    </section>

    ${session.user ? `<section class="block" id="for-you" hidden>
      <div class="head reveal"><div><h2>Picked for you</h2><p class="sub" id="for-you-sub"></p></div></div>
      <div id="for-you-rail"></div>
    </section>` : ''}

    <section class="block reveal" id="mood">
      <div class="head"><div><h2>What's the mood?</h2><p class="sub">Tap one and let the reel decide.</p></div></div>
      <div class="moods">${MOODS.map((m, i) => `<button class="btn mood ${m.cls}" data-mood="${i}" type="button">${m.label}</button>`).join('')}</div>
    </section>

    <section class="block">
      <div class="head reveal"><div><h2>Top rated</h2><p class="sub">Highest scores from the community.</p></div><a class="link-arrow" href="#/browse?sort=rating">See all →</a></div>
      ${rail(c.topRated)}
    </section>

    <section class="block">
      <div class="head reveal"><div><h2>On everyone's shelf</h2><p class="sub">The most added films.</p></div><a class="link-arrow" href="#/browse">Browse all →</a></div>
      ${rail(c.mostListed)}
    </section>
  </div>

  ${ribbons(['Watch', 'Rate', 'Review', 'Repeat'])}

  <div class="wrap">
    <section class="block">
      <div class="head reveal"><div><h2>Fresh takes</h2><p class="sub">What people just wrote.</p></div></div>
      <div class="bubbles">${c.recentReviews.map((r, i) => `
        <article class="bubble reveal" style="--d:${i * 70}ms">
          <header><span class="avatar" aria-hidden="true">${esc(r.user[0])}</span>
            <span class="who">${esc(r.user)}<small>${fmtDate(r.updatedAt)}</small></span>
            ${r.rating ? `<span class="burst"><b>${r.rating}</b></span>` : ''}</header>
          <q>${esc(r.review.length > 180 ? r.review.slice(0, 180) + '…' : r.review)}</q>
          <a class="chip white" href="#/movie/${r.movie.id}">${esc(r.movie.title)} (${r.movie.year})</a>
        </article>`).join('')}</div>
    </section>

    ${session.user ? '' : `<div class="band reveal">
      <div><h2>Start your shelf</h2><p style="margin:.6rem 0 0;font-weight:700">It is free: save films, rate them and keep your own stats.</p></div>
      <a class="btn big" href="#/register">Join CineShelf</a></div>`}
  </div>`;

  mountFeed($('#feed', app)).catch(() => { const s = $('#feed', app); if (s) s.closest('section').hidden = true; });
  if (session.user) {
    api('/discover/for-you').then((r) => {
      if (!r.data.length || !document.body.contains(app)) return;
      $('#for-you-sub', app).textContent = r.basedOn ? `Because you loved ${r.basedOn} film${r.basedOn === 1 ? '' : 's'}, here is what people with your taste scored highly.` : 'Highly rated films to start your shelf.';
      $('#for-you-rail', app).innerHTML = rail(r.data);
      $('#for-you', app).hidden = false;
      wireRails($('#for-you', app));
      reveal($('#for-you', app));
    }).catch(() => {});
  }
  $$('[data-count]', app).forEach((el) => countUp(el, Number(el.dataset.count)));
  $('#spin-any', app).onclick = () => openSpin();
  $('#scroll-down', app).onclick = (e) => { e.preventDefault(); $('.counters', app).scrollIntoView({ behavior: 'smooth' }); };
  wireRails(app);
  $$('[data-mood]', app).forEach((b) => { b.onclick = () => openSpin(MOODS[b.dataset.mood]); });
}
