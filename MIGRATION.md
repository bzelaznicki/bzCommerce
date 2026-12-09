# Rewrite guide: bzCommerce on Laravel for Go

**Status:** in progress · **Started:** 2026-12-09 · **Framework:** `go.laravel.com` v0.3.0 (beta)

This is a step-by-step guide for rebuilding bzCommerce by hand. The old Go API +
Next.js code is kept at the `legacy` tag as reference. It isn't deployed anywhere,
so there's no data to migrate and nothing has to stay working between steps.

Work is tracked in Linear: project **bzCommerce (Laravel Go Rewrite)**, with one milestone per phase
(M0–M7) and one issue per PR (BZ-235 to BZ-271).

Each phase lists what to build, where the old behaviour lives, which framework docs
to read first, and how to tell it's done. Tick the boxes as you go.

## How to read the references

- **Legacy code:** `git show legacy:<path>` or browse `tree/legacy` on GitHub.
  - Schema: `backend/sql/schema/*.sql`
  - Queries: `backend/sql/queries/*.sql`
  - Handlers: `backend/handler_api_*.go`
  - Pages: `frontend/src/pages/**`, `frontend/src/components/**`
- **Framework docs** for the exact installed version, as Markdown:
  `$(go list -m -f '{{.Dir}}' go.laravel.com)/docs/<name>.md`
  (currently `~/go/pkg/mod/go.laravel.com@v0.3.0/docs/`). Where this guide says
  `docs/schema.md`, it means that folder.
- **Conventions** for this repo are in `AGENTS.md`. The ones that shape everything:
  - Handlers use CRUD verbs (`Index`, `Show`, `Create`, `Store`, `Edit`, `Update`, `Destroy`).
  - An action that doesn't fit those verbs gets its own small handler package
    (for example `handlers/admin/countrystatus` with `Update`), not a custom verb.
  - Tests are HTTP feature tests in `tests/feature/`.

Never port an API from Laravel PHP from memory. Laravel for Go is a different
codebase, so check `docs/` first.

---

## Decisions (settled 2026-12-09)

| # | Question | Decision | Notes |
|---|---|---|---|
| D1 | Primary keys | **ULID everywhere.** `table.ULID("id").Primary()`, `table.ForeignULID("x_id")` for references, and model `ID string` tagged `db:",ulid"` (generated on create; `docs/models.md`, "Primary keys"). | Short, sortable by creation time, and unguessable (80 random bits), so orders need no separate public ID. Stored as `char(26)`. **Gotcha:** the framework's `session.CreateTable` creates `sessions.user_id` as a **bigint**, and the database session store writes the user's ID into it. Don't call `session.CreateTable`. Create the `sessions` table yourself with the same columns (`go.laravel.com/session/migration.go`) but `table.ULID("user_id").Nullable().Index()`. No other framework table references users. |
| D2 | Money | **`numeric.Decimal`** in Go, `table.Decimal(name, 10, 2)` columns | Legacy used `float64`. Decimal has `Add`/`Sub`/`Mul`/`Round`/`Cmp` and **serializes to JSON as a string** (`"19.99"`), so React formats prices from strings. |
| D3 | Guest cart | **Cart ID in the session**; `carts.user_id` nullable. On login, merge the guest cart into the user's open cart by **summing quantities**. Cap each at stock and flash a message if anything was capped. | Login regenerates the session ID but keeps session data (`docs/session.md`), so the guest cart ID is still there to merge. |
| D4 | Price at checkout | **Live variant price**, not the price saved when the item was added | Legacy charged the snapshot price. Carts store no prices. The checkout form posts the `expected_total` it displayed, and `Store` recalculates it from live prices under lock. On a mismatch, nothing is written and the customer is sent back with a "prices changed" notice (Phase 4). Item prices are frozen only on `order_items`. |
| D5 | JSON API | **None for now.** Cart actions are Inertia form posts plus a shared `cart` prop. | Cheap to add in `routes/api.go` if something needs it later. |
| D6 | Payments | **Out of scope for now.** Keep `payment_options` as manual methods and `payment_status` on orders. | Stripe is the likely provider later. `payment_status` is already there for it. |

---

## Phase 0: Tooling ✅ mostly done

- [x] Scaffold, Postgres database `bzcommerce`, starter migrations, `/up` health check
- [x] Put the CLI on your PATH: `fish_add_path ~/.laravel/bin`
- [ ] Skim `docs/structure.md`, `docs/routing.md`, `docs/handlers.md`, `docs/inertia.md`
- [ ] Delete the welcome page (`handlers/welcome`, `resources/js/pages/Welcome.tsx`,
      `resources/js/welcome/`, `tests/feature/welcome_test.go`) once you have a real
      home page, not before. It's a working example of the patterns.
