import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import type { Ack, Face, MyTask, MyView, Reply, Stake, TVScene, Writes } from '../contracts'
import styles from './views.module.css'
import { MemoryPlaces } from './memory'
import { AirHockeyControls } from './air-hockey'
import { DuelContestants } from './duel-broadcast'

type Payload<T> = T extends object ? Omit<T, 'tournament_id' | 'operation_id' | 'control_version'> : never
export type DuelAction = Payload<Writes['duel_step']>
export type BetAction = Payload<Writes['write_bet']>
type TimerTask = Extract<MyTask, {kind:'timer'}>
type PendingStop = {
  request: Writes['submit_timer']
  phase: 'send' | 'checking' | 'manual'
  automaticRetry: boolean
}

export function Stopwatch({task, enabled, online, tournament, playerId, stop, reconcile}: {
  task:TimerTask; enabled:boolean; online:boolean; tournament:string; playerId:string
  stop:(request:Writes['submit_timer'])=>Promise<Reply<Ack>>; reconcile:()=>Promise<void>
}) {
  const marker = `jingle-timer:${tournament}:${playerId}:${task.duel_id}:${task.attempt_no}`
  const [started,setStarted] = useState<number|null>(null)
  const [pending,setPending] = useState<PendingStop|null>(null)
  const [submitted,setSubmitted] = useState(false)
  const [lost,setLost] = useState(()=>sessionStorage.getItem(marker)==='started')
  const posting = useRef(false)

  useEffect(()=>{
    if (task.mine_submitted) {
      sessionStorage.removeItem(marker)
      setPending(null)
    }
  },[marker,task.mine_submitted])

  useEffect(()=>{
    if (!online || !navigator.onLine || pending?.phase!=='send' || posting.current || task.mine_submitted) return
    if (!task.can_start || pending.request.duel_id!==task.duel_id || pending.request.attempt_no!==task.attempt_no) return
    posting.current=true
    void (async()=>{
      try {
        const result = await stop(pending.request)
        setPending(null)
        sessionStorage.removeItem(marker)
        if (result.ok) setSubmitted(true)
        else setLost(true)
        await reconcile()
      } catch {
        setPending({...pending,phase:'checking'})
        await reconcile()
        setPending(current=>current && {...pending,phase:pending.automaticRetry?'send':'manual',automaticRetry:false})
      } finally {
        posting.current=false
      }
    })()
  },[online,pending,task,stop,marker,reconcile])

  if (started!==null) return <section className={styles.activeStop}>
    <button type="button" className={styles.primary} onClick={()=>{
      setPending({phase:'send',automaticRetry:true,request:{
        tournament_id:tournament,operation_id:crypto.randomUUID(),duel_id:task.duel_id,
        attempt_no:task.attempt_no,elapsed_cs:Math.round((performance.now()-started)/10),
      }})
      setStarted(null)
    }}>СТОП</button>
  </section>
  if (task.mine_submitted || submitted) return <p>Ожидаем завершения замеров.</p>
  if (pending?.phase==='manual') return <div className={styles.notice}>
    <p>Ответ не получен. Запрос можно повторить.</p>
    <button type="button" disabled={!enabled||!task.can_start} onClick={()=>{
      setPending({...pending,phase:'checking'})
      void reconcile().then(()=>setPending(current=>current && {...pending,phase:'send'}))
    }}>Повторить запрос</button>
  </div>
  if (pending) return <p>{online ? 'Ожидаем завершения замеров.' : 'Замер сохранён до восстановления связи.'}</p>
  if (lost) return <p>Замер прерван. Попросите организатора перезапустить вашу попытку.</p>
  return <section>
    <p className={styles.target}>Цель · {task.target_s} с</p>
    <button className={styles.primary} type="button" disabled={!enabled||!task.can_start} onClick={()=>{
      sessionStorage.setItem(marker,'started')
      setStarted(performance.now())
    }}>СТАРТ</button>
  </section>
}

