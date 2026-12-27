import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
// The Word files of the tests
import { lines, makeDocx } from '../tests/unit/question-import/make-docx'

// A small made-up Word file for the tests on real phones: tashkeel, verses and ﷺ (question-bank-exams, task 48).
// npm run make:test-questions writes it to samples/, which is not in Git

export const TEST_QUESTIONS = `سؤال فحص 1: فِي أَيِّ سُورَةٍ قَوْلُهُ تَعَالَى: ﴿وَقُلْ رَبِّ زِدْنِي عِلْمًا﴾؟
أ) سورة طه
ب) سورة مريم
ج) سورة الكهف
د) سورة يس
الإجابة: أ
الصعوبة: متوسط

سؤال فحص 2: فِي أَيِّ سُورَةٍ قَوْلُهُ تَعَالَى: ﴿إِنَّ مَعَ الْعُسْرِ يُسْرًا﴾؟
أ) سورة الضحى
ب) سورة الشرح
ج) سورة التين
د) سورة العصر
الإجابة: ب
الصعوبة: سهل

سؤال فحص 3: مَاذَا يَقُولُ الْمُسْلِمُ عِنْدَ ذِكْرِ النَّبِيِّ ﷺ؟
أ) الحمد لله
ب) سبحان الله
ج) صَلَّى اللَّهُ عَلَيْهِ وَسَلَّمَ
د) الله أكبر
الإجابة: ج
الصعوبة: سهل

سؤال فحص 4: كَمْ عَدَدُ أَرْكَانِ الْإِسْلَامِ؟
أ) ثلاثة
ب) أربعة
ج) ستة
د) خمسة
الإجابة: د
الصعوبة: سهل`

export async function makeTestQuestions(folder: string): Promise<void> {
  await mkdir(folder, { recursive: true })
  const path = join(folder, 'test-questions.docx')
  await writeFile(path, makeDocx(lines(TEST_QUESTIONS)))
  console.log(`${path}: 4 made-up questions`)
}

if (import.meta.main) await makeTestQuestions(join(import.meta.dirname, '../samples'))
