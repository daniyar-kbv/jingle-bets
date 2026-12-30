import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Check, CircleAlert, Clock, Info, LockKeyhole, WifiOff } from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import type { Ack, Control, Face, Failure, HistoryItem, MyView, Reply, TVScene, Writes } from '../contracts'
import { RejectedRead, type PlayerApi, type TvApi } from './api'
import { avatars } from './avatars'
import { Chip, HangingBall, Logo, Ornament, portraitUrl } from './branding'
import { useSnapshot } from './useSnapshot'
import { gameNames, playbackDeadline, RumBroadcast, RumControls, type ScoreAction, type TournamentAction } from './rum-pong'
import { DuelOrganizer, SpectatorBet, Stopwatch, TimerBroadcast, type BetAction, type DuelAction } from './internal-timer'
import { MemoryBroadcast } from './memory'
import { AirHockeyBroadcast } from './air-hockey'
import { CasinoNextAction, CasinoSheet, CountInput, type CasinoAction, type CountAction } from './casino'
import { awardRevealMs, AwardsBroadcast, AwardsOrganizer, useAwardPublication, type AwardAction } from './awards'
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
type PendingOperation = { run:Operation; firstReveal:boolean }
type Progress = 'profile' | 'retry' | BetAction['action']
type RecoveryChoice =
  | {action:'request';player_id:string}
  | {action:'host';host_invite:string}
  | {action:'approve'|'decline';request_id:string}

function Avatar({ avatarKey }: { avatarKey: string }) {
  const src = portraitUrl(avatarKey)
  return <span className={styles.avatar} aria-hidden="true">
    {src ? <img src={src} alt="" width={384} height={384}/> : <span>•</span>}
  </span>
}

function ProfileForm({
  editing, me, taken, onSubmit, disabled, late, onCancel, saving,
}: {
  saving: boolean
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
            <span>
              <Avatar avatarKey={key} />
              {unavailable(key) ? <LockKeyhole aria-hidden="true" size={20} className={styles.occupiedMark}/>
                : chosen === key && <Check aria-hidden="true" size={20} className={styles.selectionMark}/>}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
    <div className={styles.actions}>
      <button className={styles.primary} aria-live="polite" disabled={disabled || !nickname.trim() || !chosen || unavailable(chosen)}>
        {saving ? (editing ? 'Сохраняем…' : 'Отправляем…') : editing ? 'Сохранить' : late ? 'Отправить заявку' : 'Вступить'}
      </button>
      {onCancel && <button type="button" onClick={onCancel}>Отмена</button>}
    </div>
  </form>
}

function ConnectionNotice({ status, error, retry, hasData }: {
  hasData: boolean
  status: 'loading' | 'ready' | 'stale'
  error: unknown
  retry: () => void
}) {
  if (status === 'loading') return <p className={styles.connectionMessage} role="status"><Info aria-hidden="true" size={20}/>Загрузка…</p>
  if (status === 'ready') return null
  if (error instanceof RejectedRead) return <p className={styles.connectionMessage} role="alert">
    <CircleAlert aria-hidden="true" size={20}/>{messages[error.code]}
  </p>
  return <div className={`${styles.notice} ${styles.connectionCard}`}>
    <p role="status"><WifiOff aria-hidden="true" size={20}/>
      {hasData ? 'Нет связи. Данные могут устареть.' : 'Не удалось загрузить турнир.'}</p>
    <button type="button" onClick={retry}>Обновить</button>
  </div>
}

function Roster({
  control, me, phase, disabled, manage, inspect, recover,
}: {
  control: Control
  me: string | undefined
  phase: string
  disabled: boolean
  manage: (member: RosterPlayer, action: Movement) => void
  inspect: (member: Face) => void
  recover: (choice: RecoveryChoice) => void
}) {
  const [confirmation, setConfirmation] = useState<{ member: RosterPlayer; action: Movement } | null>(null)
  const current = control.roster.find(member => member.id === confirmation?.member.id)
  const requests = new Map(control.recovery_requests?.map(r=>[r.player_id,r.request_id]))
  return <section className={styles.rosterPanel} aria-labelledby="roster-heading">
    <h2 id="roster-heading">Участники</h2>
    <ul className={styles.roster} role="list" aria-labelledby="roster-heading">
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
              <button type="button" className={styles.danger} disabled={disabled} onClick={() => setConfirmation({ member, action: 'remove' })}>
                Удалить
              </button>}
            {member.status === 'active' && phase === 'running' &&
              <button type="button" disabled={disabled} onClick={() => setConfirmation({ member, action: 'withdraw' })}>
                Отметить уход
              </button>}
            {member.status === 'withdrawn' && phase === 'running' &&
              <button type="button" disabled={disabled} onClick={() => manage(member, 'restore')}>Вернуть</button>}
          </div>
          {requests.has(member.id) && <div className={styles.actions}>
            <span>Запрос на восстановление доступа</span>
            <button type="button" disabled={disabled} onClick={()=>recover({action:'approve',request_id:requests.get(member.id)!})}>
              Восстановить доступ
            </button>
            <button type="button" disabled={disabled} onClick={()=>recover({action:'decline',request_id:requests.get(member.id)!})}>
              Отклонить восстановление
            </button>
          </div>}
        </li>
      ))}
    </ul>
    {confirmation && current?.status === 'active' && <div className={styles.notice} role="group" aria-label="Подтверждение">
      <p>{confirmation.action === 'remove' ? 'Удалить регистрацию' : 'Отметить уход игрока'} {current.nickname}?</p>
      <div className={styles.actions}>
        <button type="button" className={styles.danger} disabled={disabled} onClick={() => {
          manage(current, confirmation.action)
          setConfirmation(null)
        }}>Подтвердить</button>
        <button type="button" onClick={() => setConfirmation(null)}>Отмена</button>
      </div>
    </div>}
  </section>
}

