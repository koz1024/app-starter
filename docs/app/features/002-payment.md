# 002. Payments (Stripe)

**Status:** DONE

Shipped with the kit in 2.2.0. An optional module: remove it as described under **Notes** if your app sells nothing.

## Today

Checked against the code as of 2026-12-14.

- Module `payment` (`src/modules/payment/`, `PaymentModule`), registered in `src/AppModule.ts`, depends on `auth` (`UserQuery` for payer emails) and `src/shared/crypto` (`SecretBox`).
- Models: `Provider`, `Product`, `Price`, `Charge`, `ChargeItem`, `ChargeEvent`, `ChargeRefund`, `Purchase`, `PaymentCustomer`, `ProductProviderRef`, `Subscription`.
- Every logged-in user can be both a **seller** (the `ownerId` of providers, products, prices, and of the charges and subscriptions made against them) and a **payer** (`payerId`, always an auth `User`).
- `src/main.ts` boots Nest with `rawBody: true`, so the webhook can verify Stripe's signature over the exact bytes.
- Nav: **Payments** (Products, Prices, Charges, Subscriptions, My purchases) and **Settings → Payment providers**.

## Story

**As a seller**, I want to connect my Stripe account, define products and prices (one-off or recurring, with countdowns, trials and add-ons), and see, refund and cancel what people bought, so that I can sell from the app.

**As a payer**, I want to buy a price through Stripe Checkout or with one click on a card I saved, and see and manage my purchases and subscriptions, so that I can pay and stay in control.

**As a developer of a feature**, I want to start a checkout or a one-click charge for a context of my own and hear when it is paid, so that my feature can sell without knowing Stripe.

## Acceptance criteria

### Keys

1. A seller connects a Stripe provider with a secret key and a webhook signing secret. Both are sealed together with `SecretBox` into `Provider.secret`; only `secretHint` (`••••` plus the key's last four characters) is kept in clear. No response, page or HTMX payload contains either key. Keys inside `config` are a `400`; `config` holds non-secret settings only.
2. On update, a key left blank or out keeps the stored one; a filled one replaces it (and the hint).
3. Every gateway call reads its keys through `ProviderCredentials.configFor`, the only place they are decrypted.

### Selling

4. Products, prices and providers are owner-scoped: another seller gets `404` on every route that takes an id and sees none in lists; an admin sees all. A product with prices can't be deleted (`409`).
5. Charges and subscriptions are listed and shown to their seller, with the payer's email. The seller refunds items of a paid charge (`POST /charges/:id/refund`; Stripe refusing is a `502` with its message) and cancels a subscription at period end or now.

### Buying

6. `POST /api/payments/checkout` (`authenticated`, body `{ priceId, addOnPriceIds? }`) starts a Stripe Checkout for the caller, sold by the price's owner, and answers `{ kind: 'redirect', redirectUrl, providerReference }`. Unknown price `404`; a product the caller already holds `409` "You already own this product". Stripe returns the payer to `/purchases?checkout=success|cancelled` on `PUBLIC_BASE_URL` (or the request's origin).
7. `POST /api/payments/one-click` (`authenticated`, body `{ priceId }`) charges the card the caller saved with that seller: `{ status: 'paid', chargeId }`, or `{ status: 'needs_checkout', reason }` with `no_saved_card`, `declined`, `authentication_required` or `error`. Owned: `409`.
8. A signed `checkout.session.completed` (or `payment_intent.succeeded`) webhook marks the charge paid and records one purchase per item for the payer, once, however often it is replayed. A bad signature is a `401` and changes nothing.
9. A `charge.refunded` webhook records the refund; a full refund revokes the purchases.
10. Subscriptions follow Stripe's webhooks: `invoice.paid` records a renewal charge, `invoice.payment_failed` marks it past due, `customer.subscription.updated|deleted` follow cancel-at-period-end and the end.
11. `/purchases` (`authenticated`) lists the caller's own purchases across every seller, on both render paths, with **Cancel subscription** (live subscriptions) and **Resume subscription** (set to cancel at period end), and a **Manage billing** link per seller that opens Stripe's billing portal, or says "No billing details yet". Another payer's subscription is a `404`.

### For other modules

12. `public.ts` exports `CheckoutService` and `OneClickChargeService` (with a `ChargeContext { type, id, metadata }` the caller owns and payment never interprets), `PurchaseQuery`, `PriceQuery`, `ProductQuery`, `ChargeQuery`, `SavedCardQuery`, `SubscriptionSelfService`, `BillingPortalService`, and the events `payment.charge.created|paid|failed|canceled|refunded` and `payment.subscription.started|renewed|payment_failed|canceled|ended`.

## Technical design

**Keys:** `Provider` has `config` (`@text`, settings), `secret` (`@text @input(none)`, the sealed `{ secretKey, webhookSecret }`) and `secretHint` (`@input(none)`); `toJSON()` leaves `secret` out. `ProviderCredentials` (`application/services/`) seals, opens, refuses keys in `config` and gives gateways `configFor(provider)`; every service that calls Stripe takes it as its last constructor argument. The webhook tries each Stripe provider's sealed webhook secret until one verifies.

