# CineShelf: Movie Watchlist & Reviews

Browse a catalogue of films, build a personal shelf (plan to watch / watching / watched), score films from 1 to 10, write reviews and see your own viewing stats.

Advanced Databases project, BSCS 7B, Bahria University. The backend is **MongoDB**; the frontend is our own sticker-style single page app.

## Quick start (Windows)

1. Install Node.js 20.19+ and MongoDB Community Server (`mongod` on the PATH).
2. Double-click **`START.bat`**. It starts MongoDB on port 27117, installs packages, loads the sample data and opens <http://localhost:4000>.
3. Double-click **`STOP.bat`** when finished. It stops only the processes it started.

Manual way:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\start-mongo.ps1
cd backend
npm install
npm run seed        # sample data (npm run reset wipes and reseeds)
npm start           # http://localhost:4000
npm test            # integration tests (use a separate database)
```

## Demo accounts (sample data only)

| Role   | Email                | Password     |
|--------|----------------------|--------------|
| Member | demo@cineshelf.dev   | Demo@12345   |
| Admin  | admin@cineshelf.dev  | Admin@12345  |

The login page has a "Use demo account" button. It is hidden when `NODE_ENV=production`.

## Features

- Search (title, director, cast), filter by genre, minimum rating and sort.
- Personal shelf with three statuses, favourites, private notes, watched date.
- 1 to 10 scores and public or private reviews; "helpful" votes on reviews.
- Rating spread chart on every film; community top rated, most listed and fresh reviews.
- Personal stats: totals, hours watched, genres, scores, months, decades, directors and a "movie persona".
- **Spin the reel**: a mood picker and slot machine that chooses what to watch next.
- Admin desk: add, edit and delete films, list members, remove abusive reviews.
- Sky-and-lime design with real posters, light and dark mode (remembered per device), 3D card tilt, confetti, counters and scroll animations (respects reduced motion).

## Live and smart features (MongoDB)

- **Live feed** on the home page: every public shelf action is stored in an `activity` collection (with a TTL index, rows expire after 30 days). A **change stream** pushes each new row to every open browser through Server-Sent Events, so it appears without a refresh. On a plain single server (no replica set) it falls back to a 2 second poll.
- **Transactions**: saving a shelf entry, updating the film's rating totals and writing the feed row happen in one transaction (needs a replica set such as MongoDB Atlas). Try `node scripts/transaction-demo.js` to watch a failed step roll everything back.
- **Recommendations** (collaborative filtering with `$lookup` and `$group`): "Fans also liked" on each film page and "Picked for you" on the home page for signed-in members.

## Deploy on Railway (one service: website + API)

1. Push this folder to a GitHub repository.
2. On Railway: **New Project → Deploy from GitHub repo** (pick the repo). `railway.json` and the root `package.json` tell Railway how to build (`npm run build`) and start (`npm start`).
3. In the same project click **+ New → Database → Add MongoDB**.
4. Open the web service → **Variables** and add:

| Variable | Value |
|---|---|
| `MONGO_URL` | `${{MongoDB.MONGO_URL}}` (reference to the database service; use its exact name) |
| `NODE_ENV` | `production` |
| `JWT_SECRET` | any long random text |
| `SEED_ON_START` | `true` (fills an empty database with the 48 films the first time) |
| `ADMIN_PASSWORD` | a password you choose for `admin@cineshelf.dev` |
| `DEMO_LOGIN` | `true` only if you want the "Use demo account" button on the public site |

5. Web service → **Settings → Networking → Generate Domain**. Open the link.

Notes: if `ADMIN_PASSWORD` is not set, a random one is printed once in the deploy logs. Never expose the database service publicly; only the web service needs a public domain.

## Safety

Passwords are salted scrypt hashes, sessions are JWTs, roles are re-checked in the database, query values must be plain strings (no operator injection), auth routes are rate limited, and no remote code or third-party scripts are loaded (fonts are bundled).

## Documents

- [Project proposal](docs/PROJECT-PROPOSAL.md)
- [Database design](docs/DATABASE-DESIGN.md)
- [API reference](docs/API.md)