- [ ] Add CI now, so every later phase is checked: a GitHub Actions workflow with a
      `postgres` service that runs `go vet ./...`, `go test ./...`, `pnpm install --frozen-lockfile`,
      `pnpm run types:check` and `pnpm run check`.

- [ ] Merge `rewrite/laravel-go` into `main` once CI is green (first suspend any service that auto-deploys from `main`: the legacy app deployed to Render). After that, use one short-lived branch per Linear issue.

**Done when:** CI is green and the rewrite is on `main`.

---

## Phase 1: Schema, models, factories, seeders

Port the *final* legacy schema (the state after all 21 migrations), not each
migration. Write one migration per table group. Read `docs/migrations.md`,
`docs/schema.md`, `docs/models.md`, `docs/model-relationships.md`,
`docs/factories.md` and `docs/seeding.md` first.

### Tables

| Table | Columns (final legacy state, adjusted for D1/D2) | Notes |
|---|---|---|
| `users` (edit the scaffolded migration) | `table.ULID("id").Primary()` instead of `table.ID()`, plus `is_admin bool default false`, `is_active bool default true`, `disabled_at timestamp null` | Keep the framework's `name`/`password`. Legacy `full_name`/`password_hash` map onto them. Nothing real has been migrated yet, so edit `0001_01_01_000000_create_users_table.go` in place and run `laravel migrate:fresh`. In the same file, replace `session.CreateTable` (see D1), and change `models.User` to `ID string` with `db:",ulid"` and an `AuthIdentifier` that returns it. |
| `categories` | `name`, `slug` unique, `description` text null, `parent_id` → categories **null on delete** | Self-referencing tree. |
| `products` | `category_id` → categories **restrict on delete**, `name`, `slug` unique, `image_key` null, `description` text null | `image_url` becomes `image_key` (see Phase 6). |
| `product_variants` | `product_id` → products cascade, `sku` unique, `price decimal(10,2)`, `stock_quantity int default 0`, `image_key` null, `variant_name` null | Add a check constraint `stock_quantity >= 0` (`docs/schema.md`, "Check constraints"). It backs up the stock logic in Phase 4. |
| `countries` | `name`, `iso_code char(2)` unique, `is_active` default true, `sort_order int` | Legacy seeded 26 countries in a migration. Put them in a **seeder** instead. |
| `shipping_options` | `name`, `description` null, `price decimal(10,2)`, `estimated_days` text, `sort_order int`, `is_active` | |
| `payment_options` | `name`, `description` null, `is_active`, `sort_order int` | |
| `user_addresses` | `user_id` cascade, `name`, `address`, `city`, `postal_code`, `country_id` → countries **restrict**, `phone`, `is_shipping`, `is_shipping_default`, `is_billing`, `is_billing_default` | Legacy had partial unique indexes ("one default per user"). If `docs/schema.md` has no partial-index support, run the raw `CREATE UNIQUE INDEX ... WHERE` in the migration (`docs/database.md`, "Running insert, update, and delete statements"). |
| `carts` | `user_id` null → users cascade, `status` enum `new/abandoned/completed` | |
| `cart_items` | `id`, `cart_id` cascade, `product_variant_id` cascade, `quantity int` (check > 0); **unique(cart_id, product_variant_id)** | Legacy used a composite primary key. A plain `id` plus a unique index is easier with models. **No price column:** carts always show live prices, and checkout compares totals (D4). Legacy's `price_per_item` was the source of the stale-price bug. |
| `orders` | `user_id` null → users **null on delete**, `status` enum `pending/paid/processing/shipped/cancelled/refunded`, `payment_status` enum `pending/paid/failed/refunded`, `customer_email`, `shipping_*` (name, address, city, postal_code, phone, `shipping_country_id` → countries restrict), `billing_*` (same, `billing_country_id`), `shipping_option_id` → shipping_options restrict, `shipping_price decimal`, `payment_option_id` → payment_options restrict, `subtotal decimal`, `total_price decimal`; indexes on `user_id` and `status` | Legacy cascade-deleted orders with the user. Keep orders and null the user out. Legacy also nulled the shipping/payment option on delete, but the columns were NOT NULL, so that combination was broken. Use restrict. |
| `order_items` | `order_id` cascade, `product_variant_id` → variants **null on delete**, plus a snapshot: `product_name`, `variant_name`, `sku`, `quantity`, `price_per_item`, `total_price` | Legacy order items pointed at live variants only, so deleting a variant destroyed order history. Snapshot the item instead. |