**Entry points for payers:** `PayerService` (checkout, one click, the purchases list with `canCancel`/`canResume`, cancel/resume as the caller), `PayerApiController` (`/api/payments/*`), `MyPurchasesWebController` (`/purchases`), views `myPurchases.hbs` and `billingMissing.hbs`. A direct purchase's charge context is `{ type: 'direct', id: <payerId>, metadata: { priceId } }`, so a pending Checkout for the same items is reused.

**Routes:**

| Surface | Route | Role | Purpose |
| --- | --- | --- | --- |
| Web, API | `/providers`, `/api/providers` (CRUD) | `authenticated` / `owner` | Stripe accounts, keys write-only |
| Web, API | `/products`, `/api/products` (CRUD) | `authenticated` / `owner` | what is sold |
| Web, API | `/prices`, `/api/prices` (list, create, edit) | `authenticated` / `owner` | one-off or recurring prices of a product |
| Web, API | `GET /charges`, `GET /charges/:id`, `POST /charges/:id/refund` (and `/api/charges/…`) | `authenticated` / `owner` | the seller's charges, refunds |
| Web, API | `GET /subscriptions`, `GET /subscriptions/:id`, `POST /subscriptions/:id/cancel` (and `/api/subscriptions/…`) | `authenticated` / `owner` | the seller's subscriptions |
| API | `POST /api/payments/checkout`, `POST /api/payments/one-click` | `authenticated` | buy as the caller |
| Web | `GET /purchases`, `POST /purchases/subscriptions/:id/cancel|resume`, `GET /purchases/billing/:ownerId` | `authenticated` | the caller's purchases |
| API | `POST /api/webhooks/stripe` | `all` | Stripe's webhook, signature-checked |

**Config:** `SECRETS_KEY` (required before a provider is saved), `PUBLIC_BASE_URL` (Checkout and portal return URLs). In Stripe, point a webhook endpoint at `<PUBLIC_BASE_URL>/api/webhooks/stripe` and paste its signing secret into the provider.

**Tests:** unit tests under `tests/domain/` and `tests/application/` (Stripe parameters, settlement, refunds, subscriptions, one click, sealing; `tests/fixtures/credentials.ts` gives the real resolver over a test key); integration tests under `tests/integration/` (real SQL: `DATABASE_URL=… node --import tsx --test "src/**/tests/integration/**/*.integration.ts"` with the verification environment up); end-to-end `tests/e2e/002-payment.e2e.ts` (`@002`): keys sealed at rest and never returned, settlement and replays by signed webhooks, the checkout and one-click guards, my purchases, a Stripe-reported refund, a subscription's lifecycle, foreign-owner `404`s. No test reaches Stripe.

## Code map

| File | Anchor | What it holds | Change |
| --- | --- | --- | --- |
| `src/modules/payment/public.ts` | — | what other modules may import | read |
| `src/modules/payment/application/services/CheckoutService.ts` | `start()` | `start(input: StartCheckoutInput): Promise<{ charge, checkout }>` | read |
| `src/modules/payment/application/services/OneClickChargeService.ts` | `charge()` | `charge(input: OneClickChargeInput): Promise<OneClickResult>` | read |
| `src/modules/payment/application/services/ProviderCredentials.ts` | `configFor()`, `seal()` | the only place keys are read or sealed | read |
| `src/modules/payment/application/services/PayerService.ts` | `context()` | the direct-purchase context; the pattern for a feature's own context | read |
| `src/modules/payment/application/events/ChargeEvents.ts` | `CHARGE_PAID` | the event a feature subscribes to when it sells something | read |

**Patterns to copy:** `PayerService` for selling from a feature (name your own `ChargeContext.type`, subscribe to `payment.charge.paid`, and read `contextType`/`contextId` back from the event); `tests/e2e/002-payment.e2e.ts` for paying through a signed webhook without Stripe.

## Decisions

- **Who pays?** The auth `User`; `payerId` on charges, purchases, subscriptions and customers (not `userId`: `ownerId` on the same rows is also a user).
- **Whose keys?** Each seller's own, stored in the database, sealed.
- **Product "When paid, run" actions?** Not in the kit: a feature subscribes to `payment.charge.paid` instead.

## Notes

- Removing the module: delete `src/modules/payment/`, the `PaymentModule` lines in `src/AppModule.ts`, `rawBody: true` in `src/main.ts`, the **Payments** section and the "Payment providers" link in `nav.hbs`, the `stripe` dependency, this doc and its index row, and the module's row in `docs/app/architecture.md`. `auth`'s `UserQuery` and `src/shared/crypto` can stay.
- Refund sources are recorded as `panel` (started from the seller's pages) or `stripe` (reported by a webhook).
