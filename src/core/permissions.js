// Single source of truth for staff rights. Checked on the server for every request.
export const ROLES = {
  owner: 'เจ้าของโรงแรม', manager: 'ผู้จัดการ', front_desk: 'Front Desk',
  housekeeping: 'แม่บ้าน', kitchen: 'ครัว', accounting: 'บัญชี',
};
/** Not in ROLES on purpose: nobody can hand it out from the hotel's role list. */
export const SUPER = 'super_admin';
export const roleLabel = (r) => (r === SUPER ? 'Super Admin' : ROLES[r]);
const O = 'owner', M = 'manager', F = 'front_desk', H = 'housekeeping', K = 'kitchen', A = 'accounting';
export const PERMISSIONS = {
  'dashboard.view': [O, M, F, A],
  'revenue.view': [O, M, A],
  'rooms.view': [O, M, F, H],
  'rooms.clean': [O, M, H],
  'rooms.block': [O, M],
  'rates.manage': [O, M],
  'bookings.view': [O, M, F, A],
  'bookings.manage': [O, M, F],
  'queue.housekeeping': [O, M, F, H],
  'queue.kitchen': [O, M, F, K],
  'coupons.issue': [O, M, F],
  'coupons.redeem': [O, M, K],
  'coupons.report': [O, M, F, K, A],
  'billing.view': [O, M, F, A],
  'billing.payment': [O, M, F, A],
  'billing.adjust': [O, M, A],
  'audit.view': [O, M, A],
  'structure.manage': [O, M],
  'hotel.manage': [O],
};
export const can = (role, perm) => role === SUPER || PERMISSIONS[perm].includes(role);
export const permsOf = (role) => Object.keys(PERMISSIONS).filter((p) => can(role, p));