export function SpectatorBet({task,balance,disabled,write,portrait}:{
  task:Extract<MyTask,{kind:'bet'}>; balance:number; disabled:boolean
  write:(action:BetAction)=>void; portrait:(face:Face)=>ReactNode
}) {
  const [pick,setPick] = useState(task.ticket?.pick_id??'')
  const [stake,setStake] = useState<Stake|null>(task.ticket?.stake??null)
  const editable=task.editable&&!disabled
  const ticketPick=task.choices.find(face=>face.id===task.ticket?.pick_id)
  const multiplier=task.ticket?.multiplier??(task.choices.length===3?3:2)
  const request={duel_id:task.duel_id,window_no:task.window_no,bet_version:task.version}
  return <section aria-label="Ставка на дуэль">
    {task.ticket && <p>Ваша ставка · {ticketPick?.nickname??'Выбранный игрок'} · {task.ticket.stake} фишек
      {task.ticket.status==='locked'?' · Принята':''}</p>}
    {task.editable && <>
      <fieldset className={`${styles.outcomes} ${styles.betCandidates}`} data-layout={task.choices.length===3?'trio':'pair'} disabled={!editable}>
        <legend>Выберите победителя</legend>
        {task.choices.map(face=><button className={styles.betChoice} type="button" key={face.id} aria-pressed={pick===face.id}
          onClick={()=>setPick(face.id)}>{portrait(face)}<span className={styles.betNickname}>{face.nickname}</span></button>)}
      </fieldset>
      <fieldset className={styles.outcomes} disabled={!editable}>
        <legend>Размер ставки</legend>
        {task.stakes.map(value=><button type="button" key={value} aria-pressed={stake===value}
          disabled={value>balance+(task.ticket?.stake??0)} onClick={()=>setStake(value)}>{value}</button>)}
      </fieldset>
      {stake!==null && <p>При победе · +{stake*(multiplier-1)} фишек. Возврат со ставкой · {stake*multiplier}.</p>}
      <div className={styles.actions}>
        <button type="button" className={styles.primary} disabled={!editable||!stake||!task.choices.some(face=>face.id===pick)}
          onClick={()=>{if(stake) write({...request,action:'set',pick_id:pick,stake})}}>
          {task.ticket?'Подтвердить изменение':'Подтвердить ставку'}{stake? ` · ${stake}`:''}
        </button>
        {task.ticket && <button type="button" disabled={!editable} onClick={()=>write({...request,action:'cancel'})}>Отменить ставку</button>}
      </div>
    </>}
  </section>
}

function OutstandingBets({ids,name}:{ids:string[]; name:(id:string)=>string}) {
  const [expanded,setExpanded]=useState(false)
  const listId=useId()
  return <>
    <button type="button" aria-expanded={expanded} aria-controls={listId}
      onClick={()=>setExpanded(!expanded)}>Кто ещё не поставил</button>
    <div id={listId} hidden={!expanded}>
      {expanded&&<ul className={styles.outstandingBets} aria-label="Ещё не поставили" tabIndex={0}>
        {ids.map(id=><li key={id}>{name(id)}</li>)}
      </ul>}
    </div>
  </>
}

