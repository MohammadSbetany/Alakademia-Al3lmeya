import type { Choice, Conflict } from './plan'

type Item<V> = { saved: V; choice: V; seen: V[] }
export type BulkState<V> = { items: Record<string, Item<V>>; sent: Record<string, V> }
export type BulkEvent<V> =
  /** Rows that appear after the page was loaded. Known rows stay as they are */
  | { type: 'rows'; values: Record<string, V> }
  | { type: 'choose'; values: Record<string, V> }
  | { type: 'reset'; id: string }
  | { type: 'send' }
  /** `values`: everything that is saved now. An ID that was sent and is missing here was refused */
  | { type: 'saved'; values: Record<string, V> }
  | { type: 'conflict'; conflicts: Conflict<V>[] }
  /** Refused, or stopped by a warning: nothing was saved */
  | { type: 'refused' }
  | { type: 'noAnswer' }

const shown = <V>(value: V): Item<V> => ({ saved: value, choice: value, seen: [value] })

export const start = <V>(values: Record<string, V>): BulkState<V> => ({
  sent: {}, items: Object.fromEntries(Object.entries(values).map(([id, value]) => [id, shown(value)])),
})

/** What the next request must contain. Also a choice that is back at the shown value, when another one may be saved */
export const unsaved = <V>({ items }: BulkState<V>): Choice<V>[] => Object.entries(items)
  .filter(([, { choice, seen }]) => seen.some((v) => v !== choice))
  .map(([id, { choice, seen }]) => ({ id, value: choice, seen }))

/** Pure. The only place that knows what the page showed, chose and sent */
export function reduce<V>(state: BulkState<V>, event: BulkEvent<V>): BulkState<V> {
  const items = { ...state.items }
  switch (event.type) {
    case 'rows':
      for (const [id, value] of Object.entries(event.values)) items[id] ??= shown(value)
      return { ...state, items }
    case 'choose':
      for (const [id, choice] of Object.entries(event.values)) items[id] = { ...items[id], choice }
      return { ...state, items }
    case 'reset':
      items[event.id] = { ...items[event.id], choice: items[event.id].saved }
      return { ...state, items }
    case 'send':
      return { ...state, sent: Object.fromEntries(unsaved(state).map((c) => [c.id, c.value])) }
    case 'saved':
      for (const [id, item] of Object.entries(items)) {
        const saved = id in event.values ? event.values[id] : item.saved
        // A choice made while the request was running stays
        const newer = id in state.sent ? item.choice !== state.sent[id] : item.choice !== item.saved
        items[id] = { saved, choice: newer ? item.choice : saved, seen: [saved] }
      }
      return { items, sent: {} }
    case 'conflict':
      for (const { id, value } of event.conflicts) items[id] = { ...items[id], saved: value, seen: [value] }
      return { items, sent: {} }
    case 'refused':
      return { ...state, sent: {} }
    case 'noAnswer':
      for (const [id, value] of Object.entries(state.sent)) {
        if (!items[id].seen.includes(value)) items[id] = { ...items[id], seen: [...items[id].seen, value] }
      }
      return { items, sent: {} }
  }
}
