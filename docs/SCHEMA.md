# Schema

ต้นฉบับอยู่ที่ `src/core/schema.js` เงินเก็บเป็นจำนวนเต็มหน่วยสตางค์ วันที่เป็น `YYYY-MM-DD` ตามเวลาไทย เวลาเป็น epoch ms

| กลุ่ม | ตาราง | หน้าที่และกติกาในฐานข้อมูล |
|---|---|---|
| Tenant | `hotels` | หนึ่งแถวคือหนึ่งโรงแรม `details` (JSON) เก็บเวลาเข้าออก วิว และสิ่งอำนวยความสะดวก |
| ห้อง | `room_types`, `rooms`, `rate_overrides` | รายละเอียดและสิ่งอำนวยความสะดวกอยู่ใน `room_types.details` (JSON) ราคาปกติอยู่ที่ประเภทห้อง ราคาเฉพาะวันอยู่ที่ `rate_overrides` |
| บัญชีแขก | `guests` | ไม่ผูกโรงแรม บัญชีเดียวใช้ทุกสาขา |
| บัญชีพนักงาน | `staff`, `staff_memberships` | หนึ่งคนมีบทบาทต่างกันได้ในแต่ละโรงแรม |
| Session | `sessions`, `rate_limits` | เก็บ hash ของ token |
| การจอง | `bookings`, `booking_nights` | ราคาต่อคืนถูกบันทึก ณ ตอนจอง, `UNIQUE(guest_id, idem_key)` กันกดซ้ำ |
| ห้องต่อคืน | `room_nights` | `PRIMARY KEY(room_id, night)` กันจองซ้อนและใช้ปิดห้อง |
| บริการ | `service_items`, `service_requests`, `service_request_items` | แยกแผนก `housekeeping` และ `kitchen` |
| คูปอง | `coupons` | ผูก booking, วันที่ และจำนวนสิทธิ์, `CHECK(qty_used <= qty_total)` |
| QR | `coupon_qr`, `station_qr`, `coupon_claims` | เก็บ hash, วันหมดอายุ, เวลาใช้ และมีคำขอค้างได้หนึ่งรายการต่อคูปอง |
| การใช้สิทธิ์ | `redemptions` | `qr_id` และ `claim_id` ห้ามซ้ำ |
| การเงิน | `ledger`, `receipts` | ค่าใช้จ่ายเป็นบวก รับชำระเป็นลบ ผลรวมคือยอดค้าง เพิ่มได้อย่างเดียว |
| ตรวจสอบ | `audit_log` | เพิ่มได้อย่างเดียว ไม่เก็บ token หรืออีเมล |
| เชื่อมต่อ | `integration_outbox` | เหตุการณ์รอส่ง สถานะ `held` เสมอใน MVP |

```mermaid
erDiagram
  hotels ||--o{ rooms : has
  room_types ||--o{ rooms : groups
  hotels ||--o{ staff_memberships : employs
  staff ||--o{ staff_memberships : holds
  guests ||--o{ bookings : makes
  hotels ||--o{ bookings : receives
  bookings ||--o{ room_nights : occupies
  rooms ||--o{ room_nights : "one per night"
  bookings ||--o{ service_requests : orders
  bookings ||--o{ coupons : grants
  coupons ||--o{ coupon_qr : shows
  coupons ||--o{ coupon_claims : requests
  coupons ||--o{ redemptions : spends
  bookings ||--o{ ledger : bills
  bookings ||--o| receipts : closes
```

## platform_admins (เวอร์ชัน 3)

`staff_id` อ้างถึง `staff`, `created_at` — ผู้ที่มีแถวในตารางนี้คือ Super Admin เข้าถึงได้ทุกโรงแรมโดยไม่ต้องมี `staff_memberships` ฐานข้อมูลเวอร์ชันเก่าได้ตารางนี้เองเมื่อเปิดระบบ
