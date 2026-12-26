# จุดเชื่อมต่อในอนาคต

MVP ไม่เรียกบริการภายนอกใด ๆ

## การชำระเงิน (`src/adapters/payment.js`)

```
charge({ bookingId, amount, currency, idempotencyKey, simulate }) -> { ok, ref, reason? }
refund({ bookingId, amount, currency, idempotencyKey })           -> { ok, ref, reason? }
```

- `amount` เป็นสตางค์ `idempotencyKey` เดิมต้องไม่ตัดเงินซ้ำ
- ระบบเรียกผู้ให้บริการนอก transaction แล้วตรวจยอดกับสถานะซ้ำก่อนลงบัญชี
- **งานที่ต้องเพิ่มก่อนใช้เงินจริง:** บันทึก payment intent, รับ webhook ที่ตรวจลายเซ็น, void หรือคืนเงินเมื่อการตรวจซ้ำไม่ผ่าน, ลองคืนเงินซ้ำเมื่อ `refund.failed`, และกระทบยอด
- ห้ามรับข้อมูลบัตรเข้าระบบนี้ ให้ใช้หน้าของผู้ให้บริการ

## KUB Enterprise (`src/adapters/enterprise.js`)

เหตุการณ์ถูกเขียนลง `integration_outbox` ใน transaction เดียวกับงานจริง แต่ `DisabledEnterprise` ไม่ส่งออกและยังไม่มีตัวส่ง (worker)

| topic | payload |
|---|---|
| `booking.created` | `ref, check_in, check_out, total` |
| `booking.confirmed` | `ref` |
| `booking.cancelled` | `ref, fee` |
| `stay.checked_in` | `ref, room` |
| `stay.checked_out` | `ref, receipt` |
| `coupon.redeemed` | `ref, kind, qty` |

เมื่อเชื่อมจริง ให้สร้าง worker อ่านแถว `held` เรียก `deliver()` แล้วเปลี่ยนสถานะ ผู้รับต้องกันซ้ำด้วย `id` payload ไม่มีข้อมูลส่วนตัวของแขก และไม่ควรใช้ฐานข้อมูลหรือบัญชีผู้ใช้ร่วมกัน
