# Arabic wording: questions for the owner

Nothing here is changed yet. For each question, answer with a letter, or write "all as recommended". The keys are in `src/lib/i18n/messages/ar.ts`. ★ is the recommended choice.

Already corrected, because there was nothing to decide: the numbers with nouns (دقيقتان، 5 دقائق، 11 دقيقة), and two spellings: «مرحباً» is now «مرحبًا», and «تعذر فتح الصفحة» is now «تعذّر فتح الصفحة».

## One word for the same thing

**1. "Try again" on a button**
- Places: «إعادة المحاولة» in `failed.retry` (error page), `session.retry` (login check), `books.retry` (book reader), `readyResults.retry` (answers file), `grades.tryAgain` (decisions page). «حاول مرة أخرى» only in `examTakingNew.retry` (exam page)
- A ★ «إعادة المحاولة» on every button. «حاول مرة أخرى» stays inside sentences
- B «حاول مرة أخرى» everywhere
- Reason: the other buttons are nouns too (حفظ، تعديل، إرسال), and only one text changes

**2. The filter button**
- Places: «تصفية» in `questionBankNew.filter` (question bank, lists of attempts, answers before the exam) and `lectures.new.filter` (lectures, exams). «عرض» in `readyResults.filter` (ready results) and `academics.pages.show` (classes, release of grades, recitations, adding a subject to a student)
- A ★ «عرض» on every button that shows a list after a choice. «تصفية» stays as the title of the box that opens in the question bank
- B «تصفية» on all
- Reason: «عرض» is clear for everybody, and it also fits where you only choose a class or semester

**3. «المدير» or «الإدارة»**
- Places: «الإدارة» in most texts, for example `warning.adminOnly`, `grades.adminGrade`, `makeupRequestNew.note`. «المدير» in `roles.ADMIN` (accounts), `account.cannotDeactivateLastAdmin`, `examsNew.imports.admin` (imported Word files), `siteStatus.alarm.adminAttack` and `siteStatus.whatToDo.adminAttack` (site status)
- A ★ «الإدارة» for who decides or does something, «مدير» only for one person or one account. Then nothing changes
- B «الإدارة» everywhere
- Reason: an account belongs to a person, so «حساب مدير» is correct

**4. «حذف» or «إزالة»**
- Places: «حذف» in `examIntroNew.remove` and `removeBox` (questions before the exam), `examsNew.action.remove` and `examsNew.removed` (questions of an exam), `examTaking.removed`, `examTakingNew.removedQuestions` and `removedQuestion` (exam and its result), `books.admin.discard` (uploaded file), `siteStatus.alarm.cleanup`. «إزالة» in `academics.action.removed`, `pages.removeSubject`, `pages.removeTeacher`, `new.takeOut`, `lectures.new.removeTime` and `takeOut`, `grades.removeGrade` and `removeAdminGrade`
- A ★ «إزالة» when something leaves a list but still exists (student, teacher, subject, question of an exam). «حذف» only when it is really gone (uploaded file, old login records, a question before the exam that is not saved)
- B «حذف» everywhere
- Reason: «حذف» makes people afraid that data is lost. With A the texts about questions of an exam change

**5. The title of the makeup requests**
- Places: «طلبات الامتحانات التعويضية» in `makeups.requestsTitle` (dashboard and page of all requests). «طلبات الامتحان التعويضي» in `examsNew.requests` (page of one exam). «طلبات التعويض» in `exams.releaseWaits` (page of an exam)
- A ★ «طلبات الامتحانات التعويضية» for all three
- B Keep the singular on the page of one exam, and change only «طلبات التعويض»
- Reason: «التعويض» alone can mean money

**6. «تسكين في صف»**
- Places: `academics.new.place`, `placed`, `placedCount`, `placeSelected` (waiting list, placing a student)
- A ★ «إضافة إلى صف» («تمت إضافة الطالب إلى الصف», «إضافة المختارين إلى صف»)
- B «توزيع على الصفوف»
- C Keep «تسكين»
- Reason: «تسكين» is an office word, and many people think of housing or of the sukun

**7. «الإبلاغات» or «البلاغات»**
- Places: all of `questionReports`, and `practiceNew.closeTitle`, `openReports`, `send`, `openCount` (dashboard, reports about questions, practice result)
- A ★ «البلاغات» for the reports, «بلاغ» for one («تم إرسال البلاغ»). The button stays «الإبلاغ عن خطأ»
- B Keep «الإبلاغات»
- Reason: «إبلاغ» is the action, «بلاغ» is the thing that was sent

