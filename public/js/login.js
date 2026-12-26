// Sign-in shared by both sites. Each site only ever offers its own kind of account.
import { post } from './api.js';
import { html, openDialog, closeDialog } from './ui.js';
import { S, views, acts, forms, show, chrome } from './main.js';

const authForm = (kind, mode, msg) => html`<form data-form="auth" class="stack"><input type="hidden" name="kind" value="${kind}"><input type="hidden" name="mode" value="${mode}">
  ${msg && html`<p class="alert">${msg}</p>`}
  ${mode === 'register' && html`<label>ชื่อและนามสกุล<input name="name" autocomplete="name" required minlength="2" maxlength="80"></label><label>เบอร์โทร (ไม่บังคับ)<input name="phone" type="tel" autocomplete="tel" maxlength="20"></label>`}
  <label>อีเมล<input name="email" type="email" autocomplete="username" required></label>
  <label>รหัสผ่าน${mode === 'register' ? ' อย่างน้อย 8 ตัว' : ''}<input name="password" type="password" autocomplete="${mode === 'register' ? 'new-password' : 'current-password'}" required minlength="${mode === 'register' ? 8 : 1}"></label>
  <button class="go full" type="submit">${mode === 'register' ? 'สร้างบัญชี' : 'เข้าสู่ระบบ'}</button>
  ${kind === 'guest' && html`<button type="button" class="plain" data-act="auth-mode" data-mode="${mode === 'register' ? 'login' : 'register'}">${mode === 'register' ? 'มีบัญชีแล้ว เข้าสู่ระบบ' : 'ยังไม่มีบัญชี สร้างบัญชีใหม่'}</button>`}
  ${mode === 'login' && S.meta.accounts.length > 0 && html`<div class="info stack"><p>บัญชีทดลอง: แตะเพื่อเข้าใช้ทันที</p><div class="chips">${S.meta.accounts.filter((a) => a.kind === kind).map((a) => html`<button type="button" data-act="demo" data-kind="${kind}" data-email="${a.email}">${a.label}</button>`)}</div></div>`}</form>`;
views.login = { render: (kind, msg) => html`<div class="wrap sect"><div class="box stack" style="max-width:480px;margin:auto"><h1>${kind === 'staff' ? 'เข้าสู่ระบบโรงแรม' : 'เข้าสู่ระบบ'}</h1><p class="muted">${kind === 'staff' ? 'เห็นเมนูตามบทบาทและโรงแรมที่คุณสังกัด' : 'บัญชีเดียวใช้ทั้งจองห้องและระหว่างเข้าพัก'}</p>${authForm(kind, 'login', msg)}${kind === 'staff' && S.meta.setup && html`<button type="button" class="full" data-act="setup">สร้าง Super Admin</button>`}</div></div>` };
let after = null;
export const askLogin = (then) => { after = then; openDialog('เข้าสู่ระบบเพื่อจองต่อ', authForm('guest', 'login')); };
async function signedIn(kind, u) {
  S[kind] = u; const f = after; after = null;
  if (f) { chrome('search'); return f(); }
  closeDialog(); return show();
}
forms.auth = async (f) => { const { kind, mode, ...b } = f; await signedIn(kind, await post(`/api/${kind}/${mode}`, b)); };
acts['auth-mode'] = (d, el) => { el.closest('form').outerHTML = authForm('guest', d.mode); };
acts.demo = async (d) => signedIn(d.kind, await post(`/api/${d.kind}/login`, { email: d.email, password: 'kubhotel-demo' }));
