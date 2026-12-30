import { useEffect, useRef, useState, type FormEvent } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import type { Ack, Control, Face, Failure, HistoryItem, MyView, Reply, Writes } from '../contracts'
import { RejectedRead, type PlayerApi, type TvApi } from './api'
import { avatars } from './avatars'
import { useSnapshot } from './useSnapshot'
import styles from './views.module.css'

const messages: Record<Failure, string> = {
  access_denied: 'Ссылка недействительна или доступ закрыт.',
  invalid_input: 'Проверьте введённые данные.',
  name_taken: 'Это имя уже занято.',
  avatar_taken: 'Этот аватар уже занят. Выберите другой.',
  stale_state: 'Данные обновились. Проверьте их и повторите действие.',
  wrong_phase: 'Это действие сейчас недоступно.',
  not_eligible: 'Это действие недоступно для выбранного игрока.',
  bets_closed: 'Ставки закрыты.',
  insufficient_balance: 'Недостаточно фишек.',
  attempt_expired: 'Попытка завершилась.',
  counts_incomplete: 'Введены не все суммы.',
  undo_closed: 'Результат больше нельзя отменить.',
  operation_conflict: 'Запрос уже использован. Проверьте текущее состояние.',
}

const reasons: Record<HistoryItem['reason'], string> = {
  entry: 'Начисление при вступлении',
  stake: 'Ставка',
  stake_edit: 'Изменение ставки',
  refund: 'Возврат ставки',
  return: 'Выплата по ставке',
  team_award: 'Командная награда',
  duel_award: 'Награда за дуэль',
  casino_credit: 'Фишки для казино',
  casino_close: 'Итог игры в казино',
  reversal: 'Отмена начисления',
}

type Movement = Writes['manage_player']['action']
type RosterPlayer = Control['roster'][number]
type Operation = () => Promise<Reply<Ack>>

const avatarDisplayNames: Partial<Record<string, string>> = {
  penguin: 'Пинг\u00adвин',
  flamingo: 'Фла\u00adминго',
  crocodile: 'Кроко\u00adдил',
  monkey: 'Обе\u00adзьяна',
}

function Avatar({ avatarKey }: { avatarKey: string }) {
  const label = avatars[avatarKey as keyof typeof avatars]
  return <span className={styles.avatar} aria-hidden="true">
    {import.meta.env.DEV && label
      ? <img src={`/__local-avatars/${avatarKey}.png`} alt="" />
      : <span>{label?.slice(0, 1) ?? '•'}</span>}
  </span>
}

