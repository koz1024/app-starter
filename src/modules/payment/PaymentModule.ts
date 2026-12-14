import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/AuthModule';
import { ChargeAdminService } from './application/services/ChargeAdminService';
import { ChargeApiController } from './infrastructure/controllers/ChargeApiController';
import { ChargeWebController } from './infrastructure/controllers/ChargeWebController';
import { SubscriptionApiController } from './infrastructure/controllers/SubscriptionApiController';
import { SubscriptionWebController } from './infrastructure/controllers/SubscriptionWebController';
import { ChargeService } from './application/services/ChargeService';
import { ChargeStore } from './infrastructure/stores/ChargeStore';
import { ChargeEventService } from './application/services/ChargeEventService';
import { ChargeEventStore } from './infrastructure/stores/ChargeEventStore';
import { PriceApiController } from './infrastructure/controllers/PriceApiController';
import { PriceWebController } from './infrastructure/controllers/PriceWebController';
import { PriceService } from './application/services/PriceService';
import { PriceStore } from './infrastructure/stores/PriceStore';
import { ProviderApiController } from './infrastructure/controllers/ProviderApiController';
import { ProviderWebController } from './infrastructure/controllers/ProviderWebController';
import { ProviderService } from './application/services/ProviderService';
import { ProviderCredentials } from './application/services/ProviderCredentials';
import { ProviderStore } from './infrastructure/stores/ProviderStore';
import { CheckoutService } from './application/services/CheckoutService';
import { WebhookService } from './application/services/WebhookService';
import { WebhookApiController } from './infrastructure/controllers/WebhookApiController';
import { PriceQuery } from './application/queries/PriceQuery';
import { ChargeQuery } from './application/queries/ChargeQuery';
import { ChargeItemStore } from './infrastructure/stores/ChargeItemStore';
import { ProductApiController } from './infrastructure/controllers/ProductApiController';
import { ProductWebController } from './infrastructure/controllers/ProductWebController';
import { ProductService } from './application/services/ProductService';
import { ProductStore } from './infrastructure/stores/ProductStore';
import { PurchaseService } from './application/services/PurchaseService';
import { ProductQuery } from './application/queries/ProductQuery';
import { PurchaseQuery } from './application/queries/PurchaseQuery';
import { PurchaseStore } from './infrastructure/stores/PurchaseStore';
import { ChargeSettlementService } from './application/services/ChargeSettlementService';
import { PaymentCustomerService } from './application/services/PaymentCustomerService';
import { ProductProviderRefService } from './application/services/ProductProviderRefService';
import { ProductProviderRefStore } from './infrastructure/stores/ProductProviderRefStore';
import { PaymentCustomerStore } from './infrastructure/stores/PaymentCustomerStore';
import { OneClickChargeService } from './application/services/OneClickChargeService';
import { SavedCardQuery } from './application/queries/SavedCardQuery';
import { RefundService } from './application/services/RefundService';
import { ChargeRefundStore } from './infrastructure/stores/ChargeRefundStore';
import { SubscriptionService } from './application/services/SubscriptionService';
import { SubscriptionAdminService } from './application/services/SubscriptionAdminService';
import { SubscriptionSelfService } from './application/services/SubscriptionSelfService';
import { BillingPortalService } from './application/services/BillingPortalService';
import { RenewalService } from './application/services/RenewalService';
import { SubscriptionStore } from './infrastructure/stores/SubscriptionStore';
import { PayerService } from './application/services/PayerService';
import { PayerApiController } from './infrastructure/controllers/PayerApiController';
import { MyPurchasesWebController } from './infrastructure/controllers/MyPurchasesWebController';

@Module({
  imports: [AuthModule],
  controllers: [
    PayerApiController,
    MyPurchasesWebController,
    ChargeApiController,
    ChargeWebController,
    SubscriptionApiController,
    SubscriptionWebController,
    PriceApiController,
    PriceWebController,
    ProviderApiController,
    ProviderWebController,
    WebhookApiController,
    ProductApiController,
    ProductWebController,
  ],
  providers: [
    ChargeService,
    ChargeStore,
    ChargeEventService,
    ChargeEventStore,
    PriceService,
    PriceStore,
    ProviderService,
    ProviderCredentials,
    PayerService,
    ProviderStore,
    PriceQuery,
    ChargeQuery,
    CheckoutService,
    WebhookService,
    ChargeItemStore,
    ProductService,
    ProductStore,
    PurchaseService,
    PurchaseStore,
    ProductQuery,
    PurchaseQuery,
    ChargeSettlementService,
    PaymentCustomerService,
    PaymentCustomerStore,
    ProductProviderRefService,
    ProductProviderRefStore,
    OneClickChargeService,
    SavedCardQuery,
    ChargeRefundStore,
    SubscriptionStore,
    SubscriptionService,
    SubscriptionSelfService,
    SubscriptionAdminService,
    BillingPortalService,
    RenewalService,
    RefundService,
    ChargeAdminService,
  ],
  exports: [
    PriceQuery,
    ProductQuery,
    PurchaseQuery,
    ChargeQuery,
    CheckoutService,
    OneClickChargeService,
    SavedCardQuery,
    SubscriptionSelfService,
    BillingPortalService,
  ],
})
export class PaymentModule {}