function AccessRecovery({options,hostInvite,disabled,submit}:{
  options:NonNullable<MyView['recovery']>;hostInvite?:string;disabled:boolean;submit:(choice:RecoveryChoice)=>void
}) {
  const [choosing,setChoosing]=useState(false)
  const [selected,setSelected]=useState('')
  if (hostInvite && options.organizer_registered) return <button type="button" className={styles.primary}
    disabled={disabled} onClick={()=>submit({action:'host',host_invite:hostInvite})}>Восстановить управление</button>
  if (options.pending_player_id) return <p className={styles.connectionMessage} role="status">
    <Clock size={20} aria-hidden="true"/>Запрос на восстановление ожидает решения организатора.
  </p>
  if (!choosing) return <button type="button" className={styles.secondary} disabled={disabled}
    onClick={()=>setChoosing(true)}>Я уже участвую</button>
  return <section className={styles.recoveryPanel} aria-labelledby="recovery-heading">
    <h2 id="recovery-heading">Восстановление доступа</h2>
    <fieldset className={styles.choices} disabled={disabled}>
      <legend>Выберите своё имя</legend>
      {options.players.map(person=><label className={styles.recoveryChoice} key={person.id}>
        <input type="radio" name="recovery-player" checked={selected===person.id} onChange={()=>setSelected(person.id)}/>
        <Avatar avatarKey={person.avatar_key}/><span>{person.nickname}</span>
      </label>)}
    </fieldset>
    <div className={styles.actions}>
      <button type="button" className={styles.primary} disabled={disabled||!options.players.some(person=>person.id===selected)}
        onClick={()=>submit({action:'request',player_id:selected})}>Запросить восстановление</button>
      <button type="button" onClick={()=>setChoosing(false)}>Отмена</button>
    </div>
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
  return <section className={styles.historyPanel} aria-labelledby="history-heading">
    <div className={styles.actions}>
      <h2 id="history-heading">История · {player.nickname}</h2>
      <button type="button" autoFocus onClick={close}>Закрыть историю</button>
    </div>
    {error && <p role="alert">{error}</p>}
    {!error && entries === null && <p role="status">Загрузка истории…</p>}
    {entries?.length === 0 && <p>Операций пока нет.</p>}
    {!!entries?.length && <ol className={styles.history} role="list" aria-label="Операции с фишками">
      {entries.map(entry => <li key={entry.seq}>
        <span>{reasons[entry.reason]}</span>
        <strong data-positive={entry.delta>0||undefined}>{entry.delta > 0 ? '+' : ''}{entry.delta}</strong>
        <small>Баланс · {entry.balance_after} фишек</small>
      </li>)}
    </ol>}
  </section>
}

