---
name: arabic-rtl-review
description: "Reviews a screen or component of this site for right-to-left layout, Arabic text, phone layout and accessibility. Use after creating or changing any page or component."
---

# Arabic RTL Review

## Description

Review a UI screen or component for Arabic RTL layout correctness, text handling, mobile responsiveness, and accessibility compliance.

## Instructions

When reviewing a screen or component:

1. **RTL Layout Verification**
   - Check `dir="rtl"` and `lang="ar"` are set on appropriate elements
   - Verify logical CSS properties used (ms/me/ps/pe/start/end) not physical (left/right)
   - Confirm icons and directional elements flip correctly (arrows, chevrons)
   - Check that text inputs align to the right
   - Verify flex/grid layouts flow right-to-left

2. **Arabic Text Handling**
   - Confirm Arabic font stack is applied and loads properly
   - Check line height is appropriate for Arabic (1.8-2.0)
   - Verify no hardcoded Arabic strings in components (should use message keys)
   - Check tashkeel (diacritics) render correctly in religious texts
   - Verify numbers format according to locale (Arabic-Indic or Western based on config)

3. **Mobile Layout (360px minimum)**
   - Test touch targets are minimum 44×44px
   - Verify no horizontal scrolling
   - Check bottom navigation for primary actions
   - Confirm form inputs work with mobile keyboard in RTL
   - Test on actual device if possible (Android and iPhone)

4. **Accessibility**
   - Semantic HTML tags used (`<main>`, `<nav>`, `<article>`, `<button>`)
   - ARIA labels present and in Arabic
   - Form labels explicitly associated with inputs
   - Color contrast meets WCAG AA (4.5:1)
   - Focus indicators visible on all interactive elements
   - Keyboard navigation works in RTL (Tab order, Arrow keys)
   - Error messages announced to screen readers

5. **Reporting**
   - List issues by severity (critical, medium, minor)
   - Provide specific line numbers or selectors
   - Suggest concrete fixes with code examples
   - Note any accessibility violations with WCAG reference

## Example Usage

"Review the exam submission page for Arabic RTL compliance"
"Check the student dashboard mobile layout and accessibility"
