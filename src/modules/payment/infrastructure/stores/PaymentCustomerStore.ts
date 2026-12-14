import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { APP_DB } from '../../../../shared/persistence/PersistenceModule';
import type { AppDb } from '../../../../shared/persistence/db';
import { isDuplicateKeyError } from '../../../../shared/persistence/isDuplicateKeyError';
import { payment_customers, type NewPaymentCustomerRow } from '../schemas/payment_customers';
import { PaymentCustomer } from '../../domain/models/PaymentCustomer';

@Injectable()
export class PaymentCustomerStore {
  constructor(@Inject(APP_DB) private readonly db: AppDb) {}

  async findById(id: number): Promise<PaymentCustomer | null> {
    const rows = await this.db.select().from(payment_customers)
      .where(and(eq(payment_customers.id, id), isNull(payment_customers.deletedAt))).limit(1);
    return rows[0] ? this.toModel(rows[0]) : null;
  }

  /** The payer's customer record at one provider. */
  async findByKey(providerId: number, payerId: number): Promise<PaymentCustomer | null> {
    const rows = await this.db.select().from(payment_customers)
      .where(and(
        eq(payment_customers.customerKey, PaymentCustomer.keyFor(providerId, payerId)),
        isNull(payment_customers.deletedAt),
      ))
      .limit(1);
    return rows[0] ? this.toModel(rows[0]) : null;
  }

  /** The payer's most recently created customer record among this owner's providers. */
  async findLatestForOwner(payerId: number, ownerId: number): Promise<PaymentCustomer | null> {
    const rows = await this.db.select().from(payment_customers)
      .where(and(
        eq(payment_customers.payerId, payerId),
        eq(payment_customers.ownerId, ownerId),
        isNull(payment_customers.deletedAt),
      ))
      .orderBy(desc(payment_customers.id))
      .limit(1);
    return rows[0] ? this.toModel(rows[0]) : null;
  }

  /** Stores a customer; a second insert of the same `customerKey` (a race, a retry) changes nothing. */
  async insertIgnore(row: NewPaymentCustomerRow): Promise<void> {
    try {
      await this.db.insert(payment_customers).values(row);
    } catch (error) {
      if (!isDuplicateKeyError(error)) throw error;
    }
  }

  async updateCard(
    id: number,
    card: { paymentMethodReference: string; cardBrand: string; cardLast4: string },
  ): Promise<void> {
    await this.db.update(payment_customers).set(card).where(eq(payment_customers.id, id));
  }

  private toModel(row: typeof payment_customers.$inferSelect): PaymentCustomer {
    return new PaymentCustomer({
      id: row.id,
      payerId: row.payerId,
      providerId: row.providerId,
      customerKey: row.customerKey,
      customerReference: row.customerReference,
      paymentMethodReference: row.paymentMethodReference,
      cardBrand: row.cardBrand,
      cardLast4: row.cardLast4,
      ownerId: row.ownerId,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    });
  }
}
