// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Control, Face, MyView } from '../src/contracts'
import type { PlayerApi } from '../src/registration/api'
import { Phone } from '../src/registration/views'

const ids = ['vera', 'yana', 'anna']
const faces: Face[] = ids.map((id,index)=>({id,nickname:['Вера','Яна','Анна'][index],avatar_key:'bear'}))
const places = ids.map((player_id,index)=>({player_id,place:(index+1) as 1|2|3}))
const matches = [
  {seats:['vera','yana'] as [string,string],winner:'vera'},
  {seats:['yana','anna'] as [string,string],winner:'yana'},
  {seats:['anna','vera'] as [string,string],winner:'anna'},
]
const control: Control = {
  control_version: 5, roster: faces.map(face=>({...face,status:'active',visible_balance:50})),
  scoring: null, duel_status: 'locked', available: ids, assigned: ids, response: null,
  count_sheet: null, allocation: null, shortage: false, draft: null, undoable: null,
  finish: null, can_undo_step: false, rules_until: null, review_ready: false, active_play: null,
  next_duel_id: null, schedule: [ids], casino_stage: null, first_actor: null, can_skip: false,
  can_finish: false, timer_results: null, next_game_id: null,
}
const locked: MyView = {
  tournament_id: '10000000-0000-4000-8000-000000000001',phase:'running',game_id:'game',
  game:'air_hockey',status:'playing',duel_id:'duel',control,
  personal:{screen:'playing',me:faces[0],balance:50,task:{kind:'wait'}},
}

function snapshot(game: MyView['game'], overrides: Partial<Control>): MyView {
  return {...locked,game,control:{...control,...overrides}}
}

function mount(view: MyView) {
  let refresh = () => {}
  const ack = {ok:true,data:{operation_id:'operation',duplicate:false}} as const
  const write = () => vi.fn().mockResolvedValue(ack)
  const api = {
    state:vi.fn<PlayerApi['state']>().mockResolvedValue(view),
    history:vi.fn<PlayerApi['history']>().mockResolvedValue([]),
    join:write(),edit:write(),manage:write(),step:write(),score:write(),confirm:write(),
    duel:write(),bet:write(),stop:write(),recover:write(),count:write(),casino:write(),award:write(),
    watch:wake=>{refresh=wake;return ()=>{}},watchAvatars:()=>()=>{},
  } satisfies PlayerApi
  const rendered=render(<Phone api={api}/>)
  return {api, container:rendered.container, refresh:()=>refresh()}
}

afterEach(cleanup)

function assertPinned(button: HTMLElement, container: HTMLElement) {
  const footer=button.closest('footer')
  expect(footer).toBeTruthy()
  expect(footer?.previousElementSibling?.tagName).toBe('DETAILS')
  expect(container.querySelectorAll('footer button')).toHaveLength(1)
  return footer
}

