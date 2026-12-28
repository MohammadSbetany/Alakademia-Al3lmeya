import type { Reader } from './gw'
const RIGHT = ['فرض', 'الشهادتان', 'ستة', 'النوم المستغرق', 'فرض عين', 'ركعتان', 'رمضان', 'خمس']
/** Answers every question of the open attempt. `wrong` questions (by number) get the first option */
export async function answerAll(r: Reader, wrong: number[] = []) {
  const title = await r.page.getByRole('heading', { level: 2 }).first().innerText()
  const count = Number(title.match(/من (\d+)/)![1])
  for (let n = 1; n <= count; n++) {
    await r.page.getByRole('heading', { level: 2, name: new RegExp(`السؤال ${n} من`) }).waitFor()
    const radios = r.page.getByRole('radio')
    const labels = await radios.evaluateAll((all) => all.map((one) => (one as HTMLInputElement).labels?.[0]?.innerText.replace(/\s+/g, ' ') ?? ''))
    const right = labels.findIndex((label) => RIGHT.some((text) => label.replace(/^.\)\s*/, '') === text))
    const pick = wrong.includes(n) ? (right === 0 ? 1 : 0) : right
    await radios.nth(pick).check()
    await r.page.getByText('تم الحفظ').first().waitFor()
    await r.page.waitForTimeout(400)
    console.log(`   answered ${n}/${count}: ${labels[pick]}${wrong.includes(n) ? ' (wrong on purpose)' : ''}`)
    if (n < count) await r.click('التالي')
  }
}
