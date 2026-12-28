// Tells the page that another page was asked for. Next.js tells only src/instrumentation-client.ts, which runs before React

const listeners = new Set<() => void>()

export function onMove(listener: () => void): () => void {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

export const tellMove = () => listeners.forEach((listener) => listener())
