# Coverage of books-library

Task 48, 2026-12-27: for each of the 128 criteria, the code and the test were read. 125 have a proof. 9.1, 10.7 and 11.4 are proved only in part: "not proved" stands in the row.
The files are in `tests/`, without their ending. `%s`, `%j` and `$...` stand for the cases of a table in the test.

Added on 2026-12-28, after this check: 12.11, and one sentence in 2.6 (129 criteria now). Both describe work of that day (`lane/failures`, `lane/slow-net`) that had tests but no criterion.

Checked with this work: 13.6 was wrong: when one admin published an upload as a replacement and a second admin published the same upload in another way, the second one read "published". Now the second one reads that the data changed. New tests: 7.10 and 13.6.

Proved with an S3 server of the tests, and to be looked at again with the real bucket (`npm run check:storage`): 12.2 and 12.4. `e2e/books-large` runs only with `E2E_LARGE=1`; on 2026-12-27 the first page came after 8.4 seconds and each jump after 2.8 seconds.

| Criterion | Proof |
|---|---|
| 1.1 | `integration/books/pages-admin-list`: is linked from the dashboard; shows every subject, with the numbers of the newest edition or the button to upload |
| 1.2 | `integration/books/pages-admin-list`: shows every subject, with the numbers of the newest edition or the button to upload |
| 1.3 | `integration/books/pages-admin-list`: shows every subject, with the numbers of the newest edition or the button to upload |
| 1.4 | `integration/books/pages-admin-list`: filters, searches and says when nothing matches; shows 20 subjects on a page, with the filter and the search kept |
| 1.5 | `integration/books/pages-admin-list`: filters, searches and says when nothing matches |
| 1.6 | `integration/books/pages-admin-list`: shows every subject, with the numbers of the newest edition or the button to upload; `integration/books/access`: gets no book of a colleague, and nothing for a subject without a book; `integration/academics/classes`: saves the class with all its subjects and one audit entry |
| 1.7 | `integration/books/pages-admin-subject`: has the editions newest first, their files with the current one first, and the uploads that wait |
| 1.8 | `integration/books/changes`: saves both, and writes the old and new values; takes a title of 100 characters, and not of 101; `integration/books/constraints`: accepts a title of 100 characters, and none; `unit/components/edition-card`: saves a title without a preview of classes |
| 1.9 | `integration/books/access`: reads the book of a subject that was stopped (1.9) |
| 2.1 | `integration/books/pages-admin-subject`: offers only the upload for a subject without a book; `e2e/books-admin`: upload with a lost connection, check, preview and publish |
| 2.2 | `unit/components/book-uploader`: sends the parts one after the other, checks until all pages are ready, and reports the upload; `e2e/books-admin`: upload with a lost connection, check, preview and publish |
| 2.3 | `unit/components/book-uploader`: sends the parts one after the other, checks until all pages are ready, and reports the upload; `e2e/books-admin`: upload with a lost connection, check, preview and publish |
| 2.4 | `unit/components/book-uploader`: cancels: stops the request, removes the upload and sends nothing more; `integration/books/cleanup`: cancelling an %s upload leaves no row and no file; `e2e/books-admin`: cancel during the upload |
| 2.5 | `unit/components/book-uploader`: asks before the page is left, and before a link, only while it runs |
| 2.6 | `unit/components/book-uploader`: sends a lost part again after 1, 2, 4 seconds, and at once when the connection is back; stops the running request as soon as the browser is offline, and waits at most 30 seconds; `e2e/books-admin`: upload with a lost connection, check, preview and publish; stops a request that a dead connection swallows, but not a slow one |
| 2.7 | `unit/components/book-uploader`: sends a lost part again after 1, 2, 4 seconds, and at once when the connection is back; stops the running request as soon as the browser is offline, and waits at most 30 seconds; `e2e/books-admin`: upload with a lost connection, check, preview and publish |
| 2.8 | `unit/components/book-uploader`: sends the parts one after the other, checks until all pages are ready, and reports the upload; `e2e/books-admin`: upload with a lost connection, check, preview and publish |
| 2.9 | `unit/components/publish-dialog`: shows subject, file name, pages, size and a link to the pages before anything is published; `integration/books/page-route`: shows a checked upload only to admin |
| 2.10 | `integration/books/publish`: makes an edition for all classes, and writes the entry; `unit/components/publish-dialog`: publishes the first book only from the dialog, with the title and the version of the page |
| 2.11 | `integration/books/access`: reads a checked upload, and no other one; `integration/books/page-route`: shows a checked upload only to admin; `integration/books/download`: refuses a hidden and an old file to a teacher, and an upload to everyone except admin; `integration/books/pages-reader`: refuses an unfinished upload, an unknown ID and no ID |
| 2.12 | `integration/books/cleanup`: removes uploads after 24 hours without activity, not after 23; `unit/config/cleanup-timer`: runs the %s 5 minutes after the start and then every hour, and only logs a failure |
| 3.1 | `unit/components/book-uploader`: refuses a file: %s; `integration/books/upload-routes`: answer with the error of the file; `e2e/books-admin`: wrong files |
| 3.2 | `unit/components/book-uploader`: refuses a file: %s; `integration/books/upload-routes`: answer with the error of the file; `e2e/books-admin`: wrong files |
| 3.3 | `integration/books/upload-routes`: says at once that a file is not a PDF; `integration/books/uploads`: that do not begin like a PDF remove the upload at once; may have a few other bytes before the mark of a PDF |
| 3.4 | `integration/books/check`: refuses %s, removes it and leaves the current book; `integration/books/built-check`: a file is refused: %s |
| 3.5 | `integration/books/check`: refuses %s, removes it and leaves the current book; `integration/books/built-check`: a file is refused: %s |
| 3.6 | `integration/books/built-check`: a file is refused: %s; `integration/books/upload-routes`: joins the parts and makes the page files for an admin |
| 3.7 | `integration/books/check`: refuses %s, removes it and leaves the current book; `unit/components/book-uploader`: ends with the message for %s, and takes another file; shows what the check found: %s |
| 3.8 | `integration/books/check`: makes one file for each page, and leaves the original as it is; `integration/books/uploads`: are joined to the same bytes, also out of order and sent again; `integration/books/download`: gives the file byte for byte, with its length and its Arabic name |
| 4.1 | `unit/i18n/messages`: has the two explanations of 4.1; `unit/components/publish-dialog`: asks what to do when it does not know it, and does nothing before |
| 4.2 | `integration/books/publish`: uses the new file, keeps the old one, and writes both into the entry; `e2e/books-admin`: replace the file, add an edition, hide and show |
| 4.3 | `integration/books/publish`: uses the new file, keeps the old one, and writes both into the entry |
| 4.4 | `unit/components/publish-dialog`: needs a year for a new edition, and shows a taken year beside the field |
| 4.5 | `integration/books/publish`: starts in the chosen year, and leaves the first edition; `unit/books/editions`: gives a class of %i the edition %s |
| 4.6 | `integration/books/publish`: refuses a year with an edition, an unknown year, and a subject without a book; `integration/books/constraints`: have one first edition, and one for each year; `unit/components/publish-dialog`: needs a year for a new edition, and shows a taken year beside the field |
| 4.7 | `integration/books/changes`: are the ones of the edition for a replacement; are the ones from its start until the next edition for a new edition; come with what the dialog shows, the newest first; `unit/components/publish-dialog`: shows the classes of a replacement, of the edition that admin chose |
| 4.8 | `integration/books/changes`: saves both, and writes the old and new values; refuses a year with an edition, and an unknown year; are the ones between the two years for a move; `unit/components/edition-card`: shows the classes before the start year moves |
| 4.9 | `integration/books/publish`: refuses the file that is current already, and keeps the upload; `unit/components/publish-dialog`: shows the message of the same file |
| 4.10 | `unit/components/edition-card`: has a view and a download link for each file, and no way to delete; `integration/books/pages-admin-subject`: has the editions newest first, their files with the current one first, and the uploads that wait; `integration/books/uploads`: never deletes the files of a published book; `integration/books/cleanup`: never touches a published book; `integration/operations/rights`: the %s: %s |
| 4.11 | `integration/books/changes`: makes it the current file, and keeps both; `unit/components/edition-card`: uses an older file again only from the dialog, and "back" changes nothing; `integration/books/pages-reader`: shows admin an older file and a checked upload, without a place to save the page |
| 4.12 | `integration/books/changes`: hides it and shows it again, each with an entry; `unit/components/edition-card`: hides and shows only from the dialog; `e2e/books-admin`: replace the file, add an edition, hide and show |
| 4.13 | `integration/books/access`: have the order: forbidden, hidden, updated; do not open another edition; `unit/books/editions`: also gives a hidden edition; `integration/books/pages-reader`: shows only the text of a hidden edition, but admin reads it |
| 4.14 | `integration/books/check`: refuses %s, removes it and leaves the current book; `integration/books/publish`: makes an edition for all classes, and writes the entry; `e2e/books-admin`: upload with a lost connection, check, preview and publish |
| 5.1 | `integration/books/access-students`: keeps the books of the class with every label (5.1) |
| 5.2 | `integration/books/access-students`: reads the books of all subjects of the class, also postponed ones (5.2) |
| 5.3 | `integration/books/access-students`: gets no subject that came after leaving or after the result (5.3) |
| 5.4 | `integration/books/access-students`: keeps a subject that ended early or was removed from the class (5.4) |
| 5.5 | `integration/books/access-students`: keeps a subject that ended early or was removed from the class (5.4) |
| 5.6 | `integration/books/access-students`: loses the books of a class that was a mistake, but not those of another class, and gets them back (5.6, 5.7) |
| 5.7 | `integration/books/access-students`: loses the books of a class that was a mistake, but not those of another class, and gets them back (5.6, 5.7) |
| 5.8 | `integration/books/access-students`: reads the edition of each year in which the subject was taken, also when it is repeated (5.8) |
| 5.9 | `integration/books/access-students`: without a class reads nothing (5.10), and a new class gives only its own books (5.9) |
| 5.10 | `integration/books/access-students`: without a class reads nothing (5.10), and a new class gives only its own books (5.9) |
| 5.11 | `integration/books/access-students`: has the same books after the account was deactivated and active again (5.11) |
| 6.1 | `integration/books/access`: reads the book of each offering, in both semesters, in the edition of its year |
| 6.2 | `integration/books/access`: reads two editions after teaching the subject in two years |
| 6.3 | `integration/books/access`: keeps the book after the assignment ended |
| 6.4 | `integration/books/access`: gets no book of a colleague, and nothing for a subject without a book; gets no edition that starts after the year of the offering |
| 6.5 | `integration/books/access`: reads every book, without being a teacher |
| 6.6 | `integration/books/permissions`: answers each visitor as planned, and tells the others nothing: %s; `integration/books/actions`: has changed no book for them; `integration/books/upload-routes`: refuses a %s before the body is read, and stores nothing |
| 6.7 | `integration/books/permissions`: answers each visitor as planned, and tells the others nothing: %s; `integration/books/actions`: has changed no book for them; `integration/books/upload-routes`: refuses a %s before the body is read, and stores nothing |
| 7.1 | `integration/books/permissions`: answers each visitor as planned, and tells the others nothing: %s; `integration/books/page-route`: refuses another teacher, a student, an unknown file and pages that do not exist; sends a visitor, a deactivated user and a user after logout to the login page; `integration/books/download`: refuses everyone who may not read the book |
| 7.2 | `integration/books/permissions`: answers each visitor as planned, and tells the others nothing: %s; `integration/books/page-route`: refuses another teacher, a student, an unknown file and pages that do not exist; sends a visitor, a deactivated user and a user after logout to the login page; `integration/books/download`: refuses everyone who may not read the book |
| 7.3 | `integration/books/permissions`: answers each visitor as planned, and tells the others nothing: %s; `integration/books/page-route`: refuses another teacher, a student, an unknown file and pages that do not exist; `integration/books/download`: refuses everyone who may not read the book |
| 7.4 | `integration/books/page-route`: sends a visitor, a deactivated user and a user after logout to the login page; gives the page only with the session; `integration/books/permissions`: answers each visitor as planned, and tells the others nothing: %s |
| 7.5 | `integration/books/access`: that does not exist gives the same answer as the book of somebody else (7.5); `integration/books/permissions`: answers for an unknown ID as for the book of others: %s; `integration/books/pages-reader`: answers the same for a book of others, an unknown ID and no ID |
| 7.6 | `integration/books/page-route`: refuses a student of another class, and one whose class was a mistake, from the next request on; sends a visitor, a deactivated user and a user after logout to the login page; `e2e/books-student`: the account is deactivated, or the class was a mistake, while the book is open |
| 7.7 | `integration/books/position`: belongs to one user, also when admin reads the same book; of a student is saved for the own book, and never for the book of another class; `integration/books/permissions`: answers each visitor as planned, and tells the others nothing: %s |
| 7.8 | For the server, the reader and "كتبي": `integration/books/page-route`: sends a visitor, a deactivated user and a user after logout to the login page; `unit/components/book-reader`: asks one second after a logout in another tab; `e2e/books-reading`: read, jump, zoom, a replaced file, download, logout and back; logout in another tab; `e2e/books-student`: after a logout in another tab, no list of books stays or comes back; `e2e/session`: after a logout in another tab, no page of ADMIN stays open, and the back button never shows one without an answer of the server (with the list of the books) |
| 7.9 | `integration/books/page-route`: gives an admin, a teacher and a student the page; `integration/books/download`: gives the file byte for byte, with its length and its Arabic name; `integration/books/permissions`: answers each visitor as planned, and tells the others nothing: %s |
| 7.10 | `e2e/books-reading`: login, and the sample book opens |
| 7.11 | `integration/books/pages-reader`: gives the teacher only the file, the number of pages, the title and the start page; `integration/storage/s3`: never are in an address; `e2e/books-student`: "كتبي", read, the last page again in a second browser, download |
| 8.1 | `integration/books/pages-my-books`: is linked from both dashboards; refuses an admin and a visitor; `e2e/books-student`: the first student of the seed reads the sample book |
| 8.2 | `integration/books/pages-my-books`: are grouped by class: current ones first, then the newest year, each with its label; are on the page with names, years, labels, buttons and texts, and nothing of other classes or students |
| 8.3 | `integration/books/pages-my-books`: lists each subject once per year, the newest year first, with the edition of that year |
| 8.4 | `integration/books/pages-my-books`: shows the buttons, the title and the pages, and the texts where there are none; are on the page with names, years, labels, buttons and texts, and nothing of other classes or students |
| 8.5 | `integration/books/pages-my-books`: shows the buttons, the title and the pages, and the texts where there are none; are on the page with names, years, labels, buttons and texts, and nothing of other classes or students |
| 8.6 | `integration/books/pages-my-books`: shows the buttons, the title and the pages, and the texts where there are none; are on the page with names, years, labels, buttons and texts, and nothing of other classes or students |
| 8.7 | `integration/books/pages-my-books`: are none in a class without subjects, or when the only class was a mistake; shows a student the empty text, and a teacher without subjects too |
| 8.8 | `integration/books/pages-links`: link each offering to the edition of its year; link each subject to the edition of the year, or say why there is no link |
| 9.1 | **Not proved on real phones.** Proved in Chromium and in WebKit: `e2e/books-reading`: JPEG, JPEG 2000, JBIG2 and text pages are drawn. Safari on an iPhone and Chrome on an Android phone: task 45, with the phones of the owner |
| 9.2 | `unit/components/book-reader`: shows the start page, its number and a name for screen readers; never shows an old page in the place of a new one; `e2e/books-reading`: 360px, upright and sideways |
| 9.3 | `unit/components/book-reader`: puts the previous page on the right: first in a right-to-left row; `e2e/books-reading`: 360px, upright and sideways |
| 9.4 | `unit/components/book-reader`: turns the page with a swipe, from left to right to the next one; `unit/books/gestures`: opens the next page from left to right, the previous one from right to left |
| 9.5 | `unit/components/book-reader`: opens the next page with the left arrow key and the previous one with the right arrow key |
| 9.6 | `unit/components/book-reader`: disables the previous button on the first page and the next one on the last |
| 9.7 | `unit/components/book-reader`: shows the start page, its number and a name for screen readers |
| 9.8 | `unit/components/book-reader`: goes to the page %s; `e2e/books-reading`: read, jump, zoom, a replaced file, download, logout and back |
| 9.9 | `unit/components/book-reader`: stays on the page for %j |
| 9.10 | `unit/components/book-reader`: zooms with the buttons up to 4 times, and then a drag does not turn the page; zooms with two fingers without turning the page; `unit/books/gestures`: stays between 1 and 4, with two fingers and with the buttons; has the real pixels of the screen; `e2e/books-reading`: read, jump, zoom, a replaced file, download, logout and back |
| 9.11 | `unit/components/book-reader`: zooms with the buttons up to 4 times, and then a drag does not turn the page; `unit/books/gestures`: stops at the edges of the page |
| 9.12 | `integration/books/position`: is saved and read, and the last save wins; `unit/components/book-reader`: is saved 2 seconds after it is shown, and a failure is silent; `e2e/books-student`: "كتبي", read, the last page again in a second browser, download |
| 9.13 | `integration/books/position`: is saved and read, and the last save wins; `integration/books/pages-reader`: opens the last page when the new file is shorter than the saved page |
| 9.14 | `integration/books/position`: belongs to one user, also when admin reads the same book; is not used anywhere else in the site |
| 9.15 | `e2e/books-reading`: 360px, upright and sideways |
| 9.16 | `unit/components/book-reader`: a whole page (9.16) > all; `e2e/book-fit`: a whole page fits the window of a computer, and a phone has no button for it |
| 10.1 | `e2e/books-large`: 300 pages and 150 MB at 1.6 Mbps: the first page and three jumps |
| 10.2 | `e2e/books-large`: 300 pages and 150 MB at 1.6 Mbps: the first page and three jumps |
| 10.3 | `e2e/books-large`: 300 pages and 150 MB at 1.6 Mbps: the first page and three jumps |
| 10.4 | `unit/components/book-reader`: loads 2 pages ahead, one after another, and only after the shown page is there |
| 10.5 | `unit/components/book-reader`: loads 2 pages ahead, one after another, and only after the shown page is there; stops the pages ahead when the user jumps |
| 10.6 | `unit/components/book-reader`: offers to try a page again that could not be loaded; stays in the book without a connection; `e2e/books-reading`: a page that fails, and "إعادة المحاولة" |
| 10.7 | **Not proved on a real phone.** Proved in the browser of the computer with the size of a phone: `e2e/books-large`: 500 pages one after another without a reload (the memory did not grow: 11 to 17 MB). The phone: task 45, with the owner |
| 10.8 | `integration/books/page-route`: gives the page only with the session; `e2e/books-large`: 500 pages one after another without a reload |
| 10.9 | `unit/components/book-reader`: goes to %s; `e2e/books-student`: the account is deactivated, or the class was a mistake, while the book is open |
| 10.10 | `unit/components/book-reader`: removes the page and shows the text of %s; loads the page of the book again with the button "open the book"; also ends when a page ahead is refused; `e2e/books-reading`: read, jump, zoom, a replaced file, download, logout and back |
| 11.1 | `integration/books/download`: gives the file byte for byte, with its length and its Arabic name; refuses a hidden and an old file to a teacher, and an upload to everyone except admin; `e2e/books-student`: "كتبي", read, the last page again in a second browser, download |
| 11.2 | `unit/books/delivery`: has the title, and the start year when there is one; `integration/books/download`: uses the title and the start year of the edition |
| 11.3 | `unit/books/delivery`: has "-" for each character that is not allowed in a file name |
| 11.4 | **Not proved on real devices.** Proved: `unit/books/delivery`: has the Arabic name in a header of plain characters; `integration/books/download`: gives the file byte for byte, with its length and its Arabic name; `e2e/books-student`: "كتبي", read, the last page again in a second browser, download (the browser saves the Arabic name). iPhone, Android and Windows: task 45, with the devices of the owner |
| 11.5 | `integration/books/download`: gives one part, or the whole file when the parts would not fit together; refuses everyone who may not read the book |
| 11.6 | `unit/books/delivery`: gives a part only for the same file (11.6); `integration/books/download`: gives one part, or the whole file when the parts would not fit together |
| 12.1 | `integration/books/download`: on the built site with the driver %s; `integration/books/built-check`: on the built site with the driver %s; `integration/books/permissions`: answers each visitor as planned, and tells the others nothing: %s; `e2e/books-student`: "كتبي", read, the last page again in a second browser, download |
| 12.2 | `integration/storage/s3`: is used when the configuration says so; `integration/storage/local`: is the storage of the configuration, and nothing is written into public/; `unit/config/env`: accept S3 in development and in production; `integration/books/check-storage`: works with the S3 driver and leaves no file |
| 12.3 | `unit/config/env`: need a driver in production, and a folder for the local one; exits with code 1: %s |
| 12.4 | `integration/storage/s3`: are needed: a request without a signature is refused; `integration/storage/local`: is the storage of the configuration, and nothing is written into public/; can be read only by the user of the server |
| 12.5 | `integration/books/upload-routes`: answers 503 while the storage is off, and logs only the ID and the part; answers 503 while the storage is off, logs only the ID, and can be repeated; answer with books.saveFailed while the storage is off; `unit/components/book-uploader`: says that the storage failed, and tries the check again |
| 12.6 | `integration/books/page-route`: answers 503 while the storage is off, and logs only the file and the page; `integration/books/download`: shows the message when the file cannot be read, and logs only its ID; `unit/components/book-reader`: stays in the book when the storage fails; `integration/books/pages-problem`: shows one fixed text for %s, with a link back |
| 12.7 | `integration/books/attacks`: shows no key, bucket or address of the storage in the log; `integration/storage/s3`: have no address, key or secret in the error; `integration/books/permissions`: logs no key, name or session |
| 12.8 | `unit/config/env`: starts while the storage does not answer (12.8); `integration/books/download`: answers HEAD without opening the storage, and refuses other methods |
| 12.9 | `integration/seed-dev`: gives the first teacher a subject with a book of 12 pages and one without a book; `e2e/books-student`: the first student of the seed reads the sample book |
| 12.10 | `docs/deployment.md`, section "Backup". A document, so no test |
| 12.11 | `integration/books/publish`: is refused when the file is missing or cut in the storage, and works when it is back; `integration/books/changes`: refuses a file that is missing or cut in the storage, because every student would get an error; `integration/books/download`: shows the message when the file is cut in the storage, and never sends a part of it as the whole |
| 13.1 | `integration/books/publish`: makes an edition for all classes, and writes the entry; uses the new file, keeps the old one, and writes both into the entry; `integration/books/changes`: saves both, and writes the old and new values; hides it and shows it again, each with an entry; `integration/books/actions`: makes every change, with the person of the session in the entry |
| 13.2 | `integration/books/publish`: makes an edition for all classes, and writes the entry; uses the new file, keeps the old one, and writes both into the entry; `integration/books/changes`: saves both, and writes the old and new values; hides it and shows it again, each with an entry; `integration/books/actions`: makes every change, with the person of the session in the entry |
| 13.3 | `integration/books/standard-tests`: saves nothing when its audit entry cannot be saved |
| 13.4 | `unit/components/publish-dialog`: publishes the first book only from the dialog, with the title and the version of the page; `unit/components/edition-card`: uses an older file again only from the dialog, and "back" changes nothing; hides and shows only from the dialog; `integration/books/pages-admin-subject`: shows them before anything is published, without any storage key or hash, and changes nothing |
| 13.5 | `integration/books/publish`: gives the same answer when the request comes again; `integration/books/publish-races`: 8 equal requests give 1 file and 1 entry |
| 13.6 | `integration/books/standard-tests`: changes nothing after another admin changed the book; `integration/books/publish`: says that the data changed when another admin published the file in another way (13.6) |
| 13.7 | `integration/books/publish-races`: one of two admins publishes, and the other can still use the uploaded file, 20 rounds; `unit/components/publish-dialog`: reloads after "the data changed", keeps the file, and publishes it with the new version; `e2e/books-admin`: two admins publish for one subject |
