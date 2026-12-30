import { useState } from 'react'
import type { Face } from '../contracts'
import { splitHoldemPot, type SplitResult } from './holdem-pot'
import styles from './views.module.css'
import layout from './casino.module.css'

export function HoldemRules() {
  return <>
    <p>Пять раздач без блайндов и анте. Две закрытые карты каждому. Лучшие пять карт можно собрать из своих и общих карт.</p>
    <p>Торги до флопа и после флопа, тёрна и ривера. Чек или ставка от 10 фишек. В ответ можно уравнять, повысить или спасовать.
      Повышение не меньше предыдущего полного повышения, кроме короткого олл-ина.</p>
    <p>Первую позицию определяет жеребьёвка. Следующие раздачи начинайте со следующей позиции по часовой стрелке.
      Внутри раздачи порядок тот же. Игроки, сказавшие «пас» или ушедшие в олл-ин, пропускают ход.</p>
    <p>Непокрытый вклад возвращается. Каждый банк разыгрывают отдельно. При равных руках делите его фишками по 5,
      остаток раздайте по часовой стрелке от первой позиции.</p>
    <h3>Комбинации от старшей к младшей</h3>
    <ol className={styles.holdemHands}>
      {['Роял-флеш','Стрит-флеш','Каре','Фулл-хаус','Флеш','Стрит','Тройка','Две пары','Пара','Старшая карта'].map(hand=>
        <li key={hand}>{hand}</li>)}
    </ol>
  </>
}

type EnteredSeat = { id:string; contribution:string; folded:boolean; place:string }
const errors = {
  invalid_amount:'Введите сумму каждой стопки целым числом, кратным 5.',
  invalid_order:'Проверьте список игроков и порядок по часовой стрелке.',
  invalid_place:'Укажите целое место от 1 до числа игроков в раздаче.',
  missing_place:'Укажите место каждого претендента на спорный банк.',
}

export function HoldemPotAction({players,disabled}: {players:Face[]; disabled:boolean}) {
  const [open,setOpen]=useState(false)
  return <>
    <button type="button" disabled={disabled} aria-expanded={open} onClick={()=>setOpen(!open)}>
      {open?'Закрыть калькулятор':'Разделить банк'}
    </button>
    {open&&<HoldemPot players={players}/>}
  </>
}

function HoldemPot({players}: {players:Face[]}) {
  const [selected,setSelected]=useState('')
  const [seats,setSeats]=useState<EnteredSeat[]>([])
  const [result,setResult]=useState<SplitResult|null>(null)
  const names=new Map(players.map(player=>[player.id,player.nickname]))
  const name=(id:string)=>names.get(id)??'Игрок'
  const remaining=players.filter(player=>!seats.some(seat=>seat.id===player.id))
  const invalidSeats=result?.ok===false&&result.error==='no_eligible'?result.ids:[]
  const update=(id:string,values:Partial<Omit<EnteredSeat,'id'>>)=>{
    setSeats(current=>current.map(seat=>seat.id===id?{...seat,...values}:seat))
    setResult(null)
  }
  return <section className={`${styles.holdemPot} ${layout.pot}`} aria-label="Расчёт банка">
    <h2>Разделить банк</h2>
    <p>Обычные раздачи не требуют ввода. В сложной раздаче оставьте вклад каждого отдельной стопкой, включая пас. Введите итоги по часовой стрелке,
      начиная с первого в этой раздаче. Укажите пас или место по силе руки. Одинаковые места означают ничью.</p>
    <form noValidate onSubmit={event=>{
      event.preventDefault()
      if(!seats.length) return
      setResult(splitHoldemPot(seats.map(seat=>({
        id:seat.id,folded:seat.folded,
        contribution:/^[0-9]+$/.test(seat.contribution)?Number(seat.contribution):NaN,
        place:seat.folded||seat.place===''?null:Number(seat.place),
      })),seats[0].id))
    }}>
      {seats.map(seat=><fieldset className={styles.outcomes} key={seat.id}
        aria-invalid={invalidSeats.includes(seat.id)||undefined}>
        <legend>{name(seat.id)}</legend>
        <label>Вклад <input type="number" inputMode="numeric" min={0} step={5} value={seat.contribution}
          aria-invalid={invalidSeats.includes(seat.id)||undefined}
          onChange={event=>update(seat.id,{contribution:event.currentTarget.value})}/></label>
        <label><input type="checkbox" checked={seat.folded} onChange={event=>update(seat.id,{folded:event.currentTarget.checked})}/> Пас</label>
        <label>Место <input type="number" inputMode="numeric" min={1} max={seats.length} value={seat.place}
          disabled={seat.folded} onChange={event=>update(seat.id,{place:event.currentTarget.value})}/></label>
        <button type="button" aria-label={`Убрать из расчёта · ${name(seat.id)}`} onClick={()=>{
          setSeats(current=>current.filter(row=>row.id!==seat.id));setResult(null)
        }}>Убрать</button>
      </fieldset>)}
      <div className={styles.actions}>
        <label>Игрок по часовой стрелке <select value={selected} onChange={event=>setSelected(event.currentTarget.value)}>
          <option value="">{seats.length?'Выберите следующего':'Кто ходил первым?'}</option>
          {remaining.map(person=><option value={person.id} key={person.id}>{person.nickname}</option>)}
        </select></label>
        <button type="button" disabled={!remaining.some(person=>person.id===selected)} onClick={()=>{
          setSeats(current=>[...current,{id:selected,contribution:'',folded:false,place:''}])
          setSelected('')
          setResult(null)
        }}>Добавить игрока</button>
      </div>
      <div className={styles.actions}>
        <button className={styles.primary} type="submit" disabled={!seats.length}>Рассчитать</button>
        <button type="button" disabled={!seats.length&&!selected} onClick={()=>{
          setSeats([]);setSelected('');setResult(null)
        }}>Очистить расчёт</button>
      </div>
    </form>
    {result?.ok===false&&<p role="alert">{result.error==='no_eligible'
      ?`В банке остались только вклады игроков ${result.ids.map(name).join(', ')}. Проверьте ввод.`
      :errors[result.error]}</p>}
    {result?.ok===true&&(result.total===0?<p>В банке нет фишек.</p>:<>
      {result.pots.map((pot,index)=><div key={index}>
        <h3>{index===0?'Основной банк':`Боковой банк ${index}`} · {pot.chips}</h3>
        <ul>{pot.awards.map(award=><li key={award.id}>{name(award.id)} · {award.chips}</li>)}</ul>
      </div>)}
      {result.distribution.some(row=>row.refund>0)&&<>
        <h3>Возврат непокрытого вклада</h3>
        <ul>{result.distribution.filter(row=>row.refund>0).map(row=><li key={row.id}>{name(row.id)} · {row.refund}</li>)}</ul>
      </>}
      <p>Всего фишек к выдаче · {result.total}</p>
    </>)}
  </section>
}
