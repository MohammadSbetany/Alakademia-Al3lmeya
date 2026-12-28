// Runs in the browser before React. Next.js reads the names of this file and its exports
import { tellMove } from '@/components/connection/moves'
import { pageAsked, patientFetch } from '@/components/connection/patient-fetch'

window.fetch = patientFetch(window.fetch.bind(window))

/** A tapped link, a search, or a page that the code opens */
export function onRouterTransitionStart() {
  pageAsked()
  tellMove()
}
