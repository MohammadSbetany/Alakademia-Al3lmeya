# Notes for the owner about the user guides

The guides describe the code. I read the pages, but did not use the running site or a real phone. Please try the student guide once on a phone before you send it.

## Before you send the guides

- The student guide has one empty place: the address of the site, `[يُكتب الرابط هنا]`.
- The guides speak to the reader in the plural (افتحوا), because this fits women and men. The site mostly uses the singular (`academics.pages.choose` اختر). Is this difference fine for you?
- Please decide how the admin checks who is calling before a phone or ID number is changed. The guide only says: ask for the number, do not read the saved one aloud.

## Texts of the site that seemed unclear (keys in `ar.ts`)

1. `academics.pages.offeringPage` «المعلمون والطلاب»: this button opens the page of the offering, which also has lectures, exams, percentages and grades. «صفحة المقرر» would be easier to find.
2. `academics.page.waiting` «طلاب بانتظار صف جديد» and `grades.decisionsTitle` «طلاب بانتظار قرار الإدارة» are easy to confuse. The link back to the first one has a third name: `academics.new.toWaiting` «قائمة الانتظار».
3. `exams.followUp` «تحتاج إلى متابعة»: on the main page it does not say that it is about exams.
4. «أُضيف بالخطأ», «تسجيل مغادرة» and «نقل إلى صف آخر» stand together, and the page does not explain the difference before the click.
5. `lectures.page.today` and `lectures.new.weekday` are both «اليوم»: once "today", once "day of the week".
6. The button that shows a filtered list is «عرض», «تصفية» or «بحث», depending on the page.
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
- Admins: "How do I add another admin?" The site has no page for it.
