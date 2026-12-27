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
export PHONE_HOST=$(ipconfig getifaddr en0)
echo "Open on the phones: http://$PHONE_HOST:3000/login"
caffeinate -i npm run dev -- -H 0.0.0.0
```

- `seed:phone` also runs `seed:dev`. It only adds made-up data to the local database, and deletes nothing. You see `Demo exam ready:` twice. If you see `Left out`, copy those lines to Claude.
- `PHONE_HOST` is set only in this Terminal window, only for this run.
- The address of the Mac in the Wi-Fi is what `ipconfig getifaddr en0` gives. If the line shows `http://:3000`, use `en1` instead of `en0` (or look in System Settings → Wi-Fi → Details).
- You must see `▲ Next.js`, `Local: http://localhost:3000` and `✓ Ready`. If it says port 3001, another server runs: stop it and start again.
- If macOS asks whether `node` may accept incoming connections, say **Allow**.
- The address starts with `http://`, not `https://`. Login works like this. The first time a page opens it is slow. That is normal.
- `caffeinate` keeps the Mac awake while the server runs.

Send the books from the folder `samples` to the phones: `test-book-150-mb.pdf` to the iPhone (AirDrop), `test-book-500-pages.pdf` to the Android phone (cable).

## Accounts (phone number / ID number)

| Who | Phone number | ID number |
|---|---|---|
| Admin (مدير تجريبي) | 0590000001 | 000000001 |
| Teacher (معلم تجريبي أول) | 0590000002 | 000000002 |
| Student (طالب تجريبي أول) | 0590000004 | 000000004 |
| Exam student on the iPhone (طالب الآيفون) | 0590000101 | 000000101 |
| Exam student on the Android (طالب الأندرويد) | 0590000102 | 000000102 |

On the phones, always tick "تذكرني". Do not use a private window.

## 1. Visitor

- [ ] 1 [Both] Open the address. The page "تسجيل الدخول" is Arabic, right to left, with the logo. Nothing is cut at the sides.
- [ ] 2 [Both] Tap "رقم الهاتف", then "رقم الهوية". A number keyboard opens for both.
- [ ] 3 [Both] Type a wrong ID number and press "تسجيل الدخول" once. You see "بيانات الدخول غير صحيحة".
- [ ] 4 [Both] Log in as admin with "تذكرني". Close the browser completely and open the address again. You are still logged in.

## 2. Admin

- [ ] 5 [Both] "الحسابات": open "إلغاء التفعيل" of any account. A confirmation box opens. Press "رجوع": nothing changes.
- [ ] 6 [Any] "الصفوف" → "صف تجريبي" → "إضافة طلاب": find "طالب تجريبي بلا صف" and add them. The student is in the list.
- [ ] 7 [Any] In the same class, on "طالب تجريبي خامس": "تسجيل مغادرة", write a reason and a date, confirm. Then "تراجع". The student is "حالي" again.
- [ ] 8 [Any] On "طالب تجريبي سادس": "نقل إلى صف آخر" → "صف تجريبي مسائي" → "عرض ما سيتغير" → confirm. You see "تم النقل".
- [ ] 9 [Any] "طلاب بانتظار صف جديد" → on "طالب تجريبي ينتظر": "تسكين في صف" → "صف تجريبي سنة ثانية" → "عرض ما سيتغير" → confirm.

A box "تنبيه" may appear here and below. That is a warning of a rule: read it and press "متابعة".

- [ ] 10 [Any] "الصفوف" → "صف تجريبي" → "التفسير" → "المعلمون والطلاب" → "إضافة محاضرات أسبوعية": from tomorrow, for 3 weeks, one weekly time. "عرض المحاضرات", take one date out, "إنشاء المحاضرات". The date and time boxes are easy to use.
- [ ] 11 [Any] On the same subject: "إضافة محاضرة" for today, with a start time some minutes ago (end before midnight). "متابعة". The lecture is saved.

### Books

