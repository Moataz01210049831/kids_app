import { ArtworkError, type ArtworkErrorCode } from '../repositories/artwork.repository';

const MESSAGES: Record<ArtworkErrorCode, string> = {
  network: 'تعذّر الاتصال، تأكد من الإنترنت وحاول مرة أخرى.',
  'session-expired': 'انتهت الجلسة، سجّل الدخول مرة أخرى.',
  'parent-locked': 'قُفلت لوحة ولي الأمر، أدخل كلمة المرور للمتابعة.',
  'not-found': 'لم نجد هذه الرسمة، ربما حُذفت.',
  'invalid-input': 'تأكد من اسم الرسمة والتصنيف وحاول مرة أخرى.',
  'too-large': 'الصورة كبيرة جدًا. جرّب صورة أصغر.',
  'unsupported-type': 'هذا الملف ليس صورة مدعومة. استخدم صورة JPEG أو PNG أو WebP.',
  corrupt: 'لم نتمكن من قراءة الصورة. جرّب صورة أخرى.',
  dimensions: 'أبعاد الصورة صغيرة جدًا أو كبيرة جدًا. جرّب صورة أخرى.',
  'quota-child': 'وصلت إلى الحد الأقصى لعدد الرسومات. احذف رسومات قديمة لتضيف جديدة.',
  'quota-parent': 'امتلأت مساحة تخزين الحساب. يمكن لولي الأمر حذف رسومات قديمة.',
  'quota-storage': 'مساحة التخزين ممتلئة حاليًا. حاول لاحقًا.',
  'child-unavailable': 'ملف الطفل هذا لم يعد متاحًا.',
  busy: 'الخادم مشغول الآن. حاول مرة أخرى بعد قليل.',
  unavailable: 'رفع الرسومات غير متاح حاليًا. حاول لاحقًا.',
  'invalid-state': 'تغيّرت حالة هذه الرسمة. حدّث الصفحة لترى حالتها الآن.',
  'content-changed': 'عدّل طفلك الرسمة بعد أن فتحتها. راجعها مرة أخرى قبل القرار.',
  'stale-decision': 'تغيّرت الرسمة أو اتُّخذ قرار آخر قبلك. راجعها مرة أخرى.',
  blocked: 'أُزيلت هذه الرسمة من الاستكشاف ولا يمكن نشرها مرة أخرى.',
  'notice-outdated': 'تحدّث تنبيه الخصوصية. اقرأه مرة أخرى قبل الموافقة.',
  'terms-required':
    'يحتاج ولي الأمر إلى الموافقة على الشروط والسياسات الجديدة قبل النشر. افتح منطقة ولي الأمر للمتابعة.',
  'rate-limited': 'أرسلت طلبات نشر كثيرة. حاول مرة أخرى بعد ساعة.',
  'report-limit': 'أرسلت بلاغات كثيرة اليوم. حاول غدًا.',
  'own-artwork': 'هذه رسمتك أنت!',
  unknown: 'حدث خطأ غير متوقع، حاول مرة أخرى.',
};

export function artworkErrorMessage(error: unknown): string {
  return MESSAGES[error instanceof ArtworkError ? error.code : 'unknown'];
}