**8. Sending the answers: three verbs**
- Places: «إرسال الإجابات» in `examTaking.submit`, `submitted` and others. «سلّم إجاباته» in `warning.W28`. «لم يُقدَّم الامتحان» in `examTaking.state.MISSED`, `examAttempts.state.MISSED`, `grades.notSubmitted`
- A ★ «أرسل إجاباته» in W28. «لم يُقدَّم الامتحان» stays, because it means that the student never took it
- B Keep all
- Reason: the button that the student presses says «إرسال»

## Texts that assume a man

**9. Who did something**
- Places: `lectures.new.savedBy` «سجّله {name}» (history of a lecture), `academics.pages.recordedBy` «سجّلها: {name}» (academic record, year results), `enteredBy`, `entryWas`, `entryCancelledBy` (history of both recitations), `practiceNew.closedBy` «راجعها {name}» (reports), `books.admin.uploadedBy` «رفعه» (files of a book)
- A ★ «بواسطة»: «سُجّل بواسطة: {name}»، «عُدّل بواسطة: {name}»، «أُلغي بواسطة: {name}»، «تمت المراجعة بواسطة: {name}»، «رُفع بواسطة»
- B A noun: «التسجيل: {name}»، «التعديل: {name}»، «الإلغاء: {name}»
- C Keep them
- Reason: A fits every name and is known from other sites. Some language teachers dislike «بواسطة» with a passive verb; then choose B

**10. The gender in the entries of a recitation**
- Places: `academics.pages.entryInUse` «المعتمدة», `entryCancelled` «ملغى», `cancelEntryText` «هذا الإدخال», `enteredBy` «سجّلها», `entryWas` «كانت … عدّلها», `entryCancelledBy` «ألغاها» (history of the year 3 recitation; most of them also in the history of the hizb recitation)
- A ★ All masculine, about «التسميع»: «المعتمد»، «ملغى»، «هذا التسميع»، «كان: …»
- B All feminine, about «النتيجة»: «المعتمدة»، «ملغاة»، «هذه النتيجة»، «كانت: …»
- Reason: the page and its button say «تسميع», and «الإدخال» is a computer word

**11. The counts on the page that releases grades**
- Places: `grades.counts` «جاهز: 5 · غير جاهز: 2 · صادرة: 3», `grades.notReady` «غير جاهز. ينقص: …»
- A ★ All feminine, about «العلامات»: «جاهزة: 5 · غير جاهزة: 2 · صادرة: 3», and «غير جاهزة. ينقص: …»
- B Keep them
- Reason: one line now mixes masculine and feminine

## Texts that are not clear alone

**12. `examTakingNew.unknownAtEnd`** (exam page, when the time is over and there is no internet)
- Now: «إجابات لا نعرف بعد هل وصلت قبل نهاية الوقت. أبقِ هذه الصفحة مفتوحة حتى يعود الاتصال. عددها: {count}»
- A ★ «لم نتأكد بعد من وصول بعض إجاباتك قبل نهاية الوقت. أبقِ هذه الصفحة مفتوحة حتى يعود الاتصال. عددها: {count}»
- B Keep it
- Reason: a full sentence is calmer for a student in this moment

**13. `examsNew.onlyInExam`** «صُحّح في امتحان فقط» (label on an old version of a question, in the question bank)
- A ★ «نسخة لامتحان واحد، ولم يتغير بها السؤال في البنك»
- B «تصحيح داخل امتحان، وليس في البنك»
- C Keep it
- Reason: now it is not clear what was not corrected

**14. `examTakingNew.replaced`** «بدأ امتحانًا تعويضيًا» (label on an attempt that no longer counts)
- A ★ «لا تُحتسب: بدأ الطالب امتحانًا تعويضيًا»
- B «حلّت محلها محاولة تعويضية»
- Reason: the reader must see that this attempt does not count, and why

**15. «الحزب» with several numbers**
- Places: `semesterRecitation.result` «تسميع الحزب 5، 6: اجتاز» (student grades, saving a recitation), `required` «الحزب المطلوب: 5، 6» (form of the recitation), `hizbMissing`, `hizbChanged`, `requiredTitle`, `requiredSaved` (recitations page)
- A ★ The word follows the number of hizbs: «الحزب 5»، «الحزبان 5، 6»، «الأحزاب 5، 6، 7», and after «تسميع» the form «الحزبين». The titles without numbers stay singular
- B A form that always fits: «تسميع الحزب (5، 6): اجتاز»، «المطلوب من الأحزاب: 5، 6»
- Reason: A is correct Arabic, and a small helper for this now exists

