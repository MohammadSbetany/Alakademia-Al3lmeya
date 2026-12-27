export const readyResultsMessages = {
  readyResults: {
    title: 'النتائج الجاهزة', none: 'لا توجد نتائج جاهزة', noneFound: 'لا توجد نتائج', notReady: 'نتائج هذا الامتحان غير جاهزة',
    noFullMarks: 'لا يوجد طلاب حصلوا على العلامة الكاملة',
    openMakeups: 'لدى بعض الطلاب امتحان تعويضي لم ينتهِ. قد تتغير الأسماء، وقد يعرفون الإجابات إذا شاركتها الآن. عددهم: {count}',
    gradesChanged: 'تغيّرت علامات بعد ظهور النتائج. آخر تغيير: {date}، {time}',
    corrected: 'صُحّح الامتحان بعد ظهور النتائج. آخر تصحيح: {date}، {time}',
    replaced: 'تغيّرت النتائج. راجع النص والملف قبل المشاركة',
    copy: 'نسخ', copied: 'تم النسخ', copyFailed: 'تعذّر النسخ. حدّد النص وانسخه بنفسك',
    share: 'مشاركة في واتساب', longCopied: 'الرسالة طويلة، فتم نسخها. ألصقها في مجموعة واتساب',
    answersLoading: 'جارٍ إعداد الملف…', answersFailed: 'تعذّر إعداد الملف. حاول مرة أخرى', retry: 'إعادة المحاولة', download: 'تحميل',
    downloaded: 'نُزّل الملف على جهازك. افتح مجموعة واتساب وأرفقه من زر الإرفاق',
    unknownSign: 'تعذّر إعداد ملف الإجابات بسبب رمز غير معروف في السؤال رقم {number}',
    answersFile: 'ملف الإجابات', messageTitle: 'رسالة العلامة الكاملة',
    pageOf: 'صفحة {number} من {count}',
    message: {
      greeting: 'السلام عليكم ورحمة الله وبركاته', className: 'الصف', subject: 'المادة', exam: 'الامتحان',
      names: 'أسماء من حصل على العلامة الكاملة', closing: 'بارك الله فيكم',
    },
    pdf: {
      answers: 'إجابات', correct: 'الإجابة الصحيحة', page: 'صفحة {number} من {count}',
      shuffled: 'قد يختلف ترتيب الأسئلة أو الخيارات عمّا ظهر في الامتحان',
      subject: 'المادة', classes: 'الصفوف', semester: 'الفصل', year: 'العام الأكاديمي', // N: the four labels
    },
    // N: not in the requirements
    filter: 'عرض',
    openAnswers: 'عرض ملف الإجابات', toAll: 'كل النتائج الجاهزة', openFull: 'عرض الرسالة', allClasses: 'كل الصفوف', allSubjects: 'كل المواد', allExams: 'النصفي والنهائي',
  },
} as const
