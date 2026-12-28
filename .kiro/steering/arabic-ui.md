---
inclusion: fileMatch
fileMatchPattern: ["src/app/**/*", "src/components/**/*", "src/lib/i18n/**/*"]
---

# Arabic UI Guidelines

## Design Skill

Use the `ui-ux-pro-max` skill when designing a new page or checking its usability. The rules of this project win over its suggestions:

- Keep the colors in `src/app/globals.css` and the IBM Plex Sans Arabic font. Light theme only
- No new UI, icon or animation library, and no fonts or images loaded from other sites
- Buttons, inputs and dialogs come from `src/components/ui/`. The rules of these shared parts are below ("Shared parts")
- Every section on a dashboard has an icon (owner, 2026-12-27): use `DashboardLinks` with an icon of `src/components/ui/Icon.tsx`
- Search it in English, with `--rtl` for styles, and never put project data in a search

## RTL Layout

- Set `dir="rtl"` and `lang="ar"` on `<html>` element
- Use Tailwind's logical properties:
  - `ms-4` instead of `ml-4` (margin-start)
  - `pe-2` instead of `pr-2` (padding-end)
  - `start-0` instead of `left-0`
- Icons and arrows should flip direction: use CSS `transform: scaleX(-1)` or RTL-aware icon sets
- Text inputs align right by default

## Typography

- Use Arabic-first font stack: `font-family: 'IBM Plex Sans Arabic', 'Noto Sans Arabic', sans-serif`
- Ensure web fonts are loaded before first paint to avoid FOUT
- Line height 1.8-2.0 for Arabic text (taller than English)
- Respect tashkeel (diacritics) in religious texts

## Quran verses and hadiths (owner, 2026-12-27)

- Always write a verse or a hadith with full tashkeel, also in examples, tests, seeds and guides
- Never make a fill-in question from a verse or a hadith (no gap, no "أكمل"), and never put wrong words as options for its text: this misrepresents it. Ask about it instead, for example its surah, its narrator or its subject
- Never write one from memory without checking it. Use few, well-known ones

## Colors (owner, 2026-12-27)

- The main color is the dark blue of the logo, and there should not be too much of it: only the main button, links and what is chosen. Backgrounds, titles, texts and lines stay neutral. The colors are in `src/app/globals.css`

## Text Content

**All UI text in one messages file per locale:**

```ts
// lib/i18n/messages/ar.ts
export const messages = {
  auth: {
    login: 'تسجيل الدخول',
    phoneNumber: 'رقم الهاتف',
    idNumber: 'رقم الهوية',
  },
  exams: {
    midterm: 'امتحان نصفي',
    final: 'امتحان نهائي',
    demoExam: 'امتحان تجريبي',
  },
  // ...
}
```

Never hardcode Arabic strings directly in components. Use message keys.

## Numbers and Dates

- A number beside a noun in a text: write `{count:minute}` (or `{count:student:genitive}`), with the noun in `messages.nouns`. `fillText()` then chooses the right form (دقيقتان، 5 دقائق، 11 دقيقة). After a colon a plain `{count}` is enough
- Display numbers as 0123. Accept both 0123 and ٠١٢٣ in inputs
- Format dates and times only with `src/lib/i18n/format.ts` (Hebron time). No Arabic text from `Intl`: it differs in each browser
- Display times in 12-hour format with Arabic AM/PM (ص/م)

## Shared parts (since 2026-12-28)

Details: `foundation-auth/design.md`, "Shared UI Parts".

- Links: `Link`, `TextLink` or `ButtonLink` of `src/components/ui/`, never `next/link` (a unit test refuses it): no page is loaded in advance
- `<main>` of a page has `page-md`, `page-xl`, `page-2xl` or `page-3xl` (`globals.css`); a long list of names has `list-columns`. Look at 360 px and at desktop width
- Every `page.tsx` exports `metadata` with its own Arabic title, and a page below another has a way back "العودة إلى …"
- An empty list is an `EmptyNote`: what is missing, why or what fills it, and a link only for who can do that step
- A list that people compare: cards on a phone and a table from 64rem on, as in `AccountList` and `ExamList`. More than two actions for each row: `ActionMenu`
- `ConfirmDialog` needs `confirmLabel` with the words of the action, never "تأكيد". Red only for the confirmation in a dialog
- A form with only a Server Action is an `ActionForm`. After a refused save the focus goes to the first wrong field (`useFocusMistake`)
- For screen readers: a save that shows no message calls `announceSaved()`, a list that changes has `FoundNews`, and two links or buttons with the same words on one page get their own `label`

## Forms and Validation

- Error messages in Arabic
- Required field indicators use Arabic asterisk or word "مطلوب"
- Input masks for phone numbers and ID numbers
- Client-side validation messages match server validation messages

## Accessibility

- Use semantic HTML (`<main>`, `<nav>`, `<article>`)
- ARIA labels in Arabic
- Keyboard navigation works in RTL (Tab, Arrow keys)
- Focus indicators visible on all interactive elements
- Color contrast meets WCAG AA (4.5:1 for normal text)
- Form labels explicitly associated with inputs
- Error messages announced to screen readers

## Mobile-First

- Design for 360px width first
- Touch targets minimum 44×44px
- Bottom navigation for primary actions (easier thumb access)
- Avoid horizontal scrolling
- Test on real Android and iPhone devices, especially for:
  - Arabic text rendering
  - WhatsApp share functionality
  - PDF viewing in browser
  - Virtual keyboard behavior with RTL inputs