export function DuelOrganizer({view,disabled,act,showSchedule,confirm}:{
  view:MyView; disabled:boolean; act:(action:DuelAction)=>void; showSchedule:(game:string)=>void; confirm:(duel:string)=>void
}) {
  const [absence,setAbsence] = useState<string[]|null>(null)
  const [restart,setRestart] = useState<string|null>(null)
  const control=view.control
  if(!control||!view.game_id||(view.game!=='internal_timer'&&view.game!=='memory'&&view.game!=='air_hockey')) return null
  const memory=view.game==='memory'
  const timer=view.game==='internal_timer'
  const game_id=view.game_id
  const active=view.duel_id
  const status=control.duel_status
  const next=control.next_duel_id
  const lookup=(id:string)=>control.roster.find(person=>person.id===id)?.nickname??'Игрок'
  const target=active&&status!=='settled'?active:next
  const canChange=!!target&&(status===null||status==='queued'||status==='betting_open'||status==='locked'||status==='settled'
    ||(status==='review' && !!control.draft && ['forfeit','absent'].includes(control.draft.type)))
  const lastGroup=control.schedule.at(-1)
  const isLastGroup=lastGroup?.length===control.assigned.length&&control.assigned.every(id=>lastGroup.includes(id))
  const canPostpone=canChange&&status!=='review'&&!!lastGroup&&!isLastGroup
  const running=!!active&&(status==='playing'||status==='review')&&control.active_play&&'contenders' in control.active_play
    ?control.active_play:null
  const rulesCorrection=control.draft?.type==='forfeit'||control.draft?.type==='absent'
  const starts=control.active_play&&'starts' in control.active_play?control.active_play.starts:null
  const hockey=view.game==='air_hockey'&&control.active_play&&'matches' in control.active_play?control.active_play:null
  const places=control.draft?.type==='played'?control.draft.places:[]
  return <section aria-label="Управление дуэлью">
    {active&&status==='betting_open'&&control.response&&<div className={styles.bettingControls}>
      <p>Ставки · {control.response.confirmed} из {control.response.eligible}</p>
      {control.response.outstanding.length>0&&<OutstandingBets ids={control.response.outstanding} name={lookup}/>}
    </div>}
    {control.timer_results && <ul>{control.timer_results.map(row=><li key={row.player_id}>
      {lookup(row.player_id)} · {(row.elapsed_cs/100).toFixed(2)} с
    </li>)}</ul>}
    {timer&&control.draft?.type==='played'&&<ol>{[...control.draft.places].sort((a,b)=>a.place-b.place)
      .map(place=><li key={place.player_id}>{lookup(place.player_id)}</li>)}</ol>}
    {canChange&& <div className={styles.actions}>
      <button type="button" disabled={disabled} onClick={()=>setAbsence(control.available)}>Игрок отсутствует</button>
      {canPostpone&&<button type="button" disabled={disabled}
        onClick={()=>act({game_id,duel_id:target,action:'postpone'})}>Перенести дуэль</button>}
    </div>}
    {canChange&&absence&&<fieldset disabled={disabled}>
      <legend>Кто может сыграть?</legend>
      {control.assigned.map(id=><label className={styles.exclusion} key={id}><input type="checkbox" checked={absence.includes(id)}
        onChange={e=>setAbsence(e.currentTarget.checked?[...absence,id]:absence.filter(value=>value!==id))}/>{lookup(id)}</label>)}
      <button type="button" onClick={()=>{
        act({game_id,duel_id:target,action:'availability',available_ids:absence,confirm_no_play:absence.length<2})
        setAbsence(null)
      }}>{absence.length<2?'Подтвердить результат без игры':'Сохранить состав'}</button>
      <button type="button" onClick={()=>setAbsence(null)}>Отмена</button>
    </fieldset>}
    {running&&active&&<details><summary>Перезапуск попытки</summary>
      {running.contenders.map(id=><button type="button" disabled={disabled} key={id} onClick={()=>setRestart(id)}>{lookup(id)}</button>)}
      {restart&&<><p>Перезапустить попытку игрока {lookup(restart)}?</p>
        <button type="button" disabled={disabled} onClick={()=>{
          act({game_id,duel_id:active,action:'restart_timer',player_id:restart});setRestart(null)
        }}>Подтвердить перезапуск</button><button type="button" onClick={()=>setRestart(null)}>Отмена</button></>}
    </details>}
    {memory&&active&&starts&&!rulesCorrection&&<>
      <p>Начинает · {lookup(starts)}</p>
      <MemoryPlaces key={JSON.stringify(places)} available={control.available} initial={places}
        disabled={disabled} canUndo={control.can_undo_step} name={lookup}
        save={places=>act({game_id,duel_id:active,action:'memory_result',places})}
        undo={()=>act({game_id,duel_id:active,action:'undo_step'})} confirm={()=>confirm(active)}/>
    </>}
    {hockey&&active&&!rulesCorrection&&<AirHockeyControls matches={hockey.matches} places={places} playing={status==='playing'}
      lineup={control.assigned.filter(id=>control.available.includes(id))} name={lookup} disabled={disabled}
      canUndo={control.can_undo_step} win={winner=>act({game_id,duel_id:active,action:'hockey_win',winner})}
      undo={()=>act({game_id,duel_id:active,action:'undo_step'})}
      replay={()=>act({game_id,duel_id:active,action:'start'})} confirm={()=>confirm(active)}/>}
    <div className={styles.actions}>
      {view.status==='intro'&&control.can_skip&&!control.schedule.length&&<button className={styles.primary} type="button" disabled={disabled}
        onClick={()=>showSchedule(game_id)}>Показать расписание</button>}
      {next&&(!status||status==='settled')&&<button className={styles.primary} type="button" disabled={disabled}
        onClick={()=>act({game_id,duel_id:next,action:'advance'})}>Следующая дуэль</button>}
      {active&&status==='locked'&&<button className={styles.primary} type="button" disabled={disabled}
        onClick={()=>act({game_id,duel_id:active,action:'start'})}>Начать дуэль</button>}
      {timer&&active&&status==='review'&&!rulesCorrection&&(control.review_ready
        ?<button className={styles.primary} type="button" disabled={disabled} onClick={()=>confirm(active)}>Подтвердить результат</button>
        :<button className={styles.primary} type="button" disabled={disabled}
          onClick={()=>act({game_id,duel_id:active,action:'start'})}>Начать переигровку</button>)}
    </div>
  </section>
}

