// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { RumBroadcast } from '../src/registration/rum-pong'
import { AwardsBroadcast } from '../src/registration/awards'
import { BouncePongScoreboard } from '../src/registration/bounce-pong'
import { MinesweeperScoreboard } from '../src/registration/minesweeper'
import { DuelContestants } from '../src/registration/duel-broadcast'

afterEach(cleanup)
const people=Array.from({length:16},(_,i)=>({id:String(i),nickname:'Александра Снежная '+i,avatar_key:'bear'}))
const portrait=()=>null

it('dedicates a full-height group to a single pick in a trio without hiding the other contestants',()=>{
  const contestants=people.slice(0,3)
  const bets=people.slice(3).map(bettor=>({bettor,pick_id:contestants[2].id,stake:20 as const}))
  const {rerender}=render(<DuelContestants compact contestants={contestants} bets={bets} portrait={portrait}/>)
  const target=screen.getByRole('list',{name:'Ставки на '+contestants[2].nickname})
  expect(target.children).toHaveLength(13)
  expect(screen.getAllByText('Нет ставок')).toHaveLength(2)
  expect(target.closest('section')?.getAttribute('data-expanded')).toBe('true')
  rerender(<DuelContestants compact contestants={contestants} bets={[{...bets[0],pick_id:contestants[1].id},...bets.slice(1)]} portrait={portrait}/>)
  expect(target.closest('section')?.hasAttribute('data-expanded')).toBe(false)
})

it('preserves all sixteen places and both signed changes, distinguishing the first table from a flat rank',()=>{
  const rows=people.map((p,i)=>({...p,player_id:p.id,rank:i+1,balance:1600-100*i,delta:i===15?-150:100,rank_gain:i===1?null:i===2?0:15-i*2}))
  render(<RumBroadcast scene={{scene:'standings',rows}} game="holdem" portrait={portrait}/>)
  const items=screen.getAllByRole('listitem')
  expect(items).toHaveLength(16)
  expect(within(items[0]).getByLabelText('Место 1').textContent).toBe('01')
  expect(within(items[0]).getByLabelText('Изменение места +15')).toBeTruthy()
  expect(items[0].children[1]).toBe(within(items[0]).getByLabelText('Изменение места +15'))
  expect(within(items[1]).queryByLabelText(/Изменение места/)).toBeNull()
  expect(within(items[2]).queryByLabelText(/Изменение места/)).toBeNull()
  expect(items[1].children[1].textContent).toBe('')
  expect(items[2].children[1].textContent).toBe('')
  expect(within(items[15]).getByLabelText('Изменение места -15')).toBeTruthy()
  expect(within(items[15]).getByText(people[15].nickname)).toBeTruthy()
})

it('marks the active team without colour, keeps empty cups and leaves scouting out of the mini game',()=>{
  const play={starts:'A',active:'A',scores:{A:25,B:20},turns:{A:7,B:7}} as const
  const teams={A:['a'],B:['b']}
  const {rerender}=render(<BouncePongScoreboard state={{...play,teams,round:'regular',remaining:{1:3,2:2,3:1,5:0}}}/>)
  expect(screen.getByLabelText('Команда А · 25 · Ход команды')).toBeTruthy()
  expect(screen.getByText('Общее поле')).toBeTruthy()
  rerender(<MinesweeperScoreboard state={{...play,teams,mode:'mini',scores:{A:-2,B:1},turns:{A:1,B:0},
    cups_left:{A:4,B:3},mines_left:{A:1,B:0},scouted:false,scouts_left:{A:0,B:0}}}/>)
  expect(screen.getByLabelText('Команда А · −2 · Ход команды')).toBeTruthy()
  expect(screen.queryByText(/Разведка/)).toBeNull()
})

it('announces only places already revealed, with no premature podium names',()=>{
  render(<AwardsBroadcast scene={{scene:'awards',step:'third',revealed:[{place:3,player:people[2]}]}}
    at={new Date().toISOString()} portrait={portrait}/>)
  expect(screen.getByRole('list',{name:'Объявленные места'}).children).toHaveLength(1)
  expect(screen.queryByText(people[0].nickname)).toBeNull()
})
