import type { GameStates, Writes } from '../contracts'
import styles from './views.module.css'

type MinesState = GameStates['minesweeper']
type MineOutcome = Extract<Writes['score_team'],{action:'mine'}>['outcome']
const moves = [
  {outcome:'safe',label:'Безопасно · +1',mine:false},
  {outcome:'explosion',label:'Взрыв · −2',mine:true},
  {outcome:'defused',label:'Разминировано · +2',mine:true},
  {outcome:'false_alarm',label:'Ложная тревога · −1',mine:false},
] as const
const modeName = {regular:'Основная игра',extra:'Дополнительные ходы',mini:'Мини-сапёр'}
const signed = (score:number) => score<0 ? `−${-score}` : String(score)

export function MinesweeperRules() {
  return <>
    <p>У каждой команды своё поле 4 × 4: 16 стаканов и 4 мины. По очереди выбирайте стакан соперника и объявляйте, что делаете:
      открываете его или разминируете. Убирайте открытые стаканы. Сыграйте по 12 ходов.</p>
    <p>Перед ходом можно использовать одну из трёх разведок. Соперник называет число скрытых мин в выбранной строке, столбце или квадрате 2 × 2.</p>
    <p>Безопасно +1 · Взрыв −2 · Разминировано +2 · Ложная тревога −1. При равенстве играйте дополнительные пары ходов.
      Победа · 40 фишек каждому участвовавшему игроку команды.</p>
    <p>Если оба поля закончились при равенстве, сыграйте в Мини-сапёр: по 4 стакана, по одной мине и без разведки.
      Победителя определяйте после двух ходов. При равенстве, если обе мины ещё скрыты, продолжайте на оставшихся стаканах.
      Если обе мины найдены и счёт равный, разложите поля заново и начните с нуля.</p>
  </>
}

export function MinesweeperScoreboard({state,review}: {state:MinesState; review?:boolean}) {
  const decidingPair=state.turns.A===state.turns.B && (state.mode!=='regular'||state.turns.A>=12)
  const ended=review ?? (decidingPair && state.scores.A!==state.scores.B)
  return <div className={styles.minesScoreboard}>
    {state.mode==='mini'&&state.turns.A===0&&state.turns.B===0&&
      <p className={styles.minesSetup}>Поставьте по 4 стакана и спрячьте по одной мине. Счёт с нуля.</p>}
    <div>
      <p>{modeName[state.mode]}</p>
      <p>Счёт · А {signed(state.scores.A)} : {signed(state.scores.B)} Б</p>
      {!ended&&<p>Ходит команда {state.active==='A'?'А':'Б'}.</p>}
    </div>
    <div>
      <p>Ходы · А {state.turns.A} : {state.turns.B} Б{state.mode==='regular'?' (из 12)':''}</p>
      <p>Стаканы · А {state.cups_left.A} : {state.cups_left.B} Б</p>
      {state.mode!=='mini'&&<p>Разведка · А {state.scouts_left.A} : {state.scouts_left.B} Б</p>}
    </div>
  </div>
}

export function MinesweeperTurn({state,disabled,scout,reveal}:{
  state:MinesState; disabled:boolean; scout:()=>void; reveal:(outcome:MineOutcome)=>void
}) {
  const opponent=state.active==='A'?'B':'A'
  const mines=state.mines_left[opponent]
  const safe=state.cups_left[opponent]-mines
  return <>
    {state.mode!=='mini'&&<button type="button" disabled={disabled||state.scouted||state.scouts_left[state.active]===0}
      onClick={scout}>Разведка</button>}
    <fieldset className={styles.outcomes} disabled={disabled}>
      <legend>Результат хода</legend>
      {moves.map(move=><button type="button" key={move.outcome} disabled={move.mine?mines<=0:safe<=0}
        onClick={()=>reveal(move.outcome)}>{move.label}</button>)}
    </fieldset>
  </>
}
