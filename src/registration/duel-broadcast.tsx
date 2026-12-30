import type { CSSProperties, ReactNode } from 'react'
import type { Face, PublicBet } from '../contracts'
import styles from './views.module.css'

export function DuelContestants({contestants,bets,portrait,contestantPortraits=true}:{
  contestants:Face[]; bets:PublicBet[]; portrait:(person:Face)=>ReactNode; contestantPortraits?:boolean
}) {
  return <div className={styles.duelGroups}>{contestants.map(person=>{
    const tickets=bets.filter(bet=>bet.pick_id===person.id)
    const sizing={ '--ticket-columns':Math.max(1,Math.ceil(tickets.length/4)) } as CSSProperties
    return <section key={person.id} style={sizing}>
      <h3>{contestantPortraits&&portrait(person)} <span>{person.nickname}</span></h3>
      <ul>{tickets.map(bet=><li key={bet.bettor.id}>
        {portrait(bet.bettor)}<span>{bet.bettor.nickname} · {bet.stake}</span>
      </li>)}</ul>
    </section>
  })}</div>
}
