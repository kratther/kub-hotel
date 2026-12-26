// Simulated data only. Names, e-mail addresses and hotels are fictional (.test never resolves).
import { addDays, today, eachNight } from './util.js';
import { newId, post } from './shared.js';
import { fillDetails } from './details.js';
import { createCoupon } from './coupons.js';

export const DEMO_PASSWORD = 'kubhotel-demo';
export const DEMO_ACCOUNTS = [
  { kind: 'guest', email: 'mali@guest.test', label: 'มะลิ (ยังไม่มีการจอง)' },
  { kind: 'guest', email: 'nate@guest.test', label: 'เนตร (กำลังพักที่ริมน้ำ)' },
  { kind: 'guest', email: 'ploy@guest.test', label: 'พลอย (กำลังพักที่ภูผา)' },
  { kind: 'staff', email: 'owner@kubhotel.test', label: 'Hotel Owner (ริมน้ำ + ภูผา)' },
  { kind: 'staff', email: 'manager@rimnam.test', label: 'Manager ริมน้ำ' },
  { kind: 'staff', email: 'front@rimnam.test', label: 'Front Desk ริมน้ำ' },
  { kind: 'staff', email: 'house@rimnam.test', label: 'Housekeeping ริมน้ำ' },
  { kind: 'staff', email: 'kitchen@rimnam.test', label: 'Kitchen ริมน้ำ' },
  { kind: 'staff', email: 'account@rimnam.test', label: 'Accounting ริมน้ำ' },
  { kind: 'staff', email: 'front@phupha.test', label: 'Front Desk ภูผา' },
  { kind: 'staff', email: 'kitchen@phupha.test', label: 'Kitchen ภูผา' },
];
const HOTELS = [
  { slug: 'rimnam', name: 'KUB Hotel ริมน้ำ', area: 'กรุงเทพฯ', scene: 'river', cancel: 2, bf: 25000,
    description: 'ห้องพักติดแม่น้ำ เดินทางในเมืองสะดวก', prices: [145000, 210000, 360000] },
  { slug: 'phupha', name: 'KUB Hotel ภูผา', area: 'เชียงใหม่', scene: 'mountain', cancel: 3, bf: 22000,
    description: 'พักสบายกลางหุบเขา อากาศเย็น เงียบสงบ', prices: [120000, 185000, 320000] },
  { slug: 'talay', name: 'KUB Hotel ทะเล', area: 'ภูเก็ต', scene: 'sea', cancel: 5, bf: 28000,
    description: 'ใกล้ชายหาด เหมาะกับครอบครัว', prices: [180000, 260000, 480000] },
];
const TYPES = [
  { key: 'std', name: 'Standard', description: 'ห้องกะทัดรัด ครบสำหรับการพักผ่อน', cap: 2, beds: 'เตียงควีน 1 เตียง', size: 24, floor: 2, n: 4 },
  { key: 'dlx', name: 'Deluxe', description: 'ห้องกว้างขึ้น มีมุมนั่งเล่นและระเบียง', cap: 3, beds: 'เตียงคิง 1 เตียง', size: 34, floor: 3, n: 3 },
  { key: 'fam', name: 'Family Suite', description: 'สองห้องนอน พร้อมพื้นที่ส่วนกลางของครอบครัว', cap: 5, beds: 'เตียงคิง 1 และเตียงเดี่ยว 2', size: 56, floor: 5, n: 2 },
];
const ITEMS = [
  ['housekeeping', 'housekeeping', 'ทำความสะอาดห้อง', 0, 1], ['housekeeping', 'housekeeping', 'เปลี่ยนผ้าปูที่นอน', 0, 1],
  ['towel', 'housekeeping', 'ผ้าเช็ดตัว', 0, 4], ['towel', 'housekeeping', 'ผ้าเช็ดมือ', 0, 4],
  ['amenity', 'housekeeping', 'น้ำดื่ม', 0, 4], ['amenity', 'housekeeping', 'ชุดแปรงสีฟัน', 0, 4], ['amenity', 'housekeeping', 'หมอนเพิ่ม', 0, 2],
  ['breakfast', 'kitchen', 'ชุดอาหารเช้าไทย', 28000, 5], ['breakfast', 'kitchen', 'ชุดอาหารเช้าอเมริกัน', 32000, 5],
  ['room_service', 'kitchen', 'ข้าวผัดกุ้ง', 18000, 5], ['room_service', 'kitchen', 'ผัดไทย', 16000, 5],
  ['room_service', 'kitchen', 'ชาเย็น', 7000, 5], ['room_service', 'kitchen', 'ผลไม้รวม', 12000, 5],
];