describe('primary organizer actions',()=>{
  it.each([0,8,14])('keeps closing distinct and enabled with %i of 14 responses', async confirmed=>{
    const {api,container}=mount(snapshot('internal_timer',{duel_status:'betting_open',
      response:{confirmed,eligible:14,outstanding:[]}}))
    const close=await screen.findByRole('button',{name:`Закрыть ставки · ${confirmed}/14`})
    assertPinned(close,container)
    expect(close.querySelector('[data-symbol][aria-hidden="true"]')).toBeTruthy()
    fireEvent.click(close)
    expect(api.duel).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({action:'close_bets'}))
    expect(api.bet).not.toHaveBeenCalled()
  })

  it('reuses the betting footer for start and a tied Hockey round, leaving undo in the flow',async()=>{
    const open=snapshot('air_hockey',{duel_status:'betting_open'})
    const {api,container,refresh}=mount({...open,personal:{screen:'playing',me:faces[0],balance:50,task:{
      kind:'bet',duel_id:'duel',window_no:1,version:0,choices:faces.slice(1),stakes:[10,20],ticket:null,editable:true,
    }}})
    const footer=assertPinned(await screen.findByRole('button',{name:'Закрыть ставки'}),container)
    expect(screen.getByRole('button',{name:'Подтвердить ставку'}).closest('footer')).toBeNull()

    api.state.mockResolvedValue(locked)
    await act(async()=>refresh())
    const start=screen.getByRole('button',{name:'Начать дуэль'})
    expect(assertPinned(start,container)).toBe(footer)
    fireEvent.click(start)
    expect(api.duel).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({action:'start',duel_id:'duel'}))

    api.state.mockResolvedValue(snapshot('air_hockey',{duel_status:'review',active_play:{matches},can_undo_step:true}))
    await act(async()=>refresh())
    const replay=screen.getByRole('button',{name:'Переиграть круг'})
    expect(assertPinned(replay,container)).toBe(footer)
    expect(screen.getByRole('button',{name:'Отменить последний матч'}).closest('footer')).toBeNull()
    expect(screen.queryByRole('button',{name:'Подтвердить результат'})).toBeNull()
    fireEvent.click(replay)
    expect(api.duel).toHaveBeenCalledTimes(2)
    expect(api.duel).toHaveBeenLastCalledWith(expect.objectContaining({action:'start',duel_id:'duel'}))
  })

  it.each([
    {kind:'internal_timer',active_play:null},
    {kind:'memory',active_play:{starts:'vera'}},
    {kind:'air_hockey',active_play:{matches}},
  ] as const)('pins $kind confirmation and keeps its payload',async({kind,active_play})=>{
    const {api,container}=mount(snapshot(kind,{duel_status:'review',active_play,
      draft:{type:'played',places},review_ready:true}))
    const confirm=await screen.findByRole('button',{name:'Подтвердить результат'})
    assertPinned(confirm,container)
    fireEvent.click(confirm)
    expect(api.confirm).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({game_id:'game',duel_id:'duel'}))
    expect(api.duel).not.toHaveBeenCalled()
  })

  it('keeps new Memory input in the fieldset and clears footer confirmation while a changed draft is unsaved',async()=>{
    const {api,container}=mount(snapshot('memory',{duel_status:'review',active_play:{starts:'vera'},
      draft:{type:'played',places},can_undo_step:true,review_ready:true}))
    assertPinned(await screen.findByRole('button',{name:'Подтвердить результат'}),container)
    fireEvent.change(screen.getByLabelText('Первое место'),{target:{value:'anna'}})
    expect(screen.queryByRole('button',{name:'Подтвердить результат'})).toBeNull()
    expect(screen.getByRole('button',{name:'Проверить места'}).closest('fieldset')).toBeTruthy()
    expect(screen.getByRole('button',{name:'Отменить последние места'}).closest('footer')).toBeNull()
    expect(container.querySelectorAll('footer button')).toHaveLength(0)
    expect(api.confirm).not.toHaveBeenCalled()
  })

  it('pins timer replay and keeps technical outcomes without an extra confirm action',async()=>{
    const {api,container,refresh}=mount(snapshot('internal_timer',{duel_status:'review'}))
    const replay=await screen.findByRole('button',{name:'Начать переигровку'})
    assertPinned(replay,container)
    fireEvent.click(replay)
    expect(api.duel).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({action:'start',duel_id:'duel'}))
    api.state.mockResolvedValue(snapshot('internal_timer',{duel_status:'review',draft:{type:'absent'}}))
    await act(async()=>refresh())
    expect(screen.queryByRole('button',{name:'Начать переигровку'})).toBeNull()
    expect(screen.queryByRole('button',{name:'Подтвердить результат'})).toBeNull()
    expect(screen.getByRole('button',{name:'Игрок отсутствует'}).closest('footer')).toBeNull()
    expect(container.querySelectorAll('footer button')).toHaveLength(0)
  })

  it('replaces the pinned duel action during a tournament confirmation and restores it on cancel',async()=>{
    const {api,container}=mount(snapshot('air_hockey',{
      undoable:{game_id:'previous',duel_id:null,result_id:'result'},
    }))
    const footer=assertPinned(await screen.findByRole('button',{name:'Начать дуэль'}),container)
    fireEvent.click(screen.getByText('Действия турнира'))
    fireEvent.click(screen.getByRole('button',{name:'Исправить результат'}))
    expect(screen.queryByRole('button',{name:'Начать дуэль'})).toBeNull()
    expect(screen.getByRole('group',{name:'Подтверждение'}).closest('footer')).toBe(footer)
    fireEvent.click(screen.getByRole('button',{name:'Отмена'}))
    expect(assertPinned(screen.getByRole('button',{name:'Начать дуэль'}),container)).toBe(footer)
    expect(api.step).not.toHaveBeenCalled()
    expect(api.duel).not.toHaveBeenCalled()
  })
})
