/** The logo always stands beside the name of the academy, so screen readers skip it */
export function Logo({ className }: { className: string }) {
  return <img src="/images/logo.svg" alt="" width={872} height={806} className={`w-auto shrink-0 ${className}`} />
}
