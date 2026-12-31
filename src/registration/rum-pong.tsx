import { useEffect, useState, type ReactNode } from 'react'
import type { Face, Game, MyView, Seat, TeamOutcome, TVScene, TVView, Writes } from '../contracts'
import styles from './views.module.css'
import { MemoryRules } from './memory'
import { AirHockeyRules } from './air-hockey'
import { BouncePongRules, BouncePongScoreboard, BouncePongThrow } from './bounce-pong'
import { MinesweeperRules, MinesweeperScoreboard, MinesweeperTurn } from './minesweeper'
import { HoldemRules } from './holdem'
import { Symbol } from './symbol'
import { Confirmation } from './confirmation'
import { Ornament } from './branding'
import { FestiveHeader } from './festive-header'
import layout from './scoreboards.module.css'

export const gameNames: Record<Game, string> = {
  rum_pong: 'Ром понг', internal_timer: 'Внутренний таймер', card_roulette: 'Карточная рулетка',
  minesweeper: 'Сапёр', air_hockey: 'Воздушный хоккей', blackjack: 'Блэкджек',
  bounce_pong: 'Понг с отскоком', memory: 'Мемори', holdem: 'Техасский холдем',
}
const teams: Seat[] = ['A', 'B']
const teamName = (seat: Seat) => seat === 'A' ? 'Команда А' : 'Команда Б'
const teamInText = (seat: Seat) => teamName(seat).replace('Команда', 'команда')
const outcomeName = (winner: TeamOutcome['winner']) => winner === 'draw' ? 'Ничья' : `Победила ${teamInText(winner)}`
type Payload<T> = T extends object ? Omit<T, 'tournament_id' | 'operation_id' | 'control_version'> : never
export type TournamentAction = Payload<Writes['tournament_step']>
export type ScoreAction = Payload<Writes['score_team']>
type Confirmable = { label: string; action: TournamentAction; title?: string; message: string; controlVersion?: number }

