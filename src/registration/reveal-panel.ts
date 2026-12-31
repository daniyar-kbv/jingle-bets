export function revealPanel(panel: HTMLElement | null) {
  if (!panel) return
  const footer = panel.closest('main')?.querySelector('footer')
  const bottom = footer?.offsetHeight ? Math.min(footer.getBoundingClientRect().top, window.innerHeight) : window.innerHeight
  const bounds = panel.getBoundingClientRect()
  if (bounds.top >= 12 && bounds.bottom <= bottom-12) return
  const compact = bounds.height <= bottom-24
  panel.scrollIntoView?.({ block: compact ? 'end' : 'start' })
}
