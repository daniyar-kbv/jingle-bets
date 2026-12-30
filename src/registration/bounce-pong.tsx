import type { GameStates, Writes } from '../contracts'
import styles from './views.module.css'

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
  return <div className={styles.bounceScoreboard}>
    <p>Счёт · А {state.scores.A} : {state.scores.B} Б</p>
    {!ended&&<p>Ходит команда {state.active==='A'?'А':'Б'}.</p>}
    <ul role="list" className={styles.bounceCups} aria-label="Стаканы на общем поле">
      {values.map(value=><li key={value}>{labels[value]} · {state.remaining[value]}</li>)}
    </ul>
  </div>
}

export function BouncePongThrow({state,disabled,score}: {state:BounceState; disabled:boolean; score:(points:Points)=>void}) {
  return <fieldset className={styles.outcomes} disabled={disabled}>
    <legend>Результат броска</legend>
    <button type="button" onClick={()=>score(0)}>Промах</button>
    {values.map(value=><button key={value} type="button" disabled={state.remaining[value]===0}
      onClick={()=>score(value)}>{labels[value]}</button>)}
  </fieldset>
}
