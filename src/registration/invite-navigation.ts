// A fragment-only navigation keeps the current document, including the client created at entry.
export function watchInviteNavigation(reload = () => window.location.reload()) {
  const initial = new URLSearchParams(window.location.hash.slice(1))
  let reloading = false
  const onHashChange = () => {
    if (reloading) return
    const current = new URLSearchParams(window.location.hash.slice(1))
    if (current.get('host') === initial.get('host') && current.get('tv') === initial.get('tv')) return
    reloading = true
    reload()
  }
  window.addEventListener('hashchange', onHashChange)
  return () => window.removeEventListener('hashchange', onHashChange)
}