- [ ] 12 [iPhone] "الكتب" → "الحديث (تجريبي)": choose the 150 MB file. The upload starts by itself, with a percentage.
- [ ] 13 [iPhone] While it uploads: Wi-Fi off and on. Then lock the screen. Then open another app. Come back. It says "انقطع الاتصال. سيُستكمل الرفع عند عودته" and then continues (the screen may switch off by itself).
- [ ] 14 [iPhone] "نشر الكتاب", read the box, confirm. You see "تم نشر الكتاب".
- [ ] 15 [Android] "الكتب" → "التفسير (تجريبي)": upload the 500-page file and publish it.

### Questions and exams

- [ ] 16 [Mac] Open `http://localhost:3000/login`, log in as admin. "بنك الأسئلة" → "التفسير (تجريبي)" → "استيراد من Word": pick `samples/test-questions.docx`, press "استيراد من Word", check 4 questions, "استيراد الأسئلة المختارة", confirm.
- [ ] 17 [Mac] Do the same with one of your real files, only to check the list of questions. **Do not import it.**
- [ ] 18 [Both] (Log in again if you must.) Open the same bank. Read "سؤال فحص 1" to "4": the Quran verses, the tashkeel and ﷺ are complete and right.
- [ ] 19 [Any] "إضافة سؤال": type one question with tashkeel, choose the correct answer, save. It is shown exactly as you typed it.
- [ ] 20 [Both] "الامتحانات" → the "امتحان نهائي" with "مسودة", "التفسير (تجريبي)، صف تجريبي" (not مسائي). Tap the boxes of "البداية", "النهاية" and "المدة بالدقائق": easy to use?
- [ ] 21 [Any] Set tomorrow 10:00 to 13:00, 60 minutes, "حفظ".
- [ ] 22 [Any] "إضافة أسئلة": "اختيار من البنك" (choose one, "إضافة الأسئلة المختارة"), then again with "اختيار عشوائي".
- [ ] 23 [Any] Move one question with "نقل إلى أعلى". Change its points and press "حفظ النقاط".
- [ ] 24 [Any] "معاينة": the exam looks as for a student. Go back, "نشر الامتحان", read the box, confirm. The state is "منشور".
- [ ] 25 [Any] "طلبات الامتحانات التعويضية" → "قبول الطلب": choose a start and an end, confirm. The request is "مقبول".

### Ready results and the exam link

- [ ] 26 [Both] "النتائج الجاهزة" → under "التفسير (تجريبي)": "عرض الرسالة" → "مشاركة في واتساب". WhatsApp opens. Send to a test group: every name is on its own line, with its number on the right.
- [ ] 27 [Both] Under "فحص الهاتف (تجريبي)": "عرض الرسالة" → "مشاركة في واتساب". You see "الرسالة طويلة، فتم نسخها". Paste it in the test group: all 28 names are there.
- [ ] 28 [Both] "الامتحانات" → "فحص الهاتف: 30 دقيقة": "مشاركة في واتساب", send it to yourself. Also press "نسخ الرابط": you see "تم النسخ". Keep the message for step 45.
- [ ] 29 [Any] Look at "بنك الأسئلة" (open one bank), then "تسجيل الخروج", then the back button (iPhone: swipe back). You must not see the questions.

## 3. Teacher

- [ ] 30 [Both] Log in as teacher. "محاضراتي" → today's "التفسير" lecture → "تسجيل الحضور".
- [ ] 31 [Any] "تحديد الباقين حاضرين", mark one student "غائب", "حفظ الحضور". You see "تم حفظ الحضور".
- [ ] 32 [Both] Change one student. Turn on airplane mode (check that Wi-Fi is really off). "حفظ الحضور". After a short time you see that it was not saved, and your choice is still there. Turn it off and save again.
- [ ] 33 [Both] Change one student and press the back button (iPhone: swipe). Does the phone ask first? (An old iPhone may not.) Stay, and save.
- [ ] 34 [Both] Scroll the list. "حفظ الحضور" stays on the screen, and not behind the menu at the bottom.
- [ ] 35 [Any] "الامتحانات" → the "امتحان نصفي" of "الفقه": you see the dates but **cannot change them**.
- [ ] 36 [Any] "الرئيسية" → "مقرراتي", "بنك الأسئلة" and "كتبي" open, and show only this teacher's subjects. Then "تسجيل الخروج".

