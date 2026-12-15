# CineShelf: Movie Watchlist & Reviews

**Group:** Abdul Rafeh Bin Ahmed (01-134232-007) and Hunaina Ayaz (01-134232-195)
**Class:** BS(CS), Section 7B
**Assigned starting point:** Movie Watchlist & Reviews (Entertainment): browse a personal movie list, track watched titles, write ratings and reviews.

The assignment gives only a starting point. This document is where we decide the problem, requirements, roles, features, scope and expected outcomes ourselves.

---

## 1. Problem we identified

People keep their movie lists in too many places: a notes app for "to watch", memory for "what I watched", and scattered opinions in group chats. Three problems follow:

1. **Nothing is in one place.** A person cannot see what they plan to watch, what they are watching and what they have finished.
2. **Opinions are lost.** A rating or a thought written right after a film is rarely saved, so it cannot guide the next choice.
3. **Choosing is hard.** Picking something to watch means searching several sites. There is no sense of "what is good, according to people like me".

## 2. Idea

**CineShelf** is a web app with a shared catalogue of films and a private shelf for every user. A user moves a film through three states, *Plan to watch*, *Watching* and *Watched*, and, once watched, adds a 1 to 10 rating and an optional review that can be public. The app turns that activity into personal statistics and community rankings.

## 3. Objectives

| # | Objective | How we measure it |
|---|---|---|
| O1 | One place to track a film from "want to see" to "finished" | A film can be added, moved between three states and removed |
| O2 | Capture ratings and reviews at the moment of watching | One rating and one review per user per film, stored and editable |
| O3 | Help users choose | Search, filter and sort the catalogue by genre, year, rating and popularity |
| O4 | Show users their own habits | A statistics page built from the user's data |
| O5 | Show what the community thinks | Average rating, rating spread and public reviews on every film |
| O6 | Keep the catalogue healthy | An admin role that manages films and removes inappropriate reviews |
| O7 | Demonstrate sound MongoDB design | Validation, indexes, aggregation pipelines and a computed pattern, documented in `docs/DATABASE-DESIGN.md` |

## 4. Users and roles

| Role | Who | Can do |
|---|---|---|
| **Visitor** | Not signed in | Browse and search the catalogue, read film pages, rating spread and public reviews, see community rankings |
| **Member** | Registered user | Everything a visitor can, plus keep a personal watchlist, rate, review, mark favourites, like other people's reviews, view personal statistics |
| **Admin** | Maintainer | Everything a member can, plus add, edit and delete films, remove reviews that break the rules, see site totals and the user list |

## 5. Functional requirements

**Accounts**
- FR1. A visitor can register with a name, email and password, and sign in and out.
- FR2. Passwords are never stored in plain text.

**Catalogue**
- FR3. Anyone can list films, 12 per page by default.
- FR4. Anyone can search by title, director or cast member.
- FR5. Films can be filtered by genre, release year and minimum rating, and sorted by popularity, rating, newest, oldest or title.
- FR6. Each film has a page with synopsis, cast, runtime, average rating, rating spread, community reviews and related films.

**Watchlist**
- FR7. A member can add a film in one click and set its status to plan, watching or watched.
- FR8. A member can rate a watched film from 1 to 10, write a review, choose whether it is public, set the date watched, mark it as a favourite and keep a private note.
- FR9. A member can filter their watchlist by status or favourites, sort it, and remove entries.

**Reviews**
- FR10. A film page shows public reviews, newest first or most helpful first.
- FR11. A member can mark another member's review as helpful (once, and not their own).

**Statistics**
- FR12. A member sees films watched, hours watched, average rating, favourites, top genres, rating distribution, films watched per month, favourite decades and directors.
- FR13. The home page shows the top-rated films, the most-watchlisted films and the latest community reviews.

**Administration**
- FR14. An admin can create, edit and delete films.
- FR15. An admin can remove a review.
- FR16. An admin can see site totals and the list of users.

## 6. Non-functional requirements

- **Security:** salted password hashing (scrypt), signed tokens, role checks on the server, input validation, no raw query objects accepted from the client, login attempts rate-limited.
- **Data integrity:** schema validation inside MongoDB itself, plus unique indexes (one account per email, one entry per user per film).
- **Performance:** every list the interface shows is served by an index. The rating shown on a film is stored on the film (computed pattern) so lists do not recompute it.
- **Usability:** works on phones and desktops, keyboard-friendly forms, clear error messages.
- **Maintainability:** small modules, automated API tests, one-command start-up.

## 7. Scope

**In scope:** everything in sections 4 and 5, a seeded catalogue of 48 films, demo accounts, automated tests, documentation.

**Out of scope (and why):**
- Streaming or playing films (not a legal or technical goal of this project).
- Importing from external movie services (keeps the project self-contained and runnable offline).
- Email verification and password reset (needs a mail server; passwords are hashed and tokens expire).
- Social features beyond "helpful" votes, such as following or comments.

**Stretch ideas if time allows:** recommendations based on genres a member rates highly; shared lists between two users.

## 8. Expected outcomes

1. A working web application: MongoDB database, REST API and browser interface, started with one script.
2. A database design that shows reasoned use of validation, indexing, aggregation and denormalisation.
3. A test suite that exercises registration, permissions, the watchlist and statistics.
4. Documentation: this proposal, `DATABASE-DESIGN.md`, `API.md`, and a README with setup steps.

## 9. Technology

| Layer | Choice | Reason |
|---|---|---|
| Database | MongoDB 9 | Required by the assignment; flexible film documents and strong aggregation |
| Backend | Node.js 22, Express 4, official `mongodb` driver | Same stack the group already knows; no ORM hiding the queries |
| Frontend | HTML, CSS and vanilla JavaScript (single-page, hash routing) | "Create your own frontend": no framework, so every line is ours |
| Auth | scrypt password hashes, signed JWT | Standard and easy to explain |
| Tests | Node's built-in test runner | No extra dependencies |
