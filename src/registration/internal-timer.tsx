import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Symbol } from './symbol'
import type { Ack, Face, MyTask, MyView, Reply, Stake, TVScene, Writes } from '../contracts'
import { Logo } from './branding'
import styles from './views.module.css'
import layout from './duels.module.css'
import { MemoryPlaces } from './memory'
import { AirHockeyControls } from './air-hockey'
import { DuelContestants, DuelTvFrame } from './duel-broadcast'
import { revealPanel } from './reveal-panel'
import { RequestProgress, RequestStatus } from './request-progress'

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
  if (task.mine_submitted || submitted) return <p className={styles.success} role="status">
    <Symbol name="checkmark" size={16}/>Замер принят. Результаты — на ТВ.
  </p>
  if (pending?.phase==='manual') return <div className={styles.notice}>
    <p>Ответ не получен. Запрос можно повторить.</p>
    <button type="button" disabled={!enabled||!task.can_start} onClick={()=>{
      setPending({...pending,phase:'checking'})
      void reconcile().then(()=>setPending(current=>current && {...pending,phase:'send'}))
    }}>Повторить запрос</button>
  </div>
  if (pending) return <p>{online ? 'Ожидаем завершения замеров.' : 'Замер сохранён до восстановления связи.'}</p>
  if (lost) return <p>Замер прерван. Попросите организатора перезапустить вашу попытку.</p>
  return <section className={layout.phoneTimer} aria-label="Замер времени">
    <p>Цель · {task.target_s} с</p>
    <button className={styles.primary} type="button" disabled={!enabled||!task.can_start} onClick={()=>{
      sessionStorage.setItem(marker,'started')
      setStarted(performance.now())
    }}>СТАРТ</button>
  </section>
}

function BetFigures({amount,multiplier,preview}: {amount:number;multiplier:number;preview?:boolean}) {
  return <>
    <dl className={preview?styles.betPreview:undefined}>
      <div><dt>Коэффициент</dt><dd>×{multiplier}</dd></div>
      <div><dt>Чистый выигрыш</dt><dd className={styles.positive}>+{amount*(multiplier-1)}</dd></div>
      <div><dt>Выплата со ставкой</dt><dd className={styles.grossPayout}>{amount*multiplier}</dd></div>
    </dl>
    <p className={styles.betCondition}>При верном выборе</p>
  </>
}

export function SpectatorBet({task,balance,title,guideButton,disabled,write,portrait,pending,secondaryAction}:{
  guideButton?:ReactNode
  pending?: BetAction['action']
  secondaryAction?:boolean
  task:Extract<MyTask,{kind:'bet'}>; balance:number; title:string; disabled:boolean
  write:(action:BetAction)=>void; portrait:(face:Face)=>ReactNode
}) {
  const [pick,setPick] = useState(task.ticket?.pick_id??'')
  const [stake,setStake] = useState<Stake|null>(task.ticket?.stake??null)
  const [editing,setEditing] = useState(false)
  const editable=task.editable&&!disabled
  const showEditor=task.editable&&(!task.ticket||editing)
  const showTicketActions=task.editable&&!!task.ticket&&!editing
  const unchanged=!!task.ticket&&pick===task.ticket.pick_id&&stake===task.ticket.stake
  const ticketPick=task.choices.find(face=>face.id===task.ticket?.pick_id)
  const multiplier=task.ticket?.multiplier??(task.choices.length===3?3:2)
  const request={duel_id:task.duel_id,window_no:task.window_no,bet_version:task.version}
  return <section className={task.editable?styles.betPanel:undefined} aria-label="Ставка на дуэль">
    {task.editable && <header className={styles.betHeading} data-with-guide={guideButton?true:undefined}>
      <h1>{title}</h1>{guideButton}<p>Ставки открыты</p><Logo variant="mark" decorative/>
    </header>}
    {(pending==='set'&&!showEditor||pending==='cancel'&&!showTicketActions) && <RequestStatus/>}
    {task.ticket && <div className={styles.betTicket} data-locked={task.ticket.status==='locked'||undefined}>
      <p>{task.ticket.status==='locked'
        ? <><Symbol name="lock" size={18}/>Ставки закрыты</>
        : <><Symbol name="checkmark" size={18}/>Ставка принята</>}</p>
      <dl>
        <div><dt>{ticketPick?.nickname??'Выбранный игрок'}</dt><dd>{task.ticket.stake} фишек</dd></div>
      </dl>
      <BetFigures amount={task.ticket.stake} multiplier={task.ticket.multiplier}/>
    </div>}
    {showTicketActions && <div className={styles.ticketActions}>
      <button type="button" className={styles.betSecondary} disabled={!editable} onClick={()=>setEditing(true)}>Изменить</button>
      <button type="button" className={styles.textAction} aria-live="polite" disabled={!editable} onClick={()=>write({...request,action:'cancel'})}>
        {pending==='cancel'?<RequestProgress action="cancel"/>:'Отменить ставку'}</button>
    </div>}
    {showEditor && <>
      <fieldset className={styles.choices} data-layout={task.choices.length===3?'trio':'pair'} disabled={!editable}>
        <legend className={styles.srOnly}>Выберите победителя</legend>
        <div className={styles.betCandidates}>{task.choices.map(face=><button className={styles.betChoice} type="button"
          key={face.id} aria-label={face.nickname} aria-pressed={pick===face.id} onClick={()=>setPick(face.id)}>
          {portrait(face)}
          <span className={styles.betChoiceText}>
            <span className={styles.betNickname}>{face.nickname}</span>
            <span className={styles.betChoiceState} aria-hidden="true">
              {pick===face.id ? <><Symbol name="checkmark" size={16}/>Выбран</> : 'Выбрать игрока'}
            </span>
          </span>
        </button>)}</div>
      </fieldset>
      <fieldset className={styles.choices} disabled={!editable}>
        <legend className={styles.stakeLabel}>Сумма ставки</legend>
        <div className={styles.stakes} data-options={task.stakes.length}>
          {task.stakes.map(value=><button type="button" key={value} aria-pressed={stake===value}
            disabled={value>balance+(task.ticket?.stake??0)} onClick={()=>setStake(value)}>
            {value}{stake===value && <Symbol name="checkmark" size={14}/>}
          </button>)}
        </div>
      </fieldset>
      {stake!==null && (!task.ticket||stake!==task.ticket.stake||pick!==task.ticket.pick_id) &&
        <BetFigures preview amount={stake} multiplier={multiplier}/>}
      <div className={styles.betActions}>
        <button type="button" aria-live="polite" className={secondaryAction?styles.betSecondary:styles.primary} disabled={!editable||unchanged||!stake||!task.choices.some(face=>face.id===pick)}
          onClick={()=>{if(stake) write({...request,action:'set',pick_id:pick,stake})}}>
          {pending==='set'?<RequestProgress action="set"/>
            : task.ticket?'Подтвердить изменение':stake?`Поставить ${stake} фишек`:'Подтвердить ставку'}
        </button>
        {task.ticket && <button type="button" className={styles.textAction} disabled={disabled} onClick={()=>{
          setPick(task.ticket?.pick_id??'')
          setStake(task.ticket?.stake??null)
          setEditing(false)
        }}>Отмена</button>}
      </div>
    </>}
  </section>
}

