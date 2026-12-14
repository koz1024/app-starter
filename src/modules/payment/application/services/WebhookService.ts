import { Injectable, UnauthorizedException } from '@nestjs/common';
import Stripe from 'stripe';
import { ProviderStore } from '../../infrastructure/stores/ProviderStore';
import { ChargeService } from './ChargeService';
import { ChargeEventService } from './ChargeEventService';
import { ChargeSettlementService } from './ChargeSettlementService';
import { PaymentCustomerService } from './PaymentCustomerService';
import { RefundService } from './RefundService';
import { SubscriptionService } from './SubscriptionService';
import { RenewalService, type PaidInvoice } from './RenewalService';
import { stripeSubscriptionState, stripeWebhookSecret } from '../gateways/StripeGateway';
import type { Provider } from '../../domain/models/Provider';
import { ProviderCredentials } from './ProviderCredentials';

@Injectable()
export class WebhookService {
  constructor(
    private readonly providerStore: ProviderStore,
    private readonly chargeService: ChargeService,
    private readonly chargeEventService: ChargeEventService,
    private readonly settlement: ChargeSettlementService,
    private readonly paymentCustomerService: PaymentCustomerService,
    private readonly refundService: RefundService,
    private readonly subscriptionService: SubscriptionService,
    private readonly renewalService: RenewalService,
    private readonly credentials: ProviderCredentials,
  ) {}