## 4. Student

- [ ] 37 [Both] Log in as student. Open "محاضراتي" and "سجل الحضور" (from "الرئيسية"): the lectures and حاضر / غائب are right.
- [ ] 38 [Any] Open "صفوفي", "موادي الحالية", "علاماتي" and "امتحاناتي": readable, nothing cut.
- [ ] 39 [iPhone] "كتبي" → "التفسير (تجريبي)" → "قراءة" (the 500-page book). Read page by page to the end, and try "الانتقال إلى صفحة". **Does Safari reload the page by itself?** Write yes or no.
- [ ] 40 [Both] In a book: zoom with two fingers, move the page, swipe both ways, turn the phone sideways and back.
- [ ] 41 [Both] "كتبي" → "الحديث (تجريبي)" → "تحميل". The file name is "كتاب الحديث (تجريبي).pdf" in Arabic. (On Windows too, if you have it.)
- [ ] 42 [Both] Start the download again, turn Wi-Fi off and on. Does it continue? Write yes or no.
- [ ] 43 [Both] Set the text size to 200% (iPhone: "aA" or the page menu in Safari; Android: Chrome ⋮ → Settings → Accessibility). Look at "الرئيسية", "امتحاناتي" and "علاماتي", upright and sideways: nothing is cut or covered, all buttons work. Set it back.
- [ ] 44 [Both] Open a book, "تسجيل الخروج", then the back button (iPhone: swipe back). You must not see the book.

## 5. Exams (the exam student of each phone)

You may run both phones at the same time. Question numbers change with "التالي" and "السابق".

**The 30-minute exam**

- [ ] 45 [Both] While logged out, tap the link from step 28 in WhatsApp. Log in as the exam student of this phone. The page of the exam opens.
- [ ] 46 [Both] "بدء الامتحان" and confirm. Answer question 1. Wait for "تم الحفظ".
- [ ] 47 [Both] Airplane mode on (Wi-Fi off). Answer questions 2 and 3. You see "انقطع الاتصال" with the number 2.
- [ ] 48 [Both] Close the browser completely. Airplane mode off. Open the site and tap "متابعة الامتحان". Questions 1 to 3 are answered ("كل الأسئلة" shows it) and you see "تم الحفظ".
- [ ] 49 [Both] Note "الوقت المتبقي". Lock the phone for 5 minutes, unlock. The time is about 5 minutes less. Change an answer: "تم الحفظ".
- [ ] 50 [Both] Set the clock of the phone 1 hour ahead (turn automatic time off). Come back: the remaining time did not jump. Set the clock back to automatic.
- [ ] 51 [Both] Airplane mode on, answer question 4, then go back (button or swipe). If the phone asks, stay. Airplane mode off, open the exam again: the answer is there.
- [ ] 52 [Both] Turn on VoiceOver (iPhone) / TalkBack (Android). Listen to question 5, choose an option, "إرسال الإجابات" and confirm, all with the screen reader. Turn it off.
- [ ] 53 [Both] You see "تم إرسال الإجابات". Press back: you see no question.

**The 3-minute exam** ("امتحاناتي" → "فحص الهاتف: 3 دقائق")

- [ ] 54 [Both] "بدء الامتحان" and confirm. Answer question 1, wait for "تم الحفظ".
- [ ] 55 [Both] After 2 minutes turn airplane mode on. Go to question 2 and answer it. Keep the page open and wait. You see "انتهى وقت الامتحان".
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

To do the exams again: run `npm run seed:phone` again. It makes new demo exams if the old ones were used.
