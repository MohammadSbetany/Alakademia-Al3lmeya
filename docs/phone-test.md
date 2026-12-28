# The test on your phones (one session)

This one walk covers: `foundation-auth` 41, `academic-structure` 56, `books-library` 45, `lectures-attendance` 39, `question-bank-exams` 49, `exam-taking` 29 and `results-publishing` 19. Do not do their own steps again. (`results-publishing` 20 waits for the hosting.)

Marks: **[Both]** = do it on the iPhone and on the Android phone. **[iPhone]** / **[Android]** = that phone only. **[Any]** = one phone, you choose. **[Mac]** = on the Mac.
Tick the box when you see what is written. If not, write it in the table at the end.

## Start

You need the Mac, both phones, and one Wi-Fi that you trust (not a public one). A Windows computer is optional. Do not change `.env`.

Stop any other `npm run dev` of this project. Then in Terminal, one line after the other:

```bash
cd "/Users/mohammadsbetany/GitHub Projects/Alakademia-Al3lmeya"
npm install
npx prisma migrate deploy
npm run seed:phone
npm run make:test-books
npm run make:test-questions
caffeinate -i npm run phone:site
```

- `seed:phone` also runs `seed:dev`. It only adds made-up data to the local database, and deletes nothing. You see `Demo exam ready:` twice. If you see `Left out`, copy those lines to Claude.
- `phone:site` first builds the site (a minute or more), then you see `Ready. Open on the phones: http://…:3000/login`. That is the address for the phones. It starts with `http://`, not `https://`. On the Mac you use `http://localhost:3000/login`.
- If you see two addresses, try the first one. If no phone can open it: is the phone in the same Wi-Fi, and is a VPN off?
- If you see `Port 3000 is used`, another server runs: stop it and start again.
- Lines with `Configuration error` or `Alarm started` are normal here, and so are the alarms on the page "حالة الموقع": your Mac is not a real server.
- If macOS asks whether `node` may accept incoming connections, say **Allow**.
- Do not use `npm run dev` for this test. Without a connection it loads the page again after 40 seconds, and the phone then shows only an error.
- `caffeinate` keeps the Mac awake while the server runs.

Send the books to the phones now. Their pages are only grey dots with a page number: that is right.

- iPhone: send `samples/test-book-150-mb.pdf` with AirDrop, and save it in "Files".
- Android: a Mac cannot copy to it with a cable without another program. So open a second Terminal window:

  ```bash
  cd "/Users/mohammadsbetany/GitHub Projects/Alakademia-Al3lmeya/samples"
  python3 -m http.server 8000
  ```

  On the phone open the same address, but with `:8000` and nothing after it. Hold your finger on `test-book-500-pages.pdf` and choose "Download link". When the file is there, press **Control + C** in this second window.

## Accounts (phone number / ID number)

| Who | Phone number | ID number |
|---|---|---|
| Admin (مدير تجريبي) | 0590000001 | 000000001 |
| Teacher (معلم تجريبي أول) | 0590000002 | 000000002 |
| Student (طالب تجريبي أول) | 0590000004 | 000000004 |
| Exam student on the iPhone (طالب الآيفون) | 0590000101 | 000000101 |
| Exam student on the Android (طالب الأندرويد) | 0590000102 | 000000102 |

On the phones, always tick "تذكرني". Do not use a private window.

**One account works on one device at a time.** When you log in on the second device, the first one shows the login page with "انتهت صلاحية الجلسة". That is right, not a fault. So in the parts 1 to 4 do not change between the phones after each step. Do each part like this:

1. Part 2 only: steps 16 and 17 on the Mac.
2. The Android phone: all steps with [Both] and [Android].
3. The iPhone: all steps with [Both], [iPhone] and [Any].

Do the parts 2 and 3 on the same day, before midnight: the teacher can record a lecture only on its day.

## 1. Visitor

- [ ] 1 [Both] Open the address. The page "تسجيل الدخول" is Arabic, right to left, with the logo. Nothing is cut at the sides.
- [ ] 2 [Both] Tap "رقم الهاتف", then "رقم الهوية". A number keyboard opens for both.
- [ ] 3 [Both] Type the phone number 0590000001 and the wrong ID number 123456789. Press "تسجيل الدخول" once. You see "بيانات الدخول غير صحيحة".
- [ ] 4 [Both] Log in as admin with "تذكرني". Close the browser completely and open the address again. You are still logged in.

