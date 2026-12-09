# Rewrite: Laravel for Go

**Status:** in progress · **Decided:** 2026-12-09

bzCommerce is being rebuilt from scratch on [Laravel for Go](https://laravel.com/go)
(v0.3.0, beta). The old Go JSON API + Next.js + `html/template` code is kept at the
`legacy` tag. It isn't deployed anywhere, so there's no data to migrate and no need
for a page-by-page cutover.

This replaces the earlier plan (gonertia + scs + minio-go on top of the old code):
Laravel Go has Inertia with SSR, sessions, auth, CSRF, validation, S3 storage,
migrations and queues built in.

## What carries over from `legacy`

- **React page components** (`frontend/src/pages/**` and `frontend/src/components/`, React 19 + Tailwind v4): about
  10 storefront pages and 24 admin CRUD pages. Port them as Inertia pages under
  `resources/js/pages/`, replacing `authFetch`/client-side fetching with props.
- **Domain rules:** cart, checkout, orders, shipping and payment options, variants
  and stock. Read them from `backend/*.go` and `backend/sql/queries/*.sql` and
  re-implement them as models and services.
- **Schema shape:** `backend/sql/schema/` is the reference for the new migrations.
  Rewrite it as Laravel Go migrations and models rather than porting goose/sqlc.

## What gets dropped

- JWT/refresh-token auth, along with its known bugs: logout didn't revoke tokens,
  `is_admin` was read from the JWT, refresh tokens were stored in plaintext, and
  cookie flags were wrong. Use framework auth with database sessions instead.
- The JSON API, except where a page genuinely needs XHR (probably cart mutations).
- Cloudinary: use an S3-compatible bucket (Railway) through framework storage. Store
  object keys, not absolute URLs.
- The `html/template` layer and the Next.js app.

## Decisions kept from the earlier plan

- SSR for the storefront only (home, category, product, checkout). Admin renders
  client-side.
- The cart summary is a shared Inertia prop, so the badge and pages read from one
  source.
- The SSR entry must not import admin pages or code that touches `window`.

## Order of work

1. ~~Scaffold, Postgres, health check~~
2. Schema: migrations, models and factories for categories, products, variants,
   countries, shipping and payment options, carts, orders and addresses.
3. Auth: register, login, logout, admin policy.
4. Storefront read pages (home, category, product) with SSR on.
5. Cart and checkout, then orders and the account page.
6. Admin CRUD (bulk port), including uploads to the bucket.
7. Deploy: Railway service for the Go app plus the Node SSR process; CI with
   `go test ./...` and `npm run check`.

## Notes

- Laravel Go is pre-1.0. Pin `go.laravel.com` and expect breaking changes between
  minor versions. The `upgrading-laravel-go` skill in `.agents/skills/` covers
  upgrades.
- The module is named `app`, so imports look like `app/models`.