Drop entirely: `refresh_tokens`, every `updated_at` trigger (models maintain
timestamps), and the `uuid-ossp` extension.

### Steps

- [ ] Generate migrations (`docs/migrations.md`, "Generating migrations") and register them in `database/migrations/migrations.go`
- [ ] Models in `models/`: `Category` (parent/children), `Product` (category, variants), `ProductVariant`, `Country`, `ShippingOption`, `PaymentOption`, `UserAddress`, `Cart` (items), `CartItem` (variant), `Order` (items, user, countries, options), `OrderItem`. Enum columns: `docs/models.md`, "Enum columns".
- [ ] Add `IsAdmin`, `IsActive`, `DisabledAt` to `models.User`
- [ ] Factories for every model (`docs/factories.md`), including states such as `admin`, `inactive`, `outOfStock`
- [ ] Seeders: `CountrySeeder` (the 26 legacy countries), plus a `DemoSeeder` with categories, products, variants, shipping and payment options, and an admin user. Run with `laravel db:seed`.
- [ ] `laravel migrate:fresh` then seed. Check the result in `psql`.

**Done when:** `laravel migrate:fresh && laravel db:seed` works, and a test can
create one of each model with its factory and load its relationships.

---

## Phase 2: Authentication and admin access

Read `docs/authentication.md`, `docs/authorization.md`, `docs/validation.md`,
`docs/rate-limiting.md`, `docs/session.md` and `docs/csrf.md`. Legacy reference:
`handler_api_login.go`, `handler_api_register.go`, `middleware*.go`.

The scaffold already has the `auth.Session` middleware but **no** login or register
pages.

- [ ] `handlers/register` (`Create`, `Store`): validate name, email (unique), password (confirmed, min length). Hash with the framework, log the user in, and redirect.
- [ ] `handlers/session` (`Create` = login form, `Store` = log in, `Destroy` = log out). Use "Attempting a login" and "Throttling login attempts".
- [ ] Refuse a login when `is_active = false`. Also make the session middleware's user lookup reject inactive users, so disabling a user ends their current sessions (`docs/authentication.md`, "Finding users yourself").
- [ ] Guest-only and auth-only route groups ("Redirecting guests", "Pages for guests only")
- [ ] An admin check that reads `is_admin` from the **database user**, not from anything cached in the session. Fixes the legacy bug where the flag came from the JWT. Options: a policy with "Allowing administrators everything", or a small middleware on the `/admin` route group.
- [ ] Share `auth.user` (id, name, email, is_admin) as an Inertia prop in `bootstrap/app.go` → `share`
- [ ] Pages: `Auth/Login.tsx`, `Auth/Register.tsx`, ported from `frontend/src/pages/login.tsx` and `register.tsx` using Inertia `useForm`

**Tests:**
- Register, then you're logged in
- Duplicate email is rejected
- Wrong password fails
- Inactive user can't log in
- Logout ends the session
- A non-admin gets 403 on `/admin`
- Demoting an admin takes effect on their next request
- Login is throttled after N attempts

**Done when:** those tests pass.

---

## Phase 3: Storefront read pages (SSR on)

Read `docs/inertia.md` ("Rendering pages", "Shared data", "Server-side rendering"),
`docs/pagination.md` ("Rendering links with Inertia") and `docs/head.md`. Legacy
reference: `handler_api_products.go`, `handler_api_category.go`,
`queries/products.sql` (`ListProductsByCategoryRecursive`),
`queries/categories.sql` (`GetCategoryPathByID`), and `pages/index.tsx`,
`category/[slug].tsx`, `product/[slug].tsx`.

- [ ] Layout component: header with category nav (shared prop or per page), cart badge (filled in Phase 4), login/account links
- [ ] `handlers/home` `Show`: featured or latest products
- [ ] `handlers/categories` `Show` by slug: paginated products **including subcategories** (the legacy recursive CTE; port it with a raw query or a recursive helper), plus breadcrumbs from the category path
- [ ] `handlers/products` `Show` by slug: product, variants, price range, stock per variant
- [ ] 404 for unknown slugs (route model binding: `docs/models.md`, "Finding a model from a route")
- [ ] Page titles and meta via `docs/head.md`. SEO is the reason for SSR.
- [ ] Turn on SSR: `INERTIA_SSR=true`, `pnpm run build:ssr`, `pnpm run ssr`. View source and confirm the HTML contains the product name. Keep admin pages and `window`-touching code out of the SSR entry.
- [ ] Delete the welcome page now

