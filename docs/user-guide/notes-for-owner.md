# Notes for the owner about the user guides

On 2026-12-28 all three guides were followed step by step in the real site, in a browser as narrow as a phone (360 px), with test data. Steps that did not fit were corrected. A real phone was not used, and nothing was really sent to WhatsApp: please try the student guide once on your phone before you send it.

A test (`tests/unit/config/user-guides.test.ts`) checks that every name between «» in the guides is a text of the site. If somebody changes a button, the test says which guide must change too. It does not check the order of the steps.

## Before you send the guides

- The student guide has one empty place: the address of the site, `[يُكتب الرابط هنا]`.
- The open questions about the guides and the site, each with a recommendation, are in `docs/owner-review.md`, part 3. Your answers may add a sentence to a guide, for example how admin knows who is calling.

## Good to know for admins

These are no faults, but they surprise. The admin guide explains each one.

- A new class shares a subject without asking: if another class already has the subject in that semester, the site chooses «مقرر موجود». A class that studies alone needs «مقرر جديد».
- «إصدار العلامات» on the main page first shows only offerings with students who are ready. The others appear after switching off «جاهزة للإصدار».
- If admin records the result of a year by hand, the site never moves this student: admin chooses the class.
- Practice exams use the whole bank, so they can show a question of a coming exam with its answer. The admin and teacher guides say: add a new question shortly before the exam. The student guide does not mention it.
- If the site starts in the middle of a year, do not add the subjects of the first semester to the classes. They would show as «مواد مؤجلة».

## Texts of the site that seemed unclear (keys in `ar.ts`)

1. `academics.pages.offeringPage` «المعلمون والطلاب»: this button opens the page of the offering, which also has lectures, exams, percentages and grades. «صفحة المقرر» would be easier to find.
2. Solved on 2026-12-28: `academics.page.waiting` was easy to confuse with `grades.decisionsTitle` «طلاب بانتظار قرار الإدارة», and its link back had another name. The page and the link now both say «قائمة الانتظار».
3. `exams.followUp` «تحتاج إلى متابعة»: on its card it does not say that it is about exams. The line at the top of the main page now does: «امتحانات تحتاج إلى متابعة».
4. «أُضيف بالخطأ», «تسجيل مغادرة» and «نقل إلى صف آخر» stand together, and the page does not explain the difference before the click.
5. `lectures.page.today` and `lectures.new.weekday` are both «اليوم»: once "today", once "day of the week".
6. The button that shows a filtered list is «عرض», or «بحث» where the page has a field for words to search. (Since 2026-12-28 no button says «تصفية».)
7. `examTaking.resultLater` says the result comes after the exam ends for all students. It does not say that this takes at least 24 hours, and longer with makeup exams.
8. `auth.sessionExpired` «الجلسة» and `examTaking.sessionTooShort` «جلستك» are technical words. «جلسة» is also used for the recitation.
9. «استيراد من Word» is a name with an English word, so the admin guide has it too, and also "PDF".

## Questions that users will probably ask

- "Why was I logged out?" A login on a second device ends the first one, and the site does not say this. During an exam it can frighten a student.
- "Whom do I call?" The login page has no contact of the administration.
- "Are there new grades, or a changed lecture?" The site sends no messages, so somebody must write in the group.
- "Where are my grades?" «علاماتي» is only a card on the main page, not in the bar at the bottom.
- "How do I report a mistake in a real exam?" The report button exists only in practice exams.
- "Can I change my own phone number?" No, only the admin can.
- Admins: "Who continued after a warning?" The site saves it, but no page shows the whole list.
- Admins: "How do I add another admin?" In «إنشاء حساب», with the role «مدير». The guide explains it. The other admins get no message about it: they see the new admin in «الحسابات».
