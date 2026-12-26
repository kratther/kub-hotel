/**
 * KUB Enterprise contract. Business events are written to integration_outbox in the same
 * transaction as the change they describe. The MVP adapter is a deliberate no-op: rows stay
 * 'held' and nothing leaves this application. A future adapter implements:
 *   deliver({ id, topic, hotelId, payload, createdAt }) -> Promise<{ ok }>
 * Topics: booking.created | booking.confirmed | booking.cancelled | stay.checked_in | stay.checked_out | coupon.redeemed
 * Delivery is at-least-once, so the receiver must de-duplicate by id. Payloads carry no guest PII.
 */
export class DisabledEnterprise {
  name = 'disabled';
  async deliver() { return { ok: false, reason: 'Enterprise integration is disabled in the MVP' }; }
}
