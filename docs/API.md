# CineShelf: API reference

Base URL `http://localhost:4000/api`. JSON in and out. Errors look like `{ "error": "message" }`.
Authenticated routes need the header `Authorization: Bearer <token>` (token comes from register or login, valid 7 days).
Legend: 🌐 public, 👤 member, 🛡 admin.

## Health
- 🌐 `GET /health` → `{ status, mongodb, demoLogin }`

## Auth
- 🌐 `POST /auth/register` `{ name, email, password }` (password ≥ 8, letter + number) → `{ token, user }`
- 🌐 `POST /auth/login` `{ email, password }` → `{ token, user }`
- 👤 `GET /auth/me` → `{ user }`

Auth routes are rate limited (30 requests per 15 minutes per address).

## Movies
- 🌐 `GET /movies` query: `q`, `genre`, `year`, `minRating`, `sort` (`popular`, `rating`, `newest`, `oldest`, `title`, `relevance`), `page`, `limit` → `{ data, total, page, totalPages }`
- 🌐 `GET /movies/meta/facets` → `{ genres: [{name,count}], allGenres, years }`
- 🌐 `GET /movies/meta/random?genre=A,B&count=N` → `{ data }` (first item is the winner)
- 🌐 `GET /movies/:id` → film plus `distribution` (scores 1–10), `related`, and `mine` when signed in
- 🌐 `GET /movies/:id/reviews?sort=recent|helpful&page=` → public reviews with author, likes, `likedByMe`
- 🛡 `POST /movies`, `PUT /movies/:id`, `DELETE /movies/:id`

## Shelf
- 👤 `GET /watchlist` query: `status`, `favorite`, `sort` (`recent`, `rating`, `title`, `year`), `page`, `limit`
- 👤 `GET /watchlist/counts` → `{ all, plan, watching, watched, favorites }`
- 👤 `PUT /watchlist/:movieId` `{ status, rating?, review?, isPublic?, favorite?, notes?, watchedOn? }` (creates or updates)
- 👤 `DELETE /watchlist/:movieId`

Rules: `rating` (1–10), `review` and `watchedOn` are accepted only when `status` is `watched`.

## Reviews
- 👤 `POST /reviews/:id/like` toggles "helpful" (not on your own review) → `{ liked, likes }`

## Stats
- 👤 `GET /stats/me` → totals, genres, ratingDistribution, months, decades, directors, topRated
- 🌐 `GET /stats/community` → totals, topRated, mostListed, newest, recentReviews

## Admin
- 🛡 `GET /admin/overview`
- 🛡 `GET /admin/users?page=&limit=`
- 🛡 `DELETE /admin/reviews/:id` removes the review text, keeps the rating

## Status codes
`400` invalid input, `401` missing or bad token, `403` not allowed, `404` not found, `409` duplicate (email, film), `429` too many auth attempts.