export function RumControls({ view, disabled, step, score, confirm, participants, primaryAction, actionConfirmation, profileEditing }: {
  view: MyView
  disabled: boolean
  profileEditing: boolean
  step: (fields: TournamentAction, confirmedVersion?: number) => void
  score: (fields: ScoreAction) => void
  confirm: (gameId: string) => void
  participants?: ReactNode
  primaryAction?: ReactNode
  actionConfirmation?: ReactNode
}) {
  const [confirmation, setConfirmation] = useState<Confirmable | null>(null)
  const [resetChanged, setResetChanged] = useState(false)
  const [editingExclusions, setEditingExclusions] = useState(false)
  const control = view.control
  const staleReset = confirmation?.controlVersion !== undefined && confirmation.controlVersion !== control?.control_version
  const replacedConfirmation = Boolean(actionConfirmation && confirmation)
  useEffect(() => {
    if (staleReset || replacedConfirmation) setConfirmation(null)
    if (staleReset) setResetChanged(true)
  }, [replacedConfirmation, staleReset])
  if (!control) return null
  const activeConfirmation = staleReset ? null : confirmation
  const resetKind = !profileEditing && !actionConfirmation && control.reset_kind
  const gameId = view.game_id
  const draft = control.draft?.type === 'team' ? control.draft : null
  const roster = new Map(control.roster.map(person => [person.id, person.nickname]))
  const setup = control.scoring
  const teamGameName = view.game === 'rum_pong' || view.game === 'bounce_pong' || view.game === 'minesweeper' ? gameNames[view.game] : null
  const bounce = view.game === 'bounce_pong' && setup && 'remaining' in setup ? setup : null
  const mines = view.game === 'minesweeper' && setup && 'mines_left' in setup ? setup : null
  const liveScoring = !!(bounce || mines)
  const showScoring = teamGameName && gameId && setup && ['playing', 'review'].includes(view.status ?? '')
  const start = view.phase === 'lobby' && !profileEditing
  const next = control.next_game_id
  const undoable = control.undoable
  const intro = view.status === 'intro' && control.can_skip
  const showRules = !!view.game && (intro || view.status === 'playing' || view.status === 'review')
  const pending = participants ? control.roster.filter(member => member.status === 'pending').length
    + (control.recovery_requests?.length ?? 0) : 0
  const assignments=setup&&<ul className={layout.assignments} role="list" aria-label="Составы команд">
    {teams.map(seat => <li key={seat}>
      <strong>{teamName(seat)}</strong>
      <ul role="list" aria-label={teamName(seat)}>
        {setup.teams[seat].map(id => <li key={id}>{roster.get(id)}</li>)}
      </ul>
    </li>)}
  </ul>

  return <>
    {showScoring && <section aria-labelledby="rum-control-title" className={layout.controls}>
      <h2 id="rum-control-title">{liveScoring?'Счёт':'Команды'}</h2>
      {!liveScoring&&<p>Начинает {teamInText(setup.starts)}.</p>}
      {bounce&&<BouncePongScoreboard state={bounce}/>}
      {mines&&<MinesweeperScoreboard state={mines} review={view.status==='review'}/>}
      {!liveScoring&&assignments}
      {bounce && view.status==='playing' && <BouncePongThrow state={bounce} disabled={disabled}
        score={points=>score({game_id:gameId,action:'throw',points})}/>}
      {mines && view.status==='playing' && <MinesweeperTurn state={mines} disabled={disabled}
        scout={()=>score({game_id:gameId,action:'scout'})}
        reveal={outcome=>score({game_id:gameId,action:'mine',outcome})}/>}
      {view.game==='rum_pong' && <fieldset className={styles.outcomes} disabled={disabled}>
        <legend>Результат игры</legend>
        {(['A', 'B', 'draw'] as const).map(winner => <button key={winner} type="button"
          aria-pressed={draft?.winner === winner} onClick={() => score({ game_id: gameId, action: 'rum_result', winner })}>
          {draft?.winner===winner&&<Symbol name="checkmark" size={18}/>}
          {winner === 'draw' ? 'Ничья' : teamName(winner)}
        </button>)}
      </fieldset>}
      {draft && <>
        <div className={layout.outcome}>
          <strong><Symbol name="checkmark" size={20}/>{outcomeName(draft.winner)}.</strong>
          {bounce&&<><p>28 очков — победный порог. Без ответного броска.</p>
            <p>80 фишек каждому участвовавшему игроку победившей команды.</p></>}
        </div>
        <p>Исключено из награждения: {draft.excluded.length}.</p>
        <button type="button" disabled={disabled} onClick={() => setEditingExclusions(!editingExclusions)}>
          Кто не участвовал?
        </button>
        {editingExclusions && <fieldset disabled={disabled}>
          <legend>Исключить из награждения</legend>
          {teams.flatMap(seat => setup.teams[seat]).map(id => <label className={styles.exclusion} key={id}>
            <input type="checkbox" checked={draft.excluded.includes(id)} onChange={event => {
              const excluded = event.currentTarget.checked ? [...draft.excluded, id] : draft.excluded.filter(person => person !== id)
              score({ game_id: gameId, action: 'set_exclusions', excluded })
            }} />{roster.get(id)}
          </label>)}
        </fieldset>}
      </>}
      {control.can_undo_step && <button className={layout.undo} type="button" disabled={disabled}
        onClick={() => score({ game_id: gameId, action: 'undo_step' })}>Отменить последнее действие</button>}
      {liveScoring&&assignments}
    </section>}
    {(participants || showRules || intro || undoable || control.can_finish || resetKind) && <details>
      <summary>{pending ? `Действия турнира · Заявки: ${pending}` : 'Действия турнира'}<Symbol name="chevron" size={14}/></summary>
      <div className={styles.actions}>
        {showRules && <button type="button" disabled={disabled} onClick={() =>
          step({ action: control.rules_until ? 'hide_rules' : 'show_rules' })}>
          {control.rules_until ? 'Закрыть правила на ТВ' : 'Правила на ТВ'}
        </button>}
        {intro && gameId && <button type="button" disabled={disabled} onClick={() => setConfirmation({
          label: 'Пропустить игру', action: { action: 'skip', game_id: gameId },
          title:'Пропустить игру?', message: 'Начислений за эту игру не будет. Турнир продолжится по программе.',
        })}>Пропустить игру</button>}
        {undoable && <button type="button" disabled={disabled} onClick={() => setConfirmation({
          label: 'Отменить результат', action: { action: 'undo_result', result_id: undoable.result_id },
          title:'Отменить результат?', message:'Последний результат вернётся на проверку. Начисления и выплаты будут отменены. Ставки на следующую дуэль, если они есть, вернутся игрокам.',
        })}>Исправить результат</button>}
        {control.can_finish && <button type="button" disabled={disabled} onClick={() => setConfirmation({
          label: 'Завершить турнир', action: {action:'finish'},
          title:'Завершить турнир?', message:'Начнётся награждение по текущим балансам. Вернуться к игре можно только до начала объявления первого занятого места.',
        })}>Завершить турнир</button>}
        {resetKind && activeConfirmation?.action.action!=='reset' && <button className={styles.danger} type="button"
          disabled={disabled} onClick={() => {
            setResetChanged(false)
            setConfirmation({
              label:'Сбросить турнир', action:{action:'reset'}, controlVersion:control.control_version,
              title:`Сбросить ${resetKind==='test'?'тестовый':'основной'} турнир?`,
              message:'Все профили, заявки, ставки и результаты будут удалены. Начнётся новая регистрация в пустом лобби. Ссылки останутся прежними.',
            })
          }}>Сбросить турнир</button>}
        {resetChanged && <p role="alert">Данные обновились. Откройте подтверждение сброса заново.</p>}
      </div>
      {participants}
    </details>}
    <footer className={styles.gameActions}>
      {actionConfirmation || (activeConfirmation ? <Confirmation title={activeConfirmation.title}
        message={activeConfirmation.message} label={activeConfirmation.label} disabled={disabled}
        danger={activeConfirmation.action.action!=='start'} focusCancel={activeConfirmation.action.action==='reset'} confirm={() => {
          step(activeConfirmation.action, activeConfirmation.controlVersion)
          setConfirmation(null)
        }} cancel={()=>setConfirmation(null)}/> : <>
        {start && <button className={styles.primary} type="button" disabled={disabled} onClick={() => setConfirmation({
          label: 'Подтвердить старт', action: { action: 'start' },
          message: 'Начать турнир? После старта новые участники вступают по заявке.',
        })}>Начать турнир</button>}
        {intro && teamGameName && gameId && <button className={styles.primary} type="button" disabled={disabled}
          onClick={() => step({ action: 'start_team', game_id: gameId })}>Начать {teamGameName}</button>}
        {primaryAction}
        {showScoring && control.review_ready && <button className={styles.primary} type="button" disabled={disabled}
          onClick={() => confirm(gameId)}>Подтвердить результат</button>}
        {next && <button className={styles.primary} type="button" disabled={disabled}
          onClick={() => step({ action: 'introduce', game_id: next })}>Следующая игра</button>}
      </>)}
    </footer>
  </>
}

