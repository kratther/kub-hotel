/**
 * Payment contract. A real gateway replaces DemoPayment and keeps this shape:
 *   charge({ bookingId, amount, currency, idempotencyKey, simulate }) -> Promise<{ ok, ref, reason? }>
 *   refund({ bookingId, amount, currency, idempotencyKey })           -> Promise<{ ok, ref, reason? }>
 * amount is integer satang. The same idempotencyKey must never move money twice.
 * No card data may enter this application: use the gateway's hosted fields or redirect.
 */
export class DemoPayment {
  name = 'demo';
  async charge({ idempotencyKey, simulate }) {
    if (simulate === 'fail') return { ok: false, ref: null, reason: 'การชำระเงินจำลองไม่สำเร็จ' };
    return { ok: true, ref: `DEMO-PAY-${idempotencyKey}` };
  }
  async refund({ idempotencyKey }) { return { ok: true, ref: `DEMO-REF-${idempotencyKey}` }; }
}
