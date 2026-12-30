import type { GameStates, Writes } from '../contracts'
import styles from './views.module.css'
import { TeamScore } from './team-score'
import layout from './scoreboards.module.css'

type BounceState = GameStates['bounce_pong']
type Points = Extract<Writes['score_team'],{action:'throw'}>['points']
const values = [1,2,3,5] as const
const labels = {1:'1 очко',2:'2 очка',3:'3 очка',5:'5 очков'}

export function BouncePongRules() {
  return <>
    <p>Одно общее поле, 20 стаканов. Четыре ряда по пять, от ближнего к дальнему на 1, 2, 3 и 5 очков.</p>
    <p>Бросайте по очереди с одной стороны. Команды сами меняют бросающих. Цельтесь в любой оставшийся стакан.
      Для попадания нужен ровно один отскок от стола. Уберите стакан, в который попали. Промах передаёт ход.</p>
    <p>Первая команда, набравшая 28 очков или больше, сразу побеждает без ответного броска.
      Победа · 80 фишек каждому участвовавшему игроку команды.</p>
  </>
}

export function BouncePongScoreboard({state}: {state:BounceState}) {
  const ended=state.scores.A>=28||state.scores.B>=28
  return <div className={layout.board}>
    <TeamScore state={state} ended={ended}/>
    <h3>Общее поле</h3>
    <p>Осталось стаканов</p>
    <ul role="list" className={`${styles.bounceCups} ${layout.cups}`} aria-label="Стаканы на общем поле">
      {values.map(value=><li key={value}>
        <span className={styles.srOnly}>{labels[value]} · {state.remaining[value]}</span>
        <span aria-hidden="true">{labels[value]}</span>
        <strong aria-hidden="true">{state.remaining[value]}</strong>
      </li>)}
    </ul>
  </div>
}

export function BouncePongThrow({state,disabled,score}: {state:BounceState; disabled:boolean; score:(points:Points)=>void}) {
  const empty=values.filter(value=>!state.remaining[value])
  return <fieldset className={layout.throws} disabled={disabled}>
    <legend>Результат броска</legend>
    <div role="group" aria-label="Очки за попадание">{values.map(value=><button key={value} type="button" aria-label={labels[value]}
      disabled={!state.remaining[value]} onClick={()=>score(value)}>+{value}</button>)}</div>
    {empty.length>0 && <p>Стаканов на {empty.map(value=>labels[value]).join(', ')} больше нет.</p>}
    <button type="button" onClick={()=>score(0)}>Промах</button>
  </fieldset>
}
