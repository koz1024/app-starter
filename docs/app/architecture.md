# Module architecture

This app's modules, who may depend on whom, its events and its cross-boundary ports. The rules themselves (public surface, events, ports, `check:boundaries`) are the kit's: [docs/system/ARCHITECTURE.md](../system/ARCHITECTURE.md#module-boundaries). Update this file when a feature adds a module, a dependency, an event or a port.

## The modules

| Module | Owns | May depend on |
| --- | --- | --- |
| `auth` | `User` (roles `admin` and `user`), login, register, logout; `UserQuery` for other modules | — |
| `payment` | `Provider` (a seller's Stripe keys, sealed), `Product`, `Price`, `Charge`, `ChargeItem`, `ChargeEvent`, `ChargeRefund`, `Purchase`, `PaymentCustomer`, `ProductProviderRef`, `Subscription`; checkout, one-click charges, Stripe webhooks, the payer's `/purchases` (see [002-payment.md](features/002-payment.md)) | `auth` (payer emails, via `UserQuery`) |
| `integration` | `Integration`: an owner's connected LLM (OpenRouter) or email (Resend, Mailgun) account, key sealed with `SecretBox`; the `LlmClient` and `EmailSender` commands (see [001-integration.md](features/001-integration.md)) | — |
| `cms` | `Page` (slug, title, content, published, author), public page list and detail, authoring (see [000-cms.md](features/000-cms.md)) | — |

## Events

| Event (`type`) | Published by | Payload |
| --- | --- | --- |
| `payment.charge.created` | `CheckoutService.start` and `OneClickChargeService.charge`, for each new charge | `chargeId`, `contextType`, `contextId`, `metadata`, `payerId`, `priceId`, `amount`, `currencyCode`, `ownerId`, `items`, `kind` (`checkout`, `off_session`, `renewal`) |
| `payment.charge.paid` / `.failed` / `.canceled` | `ChargeSettlementService.settle`, only when the charge changed state; for `.paid` the purchases are recorded first | same as `.created` |
| `payment.charge.refunded` | `RefundService`, once per recorded refund | the `.created` payload plus `refundId`, `refundAmount`, `refundedTotal`, `full`, `refundedItems`, `source` (`panel`, `stripe`) |
| `payment.subscription.started` / `renewed` / `payment_failed` / `canceled` / `ended` | `SubscriptionService` / `RenewalService`, once per occurrence | `subscriptionId`, `payerId`, `productId`, `priceId`, `ownerId`, `status`, plus per-event fields |

## Ports

None yet.

## Traps when running `generate` here

None yet beyond the kit's ([GENERATOR.md](../system/GENERATOR.md#traps-when-running-generate)).
