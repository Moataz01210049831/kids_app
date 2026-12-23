/**
 * Server-rendered pages of the public account web pages (no JavaScript, every value escaped). Arabic
 * first with a short English line, like the legal pages.
 */

export const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const STYLE = `
  :root { color-scheme: light; --ink: #2a1f4d; --muted: #6e6790; --brand: #7b3fe4; --soft: #f5effd; --danger: #c62f3b; }
  * { box-sizing: border-box; }
  body { margin: 0; font: 16px/1.7 system-ui, -apple-system, "Segoe UI", Tahoma, Arial, sans-serif; color: var(--ink); background: #f8f5fd; }
  main { max-width: 520px; margin: 0 auto; padding: 28px 18px 64px; }
  .app { color: var(--brand); font-weight: 800; margin: 0 0 4px; }
  h1 { font-size: 24px; line-height: 1.35; margin: 0 0 4px; }
  .en { color: var(--muted); font-size: 14px; margin: 0 0 12px; }
  .card { background: #fff; border: 1px solid #e7e1f5; border-radius: 20px; padding: 18px; margin-top: 16px; }
  label { display: block; font-weight: 700; margin: 12px 0 4px; }
  label small { display: block; font-weight: 400; color: var(--muted); }
  input[type=email], input[type=password], input[type=text] { width: 100%; min-height: 48px; padding: 10px 12px; font: inherit; border: 1.5px solid #cfc6ec; border-radius: 12px; background: #fff; }
  input:focus { outline: 2px solid var(--brand); outline-offset: 1px; }
  .check { display: flex; gap: 10px; align-items: flex-start; margin-top: 14px; font-weight: 400; }
  .check input { width: 22px; height: 22px; margin-top: 4px; flex: none; }
  button { width: 100%; min-height: 50px; margin-top: 18px; border: 0; border-radius: 999px; font: inherit; font-weight: 800; color: #fff; background: var(--brand); cursor: pointer; }
  button.danger { background: var(--danger); }
  ul { padding-inline-start: 22px; margin: 8px 0; }
  .msg { padding: 12px 14px; border-radius: 14px; margin-top: 16px; font-weight: 700; }
  .msg.error { background: #fff1f2; color: #9b1c31; }
  .msg.ok { background: #ecfbef; color: #1d6b2f; }
  a { color: var(--brand); font-weight: 700; }
  .links { margin-top: 18px; font-size: 14px; }
`;

export interface Message {
  kind: 'error' | 'ok';
  ar: string;
  en: string;
}

function messageHtml(message?: Message): string {
  if (!message) return '';
  return `<p class="msg ${message.kind}" role="${message.kind === 'error' ? 'alert' : 'status'}">${escapeHtml(message.ar)}<br><span lang="en" dir="ltr">${escapeHtml(message.en)}</span></p>`;
}

export function layout(titleAr: string, titleEn: string, body: string): string {
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escapeHtml(titleAr)} | عالم الإبداع</title>
<style>${STYLE}</style>
</head>
<body>
<main>
<p class="app">عالم الإبداع <span lang="en" dir="ltr">· Creativity World</span></p>
<h1>${escapeHtml(titleAr)}</h1>
<p class="en" lang="en" dir="ltr">${escapeHtml(titleEn)}</p>
${body}
</main>
</body>
</html>`;
}

const emailField = (value = '') => `
<label for="email">البريد الإلكتروني <small lang="en" dir="ltr">Email</small></label>
<input id="email" name="email" type="email" autocomplete="email" required maxlength="254" dir="ltr" value="${escapeHtml(value)}">`;

// ---------- Account deletion ----------

export function deletePage(options: { email?: string; message?: Message } = {}): string {
  return layout(
    'حذف الحساب',
    'Delete your account',
    `${messageHtml(options.message)}
<div class="card">
  <p>يحذف هذا الحساب نهائياً مع كل ما فيه:</p>
  <ul>
    <li>حساب ولي الأمر وبيانات تسجيل الدخول.</li>
    <li>كل ملفات الأطفال، وكل الرسومات وصورها.</li>
    <li>الرسومات المنشورة في «استكشاف»، والتشجيعات والبلاغات المرتبطة بها.</li>
  </ul>
  <p>لا يمكن التراجع عن الحذف. قد تبقى نسخة في النسخ الاحتياطية لمدة أقصاها 30 يوماً ثم تُحذف.</p>
  <p class="en" lang="en" dir="ltr">This permanently deletes the parent account, every child profile, all artwork and pictures, published artwork with its encouragements and reports. It cannot be undone. Backup copies are deleted within 30 days.</p>
  <form method="post" action="delete" autocomplete="off">
    ${emailField(options.email)}
    <label for="password">كلمة المرور <small lang="en" dir="ltr">Password</small></label>
    <input id="password" name="password" type="password" autocomplete="current-password" required maxlength="128">
    <label class="check"><input type="checkbox" name="confirm" value="yes" required><span>أفهم أن الحذف نهائي ولا يمكن التراجع عنه. <span lang="en" dir="ltr">I understand this is permanent.</span></span></label>
    <button class="danger" type="submit">حذف الحساب نهائياً · Delete account</button>
  </form>
  <p class="links">نسيت كلمة المرور؟ <a href="../password/forgot">استعادة كلمة المرور</a> · <a href="../password/forgot" lang="en">Forgot password</a></p>