function ProfileForm({
  editing, me, taken, onSubmit, disabled, late, onCancel,
}: {
  editing?: boolean
  me?: Face
  taken: string[]
  onSubmit: (profile: { nickname: string; avatar_key: string }) => void
  disabled: boolean
  late?: boolean
  onCancel?: () => void
}) {
  const [nickname, setNickname] = useState(me?.nickname ?? '')
  const [chosen, setChosen] = useState(me?.avatar_key ?? '')
  const unavailable = (avatar: string) => taken.includes(avatar) && avatar !== me?.avatar_key

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!disabled && nickname.trim() && chosen && !unavailable(chosen)) {
      onSubmit({ nickname: nickname.trim(), avatar_key: chosen })
    }
  }

  return <form className={styles.profile} onSubmit={submit}>
    <label>
      Имя игрока
      <input name="nickname" autoComplete="off" value={nickname} required
        disabled={disabled} onChange={event => setNickname(event.currentTarget.value)} />
    </label>
    <fieldset disabled={disabled} className={styles.choices}>
      <legend>Аватар</legend>
      <div className={styles.avatars}>
        {Object.entries(avatars).map(([key, label]) => (
          <label key={key} className={styles.choice}>
            <input type="radio" name="avatar" value={key} aria-label={label} checked={chosen === key}
              disabled={unavailable(key)} onChange={() => setChosen(key)} />
            <span><Avatar avatarKey={key} /><span>{avatarDisplayNames[key] ?? label}</span>
              {chosen === key && <span aria-hidden="true" className={styles.selectionMark}>✓</span>}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
    <div className={styles.actions}>
      <button className={styles.primary} disabled={disabled || !nickname.trim() || !chosen || unavailable(chosen)}>
        {editing ? 'Сохранить' : late ? 'Отправить заявку' : 'Вступить'}
      </button>
      {onCancel && <button type="button" onClick={onCancel}>Отмена</button>}
    </div>
  </form>
}

function ConnectionNotice({ status, error, retry }: {
  status: 'loading' | 'ready' | 'stale'
  error: unknown
  retry: () => void
}) {
  if (status === 'loading') return <p role="status">Загрузка…</p>
  if (status === 'ready') return null
  if (error instanceof RejectedRead) return <p role="alert">{messages[error.code]}</p>
  return <div className={styles.notice}>
    <p role="status">Нет связи. Показаны последние доступные данные.</p>
    <button type="button" onClick={retry}>Обновить</button>
  </div>
}

function Roster({
  control, me, phase, disabled, manage, inspect,
}: {
  control: Control
  me: string | undefined
  phase: string
  disabled: boolean
  manage: (member: RosterPlayer, action: Movement) => void
  inspect: (member: Face) => void
}) {
  const [confirmation, setConfirmation] = useState<{ member: RosterPlayer; action: Movement } | null>(null)
  const current = control.roster.find(member => member.id === confirmation?.member.id)
  return <section aria-labelledby="roster-heading">
    <h2 id="roster-heading">Участники</h2>
    <ul className={styles.roster} aria-labelledby="roster-heading">
      {control.roster.map(member => (
        <li key={member.id}>
          <div className={styles.identity}>
            <Avatar avatarKey={member.avatar_key} />
            <span><strong>{member.nickname}</strong><small>
              {member.status === 'pending' ? 'Ожидает подтверждения'
                : member.status === 'withdrawn' ? 'Вышел из турнира' : 'Участвует'}
              {member.visible_balance !== null && ` · ${member.visible_balance} фишек`}
            </small></span>
          </div>
          <div className={styles.actions}>
            {member.status === 'pending' && phase === 'running' && <>
              <button type="button" disabled={disabled} onClick={() => manage(member, 'approve')}>Принять</button>
              <button type="button" disabled={disabled} onClick={() => manage(member, 'decline')}>Отклонить</button>
            </>}
            {member.status !== 'pending' && <button type="button" disabled={disabled || phase === 'awards'}
              onClick={() => inspect(member)}>История</button>}
            {member.status === 'active' && phase === 'lobby' && member.id !== me &&
              <button type="button" disabled={disabled} onClick={() => setConfirmation({ member, action: 'remove' })}>
                Удалить
              </button>}
            {member.status === 'active' && phase === 'running' &&
              <button type="button" disabled={disabled} onClick={() => setConfirmation({ member, action: 'withdraw' })}>
                Отметить уход
              </button>}
            {member.status === 'withdrawn' && phase === 'running' &&
              <button type="button" disabled={disabled} onClick={() => manage(member, 'restore')}>Вернуть</button>}
          </div>
        </li>
      ))}
    </ul>
    {confirmation && current?.status === 'active' && <div className={styles.notice} role="group" aria-label="Подтверждение">
      <p>{confirmation.action === 'remove' ? 'Удалить регистрацию' : 'Отметить уход игрока'} {current.nickname}?</p>
      <div className={styles.actions}>
        <button type="button" disabled={disabled} onClick={() => {
          manage(current, confirmation.action)
          setConfirmation(null)
        }}>Подтвердить</button>
        <button type="button" onClick={() => setConfirmation(null)}>Отмена</button>
      </div>
    </div>}
  </section>
}

function History({ player, api, view, close }: { player: Face; api: PlayerApi; view: MyView; close: () => void }) {
  const [entries, setEntries] = useState<HistoryItem[] | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let current = true
    setEntries(null)
    setError('')
    void api.history(player.id).then(
      next => { if (current) setEntries(next) },
      reason => {
        if (current) setError(reason instanceof RejectedRead ? messages[reason.code] : 'История сейчас недоступна.')
      },
    )
    return () => { current = false }
  }, [api, player.id, view])
  return <section aria-labelledby="history-heading">
    <div className={styles.actions}>
      <h2 id="history-heading">История · {player.nickname}</h2>
      <button type="button" onClick={close}>Закрыть историю</button>
    </div>
    {error && <p role="alert">{error}</p>}
    {!error && entries === null && <p role="status">Загрузка истории…</p>}
    {entries?.length === 0 && <p>Операций пока нет.</p>}
    {!!entries?.length && <ol className={styles.history}>
      {entries.map(entry => <li key={entry.seq}>
        <span>{reasons[entry.reason]}</span>
        <span>{entry.delta > 0 ? '+' : ''}{entry.delta} · {entry.balance_after} фишек</span>
      </li>)}
    </ol>}
  </section>
}

