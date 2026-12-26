import { fillDetails } from './details.js';

// KUB Hotel schema. Every tenant-owned table carries hotel_id.
export const APPLICATION_ID = 0x4b554248; // "KUBH" - guards against opening another product's database
export const SCHEMA_VERSION = 3;
// Super admins stand above every hotel. Also run on databases made before version 3, hence IF NOT EXISTS.
export const PLATFORM = 'CREATE TABLE IF NOT EXISTS platform_admins(staff_id TEXT PRIMARY KEY REFERENCES staff(id), created_at INTEGER NOT NULL);';

export const SCHEMA = `
CREATE TABLE hotels(
  id TEXT PRIMARY KEY, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL, area TEXT NOT NULL,
  description TEXT NOT NULL, scene TEXT NOT NULL, free_cancel_days INTEGER NOT NULL DEFAULT 2,
  breakfast_price INTEGER NOT NULL, active INTEGER NOT NULL DEFAULT 1,
  details TEXT NOT NULL DEFAULT '{}');
CREATE TABLE room_types(
  id TEXT PRIMARY KEY, hotel_id TEXT NOT NULL REFERENCES hotels(id), name TEXT NOT NULL,
  description TEXT NOT NULL, capacity INTEGER NOT NULL CHECK(capacity>0), beds TEXT NOT NULL,
  size_sqm INTEGER NOT NULL, base_price INTEGER NOT NULL CHECK(base_price>0),
  details TEXT NOT NULL DEFAULT '{}', UNIQUE(id,hotel_id));
CREATE TABLE rooms(
  id TEXT PRIMARY KEY, hotel_id TEXT NOT NULL, room_type_id TEXT NOT NULL, number TEXT NOT NULL,
  floor INTEGER NOT NULL, hk_status TEXT NOT NULL DEFAULT 'clean' CHECK(hk_status IN('clean','dirty','cleaning')),
  UNIQUE(hotel_id,number), UNIQUE(id,hotel_id),
  FOREIGN KEY(room_type_id,hotel_id) REFERENCES room_types(id,hotel_id));
CREATE TABLE rate_overrides(
  room_type_id TEXT NOT NULL, hotel_id TEXT NOT NULL, date TEXT NOT NULL, price INTEGER NOT NULL CHECK(price>0),
  PRIMARY KEY(room_type_id,date), FOREIGN KEY(room_type_id,hotel_id) REFERENCES room_types(id,hotel_id));

CREATE TABLE guests(
  id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE staff(
  id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL, password_hash TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE staff_memberships(
  staff_id TEXT NOT NULL REFERENCES staff(id), hotel_id TEXT NOT NULL REFERENCES hotels(id),
  role TEXT NOT NULL CHECK(role IN('owner','manager','front_desk','housekeeping','kitchen','accounting')),
  PRIMARY KEY(staff_id,hotel_id));
${PLATFORM}
CREATE TABLE sessions(
  token_hash TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN('guest','staff')), user_id TEXT NOT NULL,
  hotel_id TEXT, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL);
CREATE TABLE rate_limits(key TEXT PRIMARY KEY, count INTEGER NOT NULL, reset_at INTEGER NOT NULL);

CREATE TABLE bookings(
  id TEXT PRIMARY KEY, ref TEXT NOT NULL UNIQUE, hotel_id TEXT NOT NULL REFERENCES hotels(id),
  guest_id TEXT NOT NULL REFERENCES guests(id), room_type_id TEXT NOT NULL, room_id TEXT,
  check_in TEXT NOT NULL, check_out TEXT NOT NULL, guests INTEGER NOT NULL CHECK(guests>0),
  breakfast INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK(status IN('pending','confirmed','checked_in','checked_out','cancelled','expired','no_show')),
  pay_method TEXT NOT NULL CHECK(pay_method IN('demo_online','at_hotel')),
  room_total INTEGER NOT NULL, breakfast_total INTEGER NOT NULL, total INTEGER NOT NULL,
  idem_key TEXT NOT NULL, hold_expires_at INTEGER, created_at INTEGER NOT NULL,
  checked_in_at INTEGER, checked_out_at INTEGER, cancelled_at INTEGER, cancel_fee INTEGER,
  CHECK(check_out>check_in), UNIQUE(guest_id,idem_key), UNIQUE(id,hotel_id),
  FOREIGN KEY(room_type_id,hotel_id) REFERENCES room_types(id,hotel_id),
  FOREIGN KEY(room_id,hotel_id) REFERENCES rooms(id,hotel_id));
CREATE INDEX bookings_hotel ON bookings(hotel_id,status,check_in);
CREATE UNIQUE INDEX one_stay_per_room ON bookings(room_id) WHERE status='checked_in';
CREATE TABLE booking_nights(
  booking_id TEXT NOT NULL REFERENCES bookings(id), night TEXT NOT NULL, price INTEGER NOT NULL,
  PRIMARY KEY(booking_id,night));
-- The primary key is the double-booking guard: a room has at most one holder per night.
CREATE TABLE room_nights(
  room_id TEXT NOT NULL, night TEXT NOT NULL, hotel_id TEXT NOT NULL, booking_id TEXT, block_reason TEXT,
  PRIMARY KEY(room_id,night), CHECK((booking_id IS NULL)<>(block_reason IS NULL)),
  FOREIGN KEY(room_id,hotel_id) REFERENCES rooms(id,hotel_id),
  FOREIGN KEY(booking_id,hotel_id) REFERENCES bookings(id,hotel_id));
CREATE INDEX room_nights_hotel ON room_nights(hotel_id,night);

CREATE TABLE service_items(
  id TEXT PRIMARY KEY, hotel_id TEXT NOT NULL REFERENCES hotels(id),
  category TEXT NOT NULL CHECK(category IN('housekeeping','towel','amenity','breakfast','room_service')),
  dept TEXT NOT NULL CHECK(dept IN('housekeeping','kitchen')), name TEXT NOT NULL, price INTEGER NOT NULL DEFAULT 0,
  max_qty INTEGER NOT NULL DEFAULT 5, active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE service_requests(
  id TEXT PRIMARY KEY, hotel_id TEXT NOT NULL, booking_id TEXT, room_id TEXT NOT NULL,
  dept TEXT NOT NULL, category TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', total INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK(status IN('new','accepted','in_progress','done','cancelled')),
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, handled_by TEXT,
  FOREIGN KEY(room_id,hotel_id) REFERENCES rooms(id,hotel_id),
  FOREIGN KEY(booking_id,hotel_id) REFERENCES bookings(id,hotel_id));
CREATE INDEX requests_queue ON service_requests(hotel_id,dept,status);
CREATE TABLE service_request_items(
  request_id TEXT NOT NULL REFERENCES service_requests(id), name TEXT NOT NULL, qty INTEGER NOT NULL CHECK(qty>0),
  price INTEGER NOT NULL);

CREATE TABLE coupons(
  id TEXT PRIMARY KEY, hotel_id TEXT NOT NULL, booking_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN('breakfast','drink','other')), title TEXT NOT NULL, valid_date TEXT NOT NULL,
  qty_total INTEGER NOT NULL CHECK(qty_total>0), qty_used INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN('active','void','closed')),
  created_by TEXT NOT NULL, created_at INTEGER NOT NULL,
  CHECK(qty_used>=0 AND qty_used<=qty_total), UNIQUE(id,hotel_id),
  FOREIGN KEY(booking_id,hotel_id) REFERENCES bookings(id,hotel_id));
CREATE INDEX coupons_booking ON coupons(booking_id);
CREATE TABLE coupon_qr(
  id TEXT PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, hotel_id TEXT NOT NULL, coupon_id TEXT NOT NULL,
  booking_id TEXT NOT NULL, room_id TEXT NOT NULL, qty INTEGER NOT NULL CHECK(qty>0),
  created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, used_at INTEGER, revoked_at INTEGER,
  FOREIGN KEY(coupon_id,hotel_id) REFERENCES coupons(id,hotel_id));
CREATE TABLE station_qr(
  id TEXT PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, hotel_id TEXT NOT NULL REFERENCES hotels(id),
  created_by TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, revoked_at INTEGER);
CREATE TABLE coupon_claims(
  id TEXT PRIMARY KEY, hotel_id TEXT NOT NULL, coupon_id TEXT NOT NULL, booking_id TEXT NOT NULL,
  room_id TEXT NOT NULL, station_id TEXT NOT NULL REFERENCES station_qr(id), qty INTEGER NOT NULL CHECK(qty>0),
  status TEXT NOT NULL CHECK(status IN('pending','confirmed','rejected','expired')),
  created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL,
  FOREIGN KEY(coupon_id,hotel_id) REFERENCES coupons(id,hotel_id));
CREATE UNIQUE INDEX one_pending_claim ON coupon_claims(coupon_id) WHERE status='pending';
CREATE TABLE redemptions(
  id TEXT PRIMARY KEY, hotel_id TEXT NOT NULL, coupon_id TEXT NOT NULL, booking_id TEXT NOT NULL,
  room_id TEXT NOT NULL, qty INTEGER NOT NULL CHECK(qty>0), method TEXT NOT NULL CHECK(method IN('guest_qr','station_qr')),
  qr_id TEXT UNIQUE, claim_id TEXT UNIQUE, staff_id TEXT NOT NULL, created_at INTEGER NOT NULL,
  FOREIGN KEY(coupon_id,hotel_id) REFERENCES coupons(id,hotel_id));

-- Amounts are integer satang. Charges are positive; payments are negative; the sum is the balance due.
CREATE TABLE ledger(
  id TEXT PRIMARY KEY, seq INTEGER NOT NULL UNIQUE, hotel_id TEXT NOT NULL, booking_id TEXT NOT NULL,
  type TEXT NOT NULL CHECK(type IN('charge','payment','refund','adjustment')), category TEXT NOT NULL,
  description TEXT NOT NULL, amount INTEGER NOT NULL, provider_ref TEXT, created_by TEXT NOT NULL,
  created_at INTEGER NOT NULL, FOREIGN KEY(booking_id,hotel_id) REFERENCES bookings(id,hotel_id));
CREATE INDEX ledger_booking ON ledger(booking_id);
CREATE TABLE receipts(
  id TEXT PRIMARY KEY, number TEXT NOT NULL, hotel_id TEXT NOT NULL, booking_id TEXT NOT NULL UNIQUE,
  snapshot TEXT NOT NULL, created_at INTEGER NOT NULL, UNIQUE(hotel_id,number),
  FOREIGN KEY(booking_id,hotel_id) REFERENCES bookings(id,hotel_id));
CREATE TABLE audit_log(
  id TEXT PRIMARY KEY, seq INTEGER NOT NULL UNIQUE, hotel_id TEXT, actor_kind TEXT NOT NULL, actor_id TEXT,
  actor_name TEXT NOT NULL, action TEXT NOT NULL, entity TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL);
CREATE TABLE integration_outbox(
  id TEXT PRIMARY KEY, hotel_id TEXT NOT NULL, topic TEXT NOT NULL, payload TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'held', created_at INTEGER NOT NULL);

CREATE TRIGGER ledger_no_update BEFORE UPDATE ON ledger BEGIN SELECT RAISE(ABORT,'ledger is append-only'); END;
CREATE TRIGGER ledger_no_delete BEFORE DELETE ON ledger BEGIN SELECT RAISE(ABORT,'ledger is append-only'); END;
CREATE TRIGGER audit_no_update BEFORE UPDATE ON audit_log BEGIN SELECT RAISE(ABORT,'audit is append-only'); END;
CREATE TRIGGER audit_no_delete BEFORE DELETE ON audit_log BEGIN SELECT RAISE(ABORT,'audit is append-only'); END;
`;

export function openSchema(db) {
  const id = db.get('PRAGMA application_id').application_id;
  const tables = db.get("SELECT count(*) n FROM sqlite_master WHERE type='table'").n;
  if (id === APPLICATION_ID) {
    if (db.get('PRAGMA user_version').user_version < 2) { // v2: room and hotel details
      db.exec("ALTER TABLE hotels ADD COLUMN details TEXT NOT NULL DEFAULT '{}'; ALTER TABLE room_types ADD COLUMN details TEXT NOT NULL DEFAULT '{}';");
      fillDetails(db); db.exec('PRAGMA user_version=2;');
    }
    if (db.get('PRAGMA user_version').user_version < 3) db.exec(`${PLATFORM} PRAGMA user_version=3;`);
    return false;
  }
  if (tables > 0) throw new Error('Refusing to open: this database does not belong to KUB Hotel');
  db.exec(SCHEMA);
  db.exec(`PRAGMA application_id=${APPLICATION_ID}; PRAGMA user_version=${SCHEMA_VERSION};`);
  return true;
}
