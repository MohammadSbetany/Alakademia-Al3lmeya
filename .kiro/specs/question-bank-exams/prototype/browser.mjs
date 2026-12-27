import { chromium } from '@playwright/test'
import { writeFileSync } from 'node:fs'
const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 360, height: 800 }, deviceScaleFactor: 2 })
const T = [
  ['قَالَ ﷺ: «إِنَّمَا الأَعْمَالُ بِالنِّيَّاتِ» ٤٥ و 45', 'ٱلۡحَمۡدُ لِلَّهِ رَبِّ ٱلۡعَٰلَمِينَ ۝٢', '﴿الٓمٓ﴾ ۖ ۗ ۚ ۛ ۩ ۞', 'شدة ثم فتحة ب\u0651\u064E، فتحة ثم شدة ب\u064E\u0651', 'e\u0301 é أ ا\u0654 ﻻ ﷲ'],
  ['سطر أول\n\n  سطر ثان\tعلامة  ومسافتان', '<b>x</b> & "y" \\ \' % _ {a} <script>alert(1)</script>', '\u200fك\u200dت\u200cاب \u200e(a) \u2067x\u2069', '😀 نص 👨‍👩‍👧', 'a\u00a0b\u202fc\u2003d ـــ'],
]
let bad = 0
for (const how of ['fill', 'paste']) for (const t of T) {
  const texts = how === 'fill' ? t : t.map((x) => x + (x === t[0] ? ' ثانية' : ''))
  await page.goto('http://127.0.0.1:4316/')
  for (let i = 0; i < 5; i++) {
    const a = page.locator(`textarea[name=f${i}]`)
    if (how === 'fill') await a.fill(texts[i]); else { await a.focus(); await page.evaluate((x) => document.execCommand('insertText', false, x), texts[i]) }
  }
  await page.getByRole('button').click(); await page.locator('output').filter({ hasText: /./ }).waitFor()
  console.log(how, await page.locator('output').innerText())
  await page.reload()
  const got = await page.locator('article').first().locator('p').evaluateAll((e) => e.map((x) => x.textContent))
  texts.forEach((x, i) => { if (x !== got[i]) { bad++; console.log('DIFFERENT', how, JSON.stringify(x), JSON.stringify(got[i])) } })
}
console.log('different texts:', bad)
// Fonts
const lines = ['﴿ بِسۡمِ ٱللَّهِ ٱلرَّحۡمَٰنِ ٱلرَّحِيمِ ۝١ ﴾', 'ٱلۡحَمۡدُ لِلَّهِ رَبِّ ٱلۡعَٰلَمِينَ ۝٢', 'ذَٰلِكَ ٱلۡكِتَٰبُ لَا رَيۡبَۛ فِيهِۛ هُدٗى لِّلۡمُتَّقِينَ', 'الٓمٓ ۚ ۖ ۗ ۘ ۙ ۜ ۞ ۩', 'قَالَ ﷺ: «إِنَّمَا الأَعْمَالُ بِالنِّيَّاتِ» ﷻ', 'سُنَّةٌ مُؤَكَّدَةٌ وَلِلَّهِ الحُكْمُ']
await page.setViewportSize({ width: 900, height: 900 })
await page.setContent(`<html dir="rtl" lang="ar"><base href="http://127.0.0.1:4316/"><body>${['Plex', 'Amiri', 'Scheherazade', 'Naskh'].map((f) => `<section style="font:24px/1.9 ${f}"><b style="font:14px Arial">${f}</b>${lines.map((l) => `<div>${l}</div>`).join('')}</section>`).join('')}</body></html>`)
await page.goto('http://127.0.0.1:4316/')
await page.evaluate((h) => { document.body.innerHTML = h; document.body.style.cssText = 'display:grid;grid-template-columns:1fr 1fr' }, ['Plex', 'Amiri', 'Scheherazade', 'Naskh'].map((f) => `<section style="font:26px/1.9 ${f}"><b style="font:14px Arial">${f}</b>${lines.map((l) => `<div>${l}</div>`).join('')}</section>`).join(''))
await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(500)
await page.screenshot({ path: 'fonts.png' })
await b.close()
