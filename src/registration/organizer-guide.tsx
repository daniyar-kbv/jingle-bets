import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import type { Game } from '../contracts'
import { guides } from './guide-content'
import { gameNames } from './rum-pong'
import { Symbol } from './symbol'
import common from './views.module.css'
import styles from './organizer-guide.module.css'

const program = Object.keys(gameNames) as Game[]
const sections = [
  ['setup', 'Инвентарь и подготовка'],
  ['play', 'Как играть'],
  ['organizer', 'Задачи организатора'],
  ['result', 'Итог и награды'],
  ['exceptions', 'Особые случаи'],
] as const

export function OrganizerGuideButton({open}: {open:()=>void}) {
  return <button className={styles.book} type="button" aria-label="Справочник организатора" aria-haspopup="dialog" onClick={open}>
    <Symbol name="book"/>
  </button>
}

export function OrganizerGuide({current,close,showRules,canShowRules}: {
  current:Game
  close:()=>void
  showRules:()=>void
  canShowRules:boolean
}) {
  const dialog=useRef<HTMLDialogElement>(null)
  const trigger=useRef<HTMLButtonElement>(null)
  const selectorClose=useRef<HTMLButtonElement>(null)
  const returnFocus=useRef(false)
  const swipe=useRef<{pointer:number;x:number;y:number}|null>(null)
  const [selected,setSelected]=useState(current)
  const [expanded,setExpanded]=useState(false)
  const [selecting,setSelecting]=useState(false)
  const guide=guides[selected]

  useLayoutEffect(()=>{
    const sheet=dialog.current
    if(!sheet) return
    const page=sheet.closest('main')
    const left=window.scrollX, top=window.scrollY
    const restore=()=>{
      if(window.scrollX!==left||window.scrollY!==top) window.scrollTo({left,top,behavior:'instant'})
    }
    sheet.showModal()
    restore()
    const frame=window.requestAnimationFrame(restore)
    return ()=>{
      window.cancelAnimationFrame(frame)
      sheet.close()
      restore()
      window.requestAnimationFrame(()=>{
        if(page?.isConnected&&!document.querySelector('dialog[data-guide]:modal')) restore()
      })
    }
  },[])
  useLayoutEffect(()=>{
    if(selecting) selectorClose.current?.focus({preventScroll:true})
    else if(returnFocus.current) {
      returnFocus.current=false
      trigger.current?.focus({preventScroll:true})
    }
  },[selecting])

  function closeSelector() {
    returnFocus.current=true
    setSelecting(false)
  }

  function dismiss() {
    if(selecting) closeSelector()
    else close()
  }

  function beginSwipe(event:PointerEvent<HTMLElement>) {
    if(event.pointerType!=='touch'||(event.target as Element).closest('button')) return
    swipe.current={pointer:event.pointerId,x:event.clientX,y:event.clientY}
    event.currentTarget.setPointerCapture?.(event.pointerId)
  }

  function endSwipe(event:PointerEvent<HTMLElement>) {
    const from=swipe.current
    swipe.current=null
    if(!from||from.pointer!==event.pointerId) return
    const distance=event.clientY-from.y
    if(distance>=64&&distance>Math.abs(event.clientX-from.x)) dismiss()
  }

  const swipeEvents={onPointerDown:beginSwipe,onPointerUp:endSwipe,onPointerCancel:()=>{swipe.current=null}}

  return <dialog ref={dialog} className={styles.dialog} data-guide="" data-expanded={expanded||undefined}
    data-selecting={selecting||undefined}
    aria-label="Справочник организатора" onCancel={event=>{event.preventDefault();dismiss()}}
    onKeyDown={event=>{if(event.key==='Escape'){event.preventDefault();dismiss()}}}>
    <div className={styles.sheet} hidden={selecting}>
      <header className={styles.toolbar} {...swipeEvents}>
        {!expanded&&<span className={styles.handle} aria-hidden="true"/>}
        <span><Symbol name="lock" size={16}/>Только организатору</span>
        <button className={styles.iconButton} type="button" aria-label={expanded?'Свернуть справочник':'Развернуть справочник'}
          onClick={()=>setExpanded(!expanded)}><Symbol name={expanded?'collapse':'expand'}/></button>
        <button className={styles.iconButton} type="button" aria-label="Закрыть справочник" onClick={close}><Symbol name="xmark"/></button>
      </header>
      <div className={styles.summary}>
        <button ref={trigger} type="button" aria-label={`Выбрать игру: ${gameNames[selected]}`}
          className={styles.choose} onClick={()=>setSelecting(true)}>{gameNames[selected]}<Symbol name="chevron" size={14} down/></button>
        <p>{guide.summary}</p>
      </div>
      <div className={styles.rules} key={selected} tabIndex={0} role="region" aria-label={`Памятка: ${gameNames[selected]}`}>
        {sections.map(([key,title])=><section key={key}><h2>{title}</h2><p>{guide[key]}</p></section>)}
      </div>
      <div className={styles.broadcast}>
        <p><Symbol name="tv" size={18}/>На ТВ — {gameNames[current]}</p>
        <button className={common.primary} type="button" disabled={!canShowRules} onClick={showRules}>Показать правила на ТВ</button>
        <small>На ТВ откроются только общие правила текущей игры.</small>
      </div>
    </div>
    {selecting && <div className={styles.selector}>
      <header {...swipeEvents}><h2>Выбор игры</h2>
        <button ref={selectorClose} className={styles.iconButton} type="button" aria-label="Закрыть выбор игры"
          onClick={closeSelector}><Symbol name="xmark"/></button></header>
      <ol aria-label="Программа">
        {program.map((game,index)=><li key={game}>
          <button type="button" aria-current={game===current?'true':undefined} aria-pressed={game===selected}
            onClick={()=>{setSelected(game);closeSelector()}}>
            <span aria-hidden="true">{String(index+1).padStart(2,'0')}</span>
            {gameNames[game]}
            {current===game && <small>Текущая</small>}
            {selected===game && <Symbol name="checkmark" size={18}/>}
          </button>
        </li>)}
      </ol>
    </div>}
  </dialog>
}
