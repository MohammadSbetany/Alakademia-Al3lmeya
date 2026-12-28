# Arabic wording: questions for the owner

**All 24 questions are answered and built (2026-12-28): all as recommended (★).** Nothing is open here. Below each question, "Done" says what is in the site now. The texts under "Places" and "Now" are the old ones. The keys are in `src/lib/i18n/messages/ar.ts`.

Already corrected, because there was nothing to decide: the numbers with nouns (دقيقتان، 5 دقائق، 11 دقيقة), and two spellings: «مرحباً» is now «مرحبًا», and «تعذر فتح الصفحة» is now «تعذّر فتح الصفحة».

## One word for the same thing

**✓ 1. "Try again" on a button**
- Places: «إعادة المحاولة» in `failed.retry` (error page), `session.retry` (login check), `books.retry` (book reader), `readyResults.retry` (answers file), `grades.tryAgain` (decisions page). «حاول مرة أخرى» only in `examTakingNew.retry` (exam page)
- A ★ «إعادة المحاولة» on every button. «حاول مرة أخرى» stays inside sentences
- B «حاول مرة أخرى» everywhere
- Reason: the other buttons are nouns too (حفظ، تعديل، إرسال), and only one text changes
- **Done:** one text changed, on the exam page.

**✓ 2. The filter button**
- Places: «تصفية» in `questionBankNew.filter` (question bank, lists of attempts, answers before the exam) and `lectures.new.filter` (lectures, exams). «عرض» in `readyResults.filter` (ready results) and `academics.pages.show` (classes, release of grades, recitations, adding a subject to a student)
- A ★ «عرض» on every button that shows a list after a choice. «تصفية» stays as the title of the box that opens in the question bank
- B «تصفية» on all
- Reason: «عرض» is clear for everybody, and it also fits where you only choose a class or semester
- **Done:** the button of the lists of lectures and exams says «عرض». In the question bank «تصفية» was only the title of the box, so it stays. Its button searches for words and says «بحث».

**✓ 3. «المدير» or «الإدارة»**
- Places: «الإدارة» in most texts, for example `warning.adminOnly`, `grades.adminGrade`, `makeupRequestNew.note`. «المدير» in `roles.ADMIN` (accounts), `account.cannotDeactivateLastAdmin`, `examsNew.imports.admin` (imported Word files), `siteStatus.alarm.adminAttack` and `siteStatus.whatToDo.adminAttack` (site status)
- A ★ «الإدارة» for who decides or does something, «مدير» only for one person or one account. Then nothing changes
- B «الإدارة» everywhere
- Reason: an account belongs to a person, so «حساب مدير» is correct
- **Done:** nothing changed. The new texts of 2026-12-28 follow it too.

**✓ 4. «حذف» or «إزالة»**
- Places: «حذف» in `examIntroNew.remove` and `removeBox` (questions before the exam), `examsNew.action.remove` and `examsNew.removed` (questions of an exam), `examTaking.removed`, `examTakingNew.removedQuestions` and `removedQuestion` (exam and its result), `books.admin.discard` (uploaded file), `siteStatus.alarm.cleanup`. «إزالة» in `academics.action.removed`, `pages.removeSubject`, `pages.removeTeacher`, `new.takeOut`, `lectures.new.removeTime` and `takeOut`, `grades.removeGrade` and `removeAdminGrade`
- A ★ «إزالة» when something leaves a list but still exists (student, teacher, subject, question of an exam). «حذف» only when it is really gone (uploaded file, old login records, a question before the exam that is not saved)
- B «حذف» everywhere
- Reason: «حذف» makes people afraid that data is lost. With A the texts about questions of an exam change
- **Done:** the five texts about questions of an exam say «إزالة» («إزالة من الامتحان», «أُزيل من الامتحان»). The new «حذف» of empty classes, subjects and years is a real delete.

