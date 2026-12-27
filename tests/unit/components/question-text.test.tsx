import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { QuestionText } from '@/components/question-bank/QuestionText'

const html = (text: string, question = [text]) => renderToStaticMarkup(<QuestionText text={text} question={question} />)

describe('QuestionText', () => {
  it('keeps spaces and lines, and finds the direction from the text', () => {
    const text = 'سطر  أول\n\tبِّ بَّ'
    expect(html(text)).toContain(`<span dir="auto">${text}</span>`)
    expect(html(text)).toMatch(/class="[^"]*whitespace-pre-wrap wrap-anywhere/)
  })
  it('shows code as plain text', () =>
    expect(html('<b>x</b><script>')).toContain('&lt;b&gt;x&lt;/b&gt;&lt;script&gt;'))

  it.each(['۝٢', '۞', '۩', 'قُلۡ', '﴿', '﴾', 'ﷻ', '\u08D4'])('uses the second font for %s', (sign) =>
    expect(html(`نص ${sign}`)).toContain('font-quran'))
  it.each(['مَنْ رَاوِي الْحَدِيثِ؟', 'النبي ﷺ', 'ٱلرَّحْمَٰن', 'abc 123'])('uses the normal font for %s', (text) =>
    expect(html(text)).not.toContain('font-quran'))
  // Sahih al-Bukhari 1, the beginning, as in the sample file of the owner
  it('uses the second font for a hadith between « » with tashkeel', () =>
    expect(html('من راوي حديث «إِنَّمَا الْأَعْمَالُ بِالنِّيَّاتِ»؟')).toContain('font-quran'))
  it.each(['من صاحب كتاب «الموطأ»؟', 'ما معنى «السُّنَّة»؟', 'قال: «هذا نص بلا تشكيل»', 'مَنْ قَالَ هَذَا الْقَوْلَ؟ «نعم»'])(
    'keeps the normal font for %s', (text) => expect(html(text)).not.toContain('font-quran'))

  it('uses one font for the whole question', () => {
    const question = ['ما معنى ﷻ؟', 'سنة']
    for (const text of question) expect(html(text, question)).toContain('font-quran')
  })

  it('has the font file and its license on the site', () => {
    const root = join(import.meta.dirname, '../../..')
    const css = readFileSync(join(root, 'src/app/globals.css'), 'utf8')
    expect(css).toContain("--font-quran: 'Scheherazade New', 'IBM Plex Sans Arabic'")
    expect(css).toContain("url('/fonts/ScheherazadeNew-Regular.woff2')")
    expect(readFileSync(join(root, 'public/fonts/ScheherazadeNew-Regular.woff2')).toString('latin1', 0, 4)).toBe('wOF2')
    expect(readFileSync(join(root, 'public/fonts/OFL-Scheherazade.txt'), 'utf8')).toContain('SIL OPEN FONT LICENSE Version 1.1')
  })
})
