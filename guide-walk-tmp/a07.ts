import { visit, PEOPLE } from './gw'
await visit('admin', async (r) => {
  await r.dump('dashboard after class', 200)
  await r.click('الحسابات')
  await r.dump('accounts list', 900)
  await r.controls(r.main())
  await r.shot('a07-accounts')
  await r.click('إنشاء حساب')
  await r.dump('create account', 900)
  await r.controls(r.main())
  const people = [['teacher', 'معلم'], ['student', 'طالب'], ['student2', 'طالب'], ['student3', 'طالب']] as const
  for (const [index, [who, role]] of people.entries()) {
    const person = PEOPLE[who]
    if (index > 0) await r.click('إنشاء حساب آخر')
    await r.fill('الاسم الكامل', person.fullName)
    await r.fill('رقم الهاتف', person.phone)
    await r.fill('رقم الهوية', person.id)
    await r.select('الدور', role)
    await r.click('إنشاء حساب')
    if (index === 0) { await r.dump('after create', 900); await r.controls(r.main()); await r.shot('a07-account-created') }
  }
  await r.click('الحسابات')
  await r.dump('accounts list full', 1500)
  await r.controls(r.main())
  await r.shot('a07-accounts-full')
  await r.click('الرئيسية')
  await r.dump('dashboard after accounts', 200)
})
