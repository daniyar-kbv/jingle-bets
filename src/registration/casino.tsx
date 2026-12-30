import { Fragment, useId, useState } from 'react'
import { Info } from 'lucide-react'
import layout from './casino.module.css'
import type { CountLine, MyView, Writes } from '../contracts'
import { HoldemPotAction } from './holdem'
import styles from './views.module.css'

type HostScope = 'tournament_id' | 'operation_id' | 'control_version'
type CasinoCommand<T> = T extends object ? Omit<T, HostScope> : never
export type CasinoAction = CasinoCommand<Writes['casino_step']>
export type CountAction = Omit<Writes['submit_count'], 'tournament_id' | 'operation_id'>

export function CountInput({label,value,disabled,onSubmit}: {
  label:string; value:number|null; disabled:boolean; onSubmit:(total:number)=>void
}) {
  const [input,setInput]=useState(value===null?'':String(value))
  const total=Number(input)
  const valid=/^[0-9]+$/.test(input)&&Number.isInteger(total)&&total<=2147483647&&total%5===0
  const hint=useId()
  const invalid=input!==''&&!valid

  return <form className={layout.count} onSubmit={event=>{
    event.preventDefault()
    if (valid&&!disabled) onSubmit(total)
  }}>
    <label>{label}<span>
      <input type="number" inputMode="numeric" min={0} step={5} max={2147483647} placeholder="Введите сумму"
        value={input} disabled={disabled} aria-invalid={invalid} aria-describedby={hint}
        onChange={event=>setInput(event.currentTarget.value)}/>
      {invalid&&<Info size={18} aria-hidden/>}
    </span></label>
    {invalid?<p id={hint} role="alert">Пересчитайте фишки. Введите 0 или сумму, кратную 5.</p>
      :<p id={hint}>0 или сумма, кратная 5</p>}
    <button type="submit" disabled={disabled||!valid}>Сохранить подсчёт</button>
  </form>
}

const amount=(value:number)=>value>0?`+${value}`:String(value)

