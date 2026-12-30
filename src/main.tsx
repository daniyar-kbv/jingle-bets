import { createRoot } from 'react-dom/client'
import { playerApi, tvApi } from './registration/transport'
import { Phone, Television } from './registration/views'

function application() {
  const url = new URL(window.location.href)
  const tournament = url.searchParams.get('tournament')
  const fragment = new URLSearchParams(url.hash.slice(1))
  const host = fragment.get('host')
  const tv = fragment.get('tv')
  if (!tournament || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(tournament)
      || (host && tv) || (fragment.has('host') && !host) || (fragment.has('tv') && !tv)) {
    return <main><h1>Jingle Bets</h1><p>Откройте ссылку турнира для входа.</p></main>
  }

  const endpoint = import.meta.env.VITE_SUPABASE_URL
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
  if (!endpoint || !key) {
    return <main><h1>Jingle Bets</h1><p role="alert">Подключение к турниру ещё не настроено.</p></main>
  }
  const room = tournament.toLowerCase()
  if (tv) return <Television api={tvApi(endpoint, key, room, tv)} />
  return <Phone api={playerApi(endpoint, key, room)} hostInvite={host ?? undefined} />
}

const root = document.getElementById('root')
if (!root) throw new Error('Missing app root')
createRoot(root).render(application())