function OutstandingBets({ids,name}:{ids:string[]; name:(id:string)=>string}) {
  const [expanded,setExpanded]=useState(false)
  const listId=useId()
  return <>
    <button type="button" className={styles.outstandingToggle} aria-expanded={expanded} aria-controls={listId}
      onClick={()=>setExpanded(!expanded)}>Кто ещё не поставил<span aria-hidden="true" className={styles.outstandingCount}>{ids.length}</span><Symbol name="chevron" down size={14}/></button>
    <div className={styles.outstandingPanel} ref={expanded?revealPanel:undefined} id={listId} hidden={!expanded}>
      {expanded&&<ul className={styles.outstandingBets} role="list" aria-label="Ещё не поставили" tabIndex={0}>
        {ids.map(id=><li key={id}>{name(id)}</li>)}
      </ul>}
    </div>
  </>
}

export function DuelOrganizer({view,disabled,act,showSchedule,confirm,actionSlot}:{
  view:MyView; disabled:boolean; act:(action:DuelAction)=>void; showSchedule:(game:string)=>void; confirm:(duel:string)=>void;
  actionSlot:HTMLDivElement|null
}) {
  const [absence,setAbsence] = useState<string[]|null>(null)
  const absenceTrigger = useRef<HTMLButtonElement | null>(null)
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
  const pinAction=(action:ReactNode)=>actionSlot&&createPortal(action,actionSlot)
  const bettingOpen=!!active&&status==='betting_open'
  const availabilityActions=canChange&&<div className={styles.actions}>
    <button type="button" disabled={disabled} aria-expanded={absence!==null} onClick={event=>{
      absenceTrigger.current=event.currentTarget
      setAbsence(control.available)
    }}>Игрок отсутствует<Symbol name="chevron" size={14}/></button>
    {canPostpone&&<button type="button" disabled={disabled}
      onClick={()=>act({game_id,duel_id:target,action:'postpone'})}>Перенести дуэль<Symbol name="chevron" size={14}/></button>}
  </div>
  return <section className={styles.duelOrganizer} aria-label="Управление дуэлью" data-betting-open={bettingOpen||undefined}>
    {bettingOpen&&<>
      <h2 className={styles.organizerTitle}>Организатор</h2>
      <div className={styles.bettingControls}>
        {control.response&&<>
          <p className={styles.srOnly}>Ставки · {control.response.confirmed} из {control.response.eligible}</p>
          {control.response.outstanding.length>0&&<OutstandingBets ids={control.response.outstanding} name={lookup}/>}
        </>}
        {availabilityActions}
      </div>
    </>}
    {control.timer_results && <ul className={layout.phoneRows} aria-label="Замеры игроков">{control.timer_results.map(row=><li key={row.player_id}>
      {lookup(row.player_id)} · {(row.elapsed_cs/100).toFixed(2)} с
    </li>)}</ul>}
    {timer&&control.draft?.type==='played'&&<ol className={layout.phoneRows} aria-label="Места в дуэли">{[...control.draft.places].sort((a,b)=>a.place-b.place)
      .map(place=><li key={place.player_id}>{lookup(place.player_id)}</li>)}</ol>}
    {!bettingOpen&&availabilityActions}
    {canChange&&absence&&<fieldset ref={revealPanel} className={`${layout.phoneField} ${layout.availability}`} disabled={disabled}>
      <legend>Кто может сыграть?</legend>
      {control.assigned.map(id=><label className={styles.exclusion} key={id}><input type="checkbox" checked={absence.includes(id)}
        onChange={e=>setAbsence(e.currentTarget.checked?[...absence,id]:absence.filter(value=>value!==id))}/>{lookup(id)}</label>)}
      <button type="button" onClick={()=>{
        act({game_id,duel_id:target,action:'availability',available_ids:absence,confirm_no_play:absence.length<2})
        setAbsence(null)
      }}>{absence.length<2?'Подтвердить результат без игры':'Сохранить состав'}</button>
      <button type="button" onClick={()=>{setAbsence(null);absenceTrigger.current?.focus()}}>Отмена</button>
    </fieldset>}
    {running&&active&&<details><summary>Перезапуск попытки<Symbol name="chevron" size={14}/></summary>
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
        undo={()=>act({game_id,duel_id:active,action:'undo_step'})} confirm={()=>confirm(active)} pinAction={pinAction}/>
    </>}
    {hockey&&active&&!rulesCorrection&&<AirHockeyControls matches={hockey.matches} places={places} playing={status==='playing'}
      lineup={control.assigned.filter(id=>control.available.includes(id))} name={lookup} disabled={disabled}
      canUndo={control.can_undo_step} win={winner=>act({game_id,duel_id:active,action:'hockey_win',winner})}
      undo={()=>act({game_id,duel_id:active,action:'undo_step'})}
      replay={()=>act({game_id,duel_id:active,action:'start'})} confirm={()=>confirm(active)} pinAction={pinAction}/>}
    {pinAction(<>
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
    </>)}
  </section>
}

