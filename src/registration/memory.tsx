import { useState, type ReactNode } from 'react'
import type { Face, Id, StandingPlace, TVScene } from '../contracts'
import { DuelContestants, DuelTvFrame } from './duel-broadcast'
import styles from './views.module.css'
import layout from './duels.module.css'

export function MemoryRules() {
  return <>
    <p>Поле 4 × 5: 20 карт, 10 пар. Откройте две карты. Нашли пару — заберите её и ходите ещё раз. Промах — передайте ход.</p>
    <p>Ничья за первое место: только лидеры играют в Мини-мемори. Разложите 6 карт. Побеждает первый, кто соберёт две пары.</p>
    <p>Победа — 80 фишек. В тройке второе место — 40, при равенстве — по 20 обоим. После мини-игры третье место сохраняется.</p>
  </>
}

export function MemoryPlaces({available,initial,disabled,canUndo,name,save,undo,confirm,pinAction}:{
  available:Id[]; initial:StandingPlace[]; disabled:boolean; canUndo:boolean; name:(id:Id)=>string;
  save:(places:StandingPlace[])=>void; undo:()=>void; confirm:()=>void; pinAction:(action:ReactNode)=>ReactNode
}) {
  const initialWinner=initial.find(row=>row.place===1)?.player_id??''
  const second=initial.filter(row=>row.place===2)
  const [winner,setWinner]=useState(initialWinner)
  const [runnerUp,setRunnerUp]=useState(second.length===1?second[0].player_id:'')
  const [shared,setShared]=useState(second.length===2)
  const opponents=available.filter(id=>id!==winner)
  const trio=available.length===3
  const ready=!!winner&&(!trio||shared||opponents.includes(runnerUp))
  const lastSaved=ready&&initialWinner===winner&&(!trio||
    (shared&&second.length===2)||(!shared&&second.length===1&&second[0].player_id===runnerUp))
  const options=(ids:Id[])=>ids.map(id=><option key={id} value={id}>{name(id)}</option>)

  return <fieldset className={layout.phoneField} disabled={disabled}>
    <legend>Итоговые места</legend>
    <label>Первое место <select value={winner} onChange={event=>{
      const id=event.currentTarget.value
      setWinner(id)
      if(runnerUp===id) setRunnerUp('')
    }}>
      <option value="">Выберите игрока</option>{options(available)}
    </select></label>
    {trio&&<>
      <label><input type="checkbox" checked={shared} onChange={event=>setShared(event.currentTarget.checked)}/> Два вторых места</label>
      {!shared&&<label>Второе место <select value={runnerUp} onChange={event=>setRunnerUp(event.currentTarget.value)}>
        <option value="">Выберите игрока</option>{options(opponents)}
      </select></label>}
    </>}
    {lastSaved&&<ul role="list" aria-label="Сохранённые места" className={layout.phoneRows} style={{listStyleType:'none'}}>
      {[...initial].sort((a,b)=>a.place-b.place).map(row=>
        <li key={row.player_id}>{row.place}-е место · {name(row.player_id)}</li>)}
    </ul>}
    <div className={styles.actions}>
      {!lastSaved&&<button className={styles.primary} type="button" disabled={!ready} onClick={()=>{
        save([{player_id:winner,place:1},...opponents.map((id):StandingPlace=>({player_id:id,
          place:!trio||shared||id===runnerUp?2:3}))])
      }}>Проверить места</button>}
      {canUndo&&<button type="button" onClick={undo}>Отменить последние места</button>}
    </div>
    {lastSaved&&pinAction(<button className={styles.primary} type="button" disabled={disabled} onClick={confirm}>Подтвердить результат</button>)}
  </fieldset>
}

export function MemoryBroadcast({scene,portrait}:{
  scene:Extract<TVScene,{scene:'duel'}>;portrait:(person:Face)=>ReactNode
}) {
  const starter=scene.contestants.find(person=>person.id===scene.starts)
  return <DuelTvFrame title="Мемори" phase={starter?`Начинает · ${starter.nickname}`:undefined}
    facts={[`Ставок · ${scene.bets.length}`,'Ставки закрыты',`Выплата ×${scene.contestants.length}`]}>
    <DuelContestants contestants={scene.contestants} bets={scene.bets} portrait={portrait}/>
  </DuelTvFrame>
}