## 2. Admin

- [ ] 5 [Both] "الحسابات": open "إلغاء التفعيل" of any account. A confirmation box opens. Press "رجوع": nothing changes.
- [ ] 6 [Any] "الصفوف" → "صف تجريبي" → "إضافة طلاب": search for "طالب تجريبي بلا صف", tick the name, press "إضافة طلاب" at the end of the page. Then "العودة إلى الصف": the student is in the list.
- [ ] 7 [Any] In the same class, on "طالب تجريبي خامس": "إجراءات" → "تسجيل مغادرة", write a reason, keep the date, confirm. The student is "غادر الصف". Then "إجراءات" → "تراجع" → "التراجع عن آخر إجراء". The student is "حالي" again.
- [ ] 8 [Any] On "طالب تجريبي سادس": "إجراءات" → "نقل إلى صف آخر" → choose "صف تجريبي مسائي", keep the date → "عرض ما سيتغير" → press "نقل إلى صف آخر" under the list. You see "تم النقل".
- [ ] 9 [Any] "الرئيسية" → "قائمة الانتظار" → on "طالب تجريبي ينتظر": "إضافة إلى صف" → choose "صف تجريبي سنة ثانية" → "عرض ما سيتغير" → press "إضافة إلى صف" under the list. You see "تمت إضافة الطالب إلى الصف".

A box "تنبيه" may appear here and below. That is a warning of a rule: read it and press "متابعة".

- [ ] 10 [Any] "الصفوف" → "صف تجريبي" → "التفسير" → "المعلمون والطلاب" → "إضافة محاضرات أسبوعية": from tomorrow, for 3 weeks, one weekly time. "عرض المحاضرات", take the tick away from one date, "إنشاء المحاضرات". A date after the end of the semester shows "خارج تواريخ الفصل": that is right. The date and time boxes are easy to use.
- [ ] 11 [Any] Go back to the same page ("الصفوف" → "صف تجريبي" → "التفسير" → "المعلمون والطلاب"): "إضافة محاضرة" for today, with a start time some minutes ago and an end before midnight. "متابعة". You see the page of the new lecture. Part 3 needs it.

### Books

- [ ] 12 [iPhone] "الرئيسية" → "الكتب" → "الحديث (تجريبي)": choose the 150 MB file. The upload starts by itself, with a percentage.
- [ ] 13 [iPhone] While it uploads, quickly: Wi-Fi off, wait 10 seconds, Wi-Fi on. Then lock the screen for a moment. Then open another app and come back. Without a connection it says "انقطع الاتصال. سيُستكمل الرفع عند عودته" and then it continues (the screen may switch off by itself). In a fast Wi-Fi the upload takes less than a minute. If it ended too early: "حذف الملف المرفوع", and choose the file again.
- [ ] 14 [iPhone] When you see "ملف جاهز للنشر": "نشر الكتاب", read the box, confirm. You see "تم نشر الكتاب".
- [ ] 15 [Android] "الكتب" → "التفسير (تجريبي)": upload the 500-page file and publish it, as in 12 and 14. (Step 39 needs it.)

### Questions and exams

- [ ] 16 [Mac] Open `http://localhost:3000/login`, log in as admin. "بنك الأسئلة" → "التفسير (تجريبي)" → "استيراد من Word": pick `samples/test-questions.docx`, press "معاينة الأسئلة", check the 4 questions, "استيراد الأسئلة المختارة", and again "استيراد الأسئلة المختارة" in the box. You see "تم استيراد الأسئلة".
- [ ] 17 [Mac] Open "استيراد من Word" again with one of your own files, only to check the list of questions. If you have none, take the sample `samples/3-حديث-مع التشكيل والآيات.docx` (7 questions). **Do not import it.**
- [ ] 18 [Both] "الرئيسية" → "بنك الأسئلة" → "التفسير (تجريبي)". Read "سؤال فحص 1" to "4", at the top: the Quran verses, the tashkeel and ﷺ are complete and right.
- [ ] 19 [Any] "إضافة سؤال": type one question with tashkeel, choose the correct answer, save. It is now the first in the list, exactly as you typed it.
- [ ] 20 [Both] "الرئيسية" → "الامتحانات" → the first one: "امتحان نهائي" with "مسودة", "التفسير (تجريبي)، صف تجريبي" (not مسائي). Tap the boxes of "البداية", "النهاية" and "المدة بالدقائق": easy to use? Choose a date: is it readable, with day, month and year in the right order? Do not save here.
- [ ] 21 [Any] In the same exam: set tomorrow 10:00 to 13:00, 60 minutes, "حفظ". You see "تم الحفظ".
- [ ] 22 [Any] "إضافة أسئلة": "اختيار من البنك" (tick "اختيار السؤال" at one, "إضافة الأسئلة المختارة"). Then "اختيار عشوائي": write 2 for "سهل", press "اختيار عشوائي", then "إضافة هذه الأسئلة". Then "العودة إلى الامتحان".
- [ ] 23 [Any] Move one question with "نقل إلى أعلى". Change its points and press "حفظ النقاط".
- [ ] 24 [Any] "معاينة": the exam looks as for a student. "العودة إلى الامتحان", "نشر الامتحان", read the box, confirm. The state is "منشور".
- [ ] 25 [Any] "الرئيسية" → "طلبات الامتحانات التعويضية" → "طالب تجريبي ثالث" → "قبول الطلب": choose tomorrow, 10:00 to 12:00, and press "قبول الطلب". The request is "مقبول".

