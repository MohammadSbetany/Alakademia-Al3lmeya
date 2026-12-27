/** `// N`: not in the requirements, for the project owner to read (§13) */
export const gradesMessages = {
  warning: {
    W46: 'مجموع النسب {total}% وليس 100%. ستكون العلامة النهائية من {total}.',
    W47: 'تنقص علامات بعض الطلاب، ولن تصدر علاماتهم النهائية الآن. عدد الطلاب: {count}.',
    W48: 'لم تصدر نتائج هذا الامتحان بعد: {exam}.',
    W49: 'ستتغير علامات يراها الطلاب. عدد الطلاب: {count}.',
    W50: 'ستتغير النتيجة في المادة بين "ناجح" و"لم ينجح". عدد الطلاب: {count}.',
    W51: 'ستصبح علامات نهائية صادرة علامات جزئية. عدد الطلاب: {count}.',
    W52: 'سُجّلت نتيجة السنة: {label}. لن تتغير مع هذا التغيير.',
    W53: 'لم تصدر كل علامات الطالب في هذه السنة: {subjects}.',
    W54: 'هذه النتيجة لا توافق علامات الطالب الصادرة.',
  },
  grades: {
    // The student
    title: 'علاماتي', none: 'لا توجد علامات بعد', overall: 'المعدل العام', overallLater: 'يظهر المعدل العام بعد إكمال سنة دراسية',
    overallYears: 'محسوب من: {years}', // N
    yearGrade: 'علامة السنة', // N
    semesterGrade: 'علامة الفصل', // N
    onlySemester: 'محسوبة من {semester} فقط', partialAverage: 'علامة جزئية', partialSemester: 'علامة جزئية (المواد المحسوبة: {count} من {total})',
    repeated: 'إعادة', earlier: 'نتائج سابقة', movedAway: 'انتقلت علامات هذه المادة إلى صف آخر',
    // A subject
    activities: 'الأنشطة', noGrade: 'لا توجد علامة', partNone: 'لم تصدر العلامة بعد', notCounted: 'لا يُحتسب في العلامة', notSubmitted: 'لم يُقدَّم الامتحان',
    finalOf: '{grade} من {total}', partial: 'علامة جزئية: {sum} من {total} حتى الآن', passed: 'ناجح', failed: 'لم ينجح', moved: 'منقولة',
    movedFrom: 'منقولة من {class}', // N
    // Percentages and pass mark
    percentages: 'النسب', // N
    percentage: 'النسبة', total: 'المجموع: {total}%', totalNot100: 'مجموع النسب {total}% وليس 100%', passMark: 'علامة النجاح',
    percentageInvalid: 'النسبة يجب أن تكون رقمًا بين 0 و100، بمنزلتين عشريتين على الأكثر',
    passMarkInvalid: 'علامة النجاح يجب أن تكون رقمًا صحيحًا بين 1 و100',
    // Activities form
    outOf: '{grade} من {max}', withoutGrade: 'بلا علامة', withoutGradeCount: 'بلا علامة: {count}', save: 'حفظ العلامات', saved: 'تم حفظ العلامات',
    conflict: 'غيّر شخص آخر علامات بعض الطلاب',
    savedNow: 'المحفوظ الآن: {grade}', // N
    noActivities: 'لا تُحتسب الأنشطة في هذا المقرر', valueInvalid: 'أدخل رقمًا بين 0 و{max}، بمنزلتين عشريتين على الأكثر',
    alreadyReleased: 'صدرت العلامة النهائية. التعديل للإدارة فقط',
    // Admin grade, release
    adminGrade: 'علامة من الإدارة',
    enterAdminGrade: 'إدخال علامة من الإدارة', // N
    removeAdminGrade: 'إزالة علامة الإدارة', release: 'إصدار العلامات',
    released: 'صادرة', // N
    readyFilter: 'جاهزة للإصدار',
    counts: 'جاهز: {ready} · غير جاهز: {notReady} · صادرة: {released}', // N
    notReady: 'غير جاهز. ينقص: {parts}', // N
    confirmRelease: 'ستصدر علامات {count} من الطلاب في {subject}، وستظهر لهم مباشرة.', // N
    releaseDone: 'تم إصدار العلامات', // N
    fillZero: 'احتساب الناقص صفرًا',
    confirmZero: 'سيُحفظ صفر من الإدارة لكل جزء ناقص. عدد الطلاب: {count}.', // N
    endRelease: 'إلغاء الإصدار', nothingReady: 'لا توجد علامات مكتملة لإصدارها',
    oldNew: '{name}: {old} ← {new}', // N
    // Lists
    pendingTitle: 'نتائج امتحانات بانتظار القرار', inUse: 'العلامة الحالية', newGrade: 'العلامة الجديدة', // N: inUse, newGrade
    useResult: 'اعتماد النتيجة', keepGrade: 'إبقاء العلامة الحالية',
    decisionsTitle: 'طلاب بانتظار قرار الإدارة',
    failedSubjects: 'مواد لم ينجح فيها الطالب', // N
    recordResult: 'تسجيل نتيجة السنة', // N
    automaticFailed: 'تعذّر النقل التلقائي', tryAgain: 'إعادة المحاولة',
    tookSubjects: 'لهذا الطالب مواد من الصف التالي درسها من قبل. اختر مواده وحده', // N
    placedByMistake: 'سبق أن أُضيف الطالب إلى الصف التالي بالخطأ', // N
    // History (admin)
    history: 'سجل العلامة', // N
    source: { ADMIN: 'علامة من الإدارة', RESULT: 'نتيجة الامتحان', ACTIVITIES: 'علامة الأنشطة', MOVED: 'منقولة', ZERO: 'لم يُقدَّم الامتحان' }, // N: RESULT, ACTIVITIES
    cleared: 'أُزيلت العلامة', // N
    noSubmissionInList: 'لم يُقدَّم الامتحان: 0', // N
  },
  semesterRecitation: {
    title: 'تسميع الحزب', result: 'تسميع الحزب {numbers}: {result}', none: 'لم يُسجَّل بعد', required: 'الحزب المطلوب', // N: required
    save: 'حفظ التسميع', // N
    saved: 'تم حفظ التسميع', PASSED: 'اجتاز', NOT_PASSED: 'لم يجتز',
    hizbInvalid: 'رقم الحزب يجب أن يكون بين 1 و60', hizbMissing: 'لم يُحدَّد الحزب المطلوب لهذا الفصل',
    exists: 'سُجّلت نتيجة التسميع من قبل. التعديل للإدارة فقط',
    confirmCancel: 'ستُلغى نتيجة التسميع. تبقى القيمة القديمة في السجل.', // N
    noMainClass: 'لا يحتاج إلى تسميع في هذا الفصل', // N
  },
} as const