**✓ 5. The title of the makeup requests**
- Places: «طلبات الامتحانات التعويضية» in `makeups.requestsTitle` (dashboard and page of all requests). «طلبات الامتحان التعويضي» in `examsNew.requests` (page of one exam). «طلبات التعويض» in `exams.releaseWaits` (page of an exam)
- A ★ «طلبات الامتحانات التعويضية» for all three
- B Keep the singular on the page of one exam, and change only «طلبات التعويض»
- Reason: «التعويض» alone can mean money
- **Done:** all three.

**✓ 6. «تسكين في صف»**
- Places: `academics.new.place`, `placed`, `placedCount`, `placeSelected` (waiting list, placing a student)
- A ★ «إضافة إلى صف» («تمت إضافة الطالب إلى الصف», «إضافة المختارين إلى صف»)
- B «توزيع على الصفوف»
- C Keep «تسكين»
- Reason: «تسكين» is an office word, and many people think of housing or of the sukun
- **Done:** all four texts.

**✓ 7. «الإبلاغات» or «البلاغات»**
- Places: all of `questionReports`, and `practiceNew.closeTitle`, `openReports`, `send`, `openCount` (dashboard, reports about questions, practice result)
- A ★ «البلاغات» for the reports, «بلاغ» for one («تم إرسال البلاغ»). The button stays «الإبلاغ عن خطأ»
- B Keep «الإبلاغات»
- Reason: «إبلاغ» is the action, «بلاغ» is the thing that was sent
- **Done:** all of them, also the hint of the empty list.

**✓ 8. Sending the answers: three verbs**
- Places: «إرسال الإجابات» in `examTaking.submit`, `submitted` and others. «سلّم إجاباته» in `warning.W28`. «لم يُقدَّم الامتحان» in `examTaking.state.MISSED`, `examAttempts.state.MISSED`, `grades.notSubmitted`
- A ★ «أرسل إجاباته» in W28. «لم يُقدَّم الامتحان» stays, because it means that the student never took it
- B Keep all
- Reason: the button that the student presses says «إرسال»
- **Done:** W28.

## Texts that assume a man

**✓ 9. Who did something**
- Places: `lectures.new.savedBy` «سجّله {name}» (history of a lecture), `academics.pages.recordedBy` «سجّلها: {name}» (academic record, year results), `enteredBy`, `entryWas`, `entryCancelledBy` (history of both recitations), `practiceNew.closedBy` «راجعها {name}» (reports), `books.admin.uploadedBy` «رفعه» (files of a book)
- A ★ «بواسطة»: «سُجّل بواسطة: {name}»، «عُدّل بواسطة: {name}»، «أُلغي بواسطة: {name}»، «تمت المراجعة بواسطة: {name}»، «رُفع بواسطة»
- B A noun: «التسجيل: {name}»، «التعديل: {name}»، «الإلغاء: {name}»
- C Keep them
- Reason: A fits every name and is known from other sites. Some language teachers dislike «بواسطة» with a passive verb; then choose B
- **Done:** all of them.

**✓ 10. The gender in the entries of a recitation**
- Places: `academics.pages.entryInUse` «المعتمدة», `entryCancelled` «ملغى», `cancelEntryText` «هذا الإدخال», `enteredBy` «سجّلها», `entryWas` «كانت … عدّلها», `entryCancelledBy` «ألغاها» (history of the year 3 recitation; most of them also in the history of the hizb recitation)
- A ★ All masculine, about «التسميع»: «المعتمد»، «ملغى»، «هذا التسميع»، «كان: …»
- B All feminine, about «النتيجة»: «المعتمدة»، «ملغاة»، «هذه النتيجة»، «كانت: …»
- Reason: the page and its button say «تسميع», and «الإدخال» is a computer word
- **Done:** «المعتمد», «ملغى», «كان: …». The button «إلغاء الإدخال» is now «إلغاء التسميع», for the same reason as its dialog.

