---
inclusion: fileMatch
fileMatchPattern: ["src/app/**/*", "src/components/**/*", "src/lib/i18n/**/*"]
---

# Arabic UI Guidelines

## Design Skill

Use the `ui-ux-pro-max` skill when designing a new page or checking its usability. The rules of this project win over its suggestions:

- Keep the colors in `src/app/globals.css` and the IBM Plex Sans Arabic font. Light theme only
- No new UI, icon or animation library, and no fonts or images loaded from other sites
- Buttons, inputs and dialogs come from `src/components/ui/`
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

- Display numbers as 0123. Accept both 0123 and ٠١٢٣ in inputs
- Format dates with `Intl.DateTimeFormat('ar-PS')` for Palestine locale
- Display times in 12-hour format with Arabic AM/PM (ص/م)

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