export function CasinoSheet({view,disabled,act}: {view:MyView; disabled:boolean; act:(fields:CasinoAction)=>void}) {
  const [editing,setEditing]=useState<{id:string; action:'correct'|'collect_early'}|null>(null)
  const control=view.control
  const stage=control?.casino_stage
  const game_id=view.game_id
  const sheet=control?.count_sheet
  if(!control||!stage||!game_id||!sheet) return null
  const faces=new Map(control.roster.map(person=>[person.id,person]))
  const sum=sheet.reduce((total,row)=>total+(row.value??0),0)
  const issued=sheet.reduce((total,row)=>total+row.opening,0)
  const incomplete=sheet.filter(row=>row.value===null).length
  const collecting=stage==='collecting'
  const checking=collecting||stage==='review'
  const holdem=view.game==='holdem'
  const first=control.first_actor?faces.get(control.first_actor):null
  const dealt=sheet.flatMap(row=>{
    const person=faces.get(row.player_id)
    return person?[person]:[]
  })
  const makeScope=(row:CountLine)=>({game_id,player_id:row.player_id,count_version:row.version})

  return <section className={`${styles.holdemSheet} ${layout.sheet}`} aria-label="Ведомость фишек">
    <h2>{stage==='issued'?'Выдача фишек':'Ведомость фишек'}</h2>
    {stage==='issued'&&control.shortage&&<p role="alert">Не хватает фишек для точной выдачи. Обменяйте фишки вручную.</p>}
    {holdem&&first&&(stage==='issued'||stage==='playing')&&<p>Первый ход в первой раздаче · {first.nickname}</p>}
    {holdem&&stage==='playing'&&<HoldemPotAction players={dealt} disabled={disabled}/>}
    {checking&&holdem&&<p>Итого выдано · {issued}</p>}
    {checking&&<p>Итого собрано · {sum}{incomplete>0?` · Ожидают подсчёта: ${incomplete}`:''}</p>}
    {checking&&holdem&&incomplete===0&&sum!==issued&&<p role="alert">
      Собранная сумма не совпадает с выданной. Проверьте стопки и досрочный сбор.
    </p>}
    <table className={checking?styles.holdemCounts:undefined}>
      <thead><tr><th scope="col">Игрок</th><th scope="col">Выдано</th>
        {stage==='issued'&&control.allocation&&<th scope="col">Номиналы</th>}
        {checking&&<><th scope="col">Итог</th><th scope="col">Изменение</th></>}
      </tr></thead>
      <tbody>{sheet.map(row=>{
        const face=faces.get(row.player_id)
        const name=face?.nickname??'Игрок'
        const early=stage!=='review'&&face?.status==='withdrawn'&&!row.early
        const allocation=control.allocation?.[row.player_id]
        const controls=collecting||early||row.early
        return <Fragment key={row.player_id}>
          <tr><th scope="row">{name}</th><td>{row.opening}</td>
            {stage==='issued'&&control.allocation&&<td className={layout.denominations}>
              {Object.entries(allocation??{}).map(([denom,count],index)=><Fragment key={denom}>
                {index>0&&', '}<span>{denom} × {count}</span>
              </Fragment>)}
            </td>}
            {checking&&<><td className={row.value===null?styles.holdemPending:undefined}>{row.value??'Ожидается'}</td>
              <td data-change={row.value===null?undefined:Math.sign(row.value-row.opening)}>{row.value===null?'':amount(row.value-row.opening)}</td></>}
          </tr>
          {controls&&<tr><td colSpan={checking?4:stage==='issued'&&control.allocation?3:2}>
            <div className={styles.actions}>
              {row.early&&<span>Собрано досрочно · {row.value}</span>}
              {collecting&&<>
                <label><input type="checkbox" checked={row.checked} disabled={disabled}
                  onChange={event=>act({...makeScope(row),action:'mark',checked:event.currentTarget.checked})}/>
                  Проверено · {name}</label>
                <button type="button" aria-label={`Исправить подсчёт · ${name}`} disabled={disabled}
                  onClick={()=>setEditing({id:row.player_id,action:'correct'})}>Исправить подсчёт</button>
              </>}
              {early&&<button type="button" aria-label={`Собрать досрочно · ${name}`} disabled={disabled}
                onClick={()=>setEditing({id:row.player_id,action:'collect_early'})}>Собрать досрочно</button>}
            </div>
            {editing?.id===row.player_id&&(editing.action==='correct'?collecting:early)&&<>
              {view.game==='blackjack'&&editing.action==='collect_early'&&<p>
                Если игрок ушёл, не закончив ход, больше не давайте ему карт. Завершите текущую раздачу, затем соберите фишки.
              </p>}
              {holdem&&editing.action==='collect_early'&&<p>
                Если игрок ушёл, объявите пас. Его ставки остаются в банке, а олл-ин сохраняет право на выигрыш.
                Соберите оставшиеся фишки после расчёта раздачи.
              </p>}
              <CountInput key={row.version} label={`Подсчёт · ${name}`} value={row.value} disabled={disabled}
                onSubmit={total=>{
                  act({...makeScope(row),action:editing.action,total})
                  setEditing(null)
                }}/>
              <button type="button" onClick={()=>setEditing(null)}>Отмена</button>
            </>}
          </td></tr>}
        </Fragment>
      })}</tbody>
    </table>
  </section>
}

export function CasinoNextAction({view,disabled,issue,act,confirm}: {
  view:MyView; disabled:boolean; issue:(gameId:string)=>void; act:(fields:CasinoAction)=>void; confirm:(gameId:string)=>void
}) {
  const game_id=view.game_id
  const control=view.control
  if(!control||!game_id||(view.game!=='card_roulette'&&view.game!=='blackjack'&&view.game!=='holdem')) return null
  const startLabel=view.game==='holdem'?'Начать Техасский холдем':view.game==='blackjack'?'Начать Блэкджек':'Начать Карточную рулетку'
  if(view.status==='intro'&&control.can_skip) return <button className={styles.primary} type="button" disabled={disabled}
    onClick={()=>issue(game_id)}>Выдать фишки</button>
  switch(control.casino_stage) {
    case 'issued': return <button className={styles.primary} type="button" disabled={disabled}
      onClick={()=>act({game_id,action:'play'})}>{startLabel}</button>
    case 'playing': return <button className={styles.primary} type="button" disabled={disabled}
      onClick={()=>act({game_id,action:'collect'})}>Открыть сбор фишек</button>
    case 'collecting': return <button className={styles.primary} type="button"
      disabled={disabled||!control.count_sheet?.length||control.count_sheet.some(row=>row.value===null)}
      onClick={()=>act({game_id,action:'review'})}>Проверить ведомость</button>
    case 'review': return <>
      <button type="button" disabled={disabled} onClick={()=>act({game_id,action:'resume_collection'})}>Вернуться к сбору</button>
      <button className={styles.primary} type="button" disabled={disabled||!control.review_ready}
        onClick={()=>confirm(game_id)}>Подтвердить ведомость</button>
    </>
    default: return null
  }
}
