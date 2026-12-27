import { ChargeEventType } from '../valueObjects/ChargeEventType';
import { JsonText } from '../valueObjects/JsonText';

/** @table(charge_events) @internal @no-soft-delete */
export class ChargeEvent {
  readonly id: number;
  /** @input(none) @references(payment.Charge.id) */
  readonly chargeId: number;
  /** @input(none) @sample(created) */
  readonly type: ChargeEventType;
  /** @text @input(none) @sample({}) */
  readonly payload: JsonText;
  readonly createdAt: Date;
  readonly updatedAt: Date;

  constructor(params: {
    id: number;
    chargeId: number;
    type: string;
    payload: string;
    createdAt: Date;
    updatedAt: Date;
  }) {
    this.id = params.id;
    this.chargeId = params.chargeId;
    this.type = ChargeEventType.fromExisting(params.type);
    this.payload = JsonText.fromExisting(params.payload);
    this.createdAt = params.createdAt;
    this.updatedAt = params.updatedAt;
  }

  toJSON() {
    return {
      id: this.id,
      chargeId: this.chargeId,
      type: this.type.toString(),
      payload: this.payload.toJSON(),
      createdAt: this.createdAt,
      updatedAt: this.updatedAt,
    };
  }
}