export function Phone({ api, hostInvite }: { api: PlayerApi; hostInvite?: string }) {
  const { value, status, error, refresh, reconnect } = useSnapshot(api.state, api.watch)
  const [editing, setEditing] = useState(false)
  const [history, setHistory] = useState<Face | null>(null)
  const [failure, setFailure] = useState<Failure | null>(null)
  const [busy, setBusy] = useState(false)
  const [uncertain, setUncertain] = useState<Operation | null>(null)
  const issuing = useRef(false)
  const personal = value?.personal
  const control = value?.control
  const me = personal && 'me' in personal ? personal.me : undefined
  const balance = personal && 'balance' in personal ? personal.balance : undefined
  const avatarAccess = personal?.screen === 'join' || personal?.screen === 'lobby'
  const disabled = status !== 'ready' || busy || uncertain !== null

  useEffect(() => {
    if (avatarAccess) return api.watchAvatars(() => { void refresh() })
  }, [api, avatarAccess, refresh])

  async function execute(operation: Operation, after?: () => void) {
    if (issuing.current || status !== 'ready' || !navigator.onLine) return
    issuing.current = true
    setBusy(true)
    setFailure(null)
    try {
      const result = await operation()
      setUncertain(null)
      if (result.ok) after?.()
      else setFailure(result.error)
      await refresh()
    } catch {
      setUncertain(() => operation)
      await reconnect()
    } finally {
      issuing.current = false
      setBusy(false)
    }
  }

  function profile(fields: { nickname: string; avatar_key: string }) {
    if (!value || disabled) return
    const base = { tournament_id: value.tournament_id, operation_id: crypto.randomUUID(), ...fields }
    if (personal?.screen === 'lobby') {
      const request = { ...base, profile_version: personal.profile_version }
      void execute(() => api.edit(request), () => setEditing(false))
    } else {
      const request = { ...base, ...(hostInvite ? { host_invite: hostInvite } : {}) }
      void execute(() => api.join(request))
    }
  }

  function manage(member: Face, action: Movement) {
    if (!value || !control || disabled) return
    const request = {
      tournament_id: value.tournament_id, operation_id: crypto.randomUUID(), control_version: control.control_version,
      player_id: member.id, action,
    }
    void execute(() => api.manage(request))
  }

  return <main className={styles.phone}>
    <h1>Jingle Bets</h1>
    <ConnectionNotice status={status} error={error} retry={() => { void reconnect() }} />
    {failure && <p role="alert">{messages[failure]}</p>}
    {uncertain && <div className={styles.notice}>
      <p>Ответ не получен. Запрос можно повторить.</p>
      <button type="button" disabled={status !== 'ready' || busy}
        onClick={() => { void execute(uncertain, () => setEditing(false)) }}>Повторить запрос</button>
    </div>}
    {personal?.screen === 'join' && value && (value.phase === 'lobby' || value.phase === 'running') &&
      <ProfileForm taken={personal.taken_avatars} disabled={disabled} late={value.phase === 'running'} onSubmit={profile} />}
    {personal?.screen === 'join' && value?.phase === 'finished' && <p>Регистрация закрыта.</p>}
    {me && <div className={styles.identity}>
      <Avatar avatarKey={me.avatar_key} /><strong>{me.nickname}</strong>
      {balance !== undefined && <button type="button" className={styles.balance} disabled={disabled}
        onClick={() => setHistory(me)}>{balance} фишек<span className={styles.srOnly}> · История</span></button>}
    </div>}
    {personal?.screen === 'lobby' && <>
      {editing ? <ProfileForm editing me={personal.me} taken={personal.taken_avatars}
        onSubmit={profile} disabled={disabled} onCancel={() => setEditing(false)} />
        : <button type="button" disabled={disabled} onClick={() => setEditing(true)}>Изменить профиль</button>}
      <p>Ожидаем начала турнира.</p>
    </>}
    {personal?.screen === 'pending' && <p>Заявка ожидает подтверждения организатора.</p>}
    {personal?.screen === 'playing' && <p>Ожидаем следующего действия организатора.</p>}
    {personal?.screen === 'withdrawn' && <div className={styles.actions}><p>Вы вышли из турнира.</p>
      <button type="button" disabled={disabled} onClick={() => setHistory(personal.me)}>История</button></div>}
    {personal?.screen === 'awards' && <p>Подводим итоги.</p>}
    {control && value && <Roster control={control} me={me?.id} phase={value.phase} disabled={disabled}
      manage={manage} inspect={setHistory} />}
    {history && value && status === 'ready' && value.phase !== 'awards' && (control || history.id === me?.id) &&
      <History key={history.id} player={history} api={api} view={value} close={() => setHistory(null)} />}
  </main>
}

function registrationLink(path: string) {
  const url = new URL(path, window.location.origin)
  if (url.origin !== window.location.origin || url.pathname !== '/') return null
  const tournament = url.searchParams.get('tournament')
  if (!tournament) return null
  const publicUrl = new URL('/', window.location.origin)
  publicUrl.searchParams.set('tournament', tournament)
  return publicUrl.href
}

export function Television({ api }: { api: TvApi }) {
  const { value, status, error, reconnect } = useSnapshot(api.state, api.watch)
  const lobby = value?.current.scene === 'lobby' ? value.current : null
  const link = lobby ? registrationLink(lobby.registration_url) : null
  return <main className={styles.tv}>
    <header className={styles.tvHeading}><h1>Jingle Bets</h1><p>Новогоднее казино</p></header>
    <ConnectionNotice status={status} error={error} retry={() => { void reconnect() }} />
    {lobby && <>
      <aside className={styles.registration}>
        {link && <a href={link} aria-label="Открыть регистрацию">
          <QRCodeSVG value={link} size={176} marginSize={4} role="img" aria-label="QR-код регистрации" />
          <span>Открыть регистрацию</span>
        </a>}
        <p>Зарегистрировано · {lobby.players.length}</p>
      </aside>
      <ul className={styles.tvRoster} aria-label="Зарегистрированные игроки">
        {lobby.players.map(member => <li key={member.id}>
          <Avatar avatarKey={member.avatar_key} /><span>{member.nickname}</span>
        </li>)}
      </ul>
    </>}
    {value?.current.scene === 'opening' && <p>Участников · {value.current.count}</p>}
  </main>
}
