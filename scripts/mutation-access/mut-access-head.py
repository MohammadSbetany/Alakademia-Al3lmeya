U=['--project','unit']; I=['--project','integration']
def u(*f): return U+['tests/unit/'+x for x in f]
def i(*f): return I+['tests/integration/'+x for x in f]
SES=i('session.test','permissions.test','login.test','account-')
ET=[i('exam-taking/permission-matrix','exam-taking/secrecy','exam-taking/own-exams','exam-taking/start','exam-taking/save','exam-taking/results','exam-taking/staff'),i('exam-taking'),i('exams','practice','grades')]
STAFF=[i('exam-taking/staff','exam-taking/permission-matrix','exam-taking/results'),i('exam-taking'),i('exams','grades')]
REL=[i('exams/release','exam-taking/results','exam-taking/own-exams','exam-taking/secrecy','grades/release','grades/secrecy','practice/secrecy'),i('exams','exam-taking','grades','practice')]
ALLA=i('academics','accounts','session','permissions')
s='src/lib/db/queries/'
