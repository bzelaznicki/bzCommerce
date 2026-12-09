# bzCommerce

An e-commerce app built with [Laravel for Go](https://laravel.com/go), Inertia, React, TypeScript and Tailwind.

The previous Go + Next.js version is kept at the [`legacy`](https://github.com/bzelaznicki/bzCommerce/tree/legacy) tag.

## Requirements

- Go 1.27+
- Node.js LTS and pnpm (`corepack enable` picks up the version pinned in `package.json`)
- PostgreSQL
- [Laravel CLI](https://laravel.com/go/docs/installation): `curl -fsSL https://laravel.com/install.sh | sh`

## Setup

```bash
cp .env.example .env
pnpm install
laravel key:generate   # or set APP_KEY in .env
createdb bzcommerce
laravel migrate
laravel dev            # app, queue worker and Vite on http://127.0.0.1:8000
```

## Tests

```bash
go test ./...          # needs PostgreSQL
pnpm run check         # lint, format, types
```

## Production

```bash
pnpm run build:ssr
go build -o app .
INERTIA_SSR=true ./app & node bootstrap/ssr/app.js
```

Health check: `GET /up`.
