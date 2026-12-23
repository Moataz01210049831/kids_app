import { AuthError } from '../repositories/auth.repository';

/** Arabic message for an auth or session failure (login, registration, password prompts, profile switching). */
export function authErrorMessage(error: unknown): string {
  const code = error instanceof AuthError ? error.code : 'unknown';
  switch (code) {
    case 'invalid-credentials':
      return 'البريد الإلكتروني أو كلمة المرور غير صحيحة';
    case 'email-in-use':
      return 'هذا البريد الإلكتروني مسجّل بالفعل، سجّل الدخول بدلًا من ذلك';
    case 'too-many-requests': {
      const seconds = error instanceof AuthError ? error.retryAfterSeconds : undefined;
      return seconds
        ? `محاولات كثيرة، حاول مرة أخرى بعد ${formatWait(seconds)}`
        : 'محاولات كثيرة، حاول مرة أخرى بعد قليل';
    }
    case 'network':
      return 'تعذّر الاتصال بالخادم، تحقّق من الإنترنت وحاول مرة أخرى';
    case 'invalid-input':
    case 'invalid-email':
    case 'weak-password':
      return 'تحقّق من البيانات المدخلة وحاول مرة أخرى';
    case 'session-expired':
      return 'انتهت الجلسة، سجّل الدخول مرة أخرى';
    case 'child-unavailable':
      return 'ملف الطفل هذا لم يعد متاحًا';
    case 'invite-required':
      return 'التطبيق في مرحلة تجريبية مغلقة: اكتب رمز الدعوة الذي وصلك';
    case 'invalid-invite-code':
      return 'رمز الدعوة غير صحيح، تأكد منه وحاول مرة أخرى';
    case 'adult-required':
      return 'يُنشئ الحساب ويديره ولي الأمر أو شخص بالغ مسؤول عن الطفل';
    case 'terms-outdated':
      return 'تم تحديث الشروط والسياسات، أعد فتح التطبيق لقراءة النسخة الجديدة';
    case 'invalid-reset-code':
      return 'الرمز غير صحيح أو انتهت صلاحيته، اطلب رمزًا جديدًا';
    case 'email-unavailable':
      return 'تعذّر إرسال البريد الإلكتروني الآن، حاول مرة أخرى لاحقًا';
    default:
      return 'حدث خطأ غير متوقع، حاول مرة أخرى';
  }
}

/** Arabic counting for the wait time (المعدود): ثانية/ثوانٍ، دقيقة/دقيقتين/دقائق. */
export function formatWait(seconds: number): string {
  if (seconds < 60) {
    if (seconds <= 1) return 'ثانية';
    if (seconds === 2) return 'ثانيتين';
    return seconds <= 10 ? `${seconds} ثوانٍ` : `${seconds} ثانية`;
  }
  const minutes = Math.ceil(seconds / 60);
  if (minutes === 1) return 'دقيقة';
  if (minutes === 2) return 'دقيقتين';
  return minutes <= 10 ? `${minutes} دقائق` : `${minutes} دقيقة`;
}