**Tests:**
- Each page renders the right Inertia component and props (`AssertInertia`, `AssertProp`)
- The category page includes products from child categories
- An unknown slug returns 404

---

## Phase 4: Cart and checkout

This phase is the core of the shop, and most of the legacy bugs are here. Read
`docs/database.md` ("Transactions"), `docs/queries.md` ("Pessimistic locking",
"Updates"), `docs/models.md` ("Incrementing a column") and `docs/validation.md`
("Database records"). Legacy reference: `handler_api_carts.go`,
`handler_api_checkout.go`, `cart_helpers.go`, `queries/carts.sql`,
`pages/checkout/index.tsx`, `order-success.tsx`.

### Cart

- [ ] A `services/cart` (or `models` methods) with `Current(r)`. It finds the cart from the session for guests or by `user_id` for users, with status `new`, and creates one lazily on the first add.
- [ ] **Merge on login:** when a guest with a cart logs in, move its items into the user's open cart, summing quantities, and mark the guest cart `abandoned`. Legacy never handled this and silently dropped the cart instead (`handleApiGetCart` cleared the cookie when owners didn't match).
- [ ] `handlers/cart/items`: `Store` (add), `Update` (set quantity; 0 removes), `Destroy`. Validate that the variant exists and that the **resulting total quantity** is within stock. Legacy only checked the quantity being added, and didn't check stock on update at all.
- [ ] Shared prop `cart` with item count and subtotal, read lazily so pages that don't show it don't pay for it. The UI refreshes it with `router.reload({ only: ['cart'] })` or the redirect after a post.
- [ ] `handlers/cart` `Show`: a full cart page, or a drawer if the legacy UI had one

### Checkout

- [ ] `handlers/checkout` `Create`: form with active countries, shipping options and payment options (ordered by `sort_order`). Prefill from the user's default addresses when logged in. Show line totals and the order total computed from **live** prices for the selected shipping option. Pass the total **for each shipping option** as a prop (shipping option ID → total string), so picking an option just looks up its total and the client never does decimal math. The form sends the displayed total back as a hidden `expected_total` field. One Go function computes totals for both `Create` and `Store`.
- [ ] `Store`: validate the address fields and `expected_total` (decimal). Countries, shipping and payment options must exist **and be active**. Email is required for guests; logged-in users' email comes from their account.
- [ ] Inside one `db.Transaction`:
  1. Load the cart's variants with `LockForUpdate`, so their prices and stock can't change until commit.
  2. Compute the total from those live prices plus the shipping option's price, all in `numeric.Decimal` (D4). If it doesn't `Cmp`-equal `expected_total`, return a `ErrPricesChanged` sentinel. Nothing has been written, so the rollback loses nothing. The handler redirects back to checkout with a "prices changed, please review" flash, and the page reloads with the new prices.
  3. Check stock for each item (you hold the lock, so a plain comparison is safe) and decrement it. Any shortfall returns an error naming the SKU.
  4. Create the order and its `order_items` snapshots (name, SKU, price at purchase)
  5. Mark the cart `completed`
- [ ] An empty cart redirects back with an error. An out-of-stock item fails the whole order with a message naming the SKU. A price change redirects back with the notice and creates no order.
- [ ] Redirect to `/orders/{order}`, the order confirmation page, keyed by the order ULID. Guests can view it only if the order ID is stored in their session. Users can view their own orders.
- [ ] Queue an order-confirmation email (`docs/mail.md`, `docs/queues.md`). `MAIL_MAILER=log` is fine for now.

**Tests:**
- Guest add → checkout → order created, stock reduced, cart completed
- Logged-in checkout uses the account email
- Inactive country or shipping option is rejected
- Insufficient stock rolls back everything (stock is unchanged, no order is created)
- Cart merge on login
- Submitting with a stale `expected_total` (the variant or shipping price changed after the page loaded) redirects back with the notice and creates no order, with stock unchanged. Resubmitting with the new total succeeds and charges the new price.
- Another guest can't see someone else's order
- The confirmation email is queued (`queuetest` / `mailtest` fakes)

---

## Phase 5: Account

Legacy reference: `handler_api_account.go`, `queries/users_addresses.sql`,
`pages/account.tsx`.

- [ ] `handlers/account` `Show`: profile and order history (paginated)
- [ ] Profile update and password change (`docs/authentication.md`, "Changing a password"; `docs/validation.md`, "Current password")
- [ ] `handlers/account/addresses`: CRUD with "set default shipping/billing". Clear the old default and set the new one in one transaction, so the unique index never trips.
- [ ] Optional: password reset (`docs/passwords.md`). Legacy didn't have it.
- [ ] Policy: users see and edit only their own addresses and orders (`docs/authorization.md`)

