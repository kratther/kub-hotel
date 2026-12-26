// Room and hotel details shown on the room page. Sample content; stored as JSON in the database.
// photos: file names under public/assets/rooms/. While the list is empty the page shows illustrations instead.
const BASE = {
  'ในห้องนอน': ['เครื่องปรับอากาศ', 'ผ้าม่านกันแสง', 'ตู้เสื้อผ้าและไม้แขวน', 'ตู้นิรภัย', 'โคมไฟหัวเตียงและปลั๊กข้างเตียง'],
  'ห้องน้ำ': ['ฝักบัวน้ำอุ่น', 'ผ้าเช็ดตัวและผ้าเช็ดมือ', 'สบู่ แชมพู ครีมนวด', 'ไดร์เป่าผม', 'ชุดแปรงสีฟันตามคำขอ'],
  'อาหารและเครื่องดื่ม': ['น้ำดื่มฟรีทุกวัน', 'กาต้มน้ำ ชาและกาแฟ', 'ตู้เย็นเล็ก'],
  'เทคโนโลยี': ['Wi-Fi ฟรี', 'สมาร์ททีวี', 'สั่งบริการผ่านมือถือ'],
};
const more = (extra) => Object.fromEntries(Object.entries(BASE).map(([k, v]) => [k, [...v, ...(extra[k] ?? [])]]).concat(Object.entries(extra).filter(([k]) => !BASE[k])));
export const ROOM_DETAILS = {
  std: { long: 'ห้องขนาดกะทัดรัดที่จัดวางทุกอย่างไว้ใกล้มือ เหมาะกับการเดินทางคนเดียวหรือมาเป็นคู่', layout: 'ห้องนอน 1 ห้องน้ำ 1', bathroom: 'ห้องน้ำส่วนตัว พร้อมฝักบัว', floor: 'ชั้น 2', smoking: false, photos: [], amenities: more({ 'พื้นที่ทำงาน': ['โต๊ะทำงานและเก้าอี้'] }) },
  dlx: { long: 'ห้องกว้างขึ้นพร้อมมุมนั่งเล่นและระเบียงส่วนตัว เหมาะกับคู่รักหรือครอบครัวเล็กที่อยากพักหลายคืน', layout: 'ห้องนอน 1 มุมนั่งเล่น ห้องน้ำ 1', bathroom: 'ห้องน้ำส่วนตัว แยกโซนเปียกและแห้ง', floor: 'ชั้น 3', smoking: false, photos: [], amenities: more({ 'ห้องน้ำ': ['เสื้อคลุมอาบน้ำและรองเท้าแตะ'], 'พื้นที่ทำงาน': ['โต๊ะทำงานและเก้าอี้'], 'นั่งเล่นและภายนอก': ['โซฟา', 'ระเบียงส่วนตัวพร้อมโต๊ะเก้าอี้'] }) },
  fam: { long: 'ห้องสวีตสองห้องนอน มีพื้นที่ส่วนกลางให้ทุกคนอยู่ด้วยกัน และยังมีความเป็นส่วนตัว', layout: 'ห้องนอน 2 ห้องนั่งเล่น 1 ห้องน้ำ 2', bathroom: 'ห้องน้ำ 2 ห้อง ห้องหลักมีอ่างอาบน้ำ', floor: 'ชั้น 5', smoking: false, photos: [], amenities: more({ 'ห้องน้ำ': ['อ่างอาบน้ำ', 'เสื้อคลุมอาบน้ำและรองเท้าแตะ'], 'อาหารและเครื่องดื่ม': ['ไมโครเวฟ', 'โต๊ะอาหาร 4 ที่นั่ง'], 'นั่งเล่นและภายนอก': ['ห้องนั่งเล่นพร้อมโซฟา', 'ระเบียงส่วนตัวพร้อมโต๊ะเก้าอี้'], 'สำหรับครอบครัว': ['เตียงเดี่ยว 2 เตียงในห้องที่สอง', 'เตียงเด็กเล็กตามคำขอ'] }) },
};
const RULES = { check_in: '14:00', check_out: '12:00' };
export const HOTEL_DETAILS = {
  rimnam: { ...RULES, view: 'วิวแม่น้ำ', facilities: ['Front Desk 24 ชั่วโมง', 'ห้องอาหารริมน้ำ', 'ที่จอดรถ', 'ลิฟต์', 'ฟิตเนส', 'รับฝากกระเป๋า'] },
  phupha: { ...RULES, view: 'วิวภูเขา', facilities: ['Front Desk 24 ชั่วโมง', 'ห้องอาหาร', 'ที่จอดรถ', 'สวนและจุดชมวิว', 'ให้ยืมจักรยาน', 'รับฝากกระเป๋า'] },
  talay: { ...RULES, view: 'วิวทะเล', facilities: ['Front Desk 24 ชั่วโมง', 'ห้องอาหาร', 'ที่จอดรถ', 'สระว่ายน้ำ', 'มุมเล่นสำหรับเด็ก', 'รับฝากกระเป๋า'] },
};
export function fillDetails(db) {
  for (const [k, v] of Object.entries(ROOM_DETAILS)) db.run("UPDATE room_types SET details=? WHERE id IN(?,?,?)", JSON.stringify(v), ...Object.keys(HOTEL_DETAILS).map((h) => `rt_${h}_${k}`));
  for (const [k, v] of Object.entries(HOTEL_DETAILS)) db.run('UPDATE hotels SET details=? WHERE id=?', JSON.stringify(v), `ho_${k}`);
}