export function TimerBroadcast({scene,title,portrait}:{scene:TVScene;title:string;portrait:(face:Face)=>ReactNode}) {
  const name=(person:Face)=><>{portrait(person)}<span>{person.nickname}</span></>
  switch(scene.scene){
    case 'schedule': return <DuelTvFrame title={title} phase="Расписание дуэлей">
      <ol className={layout.schedule} role="list" aria-label="Очередь дуэлей">{scene.groups.map((group,i)=><li key={group.map(member=>member.id).join('/')}>
        <strong>{i+1}</strong>{group.map(person=><span key={person.id}>{name(person)}</span>)}
      </li>)}</ol></DuelTvFrame>
    case 'betting': return <DuelTvFrame title={title} phase="Ставки открыты"
      facts={[`Ставок · ${scene.confirmed}`,`За победу · ${scene.award} фишек`,`Выплата ×${scene.multiplier}`]}>
      <ul className={layout.tvCandidates} role="list" aria-label="Участники дуэли" data-layout={scene.choices.length===3?'trio':'pair'}>
        {scene.choices.map(person=><li key={person.id}>{portrait(person)}<strong>{person.nickname}</strong>
          <span>Баланс до ставок · {person.balance} фишек</span>
        </li>)}
      </ul>
    </DuelTvFrame>
    case 'locked': return <DuelTvFrame title={title} phase={scene.multiplier===null?'Проверка результата':'Ставки закрыты'}
      facts={scene.multiplier===null
        ? [`Ставок · ${scene.bets.length}`]
        : ['Ожидаем старта',`Ставок · ${scene.bets.length}`,`Выплата ×${scene.multiplier}`]}>
      <DuelContestants contestants={scene.choices} bets={scene.bets} portrait={portrait}/>
    </DuelTvFrame>
    case 'timer': return <DuelTvFrame title={title}>
      <div className={layout.timerStage}>
        <p>Цель · {scene.target_s} с</p>
        <ul className={layout.tvCandidates} role="list" aria-label="Участники замера" data-layout={scene.contestants.length===3?'trio':'pair'}>
          {scene.contestants.map(person=><li key={person.id}>{portrait(person)}<strong>{person.nickname}</strong></li>)}
        </ul>
      </div>
    </DuelTvFrame>
    case 'timer_results': return <DuelTvFrame title={title} phase="Результаты замеров">
      <ul className={layout.readings} role="list" aria-label="Результаты замеров">{scene.readings.map(row=><li key={row.player.id}>
        {portrait(row.player)}<strong>{row.player.nickname}</strong>
        <dl><div><dt>Время</dt><dd>{(row.elapsed_cs/100).toFixed(2)} с</dd></div>
          <div><dt>Ошибка</dt><dd>{(row.error_cs/100).toFixed(2)} с</dd></div></dl>
      </li>)}</ul>
    </DuelTvFrame>
    default:return null
  }
}