**16. `warning.W47`** «تنقص علامات بعض الطلاب» (dialog before the release)
- A ★ «بعض الطلاب لم تكتمل علاماتهم، ولن تصدر علاماتهم النهائية الآن. عدد الطلاب: {count}.»
- B Keep it
- Reason: «تنقص علامات» can be read as "the grades become lower"

## Small things in the whole site

**17. Quotation marks**
- Places: `"…"` in `warning.W10`, `W14`, `W50` and `lectures.new.confirm`. «…» in `warning.W55`, `academics.pages.wasMovedTo`, `withClass`
- A ★ «…» everywhere
- B `"…"` everywhere
- Reason: these are the marks of Arabic books

**18. Shadda and vowel signs on the same word**
- Places: «أزيلت المادة من الصف» (`academics.endKind.SUBJECT_REMOVED`) and «أُزيلت العلامة» (`grades.cleared`); «مسجل» (`warning.W8`, `W10`) and «مسجَّل» (`W55`); «يتغير» (`warning.W17`) and «يتغيّر» (`books.saveFailed`)
- A ★ Keep the signs only where the word can be misread (سُجّل / سجّل / سجل), and write the other words the same way everywhere
- B Leave them
- Reason: both ways are correct, they are only not the same

## Added after the second reading (2026-12-28)

**19. `warning.W51`** «ستصبح علامات نهائية صادرة علامات جزئية» (dialog before a change of the percentages or grades)
- A ★ «ستتحول علامات نهائية صادرة إلى علامات جزئية. عدد الطلاب: {count}.»
- B Keep it
- Reason: it is correct, but «علامات» stands there twice, and the reader stops to see what becomes what

**20. The button that reads the Word file**
- Places: `questionImport.action.open` «استيراد من Word» is the button in the bank, the title of the page, and the button after the choice of the file. That last button only opens the page «معاينة الأسئلة» (`questionImportNew.preview`), and nothing is imported yet
- A ★ The last button says «معاينة الأسئلة», like the page that it opens. The admin guide changes too
- B Keep it
- Reason: admin may think that the questions are in the bank after this button

**21. Two messages without a next step**
- Places: `auth.accountInactive` «الحساب غير نشط» (login), `semesterRecitation.hizbMissing` «لم يُحدَّد الحزب المطلوب لهذا الفصل» (teachers and admin)
- A ★ «الحساب غير نشط. تواصل مع الإدارة», and for teachers «لم يُحدَّد الحزب المطلوب لهذا الفصل. تواصل مع الإدارة». Admin keeps the short text, because admin sets the hizb
- B Keep both
- Reason: the reader cannot solve either of them alone. It fits question 1 of `owner-review.md`, part 3 (a contact on the login page)

**22. `examTaking.answered`** «أُجيب» (list «كل الأسئلة» in an exam, below the number of a question; the others say «بلا إجابة»)
- A ★ «تمت الإجابة»
- B «مُجاب عنه»
- C Keep it
- Reason: «أُجيب» needs «عنه» after it, so alone it looks cut off

**23. The link back to the waiting students**
- Places: `academics.new.toWaiting` «العودة إلى قائمة الانتظار». The page itself is called «طلاب بانتظار صف جديد» (`academics.page.waiting`)
- A ★ The page is called «قائمة الانتظار», with «طلاب ينتظرون صفًا جديدًا» as the line below its card
- B The link says «العودة إلى الطلاب المنتظرين»
- C Keep both
- Reason: a link and its page should have one name, and the short name is not confused with «طلاب بانتظار قرار الإدارة»

**24. `grades.maxOfferings`** «أصدر علامات المختارة أولًا، ثم اختر غيرها» (limit on the page that releases grades)
- A ★ «أصدر علامات المقررات المختارة أولًا، ثم اختر غيرها»
- B Keep it
- Reason: «المختارة» is far from its noun

## Compared with the glossary

The names of the glossary (`.kiro/steering/product.md`) are used the same way in the whole file: «امتحان تجريبي», «اختبار تدريبي», «مقرر», «مادة», «الصف», «عام أكاديمي», «سنة دراسية», «النتائج الجاهزة». The only different name is «طلبات التعويض», question 5. Reading the file and searching it for missing hamza, «ه» in place of «ة», «ي» in place of «ى», wrong commas and double spaces found no other spelling fault.
