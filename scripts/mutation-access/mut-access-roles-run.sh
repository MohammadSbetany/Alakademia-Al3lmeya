#!/bin/bash
S=/private/tmp/claude-501/s/600476015816/scratchpad
I=tests/integration
for r in TEACHER STUDENT ADMIN; do
  rm -f $S/mut-access-hits-$r.txt; touch $S/mut-access-hits-$r.txt
  MUT_ROLE=$r MUT_LOG=$S/mut-access-hits-$r.txt $S/mut-access-t.sh 4 --project integration $I/academics/permission-matrix $I/academics/authorize $I/academics/student-search $I/books/permissions $I/books/upload-routes $I/books/actions $I/books/pages-admin $I/books/pages-problem $I/ready-results/permissions $I/ready-results/routes $I/exams/permission-matrix $I/exams/pages-intro $I/lectures/permission-matrix $I/exam-taking/permission-matrix $I/exam-taking/staff-pages $I/practice/permission-matrix $I/practice/pages $I/practice/route $I/grades/permissions $I/permissions.test $I/account-list $I/account-create $I/account-edit $I/account-status $I/question-bank/pages $I/question-bank/operations $I/question-import $I/operations/site-status-page $I/lectures/route --exclude '**/speed.test.ts' > $S/mut-access-roles-$r.log 2>&1
done