export function playbackDeadline(view: TVView) {
  if (view.current.scene === 'rules') return view.rules_until ? Date.parse(view.rules_until) : null
  if (!view.next) return null
  if (view.current.scene === 'opening') return Date.parse(view.at) + 6000
  if (view.current.scene === 'result' || view.current.scene === 'standings') return Date.parse(view.at) + 5000
  return null
}

export function RumBroadcast({ scene, game, portrait }: { scene: TVScene; game: Game|null; portrait: (face: Face) => ReactNode }) {
  const rouletteRules = <><p>5 розыгрышей. Можно пропустить любой розыгрыш или поставить 10 фишек на один вариант.</p>
    <p>Цвет ×2 · Масть ×4 · Достоинство ×13. Возврат включает ставку.</p></>
  const blackjackRules = <>
    <p>5 раздач. Ставка 10 или 20 фишек. Любую раздачу можно пропустить.</p>
    <p>Цель — приблизиться к 21 без перебора. Возьмите карту или остановитесь.</p>
    <p>Дилер может играть свою руку отдельно от банка. Банк берёт карты, пока очков меньше 17.</p>
    <p>Победа ×2 со ставкой. Ничья при равных очках — возврат ставки. Перебор — проигрыш.</p>
  </>
  const casinoResult=game==='blackjack'?'Блэкджек завершён':game==='card_roulette'?'Карточная рулетка завершена':'Расчёт фишек завершён'
  switch (scene.scene) {
    case 'opening': return <section className={layout.opening}>
      <FestiveHeader/><Ornament kind="divider"/>
      <h2>9 игр · 1 победитель</h2><p>Участников · {scene.count}</p><p>Стартовый баланс · 50 фишек</p>
    </section>
    case 'intro':
    case 'rules': return <section className={layout.rules}>
      <h2>{gameNames[scene.game]}</h2><Ornament kind="divider"/>
      {scene.game === 'rum_pong' && <><p>15 стаканов на сторону. Один бросок за ход, команды чередуются.
        Засчитывается прямое попадание.</p><p>Если начавшая команда первой убрала все стаканы, соперники получают ответный бросок.
        Победа · 40 фишек. Ничья · 20 фишек.</p></>}
      {scene.game === 'internal_timer' && <p>На своём телефоне начните и остановите секундомер.
        Побеждает игрок, чьё время ближе всего к общей цели.</p>}
      {scene.game === 'card_roulette' && rouletteRules}
      {scene.game === 'blackjack' && blackjackRules}
      {scene.game === 'memory' && <MemoryRules/>}
      {scene.game === 'air_hockey' && <AirHockeyRules/>}
      {scene.game === 'bounce_pong' && <BouncePongRules/>}
      {scene.game === 'minesweeper' && <MinesweeperRules/>}
      {scene.game === 'holdem' && <HoldemRules/>}
    </section>
    case 'casino': return <section className={layout.rules}><h2>{gameNames[scene.game]}</h2><Ornament kind="divider"/>
      {scene.game==='card_roulette'&&rouletteRules}
      {scene.game==='blackjack'&&blackjackRules}
      {scene.game==='holdem'&&<>
        {scene.first_actor&&<p>Первый ход в первой раздаче · {scene.first_actor.nickname}</p>}
        <HoldemRules/>
      </>}
    </section>
    case 'teams': {
      const play = scene.scores && 'turns' in scene.scores ? scene.scores : null
      const opening = !play || (play.turns.A === 0 && play.turns.B === 0 &&
        (!('mode' in play) || play.mode === 'regular'))
      return <section className={`${styles.bounceBroadcast} ${layout.teams}`}>
        <div className={layout.field}>
          <h2>{game==='bounce_pong'||game==='minesweeper'?gameNames[game]:gameNames.rum_pong}</h2>
          <p>{opening && `Начинает ${teamInText(scene.starts)}. `}За победу · {scene.award} фишек.</p>
          {game==='bounce_pong'&&scene.scores&&'remaining' in scene.scores&&<BouncePongScoreboard state={scene.scores}/>}
          {game==='minesweeper'&&scene.scores&&'mines_left' in scene.scores&&<MinesweeperScoreboard state={scene.scores}/>}
        </div>
        <div className={layout.lineup}>
          {teams.map(seat => <section key={seat}>
            <h3>{teamName(seat)}</h3><ul>
              {scene.teams[seat].map(member => <li key={member.id}>{portrait(member)}<span>{member.nickname}</span></li>)}
            </ul>
          </section>)}
        </div>
      </section>
    }
    case 'result': return <section className={layout.result}>
      <h2>{scene.outcome==='team'?outcomeName(scene.winning_team??'draw')
        :scene.outcome==='casino'?casinoResult
        :scene.winner?`Победитель · ${scene.winner.nickname}`:'Дуэль завершена без игры'}</h2>
      <ul className={layout.payouts}>
        {scene.awards.map(({ player, delta }) => <li key={player.id}>{portrait(player)}<span>{player.nickname}</span><strong>+{delta}</strong></li>)}
      </ul>
      {scene.bets.length>0&&<ul className={layout.payouts}>
        {scene.bets.map(bet=><li key={bet.bettor.id}>{portrait(bet.bettor)}<span>{bet.bettor.nickname}</span>
          <strong>{bet.net>0?'+':''}{bet.net}</strong></li>)}
      </ul>}
    </section>
    case 'standings': {
      const split = Math.ceil(scene.rows.length / 2)
      return <section className={layout.ranking}>
        <header className={layout.rankingHeader}>
          <h2>Турнирная таблица</h2>
          <p>Место · Фишки · Изменение баланса</p>
        </header>
        <div className={layout.columns}>
          {[scene.rows.slice(0, split), scene.rows.slice(split)].map((rows, index) => <ol role="list" key={index} start={index * split + 1}>
            {rows.map(row => <li key={row.id}>
              <span aria-label={`Место ${row.rank}`}>{String(row.rank).padStart(2,'0')}</span>
              {row.rank_gain ? <span data-direction={Math.sign(row.rank_gain)}
                aria-label={`Изменение места ${row.rank_gain>0?'+':''}${row.rank_gain}`}>
                {`${row.rank_gain > 0 ? '↑' : '↓'}${Math.abs(row.rank_gain)}`}
              </span> : <span aria-hidden="true"/>}
              <span className={layout.rankPortrait}>{portrait(row)}</span>
              <span className={layout.name}>{row.nickname}</span>
              <strong aria-label={`Баланс ${row.balance}`}>{row.balance}</strong>
              <span data-direction={Math.sign(row.delta)} aria-label={`Изменение баланса ${row.delta}`}>{row.delta > 0 ? '+' : ''}{row.delta}</span>
            </li>)}
          </ol>)}
        </div>
      </section>
    }
    default: return null
  }
}