**Tests:** ownership (403 on someone else's address or order), default switching, password change.

---

## Phase 6: Admin

The largest phase, but mostly repetition. All routes sit under `/admin` behind the
admin check from Phase 2. Admin pages render client-side (not in the SSR entry).
Legacy reference: `router_api_admin.go` (the full route list), `handler_api_admin_*.go`,
and `frontend/src/pages/admin/**`.

Build the shared pieces first, so the remaining resources are copy-and-adapt:

- [ ] Admin layout with a sidebar
- [ ] A table component with pagination links, search and filters in the query string (`docs/validation.md` → query structs `r.Query`, `docs/pagination.md`)
- [ ] Form components on `useForm` with validation errors
- [ ] Flash messages through the existing `status` shared prop

### Resources (handler packages under `handlers/admin/`)

| Resource | Verbs | Extra handler packages (per AGENTS.md) | Legacy page |
|---|---|---|---|
| Dashboard | `Show` | | `admin/index.tsx` |
| Categories | full CRUD | | `admin/categories/*`. Block deleting a category that has products (restrict FK, so show a friendly error). |
| Products | full CRUD | | `admin/products/*` |
| Variants (nested under product) | full CRUD | | `admin/products/[productId]/variants/*` |
| Countries | full CRUD | `countrystatus` `Update` (the toggle) | `admin/countries/*` |
| Shipping methods | full CRUD | `shippingoptionstatus` `Update` | `admin/shipping-methods/*` |
| Payment methods | full CRUD | `paymentoptionstatus` `Update` | Legacy had the queries but **no admin page**. New. |
| Users | `Index`, `Show`, `Edit`, `Update`, `Destroy` | `userstatus` (`Store` = enable, `Destroy` = disable, sets `disabled_at`), `userpassword` `Update` | `admin/users/*` |
| Orders | `Index` (search by email/name, filter by status: legacy `ListOrders`), `Show` | `orderstatus` `Update` (legacy had the query, no UI) | `admin/orders/*` |

### Image uploads

Read `docs/filesystem.md` ("S3-compatible disks", "File uploads", "File URLs").

- [ ] Configure an S3 disk for the Railway bucket. Use the local disk in development, and a fake in tests.
- [ ] Product and variant forms post the file with the form (multipart via `useForm`). The handler stores it and saves the **object key** in `image_key`.
- [ ] Build URLs at render time from the disk (`File URLs`, or `Temporary URLs` if the bucket is private)
- [ ] Delete the old object when an image is replaced or its product is deleted

**Tests per resource:**
- A non-admin is blocked
- Validation errors are returned
- Create, update and delete each work
- Toggles work
- Uploads land on the fake disk

Don't test the framework itself, only your rules.

---

## Phase 7: Deploy

Read `docs/deployment.md` and `docs/queues.md` ("Running workers in production").

- [ ] Build: `pnpm install --frozen-lockfile && pnpm run build:ssr && go build -o app .`
- [ ] Processes: the Go app (`./app`), the SSR server (`node bootstrap/ssr/app.js`), and a queue worker (`./app queue:work`). On Railway: either one service with a small process manager, or separate services built from the same repo with different start commands.
- [ ] Env: `APP_ENV=production`, `APP_DEBUG=false`, `APP_KEY`, `DATABASE_URL`, `INERTIA_SSR=true`, bucket credentials, mail settings. Run `laravel migrate` on deploy.
- [ ] Health check on `/up`

**Done when:** a guest can buy something on the deployed site and an admin can see the order.

---

## Legacy bugs this rewrite fixes

Check each one has a test when you're done.

- [ ] Logout didn't revoke tokens; `is_admin` was trusted from the JWT; refresh tokens were stored in plaintext; cookie flags were wrong (all go away with session auth, Phase 2)
- [ ] Money as `float64` (D2)
- [ ] Stock checked against the added quantity only, and not at all on update (Phase 4)
- [ ] Snapshot price charged at checkout (D4)
- [ ] Guest cart silently dropped on login (Phase 4 merge)
- [ ] Order history destroyed by deleting a variant or user (Phase 1 snapshots and FKs)
- [ ] `ON DELETE SET NULL` on NOT NULL order columns (Phase 1)

## Keeping up with the framework

`go.laravel.com` is pre-1.0. Pin it in `go.mod`, and upgrade deliberately using
`docs/upgrade.md` (or the `upgrading-laravel-go` skill), with the full test suite as
the safety net.