</div>`,
  );
}

export function deletedPage(): string {
  return layout(
    'تم حذف الحساب',
    'Your account was deleted',
    messageHtml({
      kind: 'ok',
      ar: 'حُذف الحساب وكل ملفات الأطفال ورسوماتهم وبياناتهم. يمكنك حذف التطبيق من جهازك.',
      en: 'The account, all child profiles, artwork and data were deleted. You can uninstall the app.',
    }),
  );
}

// ---------- Password recovery ----------

export function forgotPage(options: { email?: string; message?: Message } = {}): string {
  return layout(
    'استعادة كلمة المرور',
    'Reset your password',
    `${messageHtml(options.message)}
<div class="card">
  <p>اكتب البريد الإلكتروني لحسابك، وسنرسل إليه رمزاً من 8 أرقام صالحاً لمدة 30 دقيقة.</p>
  <p class="en" lang="en" dir="ltr">Enter your account email. We will send an 8-digit code, valid for 30 minutes.</p>
  <form method="post" action="forgot">
    ${emailField(options.email)}
    <button type="submit">إرسال الرمز · Send code</button>
  </form>
</div>`,
  );
}

export function resetPage(options: { email: string; message?: Message }): string {
  return layout(
    'تعيين كلمة مرور جديدة',
    'Set a new password',
    `${messageHtml(options.message)}
<div class="card">
  <p>إذا كان البريد مسجّلاً لدينا، فقد أرسلنا إليه رمزاً. تحقّق من البريد الوارد والرسائل غير المرغوب فيها.</p>
  <p class="en" lang="en" dir="ltr">If this email is registered, a code is on its way. Check your inbox and spam folder.</p>
  <form method="post" action="reset" autocomplete="off">
    ${emailField(options.email)}
    <label for="code">الرمز (8 أرقام) <small lang="en" dir="ltr">Code (8 digits)</small></label>
    <input id="code" name="code" type="text" inputmode="numeric" autocomplete="one-time-code" required maxlength="16" dir="ltr">
    <label for="newPassword">كلمة المرور الجديدة (8 أحرف على الأقل) <small lang="en" dir="ltr">New password (at least 8 characters)</small></label>
    <input id="newPassword" name="newPassword" type="password" autocomplete="new-password" required minlength="8" maxlength="128">
    <button type="submit">حفظ كلمة المرور · Save password</button>
  </form>
  <p class="links"><a href="forgot">إرسال رمز جديد</a> · <a href="forgot" lang="en">Send a new code</a></p>
</div>`,
  );
}

export function passwordChangedPage(): string {
  return layout(
    'تم تغيير كلمة المرور',
    'Password changed',
    messageHtml({
      kind: 'ok',
      ar: 'تم حفظ كلمة المرور الجديدة وتسجيل الخروج من كل الأجهزة. سجّل الدخول في التطبيق بكلمة المرور الجديدة.',
      en: 'Your new password is saved and every device was signed out. Sign in to the app with the new password.',
    }),
  );
}

export const MESSAGES = {
  invalidCredentials: {
    kind: 'error',
    ar: 'البريد الإلكتروني أو كلمة المرور غير صحيحة.',
    en: 'Incorrect email or password.',
  },
  confirmRequired: {
    kind: 'error',
    ar: 'أكّد أنك تفهم أن الحذف نهائي.',
    en: 'Please confirm that deletion is permanent.',
  },
  invalidInput: { kind: 'error', ar: 'تحقّق من البيانات المدخلة وحاول مرة أخرى.', en: 'Please check what you entered.' },
  invalidCode: {
    kind: 'error',
    ar: 'الرمز غير صحيح أو انتهت صلاحيته. اطلب رمزاً جديداً.',
    en: 'The code is wrong or has expired. Ask for a new one.',
  },
  weakPassword: {
    kind: 'error',
    ar: 'كلمة المرور يجب أن تكون من 8 إلى 128 حرفاً.',
    en: 'The password must be 8 to 128 characters.',
  },
  tooMany: {
    kind: 'error',
    ar: 'محاولات كثيرة. حاول مرة أخرى بعد قليل.',
    en: 'Too many attempts. Please try again later.',
  },
  emailUnavailable: {
    kind: 'error',
    ar: 'إرسال البريد غير متاح الآن. حاول لاحقاً.',
    en: 'Email is not available right now. Please try again later.',
  },
  unexpected: { kind: 'error', ar: 'حدث خطأ غير متوقع. حاول مرة أخرى.', en: 'Something went wrong. Please try again.' },
} as const satisfies Record<string, Message>;