  async handleStripe(rawBody: Buffer, signature: string): Promise<{ received: true }> {
    const providers = (await this.providerStore.findAll()).filter((p) => p.type.isStripe());
    let event: Stripe.Event | null = null;
    let provider: Provider | null = null;
    for (const candidate of providers) {
      const config = this.credentials.configFor(candidate);
      try {
        const stripe = new Stripe(String(config.secretKey ?? ''));
        event = stripe.webhooks.constructEvent(rawBody, signature, stripeWebhookSecret(config));
        provider = candidate;
        break;
      } catch {
        // try the next tenant secret
      }
    }
    if (!event || !provider) throw new UnauthorizedException('Invalid Stripe signature');

    const payload = event as unknown as Record<string, unknown>;
    if (event.type === 'checkout.session.completed') {
      const session = event.data.object as Stripe.Checkout.Session;
      const chargeId = Number(session.metadata?.chargeId);
      const subscriptionReference = idOf(session.subscription);
      if (chargeId && subscriptionReference) {
        // A subscription's first payment comes with its invoice: the charge settles first, then the subscription starts.
        const charge = await this.settlement.settle(chargeId, 'paid', session.id, payload);
        await this.subscriptionService.start(charge, subscriptionReference);
      } else if (chargeId) {
        // The card is saved before the charge counts as paid, so whoever sees "paid" can already charge it again.
        const intent = typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id;
        if (intent) {
          const charge = await this.chargeService.findById(chargeId);
          await this.paymentCustomerService.rememberCard(provider, charge.payerId, intent);
        }
        await this.settlement.settle(chargeId, 'paid', session.id, payload, intent ?? null);
      }
    } else if (event.type === 'payment_intent.succeeded') {
      // A one-click charge whose answer we never got (a timeout) settles here. A Checkout payment may
      // be reported here before its session completes: it keeps the session as its reference.
      const intent = event.data.object as Stripe.PaymentIntent;
      const chargeId = Number(intent.metadata?.chargeId);
      if (chargeId) {
        const charge = await this.chargeService.findById(chargeId);
        if (charge.kind === 'off_session') {
          await this.settlement.settle(chargeId, 'paid', intent.id, payload, intent.id);
        } else {
          await this.paymentCustomerService.rememberCard(provider, charge.payerId, intent.id);
          await this.settlement.settle(chargeId, 'paid', null, payload, intent.id);
        }
      }
    } else if (event.type === 'checkout.session.expired') {
      const session = event.data.object as Stripe.Checkout.Session;
      const chargeId = Number(session.metadata?.chargeId);
      if (chargeId) {
        await this.settlement.settle(chargeId, 'canceled', session.id, payload);
      }
    } else if (event.type === 'checkout.session.async_payment_failed') {
      const session = event.data.object as Stripe.Checkout.Session;
      const chargeId = Number(session.metadata?.chargeId);
      if (chargeId) {
        await this.settlement.settle(chargeId, 'failed', session.id, payload);
      }
    } else if (event.type === 'payment_intent.payment_failed') {
      // The charge id rides on the PaymentIntent's metadata (`StripeGateway.createCheckout`).
      const intent = event.data.object as Stripe.PaymentIntent;
      const chargeId = Number(intent.metadata?.chargeId);
      if (chargeId) {
        await this.settlement.settle(chargeId, 'failed', null, payload);
      }
    } else if (event.type === 'invoice.paid') {
      const invoice = event.data.object as Stripe.Invoice;
      await this.renewalService.recordInvoicePaid(paidInvoice(invoice), payload);
    } else if (event.type === 'invoice.payment_failed') {
      const invoice = event.data.object as Stripe.Invoice;
      // The first invoice failing is a Checkout that did not complete: the session reports it.
      const subscriptionReference = invoiceSubscription(invoice);
      if (invoice.billing_reason !== 'subscription_create' && subscriptionReference) {
        await this.subscriptionService.recordPaymentFailed(subscriptionReference, {
          invoiceId: invoice.id ?? '',
          attemptCount: invoice.attempt_count,
          amountCents: invoice.amount_due,
          currencyCode: invoice.currency.toUpperCase(),
        });
      }
    } else if (event.type === 'customer.subscription.created') {
      // Normally already recorded by the one-click charge; this recovers a start whose answer was lost.
      const subscription = event.data.object as Stripe.Subscription;
      await this.subscriptionService.adoptFromWebhook(subscription, provider.id);
    } else if (event.type === 'customer.subscription.updated' || event.type === 'customer.subscription.deleted') {
      const subscription = event.data.object as Stripe.Subscription;
      const state = stripeSubscriptionState(subscription);
      await this.subscriptionService.sync(
        subscription.id,
        event.type === 'customer.subscription.deleted' ? { ...state, status: 'canceled' } : state,
      );
    } else if (event.type === 'charge.refunded') {
      const refunded = event.data.object as Stripe.Charge;
      const intent = typeof refunded.payment_intent === 'string' ? refunded.payment_intent : refunded.payment_intent?.id;
      if (intent) await this.refundService.recordFromStripe(intent, refunded.amount_refunded, payload);
    } else {
      const session = event.data.object as { metadata?: { chargeId?: string }; id?: string };
      const chargeId = Number(session.metadata?.chargeId);
      if (chargeId) {
        await this.chargeEventService.append(chargeId, 'webhook_received', payload);
      }
    }
    return { received: true };
  }
}

function idOf(value: string | { id: string } | null | undefined): string | null {
  return typeof value === 'string' ? value : value?.id ?? null;
}

/** The subscription an invoice bills: on `parent` in current API versions, on the invoice itself in older ones. */
function invoiceSubscription(invoice: Stripe.Invoice): string | null {
  const legacy = (invoice as unknown as { subscription?: string | { id: string } | null }).subscription;
  return idOf(invoice.parent?.subscription_details?.subscription) ?? idOf(legacy);
}

function paidInvoice(invoice: Stripe.Invoice): PaidInvoice {
  const legacy = (invoice as unknown as { payment_intent?: string | { id: string } | null }).payment_intent;
  const viaPayments = invoice.payments?.data.map((p) => p.payment.payment_intent).find((pi) => pi !== undefined);
  return {
    id: invoice.id ?? '',
    billingReason: invoice.billing_reason,
    subscriptionReference: invoiceSubscription(invoice),
    amountPaidCents: invoice.amount_paid,
    paymentIntent: idOf(legacy) ?? idOf(viaPayments),
  };
}
