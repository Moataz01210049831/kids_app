import { ChildrenError } from '../repositories/children.repository';

/** Arabic message for a failed child-profile request. */
export function childrenErrorMessage(error: unknown): string {
  const code = error instanceof ChildrenError ? error.code : 'unknown';
  switch (code) {
    case 'network':
      return 'تعذّر الاتصال بالخادم، تحقّق من الإنترنت وحاول مرة أخرى';
    case 'invalid-input':
      return 'تحقّق من بيانات الملف وحاول مرة أخرى';
    case 'not-found':
      return 'لم نجد ملف الطفل هذا، ربما حُذف';
    case 'inactive':
      return 'ملف الطفل هذا موقوف حاليًا';
    case 'limit-reached':
      return 'وصلت إلى الحد الأقصى لعدد ملفات الأطفال';
    case 'parent-locked':
      return 'قُفلت لوحة ولي الأمر، أدخل كلمة المرور للمتابعة';
    case 'session-expired':
      return 'انتهت الجلسة، سجّل الدخول مرة أخرى';
    default:
      return 'حدث خطأ غير متوقع، حاول مرة أخرى';
  }
}
