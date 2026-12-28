// The only file in src/ with Arabic text
export const messages = {
  app: {
    name: 'الأكاديمية العلمية للعلوم الشرعية',
    // Below the icon on the home screen of a phone
    shortName: 'الأكاديمية العلمية',
  },
  ui: {
    // Not 'إلغاء', which is easy to confuse with the action 'إلغاء التفعيل'
    cancel: 'رجوع',
    pending: 'جارٍ التنفيذ…',
    required: 'مطلوب',
    notFound: 'الصفحة غير موجودة',
    listSeparator: '، ',
    fieldRequired: 'هذا الحقل مطلوب',
    save: 'حفظ',
    edit: 'تعديل',
    dateInvalid: 'التاريخ غير صحيح',
    noFile: 'لم يُختر أي ملف', // New, for the project owner to review
  },
  // The forms of a noun after a number, for counted(). `few`: 3 to 10, `many`: 11 to 99, `other`: 100 and more.
  // A text uses them as {count:minute}, or {count:student:genitive} where its sentence needs the genitive
  nouns: {
    minute: {
      // Minutes are rounded down
      zero: 'أقل من دقيقة',
      one: 'دقيقة واحدة', two: 'دقيقتان', twoGenitive: 'دقيقتين', few: 'دقائق', many: 'دقيقة', other: 'دقيقة',
    },
    subject: { one: 'مادة واحدة', two: 'مادتان', twoGenitive: 'مادتين', few: 'مواد', many: 'مادة', other: 'مادة' },
    student: { one: 'طالب واحد', two: 'طالبان', twoGenitive: 'طالبين', few: 'طلاب', many: 'طالبًا', other: 'طالب' },
    offering: { one: 'مقرر واحد', two: 'مقرران', twoGenitive: 'مقررين', few: 'مقررات', many: 'مقررًا', other: 'مقرر' },
    question: { one: 'سؤال واحد', two: 'سؤالان', twoGenitive: 'سؤالين', few: 'أسئلة', many: 'سؤالًا', other: 'سؤال' },
    account: { one: 'حساب واحد', two: 'حسابان', twoGenitive: 'حسابين', few: 'حسابات', many: 'حسابًا', other: 'حساب' },
    practiceExam: {
      one: 'اختبار تدريبي واحد', two: 'اختباران تدريبيان', twoGenitive: 'اختبارين تدريبيين',
      few: 'اختبارات تدريبية', many: 'اختبارًا تدريبيًا', other: 'اختبار تدريبي',
    },
  },
  // The words of Intl for ar-PS, so every browser and the server show the same
  dates: {
    months: [
      'كانون الثاني', 'شباط', 'آذار', 'نيسان', 'أيار', 'حزيران', 'تموز', 'آب', 'أيلول', 'تشرين الأول', 'تشرين الثاني', 'كانون الأول',
    ],
    weekdays: ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'],
    morning: 'ص', afternoon: 'م', dateTime: '{date} في {time}',
  },
  fields: {
    phoneNumber: 'رقم الهاتف',
    idNumber: 'رقم الهوية',
    // The button below the ID number on a phone: which keyboard the field opens
    withLetters: 'الرقم فيه حروف', onlyDigits: 'الرقم أرقام فقط',
  },
  login: {
    title: 'تسجيل الدخول',
    rememberMe: 'تذكرني',
    submit: 'تسجيل الدخول',
    checkIdNumber: 'رقم الهوية يتكون عادةً من 9 أرقام. راجعه، وإذا كان صحيحًا فاضغط «تسجيل الدخول» مرة أخرى',
  },
  // Titles in the browser tab, for the pages that would have the title of their list. All new, for the project owner to review.
  // Without the name of a person, a class or a subject: the browser keeps them in its history
  tab: {
    class: 'الصف',
    offering: 'المقرر',
    lecture: 'المحاضرة',
    exam: 'الامتحان',
    attempt: 'حل الامتحان',
    practice: 'حل اختبار تدريبي',
    practiceResult: 'نتيجة اختبار تدريبي',
    subjectQuestions: 'أسئلة المادة',
    subjectBook: 'كتاب المادة',
    readBook: 'قراءة الكتاب',
    readFile: 'قراءة ملف الكتاب',
    bookProblem: 'تعذّر فتح الكتاب',
    addSubjectToStudent: 'إضافة مادة للطالب',
    readyExam: 'رسائل العلامة الكاملة',
  },
  // The second line of an empty list (EmptyNote): why it is empty, and what fills it. All new, for the project owner to review
  emptyHint: {
    // Admin
    start: 'ابدأ من هنا',
    startYear: 'أنشئ العام الأكاديمي الأول، وبعده المواد والصفوف والحسابات',
    startSubjects: 'الخطوة التالية: أضف المواد',
    startClass: 'الخطوة التالية: أنشئ أول صف وأضف إليه مواده',
    startTeachers: 'الخطوة التالية: أنشئ حسابات المعلمين',
    startStudents: 'الخطوة التالية: أنشئ حسابات الطلاب',
    year: 'أضف العام الأول من النموذج أدناه',
    yearFirst: 'أنشئ العام الأكاديمي أولًا، ثم الصفوف',
    subject: 'أضف أول مادة من النموذج أعلاه',
    classes: 'أنشئ الصف من الزر في أعلى الصفحة، ثم أضف إليه المواد والطلاب',
    subjectsLater: 'تستطيع إنشاء الصف الآن وإضافة مواده لاحقًا، بعد إضافة المواد إلى الموقع',
    subjectsFirst: 'أضف المواد إلى الموقع أولًا، ثم أضفها إلى الصفوف',
    nextClass: 'أنشئ صفوف العام الجديد أولًا، ثم اختر الصف من هنا',
    noStudentAccounts: 'لا توجد حسابات طلاب',
    studentAccounts: 'أنشئ حسابات الطلاب أولًا، ثم أضفهم إلى الصف',
    classSubjects: 'أضف مواد الصف أولًا، ليُسجَّل الطلاب فيها عند إضافتهم',
    allSubjectsTaken: 'كل المواد مضافة إلى هذا الفصل',
    teacherAccounts: 'أنشئ حساب المعلم أولًا، ثم أسند إليه المقرر',
    offeringStudents: 'أضف الطلاب من صفحة الصف',
    offeringLectures: 'أضف المحاضرات من الزرين في أعلى الصفحة',
    recitationClass: 'أنشئ الصف أولًا، ثم سجّل تسميع طلابه',
    hizb: 'حدّده من «{title}» في أعلى الصفحة',
    books: 'أضف المواد أولًا، ثم ارفع كتاب كل مادة',
    noOfferings: 'لا توجد مقررات',
    offerings: 'يُنشأ المقرر عند إضافة مادة إلى صف',
    singleSubject: 'تظهر هنا مواد صفوف هذا العام التي يستطيع الطالب أخذها',
    lectures: 'تعرض القائمة الفترة المختارة فقط. تُضاف المحاضرات من صفحة المقرر: افتح الصف، ثم المقرر',
    missing: 'تظهر هنا المحاضرات التي انتهت ولم يُسجَّل حضور كل طلابها',
    banks: 'لكل مادة بنك أسئلة. أضف المواد أولًا',
    import: 'تظهر هنا الملفات التي استُوردت منها أسئلة هذه المادة',
    bank: 'أضف الأسئلة إلى بنك المادة أولًا، أو اكتب سؤالًا جديدًا هنا',
    exams: 'يظهر الامتحانان النصفي والنهائي هنا عند إضافة مادة إلى صف',
    followUp: 'تظهر هنا مسودات الامتحانات التي ليس لها موعد، أو اقترب موعدها، أو فات',
    release: 'تظهر هنا المقررات التي فيها طلاب اكتملت علاماتهم',
    lastRelease: 'يظهر الملخص هنا بعد أول إصدار للعلامات',
    results: 'تظهر هنا نتيجة امتحان وصلت أو تغيّرت بعد إدخال علامة من الإدارة أو إصدار العلامة',
    decisions: 'يظهر هنا، بعد إصدار علامات السنة، كل طالب تحتاج نتيجته إلى قرار منك',
    requests: 'يظهر هنا طلب الطالب الذي فاته امتحان',
    ready: 'تظهر هنا نتائج الامتحانين النصفي والنهائي بعد انتهاء الامتحان وامتحاناته التعويضية',
    reports: 'تظهر هنا بلاغات الطلاب عن خطأ في سؤال من اختبار تدريبي أو من نتيجة امتحان',
    waiting: 'يظهر هنا الطالب الذي سُجّلت نتيجة سنته ولم يُضف إلى صف جديد بعد',
    // Teacher
    assigned: 'تظهر هنا بعد أن تسندها الإدارة إليك',
    adminAddsStudents: 'تضيف الإدارة الطلاب إلى المقرر',
    adminAddsLectures: 'تضيف الإدارة مواعيد المحاضرات',
    adminSetsHizb: 'تواصل مع الإدارة',
    teacherExams: 'تظهر هنا امتحانات المقررات التي تسندها الإدارة إليك',
    teacherBooks: 'تظهر هنا كتب المقررات التي تسندها الإدارة إليك',
    // Student
    enrolled: 'تسجّلك الإدارة في صفك ومواده',
    studentBooks: 'تظهر هنا كتب موادك بعد أن تسجّلك الإدارة فيها',
    adminAddsSubjects: 'تضيف الإدارة مواد الصف',
    ownLectures: 'تظهر هنا مواعيد محاضراتك بعد أن تضيفها الإدارة',
    attendance: 'يظهر حضورك هنا بعد أول محاضرة',
    ownExams: 'يظهر الامتحان هنا بعد نشره',
    ownGrades: 'تظهر علامتك هنا بعد إصدارها',
  },
  forbidden: {
    title: 'الوصول غير مسموح',
    toDashboard: 'العودة إلى صفحتي الرئيسية',
  },
  notFound: {
    title: 'الصفحة غير موجودة',
    toStart: 'العودة إلى الصفحة الرئيسية',
  },
  failed: {
    title: 'تعذّر فتح الصفحة',
    text: 'حدث خطأ غير متوقع. حاول مرة أخرى بعد لحظات.',
    retry: 'إعادة المحاولة',
  },
  navigation: {
    label: 'القائمة الرئيسية',
    skip: 'الانتقال إلى محتوى الصفحة',
    dashboard: 'الرئيسية',
    accounts: 'الحسابات',
    logout: 'تسجيل الخروج',
  },
  // New, for the project owner to review. Shown over a page that comes back, until the site has answered (SessionWatch)
  session: {
    checking: 'جارٍ التحقق من تسجيل الدخول…',
    unknown: 'تعذّر التحقق من تسجيل الدخول. تحقق من الاتصال وحاول مرة أخرى',
    retry: 'إعادة المحاولة',
  },
  dashboard: {
    welcome: 'مرحبًا',
    // NEW TEXTS: for the project owner to review
    all: 'كل الأقسام',
    today: 'محاضراتك اليوم', nextLecture: 'المحاضرة القادمة',
    // The teacher
    waiting: 'ما ينتظرك الآن', draft: 'لم يُنشر بعد. البداية: {date}', withoutActivities: 'طلاب بلا علامة: {count}',
    // The student
    openExam: 'لديك امتحان متاح الآن', nextExam: 'الامتحان القادم',
    // Admin
    needsYou: 'ما ينتظرك الآن', nothing: 'لا شيء ينتظرك الآن',
    followUp: 'امتحانات تحتاج إلى متابعة', ready: 'مقررات جاهزة لإصدار العلامات',
    waitingList: 'طلاب ينتظرون صفًا جديدًا', // Below 'قائمة الانتظار'
    group: { people: 'الحسابات والصفوف', teaching: 'التدريس', exams: 'الامتحانات والعلامات', site: 'الموقع' },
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
    found: 'عدد النتائج في هذه الصفحة: {count}', // Only for screen readers. New, for the project owner to review
  },
  accounts: {
    title: 'الحسابات',
    fullName: 'الاسم الكامل',
    role: 'الدور',
    status: 'الحالة',
    active: 'نشط',
    inactive: 'غير نشط',
    list: {
      search: 'ابحث بالاسم أو رقم الهاتف',
      all: 'الكل',
      submit: 'بحث',
      clear: 'عرض كل الحسابات',
      count: 'عدد الحسابات:',
      empty: 'لا توجد حسابات مطابقة',
      actions: 'الإجراءات', // Head of a column. New, for the project owner to review
    },
    toList: 'العودة إلى الحسابات',
    savedPhone: 'سيُحفظ رقم الهاتف هكذا:', // In the dialog of W57, before the number
    create: {
      title: 'إنشاء حساب',
      chooseRole: 'اختر الدور',
      done: 'تم إنشاء حساب',
      canLogIn: 'يستطيع صاحب الحساب الدخول الآن برقم الهاتف ورقم الهوية.',
      another: 'إنشاء حساب آخر',
      admin: 'إنشاء حساب مدير', // The button of the dialog of W59
    },
    // New, for the project owner to review. The page for the lines of a spreadsheet
    many: {
      title: 'إنشاء عدة حسابات',
      lines: 'أسطر الحسابات',
      order: 'انسخ الأسطر من جدول البيانات والصقها هنا، كل حساب في سطر. ترتيب الأعمدة: الاسم الكامل، ثم رقم الهاتف، ثم رقم الهوية. الحد الأقصى في المرة الواحدة 300 سطر.',
      zeros: 'إذا اختفى الصفر من أول الأرقام في الجدول، فاجعل تنسيق العمودين «نص» وأعد كتابة هذه الأرقام قبل النسخ.',
      check: 'معاينة',
      preview: 'نتيجة المعاينة',
      right: 'أسطر صحيحة: {count}',
      review: 'أسطر تحتاج إلى مراجعة: {count}',
      wrong: 'أسطر فيها أخطاء: {count}',
      header: 'السطر {line} فيه أسماء الأعمدة، فلا يُحسب.',
      // Not shown: a line with one of them in a number column has the names of the columns
      columnWords: ['هاتف', 'جوال', 'موبايل', 'محمول', 'هوية', 'هويه'],
      wrongStay: 'لن تُنشأ حسابات الأسطر التي فيها أخطاء، وستبقى في المربع لتصحّحها.',
      takenLater: 'إذا كان رقم هوية مستخدمًا في حساب آخر، فسيظهر ذلك بعد الإنشاء، ويبقى سطره في المربع.',
      submit: 'إنشاء {count:account:genitive}',
      changed: 'تغيّر النص أو الدور. اضغط «معاينة» مرة أخرى قبل الإنشاء.',
      wrongLines: 'الأسطر التي فيها أخطاء',
      reviewLines: 'الأسطر التي تحتاج إلى مراجعة',
      rightLines: 'الأسطر الصحيحة',
      zeroLost: {
        phoneNumber: 'قد يكون الصفر الأول في رقم الهاتف ناقصًا، لأن برامج الجداول تحذفه. قارن الرقم بالأصل.',
        idNumber: 'قد يكون الصفر الأول في رقم الهوية ناقصًا، لأن برامج الجداول تحذفه. قارن الرقم بالأصل.',
      },
      zeroLines: 'قد يكون الصفر الأول ناقصًا في الأسطر: {lines}',
      // In the dialog of the warnings, below their texts
      otherPhoneLines: 'رقم هاتف من دولة أخرى في الأسطر: {lines}',
      otherIdLines: 'رقم هوية ليس 9 أرقام في الأسطر: {lines}',
      line: 'السطر {line}',
      fix: 'تصحيح السطر {line}',
      columns: 'يجب أن يكون في السطر ثلاثة أعمدة: الاسم الكامل، ثم رقم الهاتف، ثم رقم الهوية',
      sameIdNumber: 'رقم الهوية مكرر في النص. الأسطر الأخرى: {lines}',
      samePhoneNumber: 'رقم الهاتف مكرر في النص. الأسطر الأخرى: {lines}. هذا مسموح إذا كان الهاتف مشتركًا.',
      done: 'تم إنشاء {count:account:genitive}',
      none: 'لم يُنشأ أي حساب جديد',
      rest: 'بقيت في المربع الأسطر التي لم تُنشأ حساباتها. صحّحها ثم اضغط «معاينة».',
      restAfterLost: 'المحاولة السابقة بقيت بلا رد. إذا ظهرت عند سطر عبارة «رقم الهوية مستخدم بالفعل»، فربما أُنشئ حسابه فيها. ابحث عن الاسم في صفحة «الحسابات» قبل أن تغيّر السطر.',
      canLogIn: 'يستطيع أصحاب الحسابات الدخول الآن برقم الهاتف ورقم الهوية.',
      another: 'إنشاء حسابات أخرى',
      empty: 'الصق سطرًا واحدًا على الأقل',
      tooMany: 'الحد الأقصى في المرة الواحدة 300 سطر. أزل بعض الأسطر وأنشئ حساباتها بعد ذلك',
      tooLong: 'النص أطول من المسموح. أزل بعض الأسطر وأنشئ حساباتها بعد ذلك',
      noAnswer: 'تعذّر التأكد من إنشاء الحسابات، وربما أُنشئت. حاول مرة أخرى، فلن يُنشأ أي حساب مرتين. إذا كان الحساب قد أُنشئ، فستظهر عند سطره عبارة «رقم الهوية مستخدم بالفعل».',
    },
    edit: {
      title: 'تعديل الحساب',
      open: 'تعديل',
      currentIdNumber: 'رقم الهوية الحالي:',
      newIdNumber: 'رقم هوية جديد',
      newIdNumberHint: 'اتركه فارغًا إذا لم يتغير',
      submit: 'حفظ التغييرات',
      saved: 'تم حفظ التغييرات',
    },
    deactivate: {
      open: 'إلغاء التفعيل',
      title: 'إلغاء تفعيل حساب',
      text: 'سيخرج صاحب الحساب من الموقع الآن ولن يستطيع الدخول. تبقى كل بياناته محفوظة، ويمكنك إعادة التفعيل لاحقًا.',
      done: 'تم إلغاء تفعيل حساب',
    },
    reactivate: {
      open: 'إعادة التفعيل',
      title: 'إعادة تفعيل حساب',
      text: 'سيستطيع صاحب الحساب الدخول من جديد برقم الهاتف ورقم الهوية نفسيهما.',
      done: 'تمت إعادة تفعيل حساب',
    },
  },
  // Error texts, the same as the table in the design
  account: {
    nameInvalid: 'اكتب الاسم الكامل بالأحرف، بحد أقصى 100 حرف',
    roleInvalid: 'اختر الدور من القائمة',
    phoneInvalid: 'صيغة رقم الهاتف غير صحيحة. الرقم من دولة أخرى يُكتب مع + ورمز الدولة',
    idNumberInvalid: 'رقم الهوية 9 أرقام. رقم جواز السفر أو هوية من دولة أخرى: من 6 إلى 20 خانة، أرقام وحروف إنجليزية فقط',
    idNumberTaken: 'رقم الهوية مستخدم بالفعل',
    staleData: 'تغيّرت بيانات الحساب. حدّث الصفحة وحاول مرة أخرى',
    cannotDeactivateSelf: 'لا يمكنك إلغاء تفعيل حسابك',
    cannotDeactivateLastAdmin: 'لا يمكن إلغاء تفعيل آخر مدير',
  },
  auth: {
    invalidCredentials: 'بيانات الدخول غير صحيحة',
    accountInactive: 'الحساب غير نشط. تواصل مع الإدارة',
    rateLimited: 'بيانات الدخول غير صحيحة. حاول مرة أخرى بعد 15 دقيقة',
    busy: 'الموقع مشغول الآن. حاول مرة أخرى بعد لحظات',
    sessionExpired: 'انتهت صلاحية الجلسة. سجّل الدخول مرة أخرى',
    forbidden: 'ليس لديك صلاحية للوصول إلى هذه الصفحة',
    actionForbidden: 'ليس لديك صلاحية لتنفيذ هذا الإجراء',
  },
  // Academic structure. {name} is filled in by fillText()
  warning: {
    title: 'تنبيه',
    question: 'هل تريد المتابعة؟',
    continue: 'متابعة',
    adminOnly: 'هذا الإجراء للإدارة فقط',
    nothingSaved: 'لم يُحفظ شيء. راجع اختيارك ثم حاول مرة أخرى', // New, for the project owner to review
    W1: 'سيصبح لدى الطالب {count:subject} في هذا الفصل، والحد المعتاد 3 مواد.',
    W2: 'سيصبح لدى الصف {count:subject} في {semester}، والحد المعتاد 3 مواد.',
    W3: 'مادة {subject} موجودة في الفصل الآخر لهذا الصف.',
    W4: 'انتهى هذا الفصل الدراسي.',
    W5: 'سينتهي تسجيل طلاب الصف في هذه المادة. عدد الطلاب: {count}.',
    W6: 'لهذا الصف مواد أو طلاب، وسيشملهم هذا التغيير.',
    W7: 'يوجد طلاب مسجلون في هذه الفترة. عدد الطلاب: {count}.',
    W8: 'الطالب مسجل في هذه المادة في مقرر آخر في الفصل نفسه.',
    W9: 'هذا الحساب غير نشط، ولا يستطيع صاحبه الدخول إلى الموقع.',
    W10: 'الطالب مسجل في صف آخر: {class}. سيُنقل منه، وستظهر له عبارة «غادر الصف» على ذلك الصف.',
    W11: 'لم يُسجَّل اجتياز الطالب لتسميع السنة الثالثة (جزءان في جلسة واحدة).',
    W12: 'الصف الجديد في عام أكاديمي آخر.',
    W13: 'لم ينتهِ الفصل الثاني بعد.',
    W14: 'غادر الطالب هذا الصف. ستصبح العبارة الظاهرة له «{label}» بدلًا من «غادر الصف».',
    W15: 'حسب نتيجة الطالب، الصف المتوقع في {studyYear} في عام أكاديمي لاحق.',
    W16: 'للطالب حضور أو امتحانات أو علامات في هذا الصف، ولن يراها بعد هذا التغيير.',
    W17: 'للطالب صف أحدث: {class}. لن يتغير تسجيله فيه.',
    W18: 'تُحتسب هذه المادة عادةً في {studyYear}.',
    W19: 'موعد المحاضرة خارج تواريخ الفصل الدراسي: {date}.',
    W20: 'هذا الموعد مضى: {date}، {time}.',
    W21: 'للمقرر محاضرة أخرى في هذا الوقت: {date}، {time}.',
    W22: 'لدى المعلم {teacher} محاضرة أخرى في هذا الوقت: {subject}، {date}، {time}.',
    W23: 'لدى بعض الطلاب محاضرة أخرى في هذا الوقت: {subject}، {date}، {time}. عدد الطلاب: {count}.',
    W24: 'محاضرات {subject} تتعارض مع محاضرات {other}. عدد المحاضرات: {count}.',
    W25: 'سُجّل حضور هذه المحاضرة. عدد الطلاب: {count}.',
    W26: 'لم يكن الطالب مسجلًا في المقرر في تاريخ المحاضرة.',
    // Exams
    W27: 'موعد الامتحان خارج تواريخ الفصل الدراسي: {date}.',
    W28: 'بدأ طلاب هذا الامتحان، وسيشملهم هذا التغيير. من أرسل إجاباته لن يستطيع الإجابة مرة أخرى.',
    W29: 'بدأ طلاب هذا الامتحان، وقد يتغير الوقت المتاح لهم.',
    W30: 'ظهرت نتائج هذا الامتحان وإجاباته للطلاب، ولن تُخفى مرة أخرى. قد يعرف الطالب الإجابات.',
    W31: 'بدأ طلاب هذا الامتحان. بعد إلغائه لن يُحتسب ولن تظهر نتيجته لهم.',
    W32: 'لا ينتهي الامتحان التعويضي قبل بداية الفصل التالي: {date}.',
    W33: 'بدأ الطالب هذا الامتحان من قبل. إذا بدأ الامتحان التعويضي فستُحتسب محاولته الجديدة فقط.',
    W34: 'لم يعد الطالب مسجلًا في هذا المقرر.',
    W35: 'ظهرت نتائج هذا الامتحان للطلاب، وقد تتغير علاماتهم.',
    W36: 'بدأ الطالب الامتحان التعويضي. بعد سحبه لن تُحتسب محاولته فيه.',
    // Grades
    W46: 'مجموع النسب {total}% وليس 100%. ستكون العلامة النهائية من {total}.',
    W47: 'بعض الطلاب لم تكتمل علاماتهم، ولن تصدر علاماتهم النهائية الآن. عدد الطلاب: {count}.',
    W48: 'لم تصدر نتائج هذا الامتحان بعد: {exam}.',
    W49: 'ستتغير علامات يراها الطلاب. عدد الطلاب: {count}.',
    W50: 'ستتغير النتيجة في المادة بين «ناجح» و«لم ينجح». عدد الطلاب: {count}.',
    W51: 'ستتحول علامات نهائية صادرة إلى علامات جزئية. عدد الطلاب: {count}.',
    W52: 'سُجّلت نتيجة السنة: {label}. لن تتغير مع هذا التغيير.',
    W53: 'لم تصدر كل علامات الطالب في هذه السنة: {subjects}.',
    W54: 'هذه النتيجة لا توافق علامات الطالب الصادرة.',
    W56: 'هذا الامتحان مسودة ولم يُنشر في الموقع: {exam}. إذا كان ورقيًا فتابع، وستُحتسب علاماته المحفوظة. اترك المسودة كما هي، لأن إلغاءها يُخرج نسبة الامتحان من العلامة.',
    // Two main classes on the same days (spec 2)
    W55: 'الطالب مسجل في صف «{class}» أيضًا من {from} إلى {to}، وسيظهر في كشف حضور الصفين في هذه الأيام.',
    // Accounts (spec 1, 23.1)
    W57: 'رقم الهاتف لا يبدأ بـ 05، فهو من دولة أخرى. سيكتبه صاحب الحساب عند كل دخول مع + ورمز الدولة.',
    W58: 'رقم الهوية ليس 9 أرقام. تابع فقط إذا كان رقم جواز سفر أو هوية من دولة أخرى، وراجعه جيدًا: سيكتبه صاحب الحساب عند كل دخول.',
    W59: 'سيكون حساب «{name}» حساب مدير. يستطيع صاحبه أن يرى كل شيء في الموقع ويغيّره، ومنه الحسابات والعلامات. لا يمكن حذف الحساب أو تغيير دوره لاحقًا، بل إلغاء تفعيله فقط.',
  },
  // Question bank and exams
  questionBank: {
    title: 'بنك الأسئلة',
    textRequired: 'نص السؤال مطلوب',
    optionsRequired: 'الخيارات الأربعة مطلوبة',
    correctRequired: 'اختر الإجابة الصحيحة',
    equalOptions: 'يوجد خياران متطابقان',
    tooLong: 'النص أطول من الحد المسموح',
    duplicate: 'هذا السؤال موجود في البنك',
    similar: 'يوجد سؤال مشابه في البنك',
    connectionLost: 'تعذّر الحفظ. تحقق من الاتصال وحاول مرة أخرى',
    unchangedInExams: 'لم يتغير السؤال في هذه الامتحانات',
    empty: 'لا توجد أسئلة في هذا البنك',
    nothingFound: 'لا توجد نتائج',
    hidden: 'مخفي', hiddenInBank: 'مخفي في البنك', used: 'سبق استخدامه', mine: 'أسئلة أضفتها',
    difficulty: { EASY: 'سهل', MEDIUM: 'متوسط', HARD: 'صعب' },
    action: { add: 'إضافة سؤال', addAnyway: 'إضافة السؤال', hide: 'إخفاء السؤال', show: 'إظهار السؤال' },
  },
  questionImport: {
    action: { open: 'استيراد من Word', confirm: 'استيراد الأسئلة المختارة', hide: 'إخفاء أسئلة هذا الاستيراد' },
    notDocx: 'الملف ليس بصيغة Word (.docx)',
    tooLarge: 'حجم الملف أكبر من الحد المسموح (10 ميغابايت)',
    password: 'الملف محمي بكلمة مرور. أزل الحماية ثم ارفعه مرة أخرى',
    damaged: 'الملف تالف أو غير مكتمل. جرّب نسخة أخرى',
    noQuestions: 'لم نجد أسئلة في هذا الملف. تحقق من تنسيق الأسئلة',
    tooMany: 'الحد الأقصى 5000 سؤال في الملف الواحد',
    otherText: 'نص لا يتبع أي سؤال',
    problem: {
      noText: 'نص السؤال غير موجود',
      notFourOptions: 'يجب أن يكون للسؤال 4 خيارات: أ، ب، ج، د',
      letterTwice: 'الحرف {letter} مكرر',
      optionEmpty: 'الخيار {letter} فارغ',
      equalOptions: 'يوجد خياران متطابقان',
      noAnswer: 'الإجابة غير موجودة',
      answerNotOneLetter: 'الإجابة يجب أن تكون حرفًا واحدًا: أ أو ب أو ج أو د',
      severalAnswers: 'للسؤال أكثر من سطر إجابة',
      badDifficulty: 'الصعوبة يجب أن تكون: سهل أو متوسط أو صعب',
      tooLong: 'النص أطول من الحد المسموح',
      object: 'يوجد جدول أو صورة أو معادلة، ولا يمكن استيرادها',
      unreadable: 'توجد رموز لا يمكن قراءتها خارج Word',
      inBank: 'موجود في البنك', inBankHidden: 'موجود في البنك ومخفي', inFile: 'مكرر في الملف',
    },
    note: {
      similar: 'يشبه سؤالًا آخر', marked: 'لن يظهر الخط تحت الكلمات أو لونها',
      sideText: 'يوجد نص قريب من السؤال لن يُستورد',
      extraLine: 'راجع النص: قد يكون فيه سطر ليس من السؤال', // New, for the project owner to review
    },
    totals: 'صالحة: {valid}، فيها أخطاء: {errors}، مكررة: {duplicates}، عليها ملاحظات: {notes}',
    fixInWord: 'صحّح هذه الأسئلة في ملف Word وارفعه مرة أخرى. الأسئلة المستوردة لن تتكرر',
    imported: 'تم استيراد الأسئلة. عددها: {count}',
    skipped: 'أسئلة لم تُستورد لأنها أصبحت موجودة في البنك. عددها: {count}',
    sameFile: 'استُورد هذا الملف من قبل بتاريخ {date}',
    allInBank: 'كل أسئلة هذا الملف موجودة في البنك',
  },
  exams: {
    title: 'الامتحانات',
    type: { MIDTERM: 'امتحان نصفي', FINAL: 'امتحان نهائي', ADDITIONAL: 'امتحان إضافي', DEMO: 'امتحان تجريبي' },
    state: {
      CANCELLED: 'ملغى', DRAFT: 'مسودة', RELEASED: 'ظهرت النتائج', PUBLISHED: 'منشور', RUNNING: 'جارٍ', ENDED: 'انتهى',
    },
    nameRequired: 'اسم الامتحان مطلوب',
    nameTaken: 'يوجد امتحان بهذا الاسم في هذا المقرر',
    percentageInvalid: 'النسبة يجب أن تكون أكبر من 0 ولا تزيد على 100',
    pointsInvalid: 'النقاط يجب أن تكون أكبر من 0 ولا تزيد على 100',
    tooManyQuestions: 'الحد الأقصى 200 سؤال في الامتحان',
    notEnough: 'لا توجد أسئلة كافية. المتاح: سهل {easy}، متوسط {medium}، صعب {hard}',
    countRequired: 'أدخل عدد الأسئلة',
    endBeforeStart: 'نهاية الامتحان يجب أن تكون بعد بدايته',
    endPassed: 'موعد نهاية الامتحان مضى',
    durationInvalid: 'المدة يجب أن تكون بين 1 و600 دقيقة',
    durationTooLong: 'مدة الامتحان أطول من الفترة بين بدايته ونهايته',
    cannotPublish: 'لا يمكن نشر الامتحان. ينقصه: {list}',
    startsNow: 'سيبدأ الامتحان فورًا',
    cannotUnpublish: 'بدأ طلاب هذا الامتحان، فلا يمكن إرجاعه إلى مسودة',
    startInFuture: 'بدأ طلاب هذا الامتحان، فلا يمكن نقل بدايته إلى موعد لم يأتِ بعد',
    inExam: 'موجود في الامتحان', changedInBank: 'تغيّر هذا السؤال في البنك',
    alsoInBank: 'صحّح السؤال في بنك الأسئلة أيضًا',
    shuffleQuestions: 'خلط ترتيب الأسئلة', shuffleOptions: 'خلط ترتيب الخيارات',
    releaseAt: 'تظهر النتائج للطلاب بتاريخ {date} في {time}',
    releaseWaits: 'النتائج متوقفة حتى يُبت في طلبات الامتحانات التعويضية. عددها: {count}',
    followUp: 'تحتاج إلى متابعة', empty: 'لا توجد امتحانات',
    action: {
      add: 'إضافة امتحان', addDemo: 'إضافة امتحان تجريبي', pick: 'اختيار من البنك', random: 'اختيار عشوائي',
      copy: 'إضافة أسئلة من امتحان آخر', refreshQuestion: 'تحديث السؤال', correct: 'تصحيح السؤال', undo: 'تراجع',
      publish: 'نشر الامتحان', unpublish: 'إرجاع إلى مسودة', cancel: 'إلغاء الامتحان', preview: 'معاينة',
    },
  },
  makeups: {
    requestsTitle: 'طلبات الامتحانات التعويضية', noRequests: 'لا توجد طلبات',
    notEnrolled: 'الطالب ليس مسجلًا في هذا المقرر',
    stillOpen: 'للطالب امتحان تعويضي لم ينتهِ بعد',
    action: { request: 'طلب امتحان تعويضي', withdraw: 'سحب الامتحان التعويضي' },
    sent: 'تم إرسال الطلب', tooLate: 'انتهت مهلة طلب الامتحان التعويضي', alreadySent: 'أرسلت طلبًا لهذا الامتحان من قبل',
    state: { WAITING: 'قيد المراجعة', ACCEPTED: 'مقبول', REJECTED: 'مرفوض' },
  },
  examIntro: {
    title: 'أسئلة قبل الامتحان', open: 'سؤال مفتوح', checkboxes: 'مربعات اختيار', required: 'مطلوب',
    boxRequired: 'نص كل مربع مطلوب', tooMany: 'الحد الأقصى 10 أسئلة قبل الامتحان', copy: 'نسخ من امتحان آخر',
    copied: 'تم نسخ الأسئلة، ولم تُحفظ بعد',
  },
  // NEW TEXTS of the makeup request of a student, for the project owner to review
  makeupRequestNew: { send: 'إرسال الطلب', state: 'حالة الطلب', note: 'ملاحظة الإدارة' },
  // NEW TEXTS of the form of the questions before the exam, for the project owner to review
  examIntroNew: {
    type: 'نوع السؤال',
    question: 'السؤال {number}',
    box: 'المربع {number}',
    removeBox: 'حذف المربع',
    remove: 'حذف السؤال',
    none: 'لا توجد أسئلة قبل الامتحان',
    saved: 'تم حفظ الأسئلة',
    chooseExam: 'اختر الامتحان الذي تنسخ منه',
    allSubjects: 'عرض امتحانات كل المواد',
    noExams: 'لا توجد امتحانات أخرى',
  },
  // NEW TEXTS: not in the requirements, for the project owner to review
  examsNew: {
    missing: { dates: 'البداية والنهاية', duration: 'المدة', questions: 'الأسئلة' },
    outsideSemester: 'خارج تواريخ الفصل',
    onlyInExam: 'نسخة لامتحان واحد، ولم يتغير بها السؤال في البنك',
    withdrawn: 'سُحب الامتحان التعويضي',
    reading: 'جارٍ قراءة الملف…', chooseFile: 'اختر ملف Word', correctAnswer: 'الإجابة الصحيحة', points: 'النقاط',
    includeUsed: 'مع أسئلة الامتحانات الأخرى لهذا المقرر', removed: 'أُزيل من الامتحان',
    addIntro: 'إضافة سؤال قبل الامتحان', addBox: 'إضافة مربع', introCount: 'أسئلة قبل الامتحان. عددها: {count}',
    // Lists
    typeLabel: 'نوع الامتحان', allTypes: 'كل الأنواع', allYears: 'كل الأعوام', allSemesters: 'كل الفصول',
    allExams: 'كل الامتحانات', toExams: 'العودة إلى الامتحانات', missingLine: 'ينقصه: {list}', examCount: 'عدد الامتحانات: {count}',
    missingHead: 'ينقصه', // Head of a column
    // The page of an exam
    settings: 'إعدادات الامتحان', totalPoints: 'مجموع النقاط: {points}', classes: 'الصفوف', saved: 'تم الحفظ',
    // The questions of an exam
    questionNumber: 'السؤال {number}', noExamQuestions: 'لا توجد أسئلة في هذا الامتحان',
    // The page that adds questions
    addQuestions: 'إضافة أسئلة', toExam: 'العودة إلى الامتحان', addSelected: 'إضافة الأسئلة المختارة',
    addThese: 'إضافة هذه الأسئلة', clearSelection: 'إلغاء الاختيار', selected: 'الأسئلة المختارة: {count}',
    choose: 'اختيار السؤال', added: 'تمت إضافة الأسئلة. عددها: {count}', pickAgain: 'اختيار أسئلة أخرى',
    picked: 'الأسئلة التي ستُضاف', countOf: 'عدد الأسئلة: {level}', toAdd: 'ستُضاف: {count}',
    noSources: 'لا يوجد امتحان آخر فيه أسئلة', sources: 'الامتحان المنسوخ منه', newQuestion: 'سؤال جديد',
    // Makeup exams and requests
    makeups: 'الامتحانات التعويضية', noMakeups: 'لا يوجد امتحان تعويضي', chooseStudents: 'الطلاب',
    findStudent: 'ابحث بالاسم', studentStarted: 'بدأ الطالب الامتحان', studentNotStarted: 'لم يبدأ الطالب الامتحان',
    leftOffering: 'غادر المقرر', inactive: 'حساب غير نشط', given: 'أُعطي الامتحان التعويضي. عدد الطلاب: {count}',
    refusedStudents: 'لم يُعطَ هؤلاء الطلاب', sentAt: 'أُرسل بتاريخ {date}', requests: 'طلبات الامتحانات التعويضية',
    requestCount: 'طلبات تنتظر القرار: {count}',
    // The preview
    previewNote: 'هكذا سيرى الطلاب هذا الامتحان. لا يُحفظ شيء هنا.', openAnswer: 'إجابتك',
    allPoints: 'النقاط لكل سؤال', savePoints: 'حفظ النقاط', setAll: 'تطبيق على كل الأسئلة',
    // Labels of the forms
    name: 'اسم الامتحان', percentage: 'النسبة', start: 'البداية', end: 'النهاية', day: 'التاريخ', time: 'الساعة',
    duration: 'المدة بالدقائق', questionText: 'نص السؤال', option: 'الخيار {letter}', difficulty: 'الصعوبة',
    letter: { 1: 'أ', 2: 'ب', 3: 'ج', 4: 'د' },
    reason: 'سبب الطلب', note: 'ملاحظة للطالب (اختيارية)',
    started: 'بدأ طلاب هذا الامتحان',
    oldOption: 'الخيار الحالي', newOption: 'الخيار الجديد',
    shuffledQuestions: 'سيختلف ترتيب الأسئلة من طالب إلى آخر', shuffledOptions: 'سيختلف ترتيب الخيارات من طالب إلى آخر',
    action: {
      up: 'نقل إلى أعلى', down: 'نقل إلى أسفل', remove: 'إزالة من الامتحان', give: 'إعطاء امتحان تعويضي',
      change: 'تغيير الموعد', accept: 'قبول الطلب', reject: 'رفض الطلب',
    },
    imports: {
      title: 'ملفات Word المستوردة', date: 'تاريخ الاستيراد', admin: 'المدير', count: 'عدد الأسئلة',
    },
    // The titles are the texts of the buttons
    confirm: {
      hideQuestion: 'لن يستطيع أحد إضافة هذا السؤال إلى امتحان، ولن يظهر في الاختبارات التدريبية. يبقى في الامتحانات التي تحتوي عليه.',
      showQuestion: 'سيصبح من الممكن إضافة هذا السؤال إلى الامتحانات واستخدامه في الاختبارات التدريبية من جديد.',
      importQuestions: 'ستُضاف الأسئلة المختارة إلى بنك الأسئلة لمادة {subject}. عددها: {count}.',
      hideImport: 'ستُخفى كل أسئلة هذا الملف في البنك. تبقى في الامتحانات التي تحتوي عليها.',
      publish: 'سيرى الطلاب موعد هذا الامتحان بعد نشره، ولن يروا أسئلته قبل أن يبدؤوه.',
      unpublish: 'لن يرى الطلاب هذا الامتحان حتى تنشره مرة أخرى.',
      cancel: 'لن يظهر هذا الامتحان للطلاب ولن يُحتسب. تستطيع الإدارة التراجع عن الإلغاء لاحقًا.',
      restoreTitle: 'التراجع عن إلغاء الامتحان',
      restoreDraft: 'سيعود الامتحان مسودة، ولن يراه الطلاب حتى تنشره.',
      restorePublished: 'بدأ طلاب هذا الامتحان، لذلك سيعود منشورًا وسيراه الطلاب فورًا.',
      correct: 'سيشمل التصحيح كل طلاب هذا الامتحان. قارن الخيارات قبل المتابعة.',
      withdraw: 'لن يستطيع الطالب تقديم الامتحان التعويضي.',
    },
  },
  // NEW TEXTS of the bank pages: not in the requirements, for the project owner to review
  questionBankNew: {
    search: 'ابحث في الأسئلة والخيارات',
    filter: 'تصفية',
    visibility: 'الظهور',
    visible: 'الظاهرة',
    hidden: 'المخفية',
    usage: 'الاستخدام',
    used: 'المستخدمة في امتحان',
    unused: 'غير المستخدمة في امتحان',
    showAll: 'عرض كل الأسئلة',
    count: 'عدد الأسئلة: {count}',
    toBanks: 'العودة إلى بنوك الأسئلة',
    toBank: 'العودة إلى بنك الأسئلة',
    open: 'فتح السؤال',
    question: 'السؤال',
    saved: 'تم حفظ السؤال',
    versions: 'نسخ السؤال',
    version: 'النسخة {number}',
  },
  // NEW TEXTS of the import pages: not in the requirements (except the example of 5.1), for the project owner to review
  questionImportNew: {
    formatTitle: 'طريقة كتابة الأسئلة في الملف',
    // 5.1
    example: 'ما حكم النية في الوضوء عند جمهور الفقهاء؟\nأ) سنة\nب) فرض\nج) مكروهة\nد) مباحة\nالإجابة: ب\nالصعوبة: سهل',
    preview: 'معاينة الأسئلة',
    filterLabel: 'تصفية الأسئلة',
    filter: { valid: 'صالحة', errors: 'فيها أخطاء', duplicates: 'مكررة', notes: 'عليها ملاحظات' },
    number: 'السؤال رقم {number} في الملف',
    select: 'استيراد هذا السؤال',
    selected: 'الأسئلة المختارة: {count}',
    again: 'رفع ملف آخر',
    visible: 'الظاهرة منها: {count}',
    empty: 'لم يُستورد أي ملف',
  },
  academics: {
    // Errors: refused for data protection, without a way to continue
    endBeforeStart: 'تاريخ النهاية يجب أن يكون بعد تاريخ البداية',
    semesterOutsideYear: 'يجب أن تكون تواريخ الفصل ضمن العام الأكاديمي',
    semestersOverlap: 'يجب أن يبدأ الفصل الثاني بعد نهاية الفصل الأول',
    yearsOverlap: 'تتداخل التواريخ مع عام أكاديمي آخر',
    subjectNameRequired: 'اسم المادة مطلوب',
    subjectNameTaken: 'اسم المادة مستخدم بالفعل',
    classNameRequired: 'اسم الصف مطلوب',
    classNameTaken: 'يوجد صف بهذا الاسم في السنة نفسها',
    sharedOfferings: 'بعض مقررات الصف مشتركة مع صف آخر. أزل المواد المشتركة أولًا',
    subjectAlreadyInClass: 'المادة مضافة إلى هذا الفصل بالفعل',
    offeringDoesNotFit: 'المقرر لا يناسب هذا الصف',
    teacherAlreadyAssigned: 'المعلم مسند إلى هذا المقرر بالفعل',
    notTeacher: 'الحساب المختار ليس حساب معلم',
    alreadyInClass: 'الطالب موجود في هذا الصف بالفعل',
    notStudent: 'الحساب المختار ليس حساب طالب',
    classRequired: 'اختر الصف الذي يدرس معه الطالب',
    alreadyInOffering: 'الطالب مسجل في هذا المقرر بالفعل',
    studyYearRequired: 'اختر السنة التي تُحتسب فيها المادة',
    reasonRequired: 'السبب مطلوب',
    endDateInvalid: 'تاريخ النهاية غير صحيح',
    recitationResultRequired: 'اختر نتيجة التسميع',
    recitationDateInvalid: 'تاريخ التسميع غير صحيح',
    recitationAlreadyPassed: 'سُجّل اجتياز الطالب من قبل. التعديل للإدارة فقط',
    startDateInvalid: 'تاريخ البداية غير صحيح',
    transferDateInvalid: 'تاريخ النقل غير صحيح',
    staleData: 'تغيّرت البيانات. حدّث الصفحة وحاول مرة أخرى',
    // Labels
    semester: { FIRST: 'الفصل الأول', SECOND: 'الفصل الثاني' },
    studyYear: { 1: 'السنة الأولى', 2: 'السنة الثانية', 3: 'السنة الثالثة', 4: 'السنة الرابعة' },
    status: { CURRENT: 'حالي', PASSED: 'ناجح', STAYED: 'لم ينجح', LEFT: 'غادر الصف', MISTAKE: 'أُضيف بالخطأ' },
    kind: { MAIN: 'طالب في الصف', SUBJECT_ONLY: 'مواد محددة' },
    endKind: {
      LEFT: 'مغادرة', REMOVED: 'إزالة', TRANSFERRED: 'نقل',
      SUBJECT_REMOVED: 'أُزيلت المادة من الصف', MISTAKE: 'أُضيف بالخطأ',
    },
    recitation: {
      title: 'تسميع السنة الثالثة: جزءان (40 صفحة) في جلسة واحدة',
      PASSED: 'اجتاز', NOT_PASSED: 'لم يجتز',
    },
    result: { PASSED: 'ناجح: ينتقل إلى السنة التالية', STAYED: 'لم ينجح: يبقى في السنة نفسها' },
    repeat: 'إعادة',
    leftOut: 'مواد مؤجلة',
    incompleteYear: 'غير مكتملة',
    inactive: 'غير نشط',
    action: {
      stopSubject: 'إيقاف المادة', resumeSubject: 'إعادة المادة إلى القائمة',
      left: 'تسجيل مغادرة', removed: 'إزالة', undo: 'تراجع', mistake: 'أُضيف بالخطأ',
      withdrawResult: 'إلغاء النتيجة', nextClass: 'الصف التالي',
      menu: 'إجراءات', // Button that opens the list of the actions above. New, for the project owner to review
    },
    // Only for something that nothing belongs to
    delete: {
      class: {
        action: 'حذف الصف', title: 'حذف الصف «{name}»',
        text: 'هذا الصف فارغ: لم يدخله أي طالب، ولم تُضف إليه أي مادة. لا يمكن التراجع عن الحذف.',
      },
      subject: {
        action: 'حذف المادة', title: 'حذف المادة «{name}»',
        text: 'هذه المادة فارغة: لم تُضف إلى أي صف، وليس لها كتاب ولا أسئلة. لا يمكن التراجع عن الحذف.',
      },
      year: {
        action: 'حذف العام الأكاديمي', title: 'حذف العام «{name}»',
        text: 'هذا العام فارغ: ليس فيه أي صف. لا يمكن التراجع عن الحذف.',
      },
    },
    page: {
      waiting: 'قائمة الانتظار', myOfferings: 'مقرراتي', myClasses: 'صفوفي', mySubjects: 'موادي الحالية',
    },
    // Notes and empty lists
    note: {
      noFirstYearClass: 'لا يوجد صف للسنة الأولى في هذا العام',
      yearEndedWithoutResults: 'انتهى العام الأكاديمي ويوجد طلاب بلا نتيجة. عددهم: {count}',
      noTeacher: 'لا يوجد معلم',
      noActiveTeacher: 'لا يوجد معلم نشط',
      takenBefore: 'درس الطالب هذه المادة من قبل',
      subjectOnlyResult: 'ناجح فقط إذا نجح الطالب في كل المواد التي أخذها مع هذا الصف',
      subjectGone: 'لم تعد هذه المادة ضمن مواد الصف: {subject}',
      noFittingClass: 'لا يوجد صف مناسب في العام الجديد',
      noStudentsInClass: 'لا يوجد طلاب في هذا الصف',
      noAssignments: 'لا توجد مقررات مسندة إليك حاليًا',
      noCurrentSubjects: 'لا توجد مواد حالية',
      noClasses: 'لم تُسجَّل في أي صف بعد',
      studentNoClasses: 'لم يُسجَّل الطالب في أي صف بعد', // What admin reads in the record of a student
    },
    waiting: {
      recitation: 'بانتظار اجتياز تسميع السنة الثالثة',
      nextClass: 'لم يُحدَّد الصف التالي',
      inactive: 'الحساب غير نشط',
      chooseClass: 'بانتظار اختيار الصف',
    },
    // The texts of the admin pages, for the project owner to review
    pages: {
      year: 'العام الأكاديمي',
      newYear: 'عام أكاديمي جديد',
      createYear: 'إنشاء العام الأكاديمي',
      toYears: 'العودة إلى الأعوام الأكاديمية',
      subjectName: 'اسم المادة',
      rename: 'تعديل الاسم',
      stopped: 'موقوفة',
      studyYear: 'السنة الدراسية',
      choose: 'اختر',
      show: 'عرض',
      createClass: 'إنشاء صف',
      editClass: 'تعديل الصف',
      className: 'اسم الصف',
      toClasses: 'العودة إلى الصفوف',
      yearClasses: 'صفوف هذا العام',
      addToSemester: 'إضافة مادة إلى {semester}',
      subject: 'المادة',
      offering: 'المقرر',
      offeringClasses: 'الصفوف: {names}',
      offeringNoClass: 'لا يدرسه أي صف',
      offeringTeachers: 'المعلمون: {names}',
      teachers: 'المعلمون: {names}',
      removeSubject: 'إزالة المادة',
      removeSubjectText: 'ستُزال مادة {subject} من الصف، وينتهي تسجيل الطلاب الحالي فيها مع هذا الصف.',
      noNextClass: 'غير محدد',
      students: 'الطلاب',
      semester: 'الفصل',
      toClass: 'العودة إلى الصف',
      offeringPage: 'المعلمون والطلاب',
      teachersHeading: 'المعلمون',
      endedAssignments: 'معلمون سابقون',
      since: 'منذ {date}',
      removeTeacher: 'إزالة المعلم',
      removeTeacherText: 'سينتهي إسناد المعلم {name} إلى هذا المقرر اليوم.',
      teacherSearch: 'ابحث عن المعلم بالاسم أو رقم الهاتف',
      search: 'بحث',
      showAll: 'عرض الكل',
      chooseTeacher: 'المعلم',
      noOtherTeacher: 'لا يوجد معلم آخر لإسناده',
      noTeacherAccounts: 'لا توجد حسابات معلمين',
      addedCount: 'تمت إضافة الطلاب. عددهم: {count}',
      addMore: 'إضافة طلاب آخرين',
      limit: 'الحد الأقصى في المرة الواحدة 100 طالب',
      subjects: 'المواد',
      subjectCount: 'عدد المواد: {count}',
      semesterEndedNote: 'انتهى هذا الفصل',
      inThisClass: 'في هذا الصف',
      studentSearch: 'ابحث بالاسم أو رقم الهاتف',
      record: 'السجل الأكاديمي',
      toRecord: 'العودة إلى السجل الأكاديمي',
      memberships: 'الصفوف',
      period: 'من {from} إلى {to}',
      fromDay: 'منذ {from}',
      endedBy: '{what} بتاريخ {date}',
      recordedBy: 'سُجّل بواسطة: {name}',
      automatic: 'تغيير تلقائي',
      reasonShown: 'السبب: {reason}',
      earlier: 'درسها من قبل مع: {names}',
      counted: 'تُحتسب في {studyYear}',
      yearIncomplete: '{studyYear}: غير مكتملة',
      actionsFor: '{action}: {name}',
      keptSubjects: 'تبقى هذه المواد مع صفوف أخرى:',
      mistakeText: 'سيُسجَّل أن الطالب أُضيف إلى الصف بالخطأ، وتنتهي كل مواده فيه.',
      undoLast: 'التراجع عن آخر إجراء',
      undoText: 'سيُلغى آخر إجراء على هذا التسجيل.',
      undoSubjectText: 'ستعود المادة إلى الطالب.',
      wasMovedTo: 'إذا كان النقل إلى «{class}» خطأ، فسجّل ذلك:',
      targetClass: 'الصف الجديد',
      showPlan: 'عرض ما سيتغير',
      transferDone: 'تم النقل',
      newSubjects: 'مواد جديدة',
      nothing: 'لا شيء',
      offeringAndClass: 'المقرر والصف',
      withClass: 'مع «{class}»',
      enrollmentStatus: { ACTIVE: 'حالية', COMPLETED: 'مكتملة', ENDED: 'منتهية' },
      notInClass: 'الطالب ليس في صف حالي',
      changeYear: 'تغيير السنة المحتسبة',
      replacing: 'بدل مادة {subject}',
      recitationResult: 'النتيجة',
      recitationDate: 'تاريخ التسميع',
      recordRecitation: 'تسجيل التسميع',
      editEntry: 'تعديل',
      cancelEntry: 'إلغاء التسميع',
      cancelEntryText: 'سيُلغى هذا التسميع لأنه سُجّل بالخطأ.',
      entryInUse: 'المعتمد',
      entryCancelled: 'ملغى',
      enteredBy: 'سُجّل بواسطة: {name} بتاريخ {date}',
      entryWas: 'كان: {result} بتاريخ {date}. عُدّل بواسطة: {name} بتاريخ {on}',
      entryCancelledBy: 'أُلغي بواسطة: {name} بتاريخ {on}',
      studentCount: 'عدد الطلاب: {count}',
      nameSearch: 'ابحث بالاسم',
      classFilter: 'الصف',
      toOfferings: 'العودة إلى مقرراتي',
      toOfferingStudents: 'العودة إلى طلاب المقرر',
      recitationLink: 'تسميع السنة الثالثة',
      toMyClasses: 'العودة إلى صفوفي',
      changeResult: 'تغيير النتيجة',
      yearResult: 'النتيجة',
      selectPage: 'اختيار كل من في هذه الصفحة',
      resultRequired: 'اختر النتيجة',
      studentsRequired: 'اختر طالبًا واحدًا على الأقل', // New, for the project owner to review
      withdrawResultText: 'ستُلغى النتيجة، ويعود الطالب كما كان قبلها.',
      noResultStudents: 'لا يوجد طلاب يمكن تسجيل نتيجتهم',
    },
    // Not in the requirements: for the project owner to review
    needsOwnPlacement: 'لهذا الطالب مواد درسها من قبل. اختر مواده وحده',
    new: {
      academicYears: 'الأعوام الأكاديمية', subjects: 'المواد', classes: 'الصفوف',
      transfer: 'نقل إلى صف آخر', place: 'إضافة إلى صف',
      addStudents: 'إضافة طلاب', addSubject: 'إضافة مادة', replaceSubject: 'استبدال المادة',
      assignTeacher: 'إسناد معلم', recordResult: 'تسجيل نتيجة السنة', chooseResultFirst: 'سجّل نتيجة السنة أولًا',
      newOffering: 'مقرر جديد', existingOffering: 'مقرر موجود', takeOut: 'إزالة من القائمة',
      sharedOfferingNote: 'لهذه المادة مقرر آخر في الفصل نفسه. اختر «مقرر موجود» فقط إذا كان الصفان سيدرسان معًا، لأن المعلم والمحاضرات والامتحانات ستكون مشتركة.',
      startDate: 'تاريخ البداية', endDate: 'تاريخ النهاية', transferDate: 'تاريخ النقل', reason: 'السبب',
      countedYear: 'السنة المحتسبة', selected: 'المختارون: {count}',
      showInactive: 'إظهار الحسابات غير النشطة',
      stays: 'تبقى', moves: 'تنتقل', ends: 'تنتهي', continues: 'تستمر في الصف الجديد',
      continuesNote: 'تنتقل معها علامات الامتحانين النصفي والنهائي والأنشطة. ويبقى الحضور وعلامات الامتحانات الإضافية مع الصف السابق.',
      notAdded: 'لم يُضف: {name}', saved: 'تم الحفظ', nothingFound: 'لا توجد نتائج',
      noSubjects: 'لا توجد مواد', noClassesYet: 'لا توجد صفوف', noYears: 'لا توجد أعوام أكاديمية',
      noStudentsInOffering: 'لا يوجد طلاب في هذا المقرر', noWaiting: 'لا يوجد طلاب بانتظار صف جديد',
      waitingCount: 'طلاب ينتظرون صفًا جديدًا: {count}',
      noRecitation: 'لم يُسجَّل تسميع السنة الثالثة',
      notWaiting: 'الطالب ليس بانتظار صف جديد', hideInactive: 'إخفاء الحسابات غير النشطة',
      placedCount: 'تمت إضافة الطلاب إلى الصف. عددهم: {count}', placed: 'تمت إضافة الطالب إلى الصف',
      placeSelected: 'إضافة المختارين إلى صف', toWaiting: 'العودة إلى قائمة الانتظار', oldClass: 'الصف السابق',
      takenSubjects: 'مواد درسها من قبل', noRepeat: 'لا يعيدها', repeatWith: 'مع {name}',
      noRepeatOffering: 'لا يوجد لها مقرر في عام الصف الجديد',
    },
  },
  // Books. {name} is filled in by fillText()
  books: {
    // Admin
    title: 'الكتب',
    none: 'لا يوجد كتاب',
    upload: 'رفع الكتاب',
    filterMissing: 'مواد بلا كتاب',
    noResults: 'لا توجد نتائج',
    bookTitle: 'اسم الكتاب',
    defaultTitle: 'كتاب {subject}',
    uploading: 'جارٍ رفع الكتاب. لا تغلق هذه الصفحة',
    cancelUpload: 'إلغاء الرفع',
    offline: 'انقطع الاتصال. سيُستكمل الرفع عند عودته',
    checking: 'جارٍ فحص الملف…',
    publish: 'نشر الكتاب',
    replace: 'استبدال الملف',
    replaceHelp: 'نسخة أصح أو أوضح من الطبعة نفسها، لجميع الصفوف التي تستخدمها',
    addEdition: 'إضافة طبعة جديدة',
    addEditionHelp: 'كتاب مختلف يبدأ من عام أكاديمي محدد',
    restore: 'إعادة استخدام هذا الملف',
    hide: 'إخفاء الطبعة',
    show: 'إظهار الطبعة',
    // Errors of an upload or a change
    tooLarge: 'حجم الملف أكبر من الحد المسموح (500 ميغابايت)',
    notPdf: 'الملف ليس بصيغة PDF',
    damaged: 'الملف تالف أو غير مكتمل. جرّب نسخة أخرى',
    password: 'الملف محمي بكلمة مرور. أزل الحماية ثم ارفعه مرة أخرى',
    yearTaken: 'توجد طبعة تبدأ من هذا العام. استبدل ملفها بدلًا من ذلك',
    sameFile: 'هذا هو الملف الحالي نفسه',
    saveFailed: 'تعذّر حفظ الملف. لم يتغير الكتاب الحالي. حاول مرة أخرى',
    // Lists
    myBooks: 'كتبي',
    toMyBooks: 'العودة إلى كتبي',
    read: 'قراءة',
    download: 'تحميل ({size} ميغابايت)',
    size: '{size} ميغابايت',
    notUploaded: 'لم يُرفع كتاب هذه المادة بعد',
    hidden: 'هذا الكتاب غير متاح حاليًا',
    empty: 'لا توجد كتب متاحة لك حاليًا',
    pageTotal: 'عدد الصفحات: {count}', // New, for the project owner to review
    // Reader
    nextPage: 'الصفحة التالية',
    previousPage: 'الصفحة السابقة',
    position: 'صفحة {number} من {count}',
    goTo: 'الانتقال إلى صفحة',
    pageInvalid: 'أدخل رقمًا بين 1 و{count}',
    wholePage: 'صفحة كاملة',
    zoomIn: 'تكبير',
    zoomOut: 'تصغير',
    pageLoading: 'جارٍ تحميل الصفحة…',
    pageFailed: 'تعذّر تحميل الصفحة. تحقق من الاتصال وحاول مرة أخرى',
    retry: 'إعادة المحاولة',
    updated: 'تم تحديث هذا الكتاب. افتحه من جديد',
    openBook: 'فتح الكتاب',
    openFailed: 'تعذّر فتح الكتاب الآن. حاول مرة أخرى لاحقًا',
    // NEW TEXTS of the admin pages: not in the requirements, for the project owner to review
    admin: {
      search: 'ابحث باسم المادة',
      apply: 'بحث',
      clear: 'عرض كل المواد',
      count: 'عدد المواد:',
      pageCount: 'عدد الصفحات',
      fileSize: 'الحجم',
      lastUpload: 'آخر رفع',
      noConnection: 'تعذّر بدء الرفع. تحقق من الاتصال وحاول مرة أخرى',
      leave: 'لم يكتمل رفع الكتاب. هل تريد مغادرة الصفحة؟',
      openLogin: 'تسجيل الدخول في صفحة جديدة',
      continueUpload: 'متابعة الرفع',
      toBooks: 'العودة إلى الكتب',
      subject: 'المادة',
      fileName: 'اسم الملف',
      uploadedOn: 'تاريخ الرفع',
      uploadedBy: 'رُفع بواسطة',
      editions: 'الطبعات',
      firstEdition: 'الطبعة الأولى',
      fromYear: 'طبعة تبدأ من العام {year}',
      currentFile: 'الملف الحالي',
      olderFile: 'ملف أقدم',
      hiddenState: 'مخفية',
      view: 'عرض الصفحات',
      waiting: 'ملف جاهز للنشر',
      waitingNote: 'لا يراه المعلمون والطلاب قبل النشر. يُحذف بعد 24 ساعة إن لم يُنشر.',
      whatToDo: 'ماذا تريد أن تفعل بهذا الملف؟',
      whichEdition: 'الطبعة التي تريد استبدال ملفها',
      startYear: 'تبدأ من العام الأكاديمي',
      chooseYear: 'اختر العام',
      yearRequired: 'اختر العام الأكاديمي',
      titleHint: 'اختياري. إذا تُرك فارغًا يظهر: كتاب {subject}',
      publishNote: 'بعد النشر يستطيع المعلمون والطلاب المسموح لهم قراءته وتحميله.',
      classesChange: 'الصفوف التي سيتغير كتابها:',
      noClasses: 'لا يتغير كتاب أي صف.',
      published: 'تم نشر الكتاب',
      saved: 'تم الحفظ',
      discard: 'حذف الملف المرفوع',
      discardText: 'سيُحذف هذا الملف، ولن يتغير شيء في الكتاب المنشور.',
      editEdition: 'تعديل الطبعة',
      saveText: 'سيُحفظ اسم الكتاب وعام بداية الطبعة.',
      hideText: 'لن يستطيع المعلمون والطلاب قراءة هذه الطبعة أو تحميلها حتى تُظهرها.',
      showText: 'سيستطيع المعلمون والطلاب قراءة هذه الطبعة وتحميلها من جديد.',
      restoreText: 'سيصبح هذا الملف هو الملف الحالي للطبعة، لجميع الصفوف التي تستخدمها.',
    },
    // Texts of the reader that no criterion gives, for the project owner to check
    readerExtra: {
      go: 'انتقال',
      pages: 'التنقل بين الصفحات',
    },
  },
  // Lectures and attendance
  lectures: {
    // Errors
    timesRequired: 'التاريخ ووقت البداية ووقت النهاية مطلوبة',
    endBeforeStart: 'وقت النهاية يجب أن يكون بعد وقت البداية',
    alreadyExists: 'توجد محاضرة لهذا المقرر في الموعد نفسه',
    nothingNew: 'لا توجد محاضرات جديدة في هذه الفترة',
    tooMany: 'الحد الأقصى 200 محاضرة في المرة الواحدة',
    recordedNotStarted: 'سُجّل حضور هذه المحاضرة، فلا يمكن نقلها إلى موعد لم يبدأ بعد',
    notStarted: 'يبدأ تسجيل الحضور عند بداية المحاضرة',
    dayEnded: 'انتهى يوم المحاضرة. تسجيل الحضور وتعديله للإدارة فقط',
    // Labels
    status: { PRESENT: 'حاضر', LATE: 'متأخر', ABSENT: 'غائب', NONE: 'لم يُسجَّل' },
    state: {
      CANCELLED: 'ملغاة', MISTAKE: 'أُضيفت بالخطأ', NOT_STARTED: 'لم تبدأ', NO_STUDENTS: 'لا يوجد طلاب',
      NOT_RECORDED: 'لم يُسجَّل الحضور', PARTLY: 'الحضور ناقص', RECORDED: 'سُجّل الحضور',
    },
    page: {
      lectures: 'المحاضرات', missing: 'محاضرات ينقصها الحضور', mine: 'محاضراتي', attendance: 'سجل الحضور',
      today: 'اليوم', next: 'القادمة', past: 'السابقة',
    },
    action: {
      add: 'إضافة محاضرة', addWeekly: 'إضافة محاضرات أسبوعية', cancel: 'إلغاء المحاضرة', mistake: 'أُضيفت بالخطأ',
      record: 'تسجيل الحضور', restPresent: 'تحديد الباقين حاضرين', save: 'حفظ الحضور',
    },
    // Notes and empty lists
    exists: 'موجودة بالفعل',
    outside: 'خارج تواريخ الفصل',
    teacherUntilMidnight: 'يمكن للمعلم التسجيل حتى نهاية اليوم',
    recordToday: 'سجّل الحضور قبل نهاية اليوم',
    totals: 'حاضر: {present}، متأخر: {late}، غائب: {absent}، لم يُسجَّل: {notRecorded}',
    studentTotals: 'حاضر: {present}، متأخر: {late}، غائب: {absent}',
    saved: 'تم حفظ الحضور',
    stillMissing: 'بقي طلاب بلا تسجيل. عددهم: {count}',
    conflict: 'غيّر شخص آخر حضور بعض الطلاب، ولم يُحفظ شيء. راجع حضورهم ثم احفظ مرة أخرى',
    notInList: 'لم يُحفظ حضور بعض الطلاب لأنهم ليسوا في القائمة. عددهم: {count}',
    others: 'طلاب لم يكونوا مسجلين في هذا التاريخ',
    noStudents: 'لا يوجد طلاب في هذه المحاضرة',
    noLectures: 'لا توجد محاضرات',
    noNextLectures: 'لا توجد محاضرات قادمة',
    noPastLectures: 'لا توجد محاضرات سابقة',
    // Sheets to print for one offering
    sheet: {
      title: 'كشوف للطباعة', attendance: 'كشف الحضور', signatures: 'كشف التواقيع', toOffering: 'العودة إلى المقرر',
      month: 'الشهر', show: 'عرض', print: 'طباعة', number: 'م', name: 'الاسم', signature: 'التوقيع', date: 'التاريخ',
      notListed: 'العلامة – تعني أن الطالب ليس في قائمة هذه المحاضرة.',
    },
    // NEW TEXTS: not in the requirements, for the project owner to review
    notScheduled: 'المحاضرة ملغاة أو أُضيفت بالخطأ، فلا يمكن تعديلها',
    new: {
      date: 'التاريخ', start: 'وقت البداية', end: 'وقت النهاية', weekday: 'اليوم', from: 'من تاريخ', to: 'إلى تاريخ',
      addTime: 'إضافة موعد', removeTime: 'إزالة الموعد', preview: 'عرض المحاضرات', create: 'إنشاء المحاضرات',
      selected: 'عدد المحاضرات المختارة: {count}', changeTimes: 'تغيير الوقت', edit: 'تعديل الموعد',
      search: 'ابحث بالاسم', allClasses: 'كل الصفوف', allStates: 'كل الحالات', filter: 'عرض',
      history: 'سجل التغييرات', savedBy: 'سُجّل بواسطة: {name} بتاريخ {date}',
      // Added for the pages (tasks 20 to 27)
      classLabel: 'الصف', toMine: 'العودة إلى محاضراتي', toLecture: 'العودة إلى المحاضرة', toLectures: 'العودة إلى المحاضرات',
      missingCount: 'عددها: {count}', weeklyTimes: 'المواعيد الأسبوعية',
      // Added for the academic record (task 32)
      withMistake: 'مع صف أُضيف بالخطأ',
      dropChoices: 'لم تُحفظ اختياراتك في الحضور، وستضيع. هل تريد المتابعة؟',
      allSubjects: 'كل المواد', allTeachers: 'كل المعلمين', takeOut: 'إزالة من الاختيار',
      // One line for each date of a warning
      warningDate: '{date}، {time}', warningSubjectDate: '{subject}: {date}، {time}',
      // Short names of the warnings, beside a lecture of the weekly preview
      warningName: {
        W19: 'خارج تواريخ الفصل', W20: 'موعد مضى', W21: 'تعارض في المقرر نفسه', W22: 'تعارض لدى المعلم',
        W23: 'تعارض لدى الطلاب',
      },
      confirm: {
        cancel: {
          title: 'إلغاء المحاضرة',
          text: 'ستظهر المحاضرة للمعلمين والطلاب بكلمة «ملغاة». يبقى حضورها محفوظًا، ويمكنك التراجع لاحقًا.',
        },
        cancelSeveral: {
          title: 'إلغاء المحاضرات المختارة',
          text: 'ستظهر المحاضرات المختارة للمعلمين والطلاب بكلمة «ملغاة». يبقى حضورها محفوظًا، ويمكنك التراجع لاحقًا.',
        },
        mistake: {
          title: 'محاضرة أُضيفت بالخطأ',
          text: 'لن يرى المعلمون والطلاب هذه المحاضرة، وستبقى ظاهرة للإدارة. يبقى حضورها محفوظًا، ويمكنك التراجع لاحقًا.',
        },
        mistakeSeveral: {
          title: 'محاضرات أُضيفت بالخطأ',
          text: 'لن يرى المعلمون والطلاب المحاضرات المختارة، وستبقى ظاهرة للإدارة. يبقى حضورها محفوظًا، ويمكنك التراجع لاحقًا.',
        },
        restore: {
          title: 'إعادة المحاضرة',
          text: 'ستعود المحاضرة إلى المعلمين والطلاب في موعدها، مع الحضور المسجل فيها.',
        },
      },
    },
  },
  // Taking exams
  examTaking: {
    listTitle: 'امتحاناتي', none: 'لا توجد امتحانات',
    group: { NOW: 'الآن', NEXT: 'القادمة', PAST: 'السابقة' },
    state: {
      RUNNING: 'جارٍ', NOT_YET: 'لم يبدأ بعد', OPEN: 'متاح الآن', VISIBLE: 'ظهرت النتائج',
      ENDED: 'تم إرسال الإجابات', TIME: 'انتهى الوقت', MISSED: 'لم يُقدَّم الامتحان',
    },
    makeup: 'امتحان تعويضي', demo: 'لا يُحتسب في العلامة',
    runningNow: 'لديك امتحان جارٍ', resume: 'متابعة الامتحان',
    start: 'بدء الامتحان', back: 'رجوع',
    rules: 'لك محاولة واحدة. يستمر الوقت حتى لو أغلقت الصفحة أو انقطع الاتصال.',
    lessTime: 'ينتهي الامتحان في {time}، والوقت المتاح لك {minutes:minute} فقط.',
    confirmStart: 'هل تريد بدء الامتحان الآن؟', onlyNewCounts: 'ستُحتسب محاولتك الجديدة فقط.',
    notStarted: 'لم يبدأ الامتحان بعد. يبدأ بتاريخ {date} في {time}',
    over: 'انتهى هذا الامتحان', alreadySent: 'أرسلت إجابات هذا الامتحان من قبل',
    attemptOver: 'انتهت محاولتك في هذا الامتحان',
    sessionTooShort: 'ستنتهي جلستك قبل نهاية الامتحان. سجّل الخروج ثم ادخل من جديد قبل أن تبدأ.',
    question: 'السؤال {number} من {count}', previous: 'السابق', next: 'التالي',
    letters: { a: 'أ', b: 'ب', c: 'ج', d: 'د' },
    all: 'كل الأسئلة', answered: 'تمت الإجابة', unanswered: 'بلا إجابة',
    saving: 'جارٍ الحفظ…', saved: 'تم الحفظ',
    offline: 'انقطع الاتصال. إجاباتك على هذا الجهاز، وستُحفظ في الموقع عند عودته. عددها: {count}',
    otherPage: 'فُتح الامتحان في صفحة أخرى', continueHere: 'المتابعة هنا',
    submit: 'إرسال الإجابات', confirmSubmit: 'هل تريد إرسال الإجابات؟ لن تستطيع تغييرها بعد الإرسال.',
    missing: 'أسئلة بلا إجابة. عددها: {count}',
    submitted: 'تم إرسال الإجابات', resultFrom: 'تظهر النتيجة بتاريخ {date} في {time}، أو بعد ذلك.',
    resultLater: 'لم تظهر النتيجة بعد. ستجدها في هذه الصفحة عند ظهورها.',
    submitFailed: 'تعذّر الإرسال. تحقق من الاتصال وحاول مرة أخرى',
    timeOver: 'انتهى وقت الامتحان. تُحتسب الإجابات التي حُفظت في الموقع قبل نهايته.',
    lost: 'إجابات لم تصل قبل نهاية الوقت ولن تُحتسب. عددها: {count}',
    corrected: 'صحّحت الإدارة هذا السؤال. راجع إجابتك.',
    removed: 'أزالت الإدارة سؤالًا من الامتحان.', added: 'أضافت الإدارة سؤالًا إلى الامتحان.',
    timeChanged: 'تغيّر وقت الامتحان. ينتهي وقتك في {time}.',
    cancelled: 'أُلغي هذا الامتحان.', withdrawn: 'سحبت الإدارة هذا الامتحان التعويضي.',
    left: { ten: 'الوقت المتبقي: 10 دقائق', five: 'الوقت المتبقي: 5 دقائق', one: 'الوقت المتبقي: دقيقة واحدة' },
    points: 'نقاطك: {points} من {total}', yours: 'إجابتك', correctOne: 'الإجابة الصحيحة',
    right: 'إجابة صحيحة', wrong: 'إجابة خاطئة',
  },
  examIntroAnswers: {
    title: 'قبل الامتحان', required: 'مطلوب', continue: 'متابعة إلى الامتحان',
    missing: 'أجب عن الأسئلة المطلوبة للمتابعة', tooLong: 'النص أطول من الحد المسموح',
  },
  examAttempts: {
    title: 'محاولات الطلاب', none: 'لا يوجد طلاب في هذا الامتحان', counts: 'محتسبة',
    notVisible: 'لم تظهر النتائج للطلاب بعد',
    state: { NOT_YET: 'لم يبدأ', MISSED: 'لم يُقدَّم الامتحان', RUNNING: 'جارٍ', SUBMITTED: 'أرسل الإجابات', TIME: 'انتهى الوقت' },
  },
  examLink: {
    share: 'مشاركة في واتساب', copy: 'نسخ الرابط', name: '{exam} - {subject}', ends: 'ينتهي بتاريخ {date} في {time}',
    copied: 'تم النسخ', copyFailed: 'تعذّر النسخ. حدّد النص وانسخه بنفسك',
  },
  // NEW TEXTS: not in the requirements, for the project owner to review
  examTakingNew: {
    timeLeft: 'الوقت المتبقي', minutesLeft: '{count:minute}', lastMinute: 'أقل من دقيقة', loading: 'جارٍ فتح الامتحان…', startsAt: 'البداية', endsAt: 'النهاية', duration: 'المدة',
    minutes: '{count:minute}', questionCount: 'عدد الأسئلة', totalPoints: 'مجموع النقاط', questionPoints: 'النقاط: {points}',
    firstMissing: 'الانتقال إلى أول سؤال بلا إجابة', openFailed: 'تعذّر فتح الامتحان. تحقق من الاتصال وحاول مرة أخرى', retry: 'إعادة المحاولة',
    toExam: 'العودة إلى صفحة الامتحان', toMyExams: 'العودة إلى امتحاناتي', submittedAt: 'وقت الإرسال: {time}',
    startedAt: 'بدأ بتاريخ', endedAt: 'انتهى بتاريخ', answerCount: 'عدد الإجابات المحفوظة', lastSaved: 'آخر حفظ',
    introAnswers: 'إجابات أسئلة ما قبل الامتحان', noAnswer: 'بلا إجابة', withdrawnExam: 'سُحب الامتحان التعويضي', replaced: 'لا تُحتسب: بدأ الطالب امتحانًا تعويضيًا',
    pageTitle: 'الامتحان', understood: 'فهمت',
    runsInactive: 'يستمر وقت المحاولة، وتُحتسب الإجابات المحفوظة. لا يستطيع الطالب المتابعة إلا إذا أُعيد تفعيل حسابه قبل نهاية الوقت.',
    studentAttempts: 'محاولات الطالب', attemptAt: 'محاولة بدأت بتاريخ {date}', studentAnswer: 'إجابة الطالب',
    studentPoints: 'نقاط الطالب: {points} من {total}', removedQuestions: 'أسئلة أزالتها الإدارة، وهي بلا نقاط',
    totals: 'أعداد الطلاب حسب الحالة', questionChoice: 'السؤال', removedQuestion: '{text} (أُزيل من الامتحان)',
    noIntroQuestions: 'لا توجد أسئلة قبل الامتحان', noIntroAnswers: 'لا توجد إجابات',
    offlineAllSaved: 'انقطع الاتصال. كل إجاباتك محفوظة في الموقع، ويمكنك المتابعة.',
    waitingForLogin: 'إجابات لم تُحفظ في الموقع بعد. تبقى على هذا الجهاز وتُرسل بعد تسجيل الدخول ومتابعة الامتحان. عددها: {count}',
    unknownAtEnd: 'لم نتأكد بعد من وصول بعض إجاباتك قبل نهاية الوقت. أبقِ هذه الصفحة مفتوحة حتى يعود الاتصال. عددها: {count}',
    lostAfterSubmit: 'إجابات على هذا الجهاز لم تصل قبل الإرسال ولن تُحتسب. عددها: {count}',
  },
  // Grades. `// N`: not in the requirements, for the project owner to review
  grades: {
    // The student
    title: 'علاماتي', none: 'لا توجد علامات بعد', overall: 'المعدل العام', overallLater: 'يظهر المعدل العام بعد إكمال سنة دراسية',
    overallYears: 'محسوب من: {years}', // N
    yearGrade: 'علامة السنة', // N
    semesterGrade: 'علامة الفصل', // N
    subjectGrade: 'علامة المادة', inClass: 'علامات المواد', // N
    onlySemester: 'محسوبة من {semester} فقط', partialAverage: 'علامة جزئية', partialSemester: 'علامة جزئية (المواد المحسوبة: {count} من {total})',
    repeated: 'إعادة', earlier: 'نتائج سابقة', movedAway: 'انتقلت علامات هذه المادة إلى صف آخر',
    // A subject
    activities: 'الأنشطة', noGrade: 'لا توجد علامة', partNone: 'لم تصدر العلامة بعد', notCounted: 'لا يُحتسب في العلامة', notSubmitted: 'لم يُقدَّم الامتحان',
    finalOf: '{grade} من {total}', partial: 'علامة جزئية: {sum} من {total} حتى الآن', passed: 'ناجح', failed: 'لم ينجح', moved: 'منقولة',
    movedFrom: 'منقولة من {class}', // N
    // Percentages and pass mark
    percentages: 'النسب', // N
    editPercentages: 'تعديل النسب', // N
    percentage: 'النسبة', total: 'المجموع: {total}%', totalNot100: 'مجموع النسب {total}% وليس 100%', passMark: 'علامة النجاح',
    percentageInvalid: 'النسبة يجب أن تكون رقمًا بين 0 و100، بمنزلتين عشريتين على الأكثر',
    passMarkInvalid: 'علامة النجاح يجب أن تكون رقمًا صحيحًا بين 1 و100',
    // Activities form
    outOf: '{grade} من {max}', withoutGrade: 'بلا علامة', withoutGradeCount: 'بلا علامة: {count}', save: 'حفظ العلامات', saved: 'تم حفظ العلامات',
    conflict: 'غيّر شخص آخر علامات بعض الطلاب، ولم يُحفظ شيء. راجع علاماتهم ثم احفظ مرة أخرى',
    savedNow: 'المحفوظ الآن: {grade}', // N
    noActivities: 'لا تُحتسب الأنشطة في هذا المقرر', valueInvalid: 'أدخل رقمًا بين 0 و{max}، بمنزلتين عشريتين على الأكثر',
    alreadyReleased: 'صدرت العلامة النهائية. التعديل للإدارة فقط',
    // Admin grade, release
    adminGrade: 'علامة من الإدارة',
    enterAdminGrade: 'إدخال علامة من الإدارة', // N
    removeAdminGrade: 'إزالة علامة الإدارة', release: 'إصدار العلامات',
    released: 'صادرة', // N
    readyFilter: 'جاهزة للإصدار',
    counts: 'جاهزة: {ready} · غير جاهزة: {notReady} · صادرة: {released}', // N
    notReady: 'غير جاهزة. ينقص: {parts}', // N
    confirmRelease: 'ستصدر علامات {count:student:genitive} في {subject}، وسيرى كل طالب علامته مباشرة.', // N
    releaseDone: 'تم إصدار العلامات', // N
    // After a release that ends the year of some students
    yearSummary: 'نتائج السنة', // N
    lastRelease: 'ملخص آخر إصدار', releasedAt: 'صدرت العلامات بتاريخ {date}', toRelease: 'العودة إلى إصدار العلامات', // N
    noYearEnded: 'لم تنتهِ السنة الدراسية لأي طالب في هذا الإصدار', noRelease: 'لم تصدر أي علامات بعد', // N
    movedUp: 'طلاب انتقلوا إلى السنة التالية: {count}', // N
    finishedLastYear: 'طلاب نجحوا في السنة الرابعة: {count}', // N
    waitForClass: 'طلاب نجحوا وينتظرون صفًا جديدًا: {count}', // N
    stayInYear: 'طلاب يبقون في السنة نفسها وينتظرون صفًا: {count}', // N
    waitForDecision: 'طلاب بانتظار قرار الإدارة: {count}', // N
    failedSome: 'لم ينجحوا في مادة أو أكثر', // N
    decideHint: 'تقرر الإدارة: ينتقلون إلى السنة التالية، أو يبقون في السنة نفسها', // N
    readyStudents: 'الطلاب الجاهزون', // N
    notReadyStudents: 'الطلاب غير الجاهزين', // N
    chooseAll: 'اختيار الكل', // N
    chosenOfferings: 'المقررات المختارة: {count}', // N
    maxOfferings: 'الحد الأقصى في المرة الواحدة: {count:offering}. أصدر علامات المقررات المختارة أولًا، ثم اختر غيرها', // N
    maxStudents: 'الحد الأقصى في المرة الواحدة: {count:student}. أزل بعض المقررات وأصدر علاماتها بعد ذلك', // N
    // The page of one student and the dashboard
    recordTitle: 'العلامات', otherEnrollments: 'تسجيلات أخرى', // N
    savePassMark: 'حفظ علامة النجاح', // N
    readyCount: 'مقررات جاهزة للإصدار: {count}', // N
    pendingCount: 'نتائج بانتظار القرار: {count}', // N
    decisionsCount: 'طلاب بانتظار القرار: {count}', // N
    fillZero: 'احتساب الناقص صفرًا',
    confirmZero: 'سيُحفظ صفر من الإدارة لكل جزء ناقص. عدد الطلاب: {count}.', // N
    endRelease: 'إلغاء الإصدار', nothingReady: 'لا توجد علامات مكتملة لإصدارها',
    becomes: 'تصبح', // N. For screen readers, in place of the arrow between the old and the new grade
    // Lists
    pendingTitle: 'نتائج امتحانات بانتظار القرار', inUse: 'العلامة الحالية', newGrade: 'العلامة الجديدة', // N: inUse, newGrade
    useResult: 'اعتماد النتيجة', keepGrade: 'إبقاء العلامة الحالية',
    decisionsTitle: 'طلاب بانتظار قرار الإدارة',
    failedSubjects: 'مواد لم ينجح فيها الطالب', // N
    recordResult: 'تسجيل نتيجة السنة', // N
    automaticFailed: 'تعذّر النقل التلقائي', tryAgain: 'إعادة المحاولة',
    tookSubjects: 'لهذا الطالب مواد من الصف التالي درسها من قبل. اختر مواده وحده', // N
    placedByMistake: 'سبق أن أُضيف الطالب إلى الصف التالي بالخطأ', // N
    decisionSaved: 'تم حفظ القرار', // N
    oldClassResult: 'نتيجة من صف سابق انتقل منه الطالب. تُحتسب علامتها في صفه الجديد', // N
    movedByHand: 'سجّلت الإدارة نتيجة هذا الطالب، فاختر صفه بنفسك', // N
    triedAgain: 'تمت إعادة المحاولة للطالب: {name}', // N
    stillWaits: 'ما زال الطالب {name} بانتظار صف', // N
    // The offering and the page of one student, for staff
    student: 'الطالب', studentsAndGrades: 'الطلاب والعلامات', activitiesGrades: 'علامات الأنشطة', // N
    ended: 'انتهى التسجيل', toOffering: 'العودة إلى المقرر', // N
    enterGrade: 'إدخال علامة', removeGrade: 'إزالة العلامة', // N. For the activities, whose grade is often from the teacher
    actionFor: '{action}: {part}', // N. For screen readers
    // History (admin)
    history: 'سجل العلامة', // N
    source: { ADMIN: 'علامة من الإدارة', RESULT: 'نتيجة الامتحان', ACTIVITIES: 'علامة الأنشطة', MOVED: 'منقولة', ZERO: 'لم يُقدَّم الامتحان' }, // N: RESULT, ACTIVITIES
    cleared: 'أُزيلت العلامة', // N
    // Pages of staff
    activitiesTitle: 'علامات الأنشطة', // N
    notSaved: 'لم تُحفظ: {grade}', // N
    maxChanged: 'تغيّرت نسبة الأنشطة إلى {max}%. راجع العلامات المكتوبة ثم احفظها', // N
  },
  semesterRecitation: {
    title: 'تسميع الحزب', result: 'تسميع {hizb}: {result}', none: 'لم يُسجَّل بعد',
    // By how many numbers there are. {hizb} above is one of the first three, in the genitive
    numbered: { one: 'الحزب {numbers}', two: 'الحزبين {numbers}', more: 'الأحزاب {numbers}' },
    required: { one: 'الحزب المطلوب', two: 'الحزبان المطلوبان', more: 'الأحزاب المطلوبة' }, // N
    save: 'حفظ التسميع', // N
    saved: 'تم حفظ التسميع', PASSED: 'اجتاز', NOT_PASSED: 'لم يجتز',
    hizbInvalid: 'رقم الحزب يجب أن يكون بين 1 و60', hizbMissing: 'لم يُحدَّد الحزب المطلوب لهذا الفصل',
    exists: 'سُجّلت نتيجة التسميع من قبل. التعديل للإدارة فقط',
    confirmCancel: 'ستُلغى نتيجة التسميع. تبقى القيمة القديمة في السجل.', // N
    noMainClass: 'لا يحتاج إلى تسميع في هذا الفصل', // N
    // Pages of staff
    chosen: 'المختارون: {count}', // N
    notStarted: 'لم يبدأ هذا الفصل بعد', // N
    hizbChanged: 'تغيّر الحزب المطلوب. راجع اختياراتك قبل الحفظ', // N
    requiredTitle: 'الحزب المطلوب لكل فصل', // N
    requiredHint: 'أرقام الأحزاب من 1 إلى 60، بينها فاصلة أو مسافة', // N
    requiredSaved: 'تم حفظ الحزب المطلوب', // N
    chooseClass: 'اختر صفًا لتسجيل التسميع', // N
    history: 'سجل التسميع', // N
  },
  // Pages that save many values together
  bulk: {
    noAnswer: 'تعذّر الحفظ. تحقق من الاتصال وحاول مرة أخرى',
    new: { leave: 'لم تُحفظ اختياراتك بعد. هل تريد مغادرة الصفحة؟' },
  },
  practice: {
    title: 'الاختبارات التدريبية',
    noSubjects: 'لا توجد مواد متاحة للتدريب',
    countInvalid: 'أدخل رقمًا بين 5 و30',
    fewer: 'المتاح الآن {count:question} فقط. هل تريد إنشاء اختبار بهذا العدد؟',
    notEnough: 'لا توجد أسئلة كافية في هذه المادة الآن',
    dayLimit: 'وصلت إلى الحد اليومي: {count:practiceExam}. يمكنك إنشاء اختبار جديد غدًا',
    unfinished: 'لديك اختبار لم يكتمل في هذه المادة. سينتهي بلا نتيجة إذا أنشأت اختبارًا جديدًا.',
    openExam: 'لديك امتحان مفتوح في هذه المادة: {exam}. يعود التدريب بتاريخ {date} في {time}',
    over: 'انتهى هذا الاختبار. أنشئ اختبارًا جديدًا',
    score: 'نتيجتك: {correct} من {total}',
    edited: 'عُدّل هذا السؤال بعد إنشاء الاختبار، وقد تكون إجابته هنا غير دقيقة',
    detailsGone: 'لم تعد أسئلة هذا الاختبار متاحة',
    empty: 'لا توجد اختبارات تدريبية بعد',
    state: { UNFINISHED: 'لم يكتمل' },
    action: { new: 'اختبار جديد', create: 'إنشاء الاختبار', continue: 'متابعة الاختبار' },
  },
  questionReports: {
    title: 'البلاغات عن الأسئلة',
    ask: 'ما الخطأ في السؤال؟',
    textRequired: 'اكتب الخطأ الذي وجدته',
    sent: 'تم إرسال البلاغ. شكرًا لك',
    already: 'أبلغت عن هذا السؤال من قبل',
    dayLimit: 'وصلت إلى الحد اليومي للبلاغات. حاول غدًا',
    done: 'أبلغت عن هذا السؤال',
    edited: 'عُدّل السؤال بعد هذا البلاغ',
    empty: 'لا توجد بلاغات',
    state: { OPEN: 'مفتوحة', CLOSED: 'تمت مراجعتها' },
    action: { report: 'الإبلاغ عن خطأ', close: 'تمت المراجعة', edit: 'تعديل السؤال' },
  },
  // Not in the requirements, for the project owner to review
  practiceNew: {
    count: 'عدد الأسئلة',
    history: 'الاختبارات السابقة',
    earlierSubjects: 'مواد سابقة',
    answered: 'أُجيب عن {done} من {total}',
    showResult: 'عرض النتيجة',
    toPractice: 'العودة إلى الاختبارات التدريبية',
    closeTitle: 'هل راجعت هذه البلاغات؟ عددها: {count}',
    openReports: 'أسئلة عليها بلاغات مفتوحة. عددها: {count}',
    reportedText: 'النص الذي رآه الطالب',
    closedBy: 'تمت المراجعة بواسطة: {name} بتاريخ {date}',
    send: 'إرسال البلاغ',
    openCount: 'البلاغات المفتوحة: {count}',
    fromExam: 'أُرسل من صفحة نتيجة امتحان',
    toExam: 'فتح الامتحان',
    otherInExam: 'يختلف السؤال في هذا الامتحان عن نسخته الحالية في البنك',
    subject: 'المادة',
    state: 'الحالة',
  },
  // Midterms and finals after their release, only for admin
  readyResults: {
    title: 'النتائج الجاهزة', none: 'لا توجد نتائج جاهزة', noneFound: 'لا توجد نتائج', notReady: 'نتائج هذا الامتحان غير جاهزة',
    openMakeups:
      'لدى بعض الطلاب امتحان تعويضي لم ينتهِ. قد تتغير الأسماء، وقد يعرفون الإجابات إذا شاركتها الآن. عددهم: {count}',
    gradesChanged: 'تغيّرت علامات بعد ظهور النتائج. آخر تغيير: {date} في {time}',
    corrected: 'صُحّح الامتحان بعد ظهور النتائج. آخر تصحيح: {date} في {time}',
    replaced: 'تغيّرت النتائج. راجع النص والملف قبل المشاركة',
    messageTitle: 'رسالة العلامة الكاملة', noFullMarks: 'لا يوجد طلاب حصلوا على العلامة الكاملة',
    share: 'مشاركة في واتساب', longCopied: 'الرسالة طويلة، فتم نسخها. ألصقها في مجموعة واتساب',
    copy: 'نسخ', copied: 'تم النسخ', copyFailed: 'تعذّر النسخ. حدّد النص وانسخه بنفسك',
    answersFile: 'ملف الإجابات', answersLoading: 'جارٍ إعداد الملف…', download: 'تحميل',
    answersFailed: 'تعذّر إعداد الملف. حاول مرة أخرى', retry: 'إعادة المحاولة',
    downloaded: 'تم تحميل الملف على جهازك. افتح مجموعة واتساب وأرفقه من زر الإرفاق',
    answersTooLong: 'تعذّر إعداد ملف الإجابات لأن نصوص أسئلة هذا الامتحان طويلة جدًا', // N
    unknownSign: 'تعذّر إعداد ملف الإجابات بسبب رمز غير معروف في السؤال رقم {number}. صحّح السؤال في صفحة الامتحان',
    pageOf: 'صفحة {number} من {count}',
    /** The words of the message for WhatsApp (3.1) */
    message: {
      greeting: 'السلام عليكم ورحمة الله وبركاته', className: 'الصف', subject: 'المادة', exam: 'الامتحان',
      names: 'أسماء من حصل على العلامة الكاملة', closing: 'بارك الله فيكم',
    },
    /** The words of the answers PDF (4.1 to 4.5) */
    pdf: {
      answers: 'إجابات', correct: 'الإجابة الصحيحة', page: 'صفحة {number} من {count}',
      shuffled: 'قد يختلف ترتيب الأسئلة أو الخيارات عمّا ظهر في الامتحان',
      subject: 'المادة', classes: 'الصفوف', semester: 'الفصل', year: 'العام الأكاديمي', // N: these four labels
    },
    // Not in the requirements, for the project owner to review
    filter: 'عرض', openAnswers: 'عرض ملف الإجابات', toAll: 'العودة إلى النتائج الجاهزة', openFull: 'عرض الرسالة',
    allClasses: 'كل الصفوف', allSubjects: 'كل المواد', allExams: 'النصفي والنهائي',
  },
  // The times that admin went on after a warning, only for admin. All texts are new, for the project owner to review
  continuedWarnings: {
    title: 'إجراءات تمت بعد تنبيه',
    intro: 'المرات التي ظهر فيها تنبيه واختار فيها أحد المديرين «متابعة». الأحدث أولًا.',
    empty: 'لا توجد نتائج',
    emptyHint: 'يظهر هنا كل إجراء اختار فيه أحد المديرين «متابعة» بعد تنبيه',
    kind: 'نوع التنبيه', allKinds: 'كل التنبيهات',
    students: 'عدد الطلاب الذين يخصهم التنبيه: {count}',
    otherAction: 'إجراء آخر',
    unreadable: 'تنبيه قديم لا يمكن عرض نصه',
    open: {
      exam: 'فتح الامتحان', lecture: 'فتح المحاضرة', student: 'فتح صفحة الطالب', offering: 'فتح المقرر',
      class: 'فتح الصف', year: 'فتح العام الأكاديمي', account: 'فتح الحساب',
    },
    action: {
      academic_year_updated: 'تعديل عام أكاديمي', class_created: 'إنشاء صف', class_updated: 'تعديل صف',
      class_subject_added: 'إضافة مادة إلى صف', class_subject_removed: 'إزالة مادة من صف', teacher_assigned: 'إسناد معلم',
      class_student_added: 'إضافة طالب إلى صف', class_student_left: 'تسجيل مغادرة طالب', class_student_removed: 'إزالة طالب من صف',
      class_student_added_by_mistake: 'طالب أُضيف إلى صف بالخطأ', class_student_restored: 'إعادة طالب إلى صف',
      class_student_transferred: 'نقل طالب إلى صف آخر', enrollment_created: 'تسجيل طالب في مادة',
      enrollment_ended: 'إنهاء تسجيل طالب في مادة', enrollment_restored: 'إعادة مادة إلى طالب',
      enrollment_study_year_changed: 'تغيير السنة المحتسبة لمادة', year_result_recorded: 'تسجيل نتيجة السنة',
      year_result_changed: 'تغيير نتيجة السنة', year_result_withdrawn: 'إلغاء نتيجة السنة',
      lecture_created: 'إضافة محاضرة', lecture_updated: 'تعديل محاضرة', lecture_cancelled: 'إلغاء محاضرة',
      lecture_added_by_mistake: 'محاضرة أُضيفت بالخطأ', lecture_restored: 'إعادة محاضرة',
      attendance_recorded: 'تسجيل حضور', attendance_changed: 'تغيير حضور', attendance_cleared: 'مسح حضور',
      exam_created: 'إنشاء امتحان', exam_updated: 'تعديل امتحان', exam_questions_changed: 'تغيير أسئلة امتحان',
      exam_corrected: 'تصحيح أسئلة امتحان بدأ', exam_unpublished: 'إرجاع امتحان إلى مسودة', exam_cancelled: 'إلغاء امتحان',
      exam_restored: 'التراجع عن إلغاء امتحان', makeup_granted: 'إعطاء امتحان تعويضي', makeup_updated: 'تعديل امتحان تعويضي',
      makeup_withdrawn: 'سحب امتحان تعويضي', grade_percentages_changed: 'تعديل النسب', pass_mark_changed: 'تغيير علامة النجاح',
      admin_grade_saved: 'إدخال علامة من الإدارة', admin_grade_removed: 'إزالة علامة الإدارة', exam_result_accepted: 'اعتماد نتيجة امتحان',
      subject_grade_released: 'إصدار علامات نهائية', subject_grade_release_ended: 'إلغاء إصدار علامة نهائية',
      subject_grade_recalculated: 'إعادة حساب علامة نهائية',
      account_created: 'إنشاء حساب', admin_created: 'إنشاء حساب مدير', account_phone_updated: 'تغيير رقم هاتف', account_id_updated: 'تغيير رقم هوية',
    },
    // For the filter: short, and without numbers and names
    code: {
      W1: 'أكثر من 3 مواد لطالب في الفصل', W2: 'أكثر من 3 مواد لصف في الفصل', W3: 'المادة موجودة في الفصل الآخر للصف',
      W4: 'فصل دراسي انتهى', W5: 'إنهاء تسجيل طلاب في مادة', W6: 'تعديل صف فيه مواد أو طلاب',
      W7: 'تواريخ فترة فيها طلاب مسجلون', W8: 'المادة نفسها في مقرر آخر', W9: 'حساب غير نشط',
      W10: 'طالب مسجل في صف آخر', W11: 'لم يُسجَّل اجتياز تسميع السنة الثالثة', W12: 'النقل إلى عام أكاديمي آخر',
      W13: 'الفصل الثاني لم ينتهِ', W14: 'تغيير عبارة «غادر الصف»', W15: 'صف يخالف نتيجة الطالب',
      W16: 'للطالب حضور أو علامات في الصف', W17: 'للطالب صف أحدث', W18: 'مادة تُحتسب عادةً في سنة أخرى',
      W19: 'محاضرة خارج تواريخ الفصل', W20: 'محاضرة في موعد مضى', W21: 'محاضرة أخرى للمقرر في الوقت نفسه',
      W22: 'محاضرة أخرى للمعلم في الوقت نفسه', W23: 'محاضرة أخرى للطلاب في الوقت نفسه', W24: 'تعارض بين محاضرات مادتين',
      W25: 'محاضرة سُجّل حضورها', W26: 'طالب لم يكن مسجلًا يوم المحاضرة', W27: 'امتحان خارج تواريخ الفصل',
      W28: 'امتحان بدأه طلاب', W29: 'تغيير وقت امتحان بدأ', W30: 'امتحان ظهرت إجاباته', W31: 'إلغاء امتحان بدأ',
      W32: 'امتحان تعويضي بعد بداية الفصل التالي', W33: 'امتحان تعويضي لطالب بدأ الامتحان',
      W34: 'امتحان تعويضي لطالب غير مسجل', W35: 'تغيير امتحان ظهرت نتائجه', W36: 'سحب امتحان تعويضي بدأ',
      W46: 'مجموع النسب ليس 100%', W47: 'علامات ناقصة عند الإصدار', W48: 'امتحان لم تصدر نتائجه',
      W49: 'تغيير علامات يراها الطلاب', W50: 'تغيير بين «ناجح» و«لم ينجح»', W51: 'علامات نهائية تصبح جزئية',
      W52: 'نتيجة السنة المسجلة لن تتغير', W53: 'علامات لم تصدر في السنة', W54: 'نتيجة سنة لا توافق العلامات',
      W55: 'طالب في صفين في الأيام نفسها', W56: 'امتحان ما زال مسودة',
      W57: 'رقم هاتف من دولة أخرى', W58: 'رقم هوية ليس 9 أرقام', W59: 'حساب مدير جديد',
    },
  },
  // NEW TEXTS: a slow or lost connection, for the project owner to review
  connection: {
    slow: 'الاتصال بطيء أو مقطوع. ستُفتح الصفحة عند وصولها',
    pageSlow: 'تأخر تحميل الصفحة، والأزرار لا تعمل قبل اكتماله. إذا طال الانتظار، فتحقق من الاتصال وأعد التحميل',
    reload: 'إعادة تحميل الصفحة',
    noAnswer: 'لم يصل رد من الموقع. تحقق من الاتصال وحاول مرة أخرى',
    maybeSaved: 'لم يصل رد من الموقع، وقد يكون التغيير محفوظًا. تحقق من الاتصال وحاول مرة أخرى',
  },
  // The alarms of the site, only for admin
  siteStatus: {
    title: 'حالة الموقع', good: 'سليم', since: 'تنبيه منذ {time}',
    notice: 'يوجد تنبيه في حالة الموقع', unreadable: 'تعذّرت قراءة حالة الموقع',
    alarm: {
      failedLogins: 'محاولات دخول فاشلة كثيرة', adminAttack: 'محاولات على حساب مدير', errors: 'أخطاء في الموقع',
      backup: 'النسخ الاحتياطي', cleanup: 'حذف السجلات القديمة', configuration: 'إعدادات الخادم',
    },
    // NEW TEXTS: not in the requirements, for the project owner to review
    whatToDo: {
      failedLogins: 'يوقف الموقع هذه المحاولات تلقائيًا. إذا استمر التنبيه عدة ساعات، فاطلب من المسؤول عن الخادم حظر مصدرها',
      adminAttack: 'يوقف الموقع هذه المحاولات تلقائيًا. إذا عرف شخص آخر رقم هوية المدير، فغيّر رقم هاتف المدير في صفحة الحسابات',
      errors: 'اطلب من المسؤول عن الخادم قراءة سجل الموقع وإصلاح الخطأ',
      backup: 'لا توجد نسخة احتياطية حديثة. اطلب من المسؤول عن الخادم إصلاح النسخ الاحتياطي اليوم',
      cleanup: 'لم تُحذف سجلات الدخول القديمة منذ ساعات. إذا استمر التنبيه، فاطلب من المسؤول عن الخادم قراءة سجل الموقع',
      configuration: 'اطلب من المسؤول عن الخادم مراجعة إعدادات الخادم وقاعدة البيانات',
    },
  },
} as const
