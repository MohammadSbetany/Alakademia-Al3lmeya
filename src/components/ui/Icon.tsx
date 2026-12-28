// Drawn for this site, so no icon library is needed. All lines, 24 × 24, in the color of the text
const ICONS = {
  accounts:
    'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6M16 4.4a3.5 3.5 0 0 1 0 6.2M18 14.5c2.1.8 3.5 2.8 3.5 5.5',
  classes: 'M12 4 1.5 9 12 14l10.5-5zM6 11.3V16c0 1.7 2.7 3 6 3s6-1.3 6-3v-4.7M22.5 9v6',
  years: 'M4 6h16v14.5H4zM4 10.5h16M8 3.5v4M16 3.5v4M8 14.5h2M14 14.5h2',
  subjects: 'M4 4.5h4v15H4zM8 4.5h4v15H8zM13.5 5.6l3.8-1 3.9 14.4-3.9 1z',
  books: 'M12 6.5C10 5 7 4.5 3 4.5V18c4 0 7 .5 9 2 2-1.5 5-2 9-2V4.5c-4 0-7 .5-9 2M12 6.5V20',
  lectures: 'M3 4h18M4.5 4v11h15V4M12 15v2.5M8 21l4-3.5 4 3.5M8.5 9.5h7',
  attendance: 'M6 4.5H4.5v16h15v-16H18M8.5 3h7v3.5h-7zM8.5 13.5l2.5 2.5 4.5-5',
  questions: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18M9.3 9.3a2.8 2.8 0 1 1 3.9 2.6c-.8.4-1.2.9-1.2 1.9M12 17h.01',
  exams: 'M13.5 3.5H5v17h14V13M8.5 9H12M8.5 13h2.5M20.2 3.8a1.8 1.8 0 0 0-2.6 0L12.5 9v2.5H15l5.2-5.1a1.8 1.8 0 0 0 0-2.6',
  practice: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18M12 16.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9M12 12h.01',
  grades: 'M3.5 20.5h17M6 17v-5M12 17V5M18 17V9',
  results: 'M12 14.5a5.5 5.5 0 1 0 0-11 5.5 5.5 0 0 0 0 11M8.5 13.5 7 21l5-2.5 5 2.5-1.5-7.5',
  requests: 'M3 13.5 6 4.5h12l3 9v6H3zM3 13.5h5l1.5 2.5h5l1.5-2.5h5',
  reports: 'M5 21V4M5 4.5c4-2 7 2 14 0v9c-7 2-10-2-14 0',
  status: 'M2.5 12.5H7l2.5-7 5 13 2.5-6h4.5',
  waiting: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18M12 7v5.3l3.3 2',
  warnings: 'M12 4 2.5 20h19zM12 10v4.5M12 17.3v.2',
  followUp: 'M6 10a6 6 0 1 1 12 0c0 5 2 6.5 2 6.5H4S6 15 6 10M10 20a2.2 2.2 0 0 0 4 0',
  pending: 'M6.5 3.5h11M6.5 20.5h11M8 3.5c0 4.5 3 5.5 4 8.5 1-3 4-4 4-8.5M8 20.5c0-4.5 3-5.5 4-8.5 1 3 4 4 4 8.5',
  decisions: 'M12 21v-7M12 14 5 7M12 14l7-7M5 12V7h5M19 12V7h-5',
  down: 'm6 9.5 6 6 6-6',
} as const

export type IconName = keyof typeof ICONS

/** Only next to a text that says the same, so a screen reader skips it */
export function Icon({ name, className = 'size-6' }: { name: IconName; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`shrink-0 ${className}`}
    >
      <path d={ICONS[name]} />
    </svg>
  )
}
