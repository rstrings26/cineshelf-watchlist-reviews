# CineShelf: Database Design (MongoDB)

Database `cineshelf`, three collections. Every collection has a strict `$jsonSchema` validator, so bad data is rejected by MongoDB itself and not only by the API.

## Collections

### `users`
| Field | Type | Notes |
|---|---|---|
| `_id` | ObjectId | |
| `name` | string 2–40 | |
| `email` | string | lower-cased, **unique index** |
| `passwordHash` | string | scrypt, random salt per user |
| `role` | `member` or `admin` | re-read from the database on each request |
| `createdAt` | date | |

### `movies` (the catalogue)
| Field | Type | Notes |
|---|---|---|
| `title`, `year` | string, int | unique together |
| `director`, `runtime`, `synopsis`, `posterUrl` | | poster must be http(s) |
| `genres` | array 1–5 strings | |
| `cast` | array ≤ 10 | |
| `ratingAvg`, `ratingCount` | number, int | **computed**, see below |
| `watchedCount`, `listCount`, `reviewCount` | int | **computed** |

### `watchlist` (one document per user per film)
| Field | Type | Notes |
|---|---|---|
| `userId`, `movieId` | ObjectId | **unique together**: a film can be on a shelf once |
| `status` | `plan`, `watching`, `watched` | |
| `rating` | int 1–10 | only allowed when `watched` |
| `review` | string ≤ 1500 | |
| `isPublic` | bool | private reviews are never returned to others |
| `favorite`, `notes`, `watchedOn` | | |
| `likes` | array of ObjectId | members who found the review helpful |
| `updatedAt` | date | |

## Why this shape

- **Shelf entries are their own collection.** A user can have hundreds of entries and a film thousands, so embedding them in either document would grow without bound. A separate collection keeps documents small and gives one natural unique key `(userId, movieId)`.
- **Reviews live inside the shelf entry.** A review always belongs to exactly one rating and one shelf entry, so a separate `reviews` collection would only add a join.
- **Computed pattern.** Rating average and counts are stored on the film and recomputed (`recomputeMovieStats`, an aggregation) whenever a shelf entry or film changes. Lists and rankings read one field instead of aggregating every time.
- **`likes` array** with `$addToSet` / `$pull` makes a vote idempotent and a toggle atomic.

## Indexes

| Collection | Index | Purpose |
|---|---|---|
| users | `{email}` unique | one account per email, fast login |
| movies | `{title, year}` unique | no duplicate films |
| movies | text on title (10), director (5), cast (5), synopsis (1) | weighted search; a regex fallback handles partial words |
| movies | `{genres, ratingAvg}` | genre filter sorted by rating |
| movies | `{ratingAvg, ratingCount}` | top-rated ranking |
| movies | `{listCount, ratingAvg}` | popularity sort |
| movies | `{year}` | newest/oldest sort |
| watchlist | `{userId, movieId}` unique | one entry per user and film, shelf lookups |
| watchlist | `{userId, status, updatedAt}` | shelf tabs sorted by recent |
| watchlist | `{movieId, updatedAt}` **partial** (public reviews only) | film page review list; the index stays small |

## Aggregation pipelines used

- `recomputeMovieStats`: `$match` the film's entries, `$group` for count, average and counts per status.
- Film page: rating distribution (`$group` by rating), related films (shared genres).
- Reviews list: `$match` public reviews, `$lookup` the author, sort by recent or by `$size` of likes.
- Personal stats (`/stats/me`): one `$facet` with totals, genres (`$unwind`), rating spread, months, decades and directors (`$lookup` to movies).
- Community stats: top rated, most listed, newest, recent reviews.
- Random film for the reel: `$match` genre, `$sample`.

## Integrity rules enforced in the database

- Unique indexes (email, title+year, user+film).
- `$jsonSchema` validators with `validationLevel: strict` (types, ranges, lengths, enums).
- Deleting a film removes its shelf entries; deleting a review (moderation) keeps the rating.