### Ready results and the exam link

- [ ] 26 [Both] "الرئيسية" → "النتائج الجاهزة" → under "فحص الهاتف (تجريبي)", "امتحان نهائي": "عرض الرسالة" → "مشاركة في واتساب". WhatsApp opens. Send to a test group: each of the 5 names is on its own line, with its number on the right.
- [ ] 27 [Both] Under "فحص الهاتف (تجريبي)", "امتحان نصفي" (the next one): "عرض الرسالة" → "مشاركة في واتساب". You see "الرسالة طويلة، فتم نسخها". Paste it in the test group: all 28 names are there.
- [ ] 28 [Both] "الرئيسية" → "الامتحانات" → "امتحان تجريبي: فحص الهاتف: 30 دقيقة" (if there are more, the one with the highest number): "مشاركة في واتساب", send it to yourself. Also press "نسخ الرابط": you see "تم النسخ". Keep the message on this phone for step 45.
- [ ] 29 [Any] Look at "بنك الأسئلة" (open one bank), then "تسجيل الخروج", then the back button (iPhone: swipe back). You must not see the questions.

## 3. Teacher

- [ ] 30 [Both] Log in as teacher. "محاضراتي" → today's "التفسير" lecture → "تسجيل الحضور".
- [ ] 31 [Any] "تحديد الباقين حاضرين", mark one student "غائب" and another one "متأخر", "حفظ الحضور". You see "تم حفظ الحضور".
- [ ] 32 [Both] Change one student from "حاضر" to "غائب", or choose for a student without one. Turn on airplane mode (check that Wi-Fi is really off). "حفظ الحضور". You see "تعذّر الحفظ. تحقق من الاتصال وحاول مرة أخرى", and your choice is still there. Turn it off and save again.
- [ ] 33 [Both] Change one student and press the back button (iPhone: swipe). Does the phone ask first? (An old iPhone may not.) Stay, and save.
- [ ] 34 [Both] "محاضراتي" → today's "فحص الهاتف" lecture → "تسجيل الحضور": 30 students. Scroll the list. "حفظ الحضور" stays on the screen, and not behind the menu at the bottom.
- [ ] 35 [Any] "الامتحانات" → the "امتحان نصفي" of "الفقه": you see the dates but **cannot change them**.
- [ ] 36 [Any] "الرئيسية" → "مقرراتي", "بنك الأسئلة" and "كتبي" open, and show only this teacher's subjects: "التفسير", "الفقه" and "فحص الهاتف". Then "تسجيل الخروج".

## 4. Student