export function seed(c) {
  const { db } = c; const now = c.now(); const day = today(now);
  // One hash is reused on purpose: every demo account shares the published demo password.
  const pw = c.crypto.hashPassword(DEMO_PASSWORD);
  db.tx(() => {
    for (const h of HOTELS) {
      const hid = `ho_${h.slug}`;
      db.run('INSERT INTO hotels VALUES(?,?,?,?,?,?,?,?,1,\'{}\')', hid, h.slug, h.name, h.area, h.description, h.scene, h.cancel, h.bf);
      TYPES.forEach((t, ti) => {
        const tid = `rt_${h.slug}_${t.key}`;
        db.run('INSERT INTO room_types VALUES(?,?,?,?,?,?,?,?,\'{}\')', tid, hid, t.name, t.description, t.cap, t.beds, t.size, h.prices[ti]);
        for (let i = 1; i <= t.n; i++) db.run("INSERT INTO rooms VALUES(?,?,?,?,?,'clean')", `rm_${h.slug}_${t.floor}0${i}`, hid, tid, `${t.floor}0${i}`, t.floor);
        for (const d of eachNight(day, addDays(day, 60))) if ([5, 6].includes(new Date(d + 'T00:00:00Z').getUTCDay())) // Fri, Sat
          db.run('INSERT INTO rate_overrides VALUES(?,?,?,?)', tid, hid, d, Math.round(h.prices[ti] * 1.2 / 1000) * 1000);
      });
      ITEMS.forEach((x, i) => db.run('INSERT INTO service_items VALUES(?,?,?,?,?,?,?,1)', `si_${h.slug}_${i}`, hid, ...x));
    }
    fillDetails(db);
    const staff = [
      ['owner@kubhotel.test', 'อรุณ (Owner)', [['rimnam', 'owner'], ['phupha', 'owner']]],
      ['manager@rimnam.test', 'มานพ (Manager)', [['rimnam', 'manager']]], ['front@rimnam.test', 'ฟ้า (Front Desk)', [['rimnam', 'front_desk']]],
      ['house@rimnam.test', 'หวาน (Housekeeping)', [['rimnam', 'housekeeping']]], ['kitchen@rimnam.test', 'ก้อง (Kitchen)', [['rimnam', 'kitchen']]],
      ['account@rimnam.test', 'บัว (Accounting)', [['rimnam', 'accounting']]], ['front@phupha.test', 'ภู (Front Desk)', [['phupha', 'front_desk']]],
      ['kitchen@phupha.test', 'เก๋ (Kitchen)', [['phupha', 'kitchen']]],
    ];
    staff.forEach(([mail, name, ms], i) => {
      db.run('INSERT INTO staff VALUES(?,?,?,?,1)', `st_${i}`, mail, name, pw);
      ms.forEach(([h, r]) => db.run('INSERT INTO staff_memberships VALUES(?,?,?)', `st_${i}`, `ho_${h}`, r));
    });
    const guest = (id, mail, name) => db.run('INSERT INTO guests VALUES(?,?,?,?,?,?)', id, mail, name, '', pw, now);
    guest('gu_mali', 'mali@guest.test', 'มะลิ ตัวอย่าง'); guest('gu_nate', 'nate@guest.test', 'เนตร ตัวอย่าง'); guest('gu_ploy', 'ploy@guest.test', 'พลอย ตัวอย่าง');
    guest('gu_past', 'archive@guest.test', 'แขก ตัวอย่าง');

    let k = 0;
    const stay = (slug, key, room, gid, from, nights, guests, bf, status) => {
      const h = HOTELS.find((x) => x.slug === slug); const ti = TYPES.findIndex((t) => t.key === key); const hid = `ho_${slug}`;
      const inn = addDays(day, from); const out = addDays(inn, nights); const price = h.prices[ti]; const rt = price * nights; const bt = bf ? h.bf * guests * nights : 0;
      const id = newId(c, 'bk'); const rid = `rm_${slug}_${room}`; const live = ['checked_in', 'checked_out'].includes(status);
      const at = now + Math.min(from, 0) * 864e5;
      db.run(`INSERT INTO bookings(id,ref,hotel_id,guest_id,room_type_id,room_id,check_in,check_out,guests,breakfast,status,pay_method,room_total,breakfast_total,total,idem_key,hold_expires_at,created_at,checked_in_at,checked_out_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, id, `KHDEMO${String(++k).padStart(4, '0')}`, hid, gid, `rt_${slug}_${key}`, rid, inn, out, guests, bf ? 1 : 0, status,
      status === 'pending' ? 'at_hotel' : 'demo_online', rt, bt, rt + bt, `seed-${k}`, status === 'pending' ? now + 864e5 : null, at, live ? at : null, status === 'checked_out' ? at + nights * 864e5 : null);
      for (const n of eachNight(inn, out)) {
        db.run('INSERT INTO booking_nights VALUES(?,?,?)', id, n, price);
        db.run('INSERT INTO room_nights VALUES(?,?,?,?,NULL)', rid, n, hid, id);
      }
      const b = db.get('SELECT * FROM bookings WHERE id=?', id);
      const back = { ...c, now: () => at };
      post(back, b, 'charge', 'room', `${TYPES[ti].name} ${nights} คืน`, rt, 'system');
      if (bt) post(back, b, 'charge', 'breakfast', `อาหารเช้า ${guests} คน x ${nights} วัน`, bt, 'system');
      if (status !== 'pending') post(back, b, 'payment', 'demo_online', 'ชำระออนไลน์ (จำลอง)', -(rt + bt), gid, `DEMO-SEED-${k}`);
      if (status === 'checked_in' && bf) for (const d of eachNight(addDays(inn, 1), addDays(out, 1))) if (d >= day) createCoupon(c, b, { kind: 'breakfast', title: 'อาหารเช้า', day: d, qty: guests, by: 'system' });
    };
    // Past and future bookings use an archive guest so the named demo accounts stay easy to follow.
    for (const slug of ['rimnam', 'phupha', 'talay']) {
      stay(slug, 'std', '201', 'gu_past', -6, 3, 2, true, 'checked_out');
      stay(slug, 'std', '202', 'gu_past', -5, 4, 1, false, 'checked_out');
      stay(slug, 'dlx', '301', 'gu_past', -4, 2, 2, true, 'checked_out');
      stay(slug, 'fam', '501', 'gu_past', -3, 2, 4, true, 'checked_out');
      stay(slug, 'std', '203', 'gu_past', 1, 2, 2, false, 'confirmed');
      stay(slug, 'dlx', '303', 'gu_past', 2, 3, 2, true, 'pending');
    }
    stay('rimnam', 'dlx', '302', 'gu_nate', -1, 3, 2, true, 'checked_in');
    stay('phupha', 'dlx', '302', 'gu_ploy', -1, 3, 2, true, 'checked_in');
  });
}
