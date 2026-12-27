// Pure. Moved out of QuestionText.tsx, so that the page and the PDF choose the font by the same rule

/** Quran marks and signs, the verse number, the brackets of a verse and the sign for "his majesty". The normal font lacks them or draws them wrongly */
const QURAN_SIGNS = /[\u06D6-\u06ED\u08A0-\u08FF\uFD3E\uFD3F\uFDFB]/

const TASHKEEL = /[\u064B-\u0652]/
/** A hadith as people write it: between « » with tashkeel on several words. A title or a term is mostly one word */
const isHadith = (text: string) =>
  text.match(/«[^«»]*»/g)?.some((quoted) => quoted.split(/\s+/).filter((word) => TASHKEEL.test(word)).length >= 2) ?? false

/** For all texts of one question together, so that the question never mixes two fonts */
export const needsQuranFont = (question: readonly string[]): boolean => question.some((part) => QURAN_SIGNS.test(part) || isHadith(part))
