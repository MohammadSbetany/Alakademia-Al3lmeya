'use client'

import { useRef, type ComponentProps } from 'react'
import { Link } from './Link'
import { useFocusNearby } from './use-focus-back'

/** "Previous" and "next" of a list. On the first and the last page it goes away, and the keyboard stays at the other page links */
export function StepLink(props: Omit<ComponentProps<typeof Link>, 'ref'>) {
  const ref = useRef<HTMLAnchorElement>(null)
  useFocusNearby(ref)
  return <Link ref={ref} {...props} />
}
