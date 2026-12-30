import { RejectedRead } from './api'

export type Snapshot<T> = {
  value: T | null
  status: 'loading' | 'ready' | 'stale'
  error: unknown
}

export function createSnapshotReader<T>(
  read: () => Promise<T>,
  publish: (snapshot: Snapshot<T>) => void,
) {
  let value: T | null = null
  let pending = false
  let online = true
  let closed = false
  let generation = 0
  let active: Promise<void> | undefined

  async function drain() {
    while (pending && online && !closed) {
      pending = false
      const startedIn = generation
      try {
        const latest = await read()
        if (!closed && generation === startedIn && !pending) {
          value = latest
          publish({ value, status: 'ready', error: null })
        }
      } catch (error) {
        if (!closed && generation === startedIn) {
          if (error instanceof RejectedRead) value = null
          publish({ value, status: 'stale', error })
        }
      }
    }
  }

  function refresh() {
    if (!online || closed) return Promise.resolve()
    pending = true
    active ??= drain().finally(() => { active = undefined })
    return active
  }

  function interrupt() {
    online = false
    pending = false
    generation += 1
    publish({ value, status: 'stale', error: null })
  }

  function reconnect() {
    online = true
    return refresh()
  }

  return { refresh, interrupt, reconnect, close: () => { closed = true } }
}