**✓ 11. The counts on the page that releases grades**
- Places: `grades.counts` «جاهز: 5 · غير جاهز: 2 · صادرة: 3», `grades.notReady` «غير جاهز. ينقص: …»
- A ★ All feminine, about «العلامات»: «جاهزة: 5 · غير جاهزة: 2 · صادرة: 3», and «غير جاهزة. ينقص: …»
- B Keep them
- Reason: one line now mixes masculine and feminine
- **Done:** both texts.

## Texts that are not clear alone

**✓ 12. `examTakingNew.unknownAtEnd`** (exam page, when the time is over and there is no internet)
- Now: «إجابات لا نعرف بعد هل وصلت قبل نهاية الوقت. أبقِ هذه الصفحة مفتوحة حتى يعود الاتصال. عددها: {count}»
- A ★ «لم نتأكد بعد من وصول بعض إجاباتك قبل نهاية الوقت. أبقِ هذه الصفحة مفتوحة حتى يعود الاتصال. عددها: {count}»
- B Keep it
- Reason: a full sentence is calmer for a student in this moment
- **Done:** as recommended.

**✓ 13. `examsNew.onlyInExam`** «صُحّح في امتحان فقط» (label on an old version of a question, in the question bank)
- A ★ «نسخة لامتحان واحد، ولم يتغير بها السؤال في البنك»
- B «تصحيح داخل امتحان، وليس في البنك»
- C Keep it
- Reason: now it is not clear what was not corrected
- **Done:** as recommended.

**✓ 14. `examTakingNew.replaced`** «بدأ امتحانًا تعويضيًا» (label on an attempt that no longer counts)
- A ★ «لا تُحتسب: بدأ الطالب امتحانًا تعويضيًا»
- B «حلّت محلها محاولة تعويضية»
- Reason: the reader must see that this attempt does not count, and why
- **Done:** as recommended.

**✓ 15. «الحزب» with several numbers**
- Places: `semesterRecitation.result` «تسميع الحزب 5، 6: اجتاز» (student grades, saving a recitation), `required` «الحزب المطلوب: 5، 6» (form of the recitation), `hizbMissing`, `hizbChanged`, `requiredTitle`, `requiredSaved` (recitations page)
- A ★ The word follows the number of hizbs: «الحزب 5»، «الحزبان 5، 6»، «الأحزاب 5، 6، 7», and after «تسميع» the form «الحزبين». The titles without numbers stay singular
- B A form that always fits: «تسميع الحزب (5، 6): اجتاز»، «المطلوب من الأحزاب: 5، 6»
- Reason: A is correct Arabic, and a small helper for this now exists
- **Done:** the result says «تسميع الحزب 5», «تسميع الحزبين 5، 6» or «تسميع الأحزاب 5، 6، 7», and the form «الحزب المطلوب: 5», «الحزبان المطلوبان: 5، 6» or «الأحزاب المطلوبة: 5، 6، 7» (`src/lib/i18n/hizb.ts`).

**✓ 16. `warning.W47`** «تنقص علامات بعض الطلاب» (dialog before the release)
- A ★ «بعض الطلاب لم تكتمل علاماتهم، ولن تصدر علاماتهم النهائية الآن. عدد الطلاب: {count}.»
- B Keep it
- Reason: «تنقص علامات» can be read as "the grades become lower"
- **Done:** as recommended.

## Small things in the whole site

**✓ 17. Quotation marks**
- Places: `"…"` in `warning.W10`, `W14`, `W50` and `lectures.new.confirm`. «…» in `warning.W55`, `academics.pages.wasMovedTo`, `withClass`
- A ★ «…» everywhere
- B `"…"` everywhere
- Reason: these are the marks of Arabic books
- **Done:** all five texts.

