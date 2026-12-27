export const lecturesMessages = {
  warning: {
    W19: 'موعد المحاضرة خارج تواريخ الفصل الدراسي: {date}.',
    W20: 'هذا الموعد مضى: {date}، {time}.',
    W21: 'للمقرر محاضرة أخرى في هذا الوقت: {date}، {time}.',
    W22: 'لدى المعلم {teacher} محاضرة أخرى في هذا الوقت: {subject}، {date}، {time}.',
    W23: 'لدى بعض الطلاب محاضرة أخرى في هذا الوقت: {subject}، {date}، {time}. عدد الطلاب: {count}.',
    W24: 'محاضرات {subject} تتعارض مع محاضرات {other}. عدد المحاضرات: {count}.',
    W25: 'سُجّل حضور هذه المحاضرة. عدد الطلاب: {count}.',
    W26: 'لم يكن الطالب مسجلًا في المقرر في تاريخ المحاضرة.',
  },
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
    status: { PRESENT: 'حاضر', ABSENT: 'غائب', NONE: 'لم يُسجَّل' },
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
    totals: 'حاضر: {present}، غائب: {absent}، لم يُسجَّل: {notRecorded}',
    studentTotals: 'حاضر: {present}، غائب: {absent}',
    saved: 'تم حفظ الحضور',
    stillMissing: 'بقي طلاب بلا تسجيل. عددهم: {count}',
    conflict: 'غيّر شخص آخر حضور بعض الطلاب',
    notInList: 'لم يُحفظ حضور بعض الطلاب لأنهم ليسوا في القائمة. عددهم: {count}',
    others: 'طلاب لم يكونوا مسجلين في هذا التاريخ',
    noStudents: 'لا يوجد طلاب في هذه المحاضرة',
    noLectures: 'لا توجد محاضرات',
    noNextLectures: 'لا توجد محاضرات قادمة',
    noPastLectures: 'لا توجد محاضرات سابقة',
    // NEW TEXTS: not in the requirements, for the project owner to review
    notScheduled: 'المحاضرة ملغاة أو أُضيفت بالخطأ، فلا يمكن تعديلها',
    new: {
      date: 'التاريخ', start: 'وقت البداية', end: 'وقت النهاية', weekday: 'اليوم', from: 'من تاريخ', to: 'إلى تاريخ',
      addTime: 'إضافة موعد', removeTime: 'إزالة الموعد', preview: 'عرض المحاضرات', create: 'إنشاء المحاضرات',
      selected: 'عدد المحاضرات المختارة: {count}', changeTimes: 'تغيير الوقت', edit: 'تعديل الموعد',
      search: 'ابحث بالاسم', allClasses: 'كل الصفوف', allStates: 'كل الحالات', filter: 'تصفية',
      history: 'سجل التغييرات', savedBy: 'سجّله {name} في {date}',
    },
  },
  bulk: {
    noAnswer: 'تعذّر الحفظ. تحقق من الاتصال وحاول مرة أخرى',
    new: { leave: 'لم تُحفظ اختياراتك بعد. هل تريد مغادرة الصفحة؟' },
  },
} as const
