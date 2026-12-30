import type { TeamPlay } from '../contracts'
import layout from './scoreboards.module.css'
import styles from './views.module.css'

const signed = (value:number) => value < 0 ? '−' + Math.abs(value) : String(value)

export function TeamScore({state,ended}:{state:TeamPlay;ended:boolean}) {
  return <>
    {ended && <strong className={layout.review}>Проверка результата</strong>}
    <div className={styles.srOnly} aria-live="polite" aria-atomic="true">
      <p>Счёт · А {signed(state.scores.A)} : {signed(state.scores.B)} Б</p>
      {!ended && <p>Ходит команда {state.active==='A'?'А':'Б'}.</p>}
    </div>
    <div className={layout.scores}>
      {(['A','B'] as const).map(seat=>{
        const turn = !ended && state.active===seat
        const status = turn?'Ход команды':'Ожидает хода'
        const label = seat==='A'?'Команда А':'Команда Б'
        const value = signed(state.scores[seat])
        return <div key={seat} data-turn={turn} role="group"
          aria-label={[label,value,...(ended ? [] : [status])].join(' · ')}>
          <span>{label}</span>
          <strong>{value}</strong>
          {!ended && <span>{status}</span>}
        </div>
      })}
    </div>
  </>
}