export function Phone({ api, hostInvite }: { api: PlayerApi; hostInvite?: string }) {
  const { value, status, error, refresh, reconnect } = useSnapshot(api.state, api.watch)
  const [editing, setEditing] = useState(false)
  const [history, setHistory] = useState<{ player: Face; source: 'personal' | 'roster' } | null>(null)
  const [failure, setFailure] = useState<Failure | null>(null)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState<Progress>()
  const [uncertain, setUncertain] = useState<PendingOperation | null>(null)
  const issuing = useRef(false)
  const personal = value?.personal
  const control = value?.control
  const me = personal && 'me' in personal ? personal.me : undefined
  const balance = personal && 'balance' in personal ? personal.balance : undefined
  const task = personal?.screen === 'playing' ? personal.task : null
  const avatarAccess = personal?.screen === 'join' || personal?.screen === 'lobby'
  const firstRevealConfirmed=uncertain?.firstReveal===true && status==='ready' &&
    (value?.phase==='finished' || (value?.phase==='awards' && (!control || control.finish?.step==='first')))
  const retry=firstRevealConfirmed?null:uncertain
  const disabled = status !== 'ready' || busy || retry !== null
  const embargo = personal?.screen === 'awards'
  useAwardPublication(value,status==='ready'&&!busy,api.award,reconnect)

  useEffect(()=>{
    if(firstRevealConfirmed) setUncertain(null)
  },[firstRevealConfirmed])

  useEffect(()=>{
    if(embargo) setHistory(null)
  },[embargo])

  useEffect(() => {
    if (avatarAccess) return api.watchAvatars(() => { void refresh() })
  }, [api, avatarAccess, refresh])

  useEffect(() => {
    if (status !== 'ready' || !control || value?.phase !== 'running') return
    const waiting = (value.status === 'intro' && !control.can_skip)
      || ((value.status === 'completed' || value.status === 'skipped') && !control.next_game_id)
      || (control.duel_status === 'settled' && !control.next_duel_id && !control.next_game_id)
    if (waiting || control.rules_until) {
      const timer = window.setTimeout(() => { void refresh() }, waiting ? 500 : Math.max(250, Date.parse(control.rules_until!) - Date.now()))
      return () => window.clearTimeout(timer)
    }
  }, [control, refresh, status, value])

  async function execute(operation: Operation, {after, firstReveal=false, feedback}: {
    after?: () => void; firstReveal?: boolean; feedback?: Progress
  } = {}) {
    if (issuing.current || status !== 'ready' || !navigator.onLine) return
    issuing.current = true
    setBusy(true)
    const delay = feedback && window.setTimeout(() => setProgress(feedback), 300)
    setFailure(null)
    try {
      const result = await operation()
      setUncertain(null)
      if (result.ok) after?.()
      else setFailure(result.error)
      await refresh()
    } catch {
      setUncertain({run:operation,firstReveal})
      await reconnect()
    } finally {
      window.clearTimeout(delay)
      setProgress(undefined)
      issuing.current = false
      setBusy(false)
    }
  }

  function profile(fields: { nickname: string; avatar_key: string }) {
    if (!value || disabled) return
    const base = { tournament_id: value.tournament_id, operation_id: crypto.randomUUID(), ...fields }
    if (personal?.screen === 'lobby') {
      const request = { ...base, profile_version: personal.profile_version }
      void execute(() => api.edit(request), {after: () => setEditing(false), feedback:'profile'})
    } else {
      const request = { ...base, ...(hostInvite ? { host_invite: hostInvite } : {}) }
      void execute(() => api.join(request), {feedback:'profile'})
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

  function tournamentCommand(method: 'step' | 'score', fields: TournamentAction | ScoreAction) {
    if (!value || !control || disabled) return
    const scope = {
      tournament_id: value.tournament_id, operation_id: crypto.randomUUID(), control_version: control.control_version,
    }
    if (method === 'step') {
      const request = { ...scope, ...fields as TournamentAction }
      void execute(() => api.step(request))
    } else {
      const request = { ...scope, ...fields as ScoreAction }
      void execute(() => api.score(request))
    }
  }

  function confirm(gameId: string, duelId: string | null = null) {
    if (!value || !control || disabled) return
    const request = { tournament_id: value.tournament_id, operation_id: crypto.randomUUID(),
      control_version: control.control_version, game_id: gameId, duel_id: duelId }
    void execute(() => api.confirm(request))
  }

  function duel(fields: DuelAction) {
    if (!value || !control || disabled) return
    const request = {...fields,tournament_id:value.tournament_id,operation_id:crypto.randomUUID(),
      control_version:control.control_version}
    void execute(()=>api.duel(request))
  }

  function bet(fields: BetAction) {
    if (!value || disabled) return
    const request={...fields,tournament_id:value.tournament_id,operation_id:crypto.randomUUID()}
    void execute(()=>api.bet(request), {feedback:fields.action})
  }

  function count(fields: CountAction) {
    if (!value || disabled) return
    const request={...fields,tournament_id:value.tournament_id,operation_id:crypto.randomUUID()}
    void execute(()=>api.count(request))
  }

  function casino(fields: CasinoAction) {
    if (!value || !control || disabled) return
    const request={...fields,tournament_id:value.tournament_id,operation_id:crypto.randomUUID(),
      control_version:control.control_version}
    void execute(()=>api.casino(request))
  }

  function award(fields: AwardAction) {
    if (!value || !control || disabled) return
    const request={...fields,tournament_id:value.tournament_id,operation_id:crypto.randomUUID(),
      control_version:control.control_version}
    void execute(()=>api.award(request), {firstReveal:fields.action==='reveal'&&fields.place===1})
  }

  function recover(fields: RecoveryChoice) {
    if (!value || disabled) return
    const scope={tournament_id:value.tournament_id,operation_id:crypto.randomUUID()}
    if ('request_id' in fields) {
      if (!control) return
      const request={...scope,...fields,control_version:control.control_version}
      void execute(()=>api.recover(request))
    } else {
      void execute(()=>api.recover({...scope,...fields}))
    }
  }

  const running = value?.phase === 'running'
  const casinoGame = value?.game === 'card_roulette' || value?.game === 'blackjack' || value?.game === 'holdem'
  const duelGame = value?.game === 'internal_timer' || value?.game === 'memory' || value?.game === 'air_hockey'
  const closingBetWindow = running && !embargo && duelGame && control?.duel_status==='betting_open' && value?.duel_id && value.game_id
    ? {game_id:value.game_id,duel_id:value.duel_id} : null
  const [duelActionSlot, setDuelActionSlot] = useState<HTMLDivElement|null>(null)
  const managedDuel = control?.duel_status === 'settled' ? control.next_duel_id : value?.duel_id ?? control?.next_duel_id
  const roster = control && value && <Roster key={embargo?'awards':'playing'} control={control} me={me?.id}
    phase={embargo?'awards':value.phase} disabled={disabled}
    manage={manage} inspect={player => setHistory({ player, source: 'roster' })} recover={recover} />
  const historyView = history && value && status === 'ready' && !embargo && value.phase !== 'awards'
    && (control || history.player.id === me?.id)
    && <History key={history.player.id} player={history.player} api={api} view={value} close={() => setHistory(null)} />
  const historyInMenu = running && history?.source === 'roster'
  const openBetForm = task?.kind === 'bet' && task.editable && balance !== undefined

  return <main className={styles.phone} data-running={running||undefined} data-close-bets={closingBetWindow ? 'true' : undefined}>
    {!openBetForm && <h1 className={styles.phoneLogo}><Logo variant="compact"/></h1>}
    {(status !== 'ready' || failure || retry) && <aside className={styles.feedback} aria-label="Состояние турнира">
      {status !== 'ready'
        ? <ConnectionNotice status={status} error={error} hasData={!!value} retry={() => { void reconnect() }}/>
        : retry ? <div className={styles.connectionCard}>
          <p role="status"><CircleAlert aria-hidden="true" size={20}/>Ответ не получен.</p>
          <button type="button" disabled={busy} aria-live="polite"
            onClick={() => { void execute(retry.run, {after:() => setEditing(false), firstReveal:retry.firstReveal, feedback:'retry'}) }}>
            {progress==='retry' ? 'Повторяем…' : 'Повторить запрос'}</button>
        </div> : failure && <p role="alert" className={styles.connectionMessage}>
          <CircleAlert aria-hidden="true" size={20}/>{messages[failure]}</p>}
    </aside>}
    {personal?.screen === 'join' && value && (value.phase === 'lobby' || value.phase === 'running')
      && !(hostInvite && value.recovery?.organizer_registered) && !value.recovery?.pending_player_id &&
      <ProfileForm taken={personal.taken_avatars} saving={progress==='profile'} disabled={disabled} late={value.phase === 'running'} onSubmit={profile} />}
    {personal?.screen === 'join' && value?.phase === 'finished' && <p>Регистрация закрыта.</p>}
    {value?.recovery && <AccessRecovery options={value.recovery} hostInvite={hostInvite} disabled={disabled} submit={recover}/>}
    {me && <div className={`${styles.identity} ${styles.personalIdentity}`}>
      <Avatar avatarKey={me.avatar_key} /><strong>{me.nickname}</strong>
      {balance !== undefined && <button type="button" className={styles.balance} disabled={disabled}
        onClick={() => setHistory({ player: me, source: 'personal' })}>
        <Chip className={styles.balanceChip}/>
        {balance} фишек<span className={styles.srOnly}> · История</span>
      </button>}
    </div>}
    {personal?.screen === 'lobby' && <>
      {editing ? <ProfileForm editing me={personal.me} taken={personal.taken_avatars} saving={progress==='profile'}
        onSubmit={profile} disabled={disabled} onCancel={() => setEditing(false)} />
        : <button type="button" disabled={disabled} onClick={() => setEditing(true)}>Изменить профиль</button>}
      <p>Ожидаем начала турнира.</p>
    </>}
    {personal?.screen === 'pending' && <p>Заявка ожидает подтверждения организатора.</p>}
    {personal?.screen === 'playing' && !openBetForm && <p className={styles.gameTitle}>
      {value?.game ? gameNames[value.game] : 'Ожидаем следующего действия организатора.'}
    </p>}
    {task?.kind === 'duel' && <p>Соперники · {task.opponents.map(person=>person.nickname).join(', ')}</p>}
    {task?.kind === 'bet' && balance !== undefined &&
      <SpectatorBet key={`${task.duel_id}:${task.window_no}:${task.version}`} task={task} balance={balance}
        title={value?.game ? gameNames[value.game] : 'Ставка на дуэль'}
        pending={progress==='set'||progress==='cancel'?progress:undefined}
        disabled={disabled} write={bet} portrait={person=><Avatar avatarKey={person.avatar_key}/>}/>}
    {task?.kind === 'timer' && value && me && <Stopwatch key={`${value.tournament_id}:${me.id}:${task.duel_id}:${task.attempt_no}`}
      task={task} enabled={!disabled} online={status==='ready'} tournament={value.tournament_id} playerId={me.id}
      stop={api.stop} reconcile={reconnect}/>}
    {task?.kind === 'count' && (task.editable
      ? <CountInput key={`count:${me?.id}:${task.game_id}:${task.version}`} label="Ваш подсчёт" value={task.value}
          disabled={disabled} onSubmit={total=>count({game_id:task.game_id,count_version:task.version,total})}/>
      : <p>Ваш подсчёт · {task.value??'Ожидается'}</p>)}
    {personal?.screen === 'withdrawn' && <div className={styles.actions}><p>Вы вышли из турнира.</p>
      <button type="button" disabled={disabled} onClick={() => setHistory({ player: personal.me, source: 'personal' })}>История</button></div>}
    {personal?.screen === 'awards' && <p>Подводим итоги.</p>}
    {personal?.screen === 'finished' && <p>Итоговое место · {personal.rank}</p>}
    {embargo && control && value && <AwardsOrganizer view={value} disabled={disabled} act={award}
      reopen={()=>tournamentCommand('step',{action:'reopen'})}/>}
    {!running && roster}
    {!historyInMenu && historyView}
    {running && !embargo && control && duelGame && <DuelOrganizer key={`duel-controls:${managedDuel ?? value.game_id}`}
      view={value} disabled={disabled} act={duel} actionSlot={duelActionSlot}
      showSchedule={game_id=>tournamentCommand('step',{action:'show_schedule',game_id})}
      confirm={duel_id=>{if(value.game_id) confirm(value.game_id,duel_id)}} />}
    {running && !embargo && control && casinoGame && <CasinoSheet key={`casino:${value.game_id}`}
      view={value} disabled={disabled} act={casino}/>}
    {control && value && <RumControls key={`tournament-controls:${value.game_id ?? 'lobby'}`} view={value} disabled={disabled}
      participants={running ? <>{roster}{historyInMenu && historyView}</> : undefined}
      primaryAction={closingBetWindow
        ? <button className={`${styles.primary} ${styles.closeBets}`} type="button" disabled={disabled}
            onClick={()=>duel({...closingBetWindow,action:'close_bets'})}>
            <LockKeyhole aria-hidden="true" size={20}/>
            <span>Закрыть ставки{control.response && <> · {control.response.confirmed}/{control.response.eligible}</>}</span>
          </button>
        : running && !embargo && duelGame ? <div ref={setDuelActionSlot} data-duel-action-slot/>
        : casinoGame&&<CasinoNextAction view={value} disabled={disabled}
            issue={game_id=>tournamentCommand('step',{action:'issue_chips',game_id})} act={casino} confirm={confirm}/>}
      step={fields => tournamentCommand('step', fields)} score={fields => tournamentCommand('score', fields)} confirm={confirm} />}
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

function LobbyBroadcast({ scene, link }: {
  scene: Extract<TVScene, { scene: 'lobby' }>
  link: string | null
}) {
  return <div className={styles.tvLobby}>
    <div className={styles.lobbyFrame} aria-hidden="true">
      <Ornament kind="corner"/><Ornament kind="corner"/><Ornament kind="corner"/><Ornament kind="corner"/>
    </div>
    <div className={styles.lobbyOrnaments} aria-hidden="true"><Ornament kind="branch"/><HangingBall/></div>
    <div className={`${styles.lobbyOrnaments} ${styles.lobbyOrnamentsRight}`} aria-hidden="true">
      <Ornament kind="branch"/><HangingBall/>
    </div>
    <aside className={styles.registration}>
      <h1><Logo/></h1>
      {link && <a href={link} aria-label="Открыть регистрацию">
        <QRCodeSVG value={link} size={288} marginSize={4} bgColor="#fff3dc" role="img" aria-label="QR-код регистрации"/>
        <span>Сканируй, чтобы играть</span>
      </a>}
    </aside>
    <section className={styles.lobbyPlayers}>
      <h2><Ornament kind="star"/>Игроки · {scene.players.length}<Ornament kind="star"/></h2>
      <ul className={styles.tvRoster} role="list" aria-label="Зарегистрированные игроки">
        {scene.players.map(member => <li key={member.id}>
          <Avatar avatarKey={member.avatar_key}/><span>{member.nickname}</span>
        </li>)}
      </ul>
    </section>
  </div>
}

export function Television({ api }: { api: TvApi }) {
  const { value, status, error, refresh, reconnect } = useSnapshot(api.state, api.watch)
  const [clock, setClock] = useState(Date.now)
  const deadline = value?.current.scene==='awards'&&value.current.step==='first'
    ? Date.parse(value.at)+awardRevealMs : value?playbackDeadline(value):null
  const scene = value && deadline !== null && deadline <= Math.max(clock, Date.now()) && value.next
    ? value.next : value?.current
  useEffect(() => {
    if (status !== 'ready' || deadline === null) return
    const timer = window.setTimeout(() => {
      setClock(Date.now())
      void refresh()
    }, Math.max(250, deadline - Date.now() + 30))
    return () => window.clearTimeout(timer)
  }, [deadline, refresh, status, value])
  const lobby = scene?.scene === 'lobby' ? scene : null
  const link = lobby ? registrationLink(lobby.registration_url) : null
  return <main className={styles.tv}>
    {!scene && <h1 className={styles.phoneLogo}><Logo/></h1>}
    <ConnectionNotice status={status} error={error} hasData={!!value} retry={() => { void reconnect() }} />
    {lobby && <LobbyBroadcast scene={lobby} link={link}/>}
    {scene?.scene==='awards' && value && <AwardsBroadcast scene={scene} at={value.at} portrait={member=><Avatar avatarKey={member.avatar_key}/>}/>}
    {scene?.scene==='duel' && value?.game==='memory' && <MemoryBroadcast scene={scene} portrait={member=><Avatar avatarKey={member.avatar_key}/>}/>}
    {scene?.scene==='duel' && value?.game==='air_hockey' && <AirHockeyBroadcast scene={scene} portrait={member=><Avatar avatarKey={member.avatar_key}/>}/>}
    {scene && scene.scene!=='awards' && scene.scene!=='duel' && !lobby && (['schedule','betting','locked','timer','timer_results'].includes(scene.scene)
      ?<TimerBroadcast scene={scene} title={value?.game ? gameNames[value.game] : 'Дуэль'}
        portrait={member=><Avatar avatarKey={member.avatar_key}/>}/>
      :<RumBroadcast scene={scene} game={value?.game??null} portrait={member => <Avatar avatarKey={member.avatar_key} />} />)}
  </main>
}