export function TimerBroadcast({scene,portrait}:{scene:TVScene;portrait:(face:Face)=>ReactNode}) {
  const name=(person:Face)=><>{portrait(person)}<span>{person.nickname}</span></>
  switch(scene.scene){
    case 'schedule': return <section className={styles.broadcast}><h2>Расписание дуэлей</h2>
      <ol className={styles.duelSchedule}>{scene.groups.map((group,i)=><li key={group.map(member=>member.id).join('/')}>
        <strong>{i+1}</strong>{group.map(person=><span key={person.id}>{name(person)}</span>)}
      </li>)}</ol></section>
    case 'betting': return <section className={styles.broadcast}><h2>Ставки открыты</h2>
      <p>Подтверждено · {scene.confirmed}. Награда · {scene.award} фишек. Возврат · ×{scene.multiplier}.</p>
      <ul className={styles.duelFaces}>{scene.choices.map(person=><li key={person.id}>{name(person)}<strong>{person.balance}</strong></li>)}</ul>
    </section>
    case 'locked': return <section className={styles.broadcast}><h2>Ставки закрыты</h2>
      <DuelContestants contestants={scene.choices} bets={scene.bets} portrait={portrait} contestantPortraits={false}/>
    </section>
    case 'timer': return <section className={styles.broadcast}><h2>Внутренний таймер</h2>
      <p className={styles.target}>Цель · {scene.target_s} с</p>
      <ul className={styles.duelFaces}>{scene.contestants.map(person=><li key={person.id}>{name(person)}</li>)}</ul>
    </section>
    case 'timer_results': return <section className={styles.broadcast}><h2>Результаты замеров</h2>
      <ul className={styles.duelFaces}>{scene.readings.map(row=><li key={row.player.id}>{name(row.player)}
        <span>Время · {(row.elapsed_cs/100).toFixed(2)} с. Ошибка · {(row.error_cs/100).toFixed(2)} с.</span>
      </li>)}</ul></section>
    default:return null
  }
}
