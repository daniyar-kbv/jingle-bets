import { expect, it, vi } from 'vitest'
import { createSnapshotReader, type Snapshot } from '../src/registration/snapshot'

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(finish => { resolve = finish })
  return { promise, resolve }
}

it('coalesces refresh hints and discards the in-flight response invalidated by disconnect', async () => {
  const old = deferred<number>()
  const fresh = deferred<number>()
  const read = vi.fn<() => Promise<number>>()
    .mockResolvedValueOnce(50)
    .mockReturnValueOnce(old.promise)
    .mockReturnValueOnce(fresh.promise)
  const states: Snapshot<number>[] = []
  const reader = createSnapshotReader(read, state => states.push(state))
  await reader.refresh()
  const first = reader.refresh()
  void reader.refresh()
  void reader.refresh()
  reader.interrupt()
  const recovered = reader.reconnect()
  expect(states.at(-1)).toMatchObject({ value: 50, status: 'stale' })
  expect(read).toHaveBeenCalledTimes(2)
  old.resolve(51)
  await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(3))
  fresh.resolve(70)
  await Promise.all([first, recovered])
  expect(states.map(state => state.value)).not.toContain(51)
  expect(states.at(-1)).toMatchObject({ value: 70, status: 'ready' })
})

it('retains the last view on transport error and recovers it on demand', async () => {
  const read = vi.fn<() => Promise<number>>()
    .mockResolvedValueOnce(50)
    .mockRejectedValueOnce(new Error('disconnected'))
    .mockResolvedValueOnce(60)
  const publish = vi.fn()
  const reader = createSnapshotReader(read, publish)
  await reader.refresh()
  await reader.refresh()
  expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({ value: 50, status: 'stale' }))
  await reader.refresh()
  expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({ value: 60, status: 'ready' }))
})
