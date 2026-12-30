import type { CSSProperties, ReactNode } from 'react'
import type { Face, PublicBet } from '../contracts'
import { HangingBall, Ornament } from './branding'
import styles from './duels.module.css'

export function DuelTvFrame({title,phase,facts,children,footer}:{
  title:string; phase?:string; facts?:string[]; children:ReactNode; footer?:ReactNode
}) {
  return <section className={styles.tvFrame}>
    <HangingBall className={styles.ballLeft}/><HangingBall className={styles.ballRight}/>
    <header className={styles.tvHeading}>
      <h1><Ornament kind="star"/>{title}<Ornament kind="star"/></h1>
      {(phase||facts?.length) && <div className={styles.tvSummary}>
        {phase && <h2>{phase}</h2>}{facts?.map(fact=><span key={fact}>{fact}</span>)}
      </div>}
    </header>
    {children}{footer}
  </section>
}

export function DuelContestants({contestants,bets,portrait,compact=false}:{
  contestants:Face[]; bets:PublicBet[]; portrait:(person:Face)=>ReactNode; compact?:boolean
}) {
  const trio=contestants.length===3
  const rowsPerColumn=compact?5:trio?6:8
  return <div className={styles.ticketGroups} data-compact={compact||undefined}>{contestants.map((person,index)=>{
    const tickets=bets.filter(bet=>bet.pick_id===person.id)
    const expanded=trio && tickets.length>rowsPerColumn && tickets.length===bets.length
    const sizing={ '--ticket-columns':Math.max(1,Math.ceil(tickets.length/rowsPerColumn)) } as CSSProperties
    return <section key={person.id} style={sizing} data-expanded={expanded||undefined}>
      <header>
        {portrait(person)}
        <div><h3>{trio&&<span aria-hidden="true">{['А','Б','В'][index]} · </span>}{person.nickname}</h3>
          <p>{tickets.length ? `Ставок · ${tickets.length} · суммы в фишках` : 'Нет ставок'}</p></div>
      </header>
      <ul role="list" aria-label={`Ставки на ${person.nickname}`}>{tickets.map(bet=><li key={bet.bettor.id}>
        {portrait(bet.bettor)}<span>{bet.bettor.nickname}</span><strong>{bet.stake}</strong>
      </li>)}</ul>
    </section>
  })}</div>
}
