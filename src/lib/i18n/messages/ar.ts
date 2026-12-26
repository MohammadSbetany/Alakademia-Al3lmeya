// The only file in src/ with Arabic text
export const messages = {
  app: {
    name: 'الأكاديمية العلمية للعلوم الشرعية',
  },
  ui: {
    confirm: 'تأكيد',
    // Not 'إلغاء', which is easy to confuse with the action 'إلغاء التفعيل'
    cancel: 'رجوع',
    close: 'إغلاق',
    pending: 'جارٍ التنفيذ…',
    required: 'مطلوب',
  },
  fields: {
    phoneNumber: 'رقم الهاتف',
    idNumber: 'رقم الهوية',
    code: 'رمز التفعيل',
    newPassword: 'كلمة المرور الجديدة',
    passwordConfirmation: 'تأكيد كلمة المرور',
  },
  login: {
    title: 'تسجيل الدخول',
    firstTime: 'أول مرة تدخل الموقع؟',
  },
  activate: {
    title: 'تفعيل الحساب',
    intro: 'أدخل رمز التفعيل الذي أعطتك إياه الإدارة، ثم اختر كلمة مرور.',
    passwordHint: '8 أحرف على الأقل',
    submit: 'تفعيل الحساب والدخول',
    haveAccount: 'حسابك مفعّل؟',
  },
  forbidden: {
    title: 'الوصول غير مسموح',
    toDashboard: 'العودة إلى صفحتي الرئيسية',
  },
  navigation: {
    label: 'القائمة الرئيسية',
    dashboard: 'الرئيسية',
    accounts: 'الحسابات',
  },
  dashboard: {
    welcome: 'مرحباً',
    adminSoon: 'ستظهر هنا أدوات إدارة الأكاديمية.',
    teacherSoon: 'ستظهر هنا موادك ومحاضراتك وامتحاناتك.',
    studentSoon: 'ستظهر هنا موادك ومحاضراتك وامتحاناتك ودرجاتك.',
  },
  roles: {
    ADMIN: 'مدير',
    TEACHER: 'معلم',
    STUDENT: 'طالب',
  },
  pagination: {
    label: 'الصفحات',
    page: 'صفحة',
    previous: 'السابق',
    next: 'التالي',
  },
  accounts: {
    title: 'الحسابات',
    fullName: 'الاسم الكامل',
    role: 'الدور',
    status: 'الحالة',
    active: 'نشط',
    inactive: 'غير نشط',
    list: {
      search: 'الاسم أو رقم الهاتف',
      all: 'الكل',
      submit: 'بحث',
      clear: 'عرض كل الحسابات',
      count: 'عدد الحسابات:',
      empty: 'لا توجد حسابات مطابقة',
    },
    toList: 'العودة إلى الحسابات',
    create: {
      title: 'إنشاء حساب',
      chooseRole: 'اختر الدور',
      done: 'تم إنشاء حساب',
      another: 'إنشاء حساب آخر',
    },
    code: {
      first: 'رمز التفعيل (صالح لمدة 7 أيام):',
      renewed: 'رمز التفعيل الجديد (صالح لمدة 7 أيام):',
      once: 'انسخ الرمز الآن وأعطه لصاحب الحساب. لن يظهر مرة أخرى.',
    },
  },
  // Error texts, the same as the table in the design
  account: {
    nameInvalid: 'اكتب الاسم الكامل بالأحرف، بحد أقصى 100 حرف',
    roleInvalid: 'اختر الدور: معلم أو طالب',
    phoneInvalid: 'صيغة رقم الهاتف غير صحيحة',
    idNumberInvalid: 'رقم الهوية يجب أن يتكون من 9 أرقام',
    idNumberTaken: 'رقم الهوية مستخدم بالفعل',
    cannotDeactivateSelf: 'لا يمكنك إلغاء تفعيل حسابك',
    cannotDeactivateLastAdmin: 'لا يمكن إلغاء تفعيل آخر مدير',
  },
  auth: {
    invalidCredentials: 'بيانات الدخول غير صحيحة',
    accountInactive: 'الحساب غير نشط',
    rateLimited: 'بيانات الدخول غير صحيحة. حاول مرة أخرى بعد 15 دقيقة',
    busy: 'الموقع مشغول الآن. حاول مرة أخرى بعد لحظات',
    sessionExpired: 'انتهت صلاحية الجلسة. يرجى تسجيل الدخول مرة أخرى',
    forbidden: 'ليس لديك صلاحية للوصول إلى هذه الصفحة',
  },
  activation: {
    codeInvalid: 'رمز التفعيل غير صحيح',
    codeExpired: 'رمز التفعيل منتهي الصلاحية. اتصل بالإدارة',
    accountInactive: 'الحساب غير نشط. اتصل بالإدارة',
    passwordTooShort: 'كلمة المرور يجب أن تكون 8 أحرف على الأقل',
    passwordTooLong: 'كلمة المرور يجب ألا تزيد على 128 حرفًا',
    passwordMismatch: 'كلمات المرور غير متطابقة',
  },
} as const
