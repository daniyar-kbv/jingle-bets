// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { watchInviteNavigation } from '../src/registration/invite-navigation'

function open(hash: string) {
  window.history.replaceState(null, '', `/${hash}`)
  window.dispatchEvent(new Event('hashchange'))
}

afterEach(() => window.history.replaceState(null, '', '/'))

it.each([
  ['', '#host=organizer-invite'],
  ['#host=organizer-invite', ''],
  ['', '#tv=television-invite'],
  ['#tv=television-invite', ''],
  ['#host=organizer-invite', '#tv=television-invite'],
  ['#host=organizer-invite', '#host=other-invite'],
])('reloads once when an existing tab changes the active invitation from %s to %s', (before, after) => {
  open(before)
  const reload = vi.fn()
  const dispose = watchInviteNavigation(reload)
  try {
    open(after)
    open(after)
    expect(reload).toHaveBeenCalledExactlyOnceWith()
  } finally { dispose() }
})

it('leaves unrelated fragments alone and detaches its navigation listener', () => {
  open('#host=organizer-invite')
  const reload = vi.fn()
  const dispose = watchInviteNavigation(reload)
  open('#bookmark=lobby&host=organizer-invite')
  dispose()
  open('')
  expect(reload).not.toHaveBeenCalled()
})