- [ ] 37 [Both] Log in as student. Open "محاضراتي" and "سجل الحضور" (from "الرئيسية"): the lectures and حاضر / متأخر / غائب are right. (The lecture of today comes to "سجل الحضور" only after its end.)
- [ ] 38 [Any] Open "صفوفي", "موادي الحالية", "علاماتي" and "امتحاناتي": readable, nothing cut.
- [ ] 39 [iPhone] "كتبي" → "التفسير (تجريبي)" → "قراءة" (the 500-page book). Go from page 1 to page 500 with "الصفحة التالية", as fast as you like, and look now and then that the number on the page is right. Then try "الانتقال إلى صفحة". **Does Safari reload the page by itself?** Write yes or no.
- [ ] 40 [Both] In a book: zoom with two fingers, move the page, swipe both ways, turn the phone sideways and back.
- [ ] 41 [Both] "كتبي" → "الحديث (تجريبي)" → "تحميل". The file name is "كتاب الحديث (تجريبي).pdf" in Arabic. (On Windows too, if you have it.)
- [ ] 42 [Both] Start the download again, turn Wi-Fi off and on. Does it continue? Write yes or no.
- [ ] 43 [Both] Set the text size to 200% (iPhone: "aA" or the page menu in Safari; Android: Chrome ⋮ → Settings → Accessibility). Look at "الرئيسية", "امتحاناتي" and "علاماتي", upright and sideways: nothing is cut or covered, all buttons work. Set it back.
- [ ] 44 [Both] Open a book, "تسجيل الخروج", then the back button (iPhone: swipe back). You must not see the book.

## 5. Exams (the exam student of each phone)

Each phone has its own account here, so both can be logged in at the same time. But the time of an exam runs: do the steps 46 to 53 without a break on one phone, then on the other. If the time ends too early, run `npm run seed:phone` in a second Terminal window (first the `cd` line from "Start"). It makes new exams with the next number. Question numbers change with "التالي" and "السابق".

**The 30-minute exam**

- [ ] 45 [Both] While logged out, tap the link from step 28 in WhatsApp. Log in as the exam student of this phone (see "Accounts"). The page of the exam opens.
- [ ] 46 [Both] "بدء الامتحان" and confirm. Answer question 1. Wait for "تم الحفظ".
- [ ] 47 [Both] Airplane mode on (Wi-Fi off). Answer questions 2 and 3. You see "انقطع الاتصال" with the number 2.
- [ ] 48 [Both] Close the browser completely. Airplane mode off. Open the site: "الرئيسية" shows "لديك امتحان جارٍ". Tap "متابعة الامتحان". It opens at question 4. Questions 1 to 3 are answered ("كل الأسئلة" shows it) and you see "تم الحفظ".
- [ ] 49 [Both] Note "الوقت المتبقي". Lock the phone for 5 minutes, unlock. The time is about 5 minutes less. Change an answer: "تم الحفظ".
- [ ] 50 [Both] Set the clock of the phone 1 hour ahead (turn automatic time off). Come back: the remaining time did not jump. Set the clock back to automatic.
- [ ] 51 [Both] Airplane mode on, answer question 4, then go back (button or swipe). If the phone asks, stay. Airplane mode off, open the exam again: the answer is there.
- [ ] 52 [Both] Turn on VoiceOver (iPhone) / TalkBack (Android). Listen to question 5, choose an option, "إرسال الإجابات" and confirm, all with the screen reader. Turn it off.
- [ ] 53 [Both] You see "تم إرسال الإجابات". Press back: you see no question.

**The 3-minute exam** ("امتحاناتي" → "فحص الهاتف: 3 دقائق")

- [ ] 54 [Both] "بدء الامتحان" and confirm. Answer question 1, wait for "تم الحفظ".
- [ ] 55 [Both] When "الوقت المتبقي" shows about 01:30, turn airplane mode on (Wi-Fi off). Go to question 2 and answer it. Keep the page open and wait. You see "انتهى وقت الامتحان".
- [ ] 56 [Both] Airplane mode off. You see that 1 answer did not arrive ("... لم تصل قبل نهاية الوقت ... عددها: 1").

## 6. The new Arabic texts

- [ ] 57 [Mac] While you walk, note every Arabic word that you want to change. Then read `docs/arabic-texts-to-review.md` (all new texts, with a column for your correction).

## What was wrong

| Step | Phone | What you saw |
|---|---|---|
|   |   |   |
|   |   |   |
|   |   |   |
|   |   |   |
|   |   |   |
|   |   |   |

## Stop

1. In the Terminal of the server press **Control + C**. Close that window.
2. **Do not leave the server on.** The numbers of the test accounts are public, and they are enough to log in, also as admin. Anyone in the same Wi-Fi could use them.
3. Send Claude the ticked list and the table.

To do the exams of part 5 again: run `npm run seed:phone` again. It makes new demo exams if the old ones were used, and a new lecture for step 34 on another day. The steps 6, 8, 9, 14 to 16 and 20 to 25 work only once with this data.
