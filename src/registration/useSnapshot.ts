import { useCallback, useEffect, useRef, useState } from 'react'
import type { Watch } from './api'
import { createSnapshotReader, type Snapshot } from './snapshot'

export function useSnapshot<T>(read: () => Promise<T>, watch: Watch) {
  const [state, setState] = useState<Snapshot<T>>({ value: null, status: 'loading', error: null })
  const reader = useRef<ReturnType<typeof createSnapshotReader<T>> | null>(null)
  const refresh = useCallback(() => reader.current?.refresh() ?? Promise.resolve(), [])
  const reconnect = useCallback(() =>
    navigator.onLine ? reader.current?.reconnect() ?? Promise.resolve() : Promise.resolve(), [])

  useEffect(() => {
    const source = createSnapshotReader(read, setState)
    reader.current = source
    const interrupt = () => source.interrupt()
    const online = () => { void reconnect() }
    const show = () => {
      if (!document.hidden) online()
    }
    if (navigator.onLine) void source.refresh()
    else interrupt()
    const unwatch = watch(
      () => { void source.refresh() },
      state => state === 'ready' ? online() : interrupt(),
    )
    window.addEventListener('online', online)
    window.addEventListener('offline', interrupt)
    document.addEventListener('visibilitychange', show)
    return () => {
      source.close()
      unwatch()
      window.removeEventListener('online', online)
      window.removeEventListener('offline', interrupt)
      document.removeEventListener('visibilitychange', show)
    }
  }, [read, watch, reconnect])

  return { ...state, refresh, reconnect }
}
