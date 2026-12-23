import type { OutgoingMail } from './mail.service';

const APP = 'عالم الإبداع';
const FOOTER = `\n\n— ${APP} (Creativity World)\nهذه رسالة تلقائية، لا ترد عليها. / This is an automatic message, please do not reply.`;

export function resetCodeMail(to: string, code: string, minutes: number): OutgoingMail {
  return {
    to,
    subject: `${APP}: رمز استعادة كلمة المرور / Password reset code`,
    text:
      `رمز استعادة كلمة المرور: ${code}\n` +
      `الرمز صالح لمدة ${minutes} دقيقة ولمرة واحدة فقط. لا تشاركه مع أحد.\n` +
      `إذا لم تطلب استعادة كلمة المرور، تجاهل هذه الرسالة؛ كلمة مرورك لم تتغير.\n\n` +
      `Your password reset code: ${code}\n` +
      `It works once, for ${minutes} minutes. Never share it.\n` +
      `If you did not ask for it, ignore this email; your password has not changed.` +
      FOOTER,
  };
}

export function passwordChangedMail(to: string): OutgoingMail {
  return {
    to,
    subject: `${APP}: تم تغيير كلمة المرور / Password changed`,
    text:
      `تم تغيير كلمة مرور حسابك، وتم تسجيل الخروج من كل الأجهزة.\n` +
      `إذا لم تفعل ذلك، استخدم «نسيت كلمة المرور» فوراً لتعيين كلمة مرور جديدة.\n\n` +
      `Your account password was changed and every device was signed out.\n` +
      `If this was not you, use "Forgot password" right away to set a new one.` +
      FOOTER,
  };
}

export function accountDeletedMail(to: string): OutgoingMail {
  return {
    to,
    subject: `${APP}: تم حذف الحساب / Account deleted`,
    text:
      `تم حذف حسابك في ${APP} مع كل ملفات الأطفال ورسوماتهم وبياناتهم.\n` +
      `لا نحتفظ بأي نسخة من بياناتك إلا في النسخ الاحتياطية لمدة أقصاها 30 يوماً.\n\n` +
      `Your ${APP} account was deleted with all child profiles, artwork and data.\n` +
      `No copy is kept except in backups, for up to 30 days.` +
      FOOTER,
  };
}
