// One-off helper: looks up each film's poster on Wikipedia (the lead image of the film's article)
// and writes backend/src/data/posters.json. The site links to the image; nothing is copied.
const fs = require('fs');
const path = require('path');
const rows = require('../backend/src/data/movies');
const UA = 'CineShelfStudentProject/1.0 (university coursework)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function summary(title) {
  const url = 'https://en.wikipedia.org/api/rest_v1/page/summary/' + encodeURIComponent(title.replace(/ /g, '_'));
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(url, { headers: { 'User-Agent': UA } });
    if (res.status === 404) return null;
    if (res.status === 429) { await sleep(15000); continue; }
    if (!res.ok) return null;
    const j = await res.json();
    if (!/film|movie/i.test(j.description || '') || !j.originalimage) return null;
    const o = j.originalimage;
    const src = o.source.split('?')[0];
    const m = src.match(/^(https:\/\/upload\.wikimedia\.org\/wikipedia\/[a-z]+)\/(.+)\/([^/]+)$/);
    // Use a 500px thumbnail when the original is bigger than that; otherwise the original itself.
    if (m && o.width > 500) return `${m[1]}/thumb/${m[2]}/${m[3]}/500px-${m[3]}`;
    return src;
  }
  return null;
}

(async () => {
  const out = {};
  for (const [title, year] of rows) {
    let found = null;
    for (const t of [`${title} (${year} film)`, `${title} (film)`, title]) {
      found = await summary(t);
      await sleep(700);
      if (found) break;
    }
    out[`${title}|${year}`] = found;
    console.log(found ? 'ok  ' : 'MISS', title);
  }
  fs.writeFileSync(path.join(__dirname, '../backend/src/data/posters.json'), JSON.stringify(out, null, 2));
  console.log(Object.values(out).filter(Boolean).length + '/' + rows.length + ' posters found');
})();
