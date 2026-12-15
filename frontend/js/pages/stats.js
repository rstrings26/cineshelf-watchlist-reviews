import { api, session } from '../api.js';
import { $$, esc, sticker, countUp } from '../ui.js';

// A playful label based on the genre the member watches most.
const PERSONAS = {
  Action: ['The Adrenaline Junkie', 'You like your films loud, fast and full of explosions.', 'bolt'],
  Adventure: ['The Wanderer', 'If there is a map and a quest, you are in.', 'flower'],
  Animation: ['The Forever Kid', 'Animation is real cinema and you know it.', 'smiley'],
  Biography: ['The Real-Life Fan', 'True stories beat made-up ones for you.', 'smiley'],
  Comedy: ['The Laugh Track', 'Life is short. Watch something funny.', 'smiley'],
  Crime: ['The Armchair Detective', 'You solved it before the second act.', 'alien'],
  Drama: ['The Feelings Collector', 'Tissues ready, always.', 'flower'],
  Family: ['The Popcorn Parent', 'Movie night is sacred in your house.', 'smiley'],
  Fantasy: ['The Dragon Chaser', 'Other worlds are better worlds.', 'flower'],
  History: ['The Time Traveller', 'You learn more from films than from class.', 'alien'],
  Horror: ['The Fearless One', 'Lights off, volume up.', 'alien'],
  Music: ['The Soundtrack Soul', 'You watch for the songs.', 'flower'],
  Mystery: ['The Plot Twist Hunter', 'Nothing gets past you.', 'alien'],
  Romance: ['The Hopeless Romantic', 'You believe in happy endings.', 'flower'],
  'Sci-Fi': ['The Future Gazer', 'You live in tomorrow.', 'alien'],
  Thriller: ['The Edge-of-Seat Regular', 'You never blink during the final act.', 'bolt'],
  War: ['The Epic Veteran', 'Big stories, big stakes.', 'bolt'],
  Western: ['The Lone Rider', 'Dust, horses and a good showdown.', 'smiley']
};
const COLOURS = ['var(--pink)', 'var(--yellow)', 'var(--blue)', 'var(--mint)', 'var(--red)', 'var(--violet)'];

export async function render(app) {
  const s = await api('/stats/me');
  const t = s.totals;
  const top = s.genres[0];
  const persona = top ? PERSONAS[top.name] || ['The Movie Lover', 'You watch a bit of everything.', 'smiley'] : null;
  const maxGenre = Math.max(1, ...s.genres.map((g) => g.count));
  const maxRate = Math.max(1, ...s.ratingDistribution.map((r) => r.count));
  const maxMonth = Math.max(1, ...s.months.map((m) => m.count));
  const maxDecade = Math.max(1, ...s.decades.map((d) => d.count));
  const month = (key) => new Date(`${key}-01T00:00:00Z`).toLocaleString(undefined, { month: 'short', timeZone: 'UTC' });

  app.innerHTML = `<div class="wrap">
    <div class="page-title"><h1>My <span class="tag">stats</span></h1><p class="muted">Hi ${esc(session.user.name.split(' ')[0])}, here is how you watch.</p></div>

    <div class="tiles">
      <div class="tile reveal" style="--c:var(--yellow)"><b data-count="${t.watched}">0</b><span>Films watched</span></div>
      <div class="tile reveal" style="--c:var(--pink);--d:60ms"><b data-count="${t.hours}" data-dec="1">0</b><span>Hours of movies</span></div>
      <div class="tile reveal" style="--c:var(--mint);--d:120ms"><b data-count="${t.averageRating ?? 0}" data-dec="1">0</b><span>Average score</span></div>
      <div class="tile reveal" style="--c:var(--blue);--d:180ms"><b data-count="${t.plan + t.watching}">0</b><span>Still to watch</span></div>
      <div class="tile reveal" style="--c:var(--red);--d:240ms"><b data-count="${t.favorites}">0</b><span>Favourites</span></div>
      <div class="tile reveal" style="--c:var(--violet);--d:300ms"><b data-count="${t.reviewsWritten}">0</b><span>Reviews written</span></div>
    </div>

    <section class="sticker-card persona reveal" style="margin-top:1.6rem">
      ${sticker(persona ? persona[2] : 'smiley')}
      <div><span class="chip ink">Your movie persona</span>
        <h2>${persona ? esc(persona[0]) : 'Still loading…'}</h2>
        <p style="margin:0;font-weight:700">${persona ? `${esc(persona[1])} ${esc(top.name)} is your most-watched genre (${top.count} film${top.count === 1 ? '' : 's'}).` : 'Mark a few films as watched and your persona shows up here.'}</p></div>
    </section>

    <div class="charts">
      <section class="sticker-card reveal"><h3>Favourite genres</h3>
        ${s.genres.length ? s.genres.map((g, i) => `<div class="hbar"><span>${esc(g.name)}</span><div class="bar"><i style="--w:${(g.count / maxGenre) * 100}%;--c:${COLOURS[i % COLOURS.length]};animation-delay:${i * 80}ms"></i></div><span>${g.count}</span></div>`).join('') : '<p class="muted">No watched films yet.</p>'}
      </section>
      <section class="sticker-card reveal"><h3>How you score</h3>
        <div class="spread" style="height:170px">${s.ratingDistribution.map((r) => `<div title="${r.count} film(s) scored ${r.rating}"><i style="height:${(r.count / maxRate) * 100}%;background:var(--yellow)"></i><span>${r.rating}</span></div>`).join('')}</div>
      </section>
      <section class="sticker-card reveal"><h3>Films per month</h3>
        <div class="vbars">${s.months.map((m) => `<div title="${m.count} in ${m.month}">${m.count ? `<em>${m.count}</em>` : ''}<i style="height:${(m.count / maxMonth) * 100}%"></i><small>${month(m.month)}</small></div>`).join('')}</div>
      </section>
      <section class="sticker-card reveal"><h3>Favourite decades</h3>
        ${s.decades.length ? s.decades.map((d, i) => `<div class="hbar"><span>${d.decade}s</span><div class="bar"><i style="--w:${(d.count / maxDecade) * 100}%;--c:${COLOURS[(i + 2) % COLOURS.length]}"></i></div><span>${d.count}</span></div>`).join('') : '<p class="muted">No watched films yet.</p>'}
      </section>
      <section class="sticker-card reveal"><h3>Directors you keep coming back to</h3>
        <ul class="toplist">${s.directors.map((d) => `<li><span style="flex:1">${esc(d.name)}</span><span class="chip yellow">${d.count} film${d.count === 1 ? '' : 's'}</span></li>`).join('') || '<li class="muted">Nothing yet</li>'}</ul>
      </section>
      <section class="sticker-card reveal"><h3>Your highest scores</h3>
        <ul class="toplist">${s.topRated.map((r) => `<li><a href="#/movie/${r.movieId}">${esc(r.title)} <span class="muted">(${r.year})</span></a><span class="chip pink">${r.rating}/10</span></li>`).join('') || '<li class="muted">Rate a film to see it here</li>'}</ul>
      </section>
    </div>
  </div>`;

  $$('[data-count]', app).forEach((el) => countUp(el, Number(el.dataset.count), { decimals: Number(el.dataset.dec || 0) }));
}
