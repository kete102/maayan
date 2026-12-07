# Maayan — AGENTS.md

## Stack

- **Next.js 16** App Router, React 19, TypeScript (strict)
- **pnpm** (has `pnpm-lock.yaml`; `pnpm-workspace.yaml` only allows `sharp` builds)
- **Tailwind CSS 4** — uses `@import 'tailwindcss'` + `@theme inline` + `@custom-variant dark` (no old `@tailwind` directives)
- **pnpm** for all package management
- **Motion** for scroll-aware header behavior and reduced-motion-aware section reveals

## Commands

| Command      | Notes                                         |
| ------------ | --------------------------------------------- |
| `pnpm dev`   | Next.js dev server                            |
| `pnpm build` | Production build, including TypeScript checks |
| `pnpm start` | Production server                             |
| `pnpm lint`  | ESLint                                        |

Run `pnpm test` for Vitest, `pnpm test:db:all` for database and concurrency tests, and `pnpm typecheck` for a standalone typecheck. Prettier is installed; run `pnpm exec prettier` directly if needed. Database tests require an isolated local database: existing fixture IDs and unrelated orders can cause failures.

## Environment configuration

Use [`.env.example`](.env.example) as the application settings checklist. See [environment setup](docs/launch-operations.md#environment-setup) for local and deployment instructions. Application code reads validated public settings from `config/env/client.ts` and feature-specific server settings through getters in `config/env/server.ts`. Keep the template in sync with both files.

## Architecture

- Single-package Next.js app under `/app` (Spanish-language e-commerce for premium Bibles)
- Products live in the Supabase `products` table; the storefront reads `origen` through `lib/storefront-product.ts` and a public RPC using the publishable key. The RPC subtracts active reservations from available stock; checkout remains authoritative. Prices are EUR cents, formatted with `lib/money.ts`.
- Cart is client-side: `CartProvider` (context) wraps the root layout, persists to localStorage key `maayan_cart_v2`, and holds the DB `Product` shape; `useCart()` throws if used outside it
- Checkout services, transactional webhook processing, manual reconciliation, an order email outbox, and a guest checkout frontend are in progress. There is no purchase recovery: each open checkout page keeps one in-memory attempt id, and customers with problems are pointed to info@maayan.shop (the old recovery tables are dropped by migration `20261201170000`, to be applied after the release). Stripe and Resend end-to-end flows and automated worker scheduling are not verified. Do not enable real payments until launch checks pass and the business owner approves.
- The launch time controls the sales landing and new checkout orders in all environments; there is no checkout environment kill switch. Opening sales closes new waitlist registrations, but never gates webhooks or existing notification workers. Merging and deploying after the launch time opens sales without a separate switch.
- Server components by default; `'use client'` only on interactive components such as `standalone-header`, `cart/cart-provider`, `cart/cart-drawer`, `cart/cart-page-client`, `home/product-purchase`, and `motion/reveal`
- Path alias `@/*` → project root
- Railway jobs run as one-shot `pnpm worker:*` commands, separate from the storefront. See [worker scheduling readiness](docs/checkout-launch-status.md#worker-scheduling-readiness) for the waitlist handoff and unscheduled checkout jobs.

## Supabase

- The public client requires `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. Privileged server operations also require `SUPABASE_SECRET_KEY`. Never commit key values.
- Local stack: `pnpm exec supabase start`; migrations in `supabase/migrations`, seed in `supabase/seed.sql`
- Regenerate DB types: `pnpm db:types` (always generate from local migrations; do not hand-edit `lib/database.types.ts`)
- Database integration tests use pgTAP in `supabase/tests`; run with `pnpm exec supabase test db --local`
- Order and stock-reservation statuses are runtime constants/types in `lib/order-status.ts`, mirrored by PostgreSQL CHECK constraints; update both when statuses change, and verify database behavior with pgTAP
- The remote project is linked: never run `db reset --linked` or `db push` without explicit approval

## Key conventions

- **CSS**: Tailwind 4 theme tokens in `globals.css`; parchment, haze, mist, truffle, and ink palette with semantic tokens; `dark-surface` and `glass` utilities; `cn()` from `lib/utils.ts` for class merging
- **Fonts**: Cormorant Garamond (serif: headings, quotes, countdown; weights 300–500 + italic) and DM Sans (sans: body, labels, UI) via `next/font` CSS variables. Serif `type-*` sizes run ~15% larger to offset Cormorant's small x-height; use `lining-nums` for figures
- **Language**: Spanish (`es`) in `<html lang="es">`; prices formatted with `es-ES` locale
- **Theme**: parchment-based light default with scoped `dark-surface` sections; no theme toggle
- **Icons**: `lucide-react`
- **Button variants**: local `Button` component with `default`, `outline`, `solid`, and `glass` variants

## Gotchas

- Order emails are queued transactionally, but the worker is not scheduled. Resend idempotency expires after 24 hours; ambiguous attempts stop after 23 hours and require manual review. Provider acceptance is not proof of delivery.
- The webhook and reconciliation use transactional processing, but real Stripe test events, automated worker scheduling, and the full checkout remain unverified. Do not treat the shop as launch-ready.
- Some database tests assume a clean database; never reset or delete preexisting data just to make tests pass.
- `/images/bible-navy-leather.png` is a known provisional product image and is intentionally suppressed; obtain a real approved image and confirm production product details before sales.
- Cart drawer scroll lock uses `document.body.style.overflow` directly