**✓ 18. Shadda and vowel signs on the same word**
- Places: «أزيلت المادة من الصف» (`academics.endKind.SUBJECT_REMOVED`) and «أُزيلت العلامة» (`grades.cleared`); «مسجل» (`warning.W8`, `W10`) and «مسجَّل» (`W55`); «يتغير» (`warning.W17`) and «يتغيّر» (`books.saveFailed`)
- A ★ Keep the signs only where the word can be misread (سُجّل / سجّل / سجل), and write the other words the same way everywhere
- B Leave them
- Reason: both ways are correct, they are only not the same
- **Done:** «أُزيل» with its sign, «مسجل» and «يتغير» without. «تغيّر» in the past keeps its shadda.

## Added after the second reading (2026-12-28)

**✓ 19. `warning.W51`** «ستصبح علامات نهائية صادرة علامات جزئية» (dialog before a change of the percentages or grades)
- A ★ «ستتحول علامات نهائية صادرة إلى علامات جزئية. عدد الطلاب: {count}.»
- B Keep it
- Reason: it is correct, but «علامات» stands there twice, and the reader stops to see what becomes what
- **Done:** as recommended.

**✓ 20. The button that reads the Word file**
- Places: `questionImport.action.open` «استيراد من Word» is the button in the bank, the title of the page, and the button after the choice of the file. That last button only opens the page «معاينة الأسئلة» (`questionImportNew.preview`), and nothing is imported yet
- A ★ The last button says «معاينة الأسئلة», like the page that it opens. The admin guide changes too
- B Keep it
- Reason: admin may think that the questions are in the bank after this button
- **Done:** the button and the admin guide.

**✓ 21. Two messages without a next step**
- Places: `auth.accountInactive` «الحساب غير نشط» (login), `semesterRecitation.hizbMissing` «لم يُحدَّد الحزب المطلوب لهذا الفصل» (teachers and admin)
- A ★ «الحساب غير نشط. تواصل مع الإدارة», and for teachers «لم يُحدَّد الحزب المطلوب لهذا الفصل. تواصل مع الإدارة». Admin keeps the short text, because admin sets the hizb
- B Keep both
- Reason: the reader cannot solve either of them alone. It fits question 1 of `owner-review.md`, part 3 (a contact on the login page)
- **Done:** the login says it to a person whose two numbers are right, so it is no contact on the login page. For teachers «تواصل مع الإدارة» stands in the line below the message.

**✓ 22. `examTaking.answered`** «أُجيب» (list «كل الأسئلة» in an exam, below the number of a question; the others say «بلا إجابة»)
- A ★ «تمت الإجابة»
- B «مُجاب عنه»
- C Keep it
- Reason: «أُجيب» needs «عنه» after it, so alone it looks cut off
- **Done:** as recommended.

**✓ 23. The link back to the waiting students**
- Places: `academics.new.toWaiting` «العودة إلى قائمة الانتظار». The page itself is called «طلاب بانتظار صف جديد» (`academics.page.waiting`)
- A ★ The page is called «قائمة الانتظار», with «طلاب ينتظرون صفًا جديدًا» as the line below its card
- B The link says «العودة إلى الطلاب المنتظرين»
- C Keep both
- Reason: a link and its page should have one name, and the short name is not confused with «طلاب بانتظار قرار الإدارة»
- **Done:** the page, its card and its link in the menu. The line below the card also has the number: «طلاب ينتظرون صفًا جديدًا: 5».

**✓ 24. `grades.maxOfferings`** «أصدر علامات المختارة أولًا، ثم اختر غيرها» (limit on the page that releases grades)
- A ★ «أصدر علامات المقررات المختارة أولًا، ثم اختر غيرها»
- B Keep it
- Reason: «المختارة» is far from its noun
- **Done:** as recommended.

## Compared with the glossary

The names of the glossary (`.kiro/steering/product.md`) are used the same way in the whole file: «امتحان تجريبي», «اختبار تدريبي», «مقرر», «مادة», «الصف», «عام أكاديمي», «سنة دراسية», «النتائج الجاهزة». The only different name was «طلبات التعويض», question 5. Reading the file and searching it for missing hamza, «ه» in place of «ة», «ي» in place of «ى», wrong commas and double spaces found no other spelling fault.
