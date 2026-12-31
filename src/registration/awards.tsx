import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import type { Face, Finish, MyView, TVScene, Writes } from '../contracts'
import type { PlayerApi } from './api'
import styles from './views.module.css'
import { Ornament } from './branding'
import { FestiveHeader } from './festive-header'
import { Symbol } from './symbol'
import fields from './casino.module.css'
import layout from './scoreboards.module.css'

export const awardRevealMs=10_000
const podiumMs=15_000
type AwardPayload<T> = T extends object ? Omit<T,'tournament_id'|'operation_id'|'control_version'> : never
export type AwardAction=AwardPayload<Writes['award_step']>
type Publish=Extract<Writes['award_step'],{action:'publish'}>
type Place=1|2|3

export function useAwardPublication(view:MyView|null,enabled:boolean,send:PlayerApi['award'],reconcile:()=>Promise<void>) {
  const [retry,setRetry]=useState(0)
  const delivery=useRef<{ceremony:string; request:Publish; accepted:boolean}|null>(null)
  const finish=view?.control?.finish
  const tournament=view?.tournament_id
  const version=view?.control?.control_version
  const entered=view?.phase==='awards'&&finish?.step==='first'?finish.entered_at:null

  useEffect(()=>{
    if(!entered||!tournament||version===undefined||!enabled) return
    const ceremony=`${tournament}:${entered}`
    if(delivery.current?.ceremony===ceremony&&delivery.current.accepted) return
    const at=Date.parse(entered)+awardRevealMs+podiumMs
    let disposed=false
    const timer=window.setTimeout(async()=>{
      if(!navigator.onLine) return
      if(delivery.current?.ceremony!==ceremony||delivery.current.request.control_version!==version) {
        delivery.current={ceremony,accepted:false,request:{tournament_id:tournament,action:'publish',
          operation_id:crypto.randomUUID(),control_version:version}}
      }
      const attempt=delivery.current
      try {
        attempt.accepted=(await send(attempt.request)).ok
      } catch {
        // Keep the same operation available until an authorized read reconciles the outcome.
      }
      await reconcile()
      if(!disposed&&!attempt.accepted) setRetry(value=>value+1)
    },Math.max(retry?1000:0,at-Date.now()))
    return ()=>{disposed=true;window.clearTimeout(timer)}
  },[entered,tournament,version,enabled,send,reconcile,retry])
}

const formatLength=(length:number)=>String(length).replace('.',',')

function LengthInput({label,button,disabled,min,submit}:{
  label:string; button:string; disabled:boolean; min:number; submit:(length:number)=>void
}) {
  const [input,setInput]=useState('')
  const length=Number(input.replace(',','.'))
  const valid=/^[0-9]+([,.][0-9])?$/.test(input)&&Number.isFinite(length)&&length>=min
  const invalid=input!==''&&!valid
  const hint=useId()
  function onSubmit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if(valid&&!disabled) submit(length)
  }
  return <form className={fields.numberForm} onSubmit={onSubmit}>
    <label>{label}<span>
      <input type="text" inputMode="decimal" value={input} disabled={disabled} placeholder="Введите длину"
        aria-invalid={invalid} aria-describedby={invalid?hint:undefined} onChange={event=>setInput(event.currentTarget.value)}/>
      {invalid&&<Symbol name="warning" size={18}/>}
    </span></label>
    {invalid&&<p id={hint} role="alert">Укажите длину в сантиметрах с точностью до миллиметра.</p>}
    <button className={styles.primary} type="submit" disabled={disabled||!valid}>{button}</button>
  </form>
}

