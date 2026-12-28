import NextLink from 'next/link'
import type { ComponentProps } from 'react'

/**
 * Every link of the site. Next.js would ask for the page behind each link on the screen, up to 9 at once. Our pages come from
 * the database at the tap, so nothing useful would arrive: only lost data on a phone, and requests that src/proxy.ts counts
 */
export const Link = (props: ComponentProps<typeof NextLink>) => <NextLink prefetch={false} {...props} />
