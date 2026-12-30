import type { ReactNode } from 'react'
import type { DuelStates, Face, Id, Pair, StandingPlace, TVScene } from '../contracts'
import { DuelContestants, DuelTvFrame } from './duel-broadcast'
import styles from './views.module.css'
import layout from './duels.module.css'

type Match = DuelStates['air_hockey']['matches'][number]
type Names = (id: Id) => string

function hockeyPairings([a,b,c]: Id[]): Pair<Id>[] {
  if (!a || !b) return []
  return c ? [[a,b],[b,c],[c,a]] : [[a,b]]
}

function HockeyMatches({matches,name}: {matches: Match[]; name: Names}) {
  if (!matches.length) return null
  return <ol className={layout.phoneRows} role="list" aria-label="Результаты матчей">{matches.map(({seats:[a,b],winner})=><li key={a}>
    {name(a)} — {name(b)} · Победитель: {name(winner)}
  </li>)}</ol>
}

export function AirHockeyRules() {
  return <>
    <p>Поставьте перевёрнутый стакан в центр. Встаньте со сдутыми шариками у противоположных коротких краёв стола.
      По сигналу надуйте шарик и струёй воздуха вытолкните стакан за короткий край соперника.</p>
    <p>Двигайтесь вдоль всего стола и надувайте шарик снова сколько угодно. Время не ограничено. Упал сбоку — верните стакан в центр.
      Лопнул шарик — замените его, оставьте стакан на месте и продолжите со сдутыми шариками.</p>
    <p>Касаться стакана рукой или шариком и дуть на него ртом нельзя. Первое нарушение — предупреждение. Верните стакан в прежнее положение.
      Второе нарушение — поражение в матче.</p>
    <p>Одна победа решает матч. При ничьей в паре повторите матч. В тройке сыграйте все три матча. Если у всех по победе, переиграйте весь круг.</p>
    <p>Награды за места · 40 / 0 фишек в паре, 40 / 20 / 0 в тройке. Ставка 10 или 20 на победителя всей дуэли до первого матча.</p>
  </>
}

export function AirHockeyControls({lineup,matches,places,playing,canUndo,disabled,name,win,undo,replay,confirm,pinAction}:{
  lineup:Id[]; matches:Match[]; places:StandingPlace[]; playing:boolean; canUndo:boolean; disabled:boolean;
  name:Names; win:(id:Id)=>void; undo:()=>void; replay:()=>void; confirm:()=>void; pinAction:(action:ReactNode)=>ReactNode
}) {
  const next=hockeyPairings(lineup)[matches.length]
  const tied=!playing && matches.length===3 && places.length===0
  return <>
    <HockeyMatches matches={matches} name={name}/>
    {playing&&next&&<fieldset className={layout.phoneField} disabled={disabled}>
      <legend>Победитель матча {matches.length+1}</legend>
      <div className={styles.actions}>{next.map(id=><button type="button" key={id} onClick={()=>win(id)}>{name(id)}</button>)}</div>
    </fieldset>}
    {!playing&&places.length>0&&<ul role="list" aria-label="Места в дуэли" className={layout.phoneRows}>
      {places.map(row=><li key={row.player_id}>{row.place}-е место · {name(row.player_id)}</li>)}
    </ul>}
    {tied&&<p>У каждого по одной победе. Переиграйте весь круг.</p>}
    {canUndo&&<div className={styles.actions}><button type="button" disabled={disabled} onClick={undo}>Отменить последний матч</button></div>}
    {tied&&pinAction(<button className={styles.primary} type="button" disabled={disabled} onClick={replay}>Переиграть круг</button>)}
    {!playing&&places.length>0&&pinAction(<button className={styles.primary} type="button" disabled={disabled} onClick={confirm}>
        Подтвердить результат
    </button>)}
  </>
}

export function AirHockeyBroadcast({scene,portrait}:{
  scene:Extract<TVScene,{scene:'duel'}>; portrait:(person:Face)=>ReactNode
}) {
  const name=(id:Id)=>scene.contestants.find(person=>person.id===id)?.nickname??'Игрок'
  const pairings=hockeyPairings(scene.contestants.map(person=>person.id))
  const next=pairings[scene.matches.length]
  const tied=scene.matches.length===3&&new Set(scene.matches.map(match=>match.winner)).size===3
  const round = <section className={layout.round} data-tied={tied||undefined}>
    <header className={layout.roundHeader}>
      <h2>{tied?'Равенство 1:1:1':'Матчи круга'}</h2>
      <p>{tied?'Предстоит переигровка круга.':`Сыграно ${scene.matches.length} из ${pairings.length}`}</p>
    </header>
    <ol role="list" aria-label="Результаты матчей">
      {scene.matches.map(({seats:[a,b],winner})=><li key={a}>
        <span>{name(a)} — {name(b)}</span><strong>Победитель: {name(winner)}</strong>
      </li>)}
      {next&&<li data-next><span>{name(next[0])} — {name(next[1])}</span><strong>Следующий матч</strong></li>}
    </ol>
  </section>
  return <DuelTvFrame title="Воздушный хоккей" phase={scene.contestants.length===3?'Тройка в игре':'Дуэль в игре'}
    facts={[`Ставок · ${scene.bets.length}`,'Ставки закрыты',`Выплата ×${scene.contestants.length}`]} footer={round}>
    <DuelContestants contestants={scene.contestants} bets={scene.bets} portrait={portrait} compact/>
  </DuelTvFrame>
}