function TiebreakControls({finish,disabled,name,act}:{
  finish:Finish; disabled:boolean; name:(id:string)=>string; act:(fields:AwardAction)=>void
}) {
  const [selected,setSelected]=useState<string|null>(null)
  const [measurement,setMeasurement]=useState<{playerId:string; length:number}|null>(null)
  const tie=finish.tie
  const fixed=Object.values(finish.fixed_places)
  const place=tie?.place??([1,2,3] as const).find(position=>!finish.fixed_places[position])
  const balance=place?finish.ordered[place-1]?.balance:undefined
  const waiting=tie?.contenders.filter(id=>tie.measurements_cm[id]===undefined)??[]
  const initial=finish.ordered.filter(row=>row.balance===balance&&!fixed.includes(row.player_id)).map(row=>row.player_id)
  const measured=tie?.contenders.filter(id=>tie.measurements_cm[id]!==undefined)??[]
  const error=(id:string)=>tie?Math.abs(Math.round(tie.measurements_cm[id]!*10)-Math.round(tie.target_cm*10)):0
  const best=Math.min(...measured.map(error))
  const next=tie?measured.filter(id=>error(id)===best):initial
  const playerId=selected&&waiting.includes(selected)?selected:waiting[0]

  return <section className={layout.tiebreak} aria-label="Разрешение ничьей">
    <h2>Ничья за {place}-е место</h2>
    {tie&&<>
      <p>Цель · {formatLength(tie.target_cm)} см</p>
      {measured.length>0&&<ul>{measured.map(id=><li key={id}>
        {name(id)} · {formatLength(tie.measurements_cm[id]!)} см · погрешность {formatLength(error(id)/10)} см
      </li>)}</ul>}
    </>}
    {waiting.length===0?<>
      <p>Претенденты · {next.map(name).join(', ')}</p>
      <LengthInput key={tie?.target_cm??'first-target'} label="Цель, см" button={tie?'Задать новую цель':'Задать цель'}
        disabled={disabled} min={0.1} submit={target_cm=>act({action:'target',target_cm})}/>
    </>:<>
      <label>Игрок <select disabled={disabled||!!measurement} value={playerId??''} onChange={event=>setSelected(event.currentTarget.value)}>
        {waiting.map(id=><option key={id} value={id}>{name(id)}</option>)}
      </select></label>
      {measurement?<div className={styles.confirmation}>
        <p>{name(measurement.playerId)} · {formatLength(measurement.length)} см</p>
        <button type="button" className={styles.primary} disabled={disabled} onClick={()=>{
          act({action:'measure',player_id:measurement.playerId,length_cm:measurement.length})
          setMeasurement(null)
        }}>Подтвердить замер</button>
        <button type="button" onClick={()=>setMeasurement(null)}>Отмена</button>
      </div>:playerId&&<LengthInput key={playerId} label={`Длина · ${name(playerId)}`} button="Проверить замер"
        disabled={disabled} min={0} submit={length=>setMeasurement({playerId,length})}/>}
    </>}
  </section>
}

export function AwardsOrganizer({view,disabled,act,reopen}:{view:MyView; disabled:boolean;
  act:(fields:AwardAction)=>void; reopen:()=>void
}) {
  const finish=view.control?.finish
  const [clock,setClock]=useState(Date.now)
  const next=finish?.step==='ready'?Math.min(3,finish.ordered.length) as Place
    :finish?.step==='third'?2:finish?.step==='second'?1:null
  const waitingUntil=finish&&(finish.step==='third'||finish.step==='second')?Date.parse(finish.entered_at)+awardRevealMs:null
  useEffect(()=>{
    if(waitingUntil===null || waitingUntil<=Date.now()) return
    const timer=window.setTimeout(()=>setClock(Date.now()),waitingUntil-Date.now()+25)
    return ()=>window.clearTimeout(timer)
  },[waitingUntil])
  if(!finish) return null
  const roster=new Map(view.control?.roster.map(member=>[member.id,member.nickname]))
  const name=(id:string)=>roster.get(id)??'Игрок'
  const started=view.phase==='awards'
  return <section className={layout.finish} aria-label="Завершение турнира">
    {started&&finish.step==='ties'&&<TiebreakControls key={`${finish.tie?.place}:${finish.tie?.target_cm}`}
      finish={finish} disabled={disabled} name={name} act={act}/>}
    <h2>Турнирная таблица</h2>
    <ul>{finish.ordered.map(row=><li key={row.player_id}>{row.rank} · {name(row.player_id)} · {row.balance} фишек</li>)}</ul>
    {started&&<div className={styles.actions}>
      {(finish.step==='ready'||finish.step==='ties')&&<button type="button" disabled={disabled} onClick={reopen}>Продолжить турнир</button>}
      {next!==null&&finish.fixed_places[next]&&<button type="button" className={styles.primary}
        disabled={disabled||(waitingUntil!==null&&waitingUntil>Math.max(clock,Date.now()))}
        onClick={()=>act({action:'reveal',place:next})}>Объявить {next}-е место</button>}
    </div>}
  </section>
}

export function AwardsBroadcast({scene,at,portrait}:{scene:Extract<TVScene,{scene:'awards'}>;at:string;portrait:(player:Face)=>ReactNode}) {
  const heading=scene.step==='podium'?'Пьедестал':scene.revealed.length?'Награждение':'Подводим итоги'
  const elapsed=Math.max(0,Date.now()-Date.parse(at))
  return <section className={layout.ceremony}>
    <FestiveHeader/>
    <h2>{heading}</h2>
    <Ornament kind="divider"/>
    {scene.revealed.length>0&&<ul key={scene.step} aria-label="Объявленные места" className={layout.podium} style={{animationDelay:`-${elapsed}ms`}}>
      {scene.revealed.map(({player,place})=><li key={place} data-place={place}>
        <strong>{place}-е место</strong>{portrait(player)}<span>{player.nickname}</span>
      </li>)}
    </ul>}
  </section>
}
