import { createRoot } from 'react-dom/client'
import '@fontsource/pt-serif/cyrillic-700.css'
import '@fontsource/pt-serif/latin-700.css'
import { playerApi, tvApi } from './registration/transport'
import { Phone, Television } from './registration/views'
import { Logo } from './registration/branding'
import { watchInviteNavigation } from './registration/invite-navigation'
import styles from './registration/views.module.css'

function entryNotice(text: string, error = false) {
  return <main className={styles.phone}>
    <h1 className={styles.phoneLogo}><Logo variant="compact"/></h1>
    <p className={styles.connectionMessage} role={error ? 'alert' : undefined}>{text}</p>
  </main>
}

function application() {
  const url = new URL(window.location.href)
  const tournament = url.searchParams.get('tournament')
  const fragment = new URLSearchParams(url.hash.slice(1))
  const host = fragment.get('host')
  const tv = fragment.get('tv')
  if (!tournament || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(tournament)
      || (host && tv) || (fragment.has('host') && !host) || (fragment.has('tv') && !tv)) {
    return entryNotice('Откройте ссылку турнира для входа.')
  }

  const endpoint = import.meta.env.VITE_SUPABASE_URL
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
  if (!endpoint || !key) {
    return entryNotice('Подключение к турниру ещё не настроено.', true)
  }
  const room = tournament.toLowerCase()
  if (tv) return <Television api={tvApi(endpoint, key, room, tv)} />
  return <Phone api={playerApi(endpoint, key, room)} hostInvite={host ?? undefined} />
}

const root = document.getElementById('root')
if (!root) throw new Error('Missing app root')
watchInviteNavigation()
createRoot(root).render(application())
