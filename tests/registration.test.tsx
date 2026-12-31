// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import type { Control, Face, GameStates, MyTask, MyView, TVView } from '../src/contracts'
import type { Connection, PlayerApi } from '../src/registration/api'
import { Phone, Television } from '../src/registration/views'
import { tvApi } from '../src/registration/transport'
import styles from '../src/registration/views.module.css'

const player: Face = { id: 'player', nickname: 'Северный медведь', avatar_key: 'bear' }
const tournament = '10000000-0000-4000-8000-000000000001'

const lobby: MyView = {
  tournament_id: tournament, phase: 'lobby', game_id: null, game: null, status: null, duel_id: null,
  personal: { screen: 'lobby', me: player, taken_avatars: ['bear'], profile_version: 0, balance: 50 },
  control: null,
}
const joining: MyView = { ...lobby, personal: { screen: 'join', taken_avatars: ['fox'] } }

const control: Control = {
  control_version: 5, roster: [], scoring: null, duel_status: null, available: [], assigned: [],
  response: null, count_sheet: null, allocation: null, shortage: false, draft: null, undoable: null,
  finish: null, can_undo_step: false, rules_until: null, review_ready: false, active_play: null,
  next_duel_id: null, schedule: [], casino_stage: null, first_actor: null, can_skip: false,
  can_finish: false, timer_results: null, next_game_id: null,
}

const ack = { ok: true, data: { operation_id: 'accepted', duplicate: false } } as const

const bounceSetup:GameStates['bounce_pong']={
  teams:{A:[player.id],B:['opponent']},starts:'A',active:'B',scores:{A:25,B:26},turns:{A:13,B:12},
  remaining:{1:1,2:0,3:1,5:0},round:'regular',
}

function phone(initial: MyView) {
  let notify: () => void = () => undefined
  let connection: (state: Connection) => void = () => undefined
  const api = {
    state: vi.fn<PlayerApi['state']>().mockResolvedValue(initial),
    history: vi.fn<PlayerApi['history']>().mockResolvedValue([
      { seq: 1, reason: 'entry', delta: 50, balance_after: 50, created_at: '2026-01-01T00:00:00Z' },
    ]),
    join: vi.fn<PlayerApi['join']>().mockResolvedValue(ack),
    edit: vi.fn<PlayerApi['edit']>().mockResolvedValue(ack),
    manage: vi.fn<PlayerApi['manage']>().mockResolvedValue(ack),
    step: vi.fn().mockResolvedValue(ack),
    score: vi.fn().mockResolvedValue(ack),
    confirm: vi.fn().mockResolvedValue(ack),
    duel: vi.fn().mockResolvedValue(ack),
    bet: vi.fn().mockResolvedValue(ack),
    stop: vi.fn().mockResolvedValue(ack),
    recover: vi.fn().mockResolvedValue(ack),
    count: vi.fn().mockResolvedValue(ack),
    casino: vi.fn().mockResolvedValue(ack),
    award: vi.fn().mockResolvedValue(ack),
    watch: (refresh, update) => {
      notify = refresh
      connection = update
      return () => undefined
    },
    watchAvatars: () => () => undefined,
  } satisfies PlayerApi
  return { api, refresh: () => notify(), connection: (state: Connection) => connection(state) }
}

afterEach(() => {
  cleanup()
  sessionStorage.clear()
})

function timerView(me=player, duel_id='duel', attempt_no=1, mine_submitted=false): MyView {
  return {...lobby,phase:'running',game:'internal_timer',game_id:'game',duel_id,status:'playing',
    personal:{screen:'playing',me,balance:50,task:{kind:'timer',duel_id,attempt_no,target_s:30,
      mine_submitted,can_start:!mine_submitted}}}
}

async function stopFromPhone(api: PlayerApi) {
  render(<Phone api={api}/>)
  fireEvent.click(await screen.findByRole('button',{name:'СТАРТ'}))
  fireEvent.click(screen.getByRole('button',{name:'СТОП'}))
}

describe('organizer game guides', ()=>{
  beforeEach(()=>{
    Object.defineProperties(HTMLDialogElement.prototype,{
      showModal:{ configurable:true,value(this:HTMLDialogElement){this.open=true} },
      close:{ configurable:true,value(this:HTMLDialogElement){this.open=false} },
    })
  })
  afterEach(()=>{
    cleanup()
    Reflect.deleteProperty(HTMLDialogElement.prototype,'showModal')
    Reflect.deleteProperty(HTMLDialogElement.prototype,'close')
  })
  const choices=[player,{id:'other',nickname:'Белый волк',avatar_key:'wolf'}]
  const round:MyView={...lobby,phase:'running',game:'internal_timer',game_id:'game',duel_id:'duel',status:'playing',
    control:{...control,duel_status:'betting_open',response:{confirmed:0,eligible:2,outstanding:[]}},
    personal:{screen:'playing',me:player,balance:50,task:{kind:'bet',duel_id:'duel',window_no:1,
      version:0,editable:true,choices,ticket:null,stakes:[10,20]}},
  }
  const guide=()=>screen.getByRole('dialog',{name:'Справочник организатора'})
  const open=async()=>fireEvent.click(await screen.findByRole('button',{name:'Справочник организатора'}))
  const gameChoice=(game:string)=>within(guide()).getByRole('button',{name:new RegExp(game)})

  it('previews all guides without changing the current TV action or an unsent bet',async()=>{
    const {api}=phone(round)
    render(<Phone api={api}/>)
    fireEvent.click(await screen.findByRole('button',{name:'Белый волк'}))
    fireEvent.click(screen.getByRole('button',{name:'20'}))
    const stake=screen.getByRole('button',{name:'Поставить 20 фишек'})
    await open()
    expect(within(guide()).getByRole('button',{name:'Выбрать игру: Внутренний таймер'})).toBeTruthy()
    fireEvent.click(within(guide()).getByRole('button',{name:'Развернуть справочник'}))
    fireEvent.click(within(guide()).getByRole('button',{name:'Выбрать игру: Внутренний таймер'}))
    expect(within(guide()).getByRole('list',{name:'Программа'}).children).toHaveLength(9)
    expect(gameChoice('Внутренний таймер').getAttribute('aria-current')).toBe('true')
    fireEvent.click(gameChoice('Сапёр'))
    expect(within(guide()).getByText(/рукой.*ряд, столбец или квадрат 2 × 2/)).toBeTruthy()
    expect(within(guide()).getByText('На ТВ — Внутренний таймер')).toBeTruthy()
    expect(api.step).not.toHaveBeenCalled()
    expect(api.bet).not.toHaveBeenCalled()
    fireEvent.click(within(guide()).getByRole('button',{name:'Показать правила на ТВ'}))
    expect(api.step).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({action:'show_rules',control_version:5}))
    expect(api.step.mock.calls[0][0]).not.toHaveProperty('game_id')
    fireEvent.click(within(guide()).getByRole('button',{name:'Закрыть справочник'}))
    expect(screen.getByRole('button',{name:'Поставить 20 фишек'})).toBe(stake)
  })

  it.each(['role','reset'] as const)('removes an open guide after losing access through %s',async reason=>{
    const client=phone({...round,reset_generation:0})
    render(<Phone api={client.api}/>)
    await open()
    expect(guide()).toBeTruthy()
    client.api.state.mockResolvedValue(reason==='role'?{...round,control:null,reset_generation:0}:{...joining,reset_generation:1})
    await act(async()=>client.refresh())
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.queryByRole('button',{name:'Справочник организатора'})).toBeNull()
    expect(client.api.step).not.toHaveBeenCalled()
  })

  it('keeps the stopwatch mounted and never sends a stop from the guide',async()=>{
    const {api}=phone({...timerView(),control})
    render(<Phone api={api}/>)
    const start=await screen.findByRole('button',{name:'СТАРТ'})
    await open()
    fireEvent.keyDown(guide(),{key:'Escape'})
    expect(screen.getByRole('button',{name:'СТАРТ'})).toBe(start)
    fireEvent.click(start)
    expect(screen.getByRole('button',{name:'СТОП'})).toBeTruthy()
    expect(api.stop).not.toHaveBeenCalled()
  })

  it('opens from the introduction and supports a deliberate downward touch gesture on the header',async()=>{
    const {api}=phone({...round,status:'intro',control:{...control,can_skip:true},
      personal:{screen:'playing',me:player,balance:50,task:{kind:'wait'}}})
    render(<Phone api={api}/>)
    await open()
    const header=within(guide()).getByText('Только организатору')
    fireEvent.pointerDown(header,{pointerType:'touch',pointerId:1,clientX:100,clientY:40})
    fireEvent.pointerUp(header,{pointerType:'touch',pointerId:1,clientX:104,clientY:61})
    expect(guide()).toBeTruthy()
    fireEvent.pointerDown(header,{pointerType:'touch',pointerId:1,clientX:100,clientY:40})
    fireEvent.pointerUp(header,{pointerType:'touch',pointerId:1,clientX:104,clientY:129})
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(api.step).not.toHaveBeenCalled()
  })

  it('restores the viewport when native dialog focus scrolls the game page',async()=>{
    vi.stubGlobal('scrollY',80)
    const scroll=vi.spyOn(window,'scrollTo').mockImplementation(()=>{
      vi.stubGlobal('scrollY',80)
    })
    const modal=vi.spyOn(HTMLDialogElement.prototype,'showModal').mockImplementation(function(this:HTMLDialogElement){
      this.open=true
      vi.stubGlobal('scrollY',0)
    })
    try {
      const {api}=phone(round)
      render(<Phone api={api}/>)
      await open()
      expect(scroll).toHaveBeenCalledWith({left:0,top:80,behavior:'instant'})
      expect(window.scrollY).toBe(80)
    } finally {
      cleanup()
      modal.mockRestore()
      scroll.mockRestore()
      vi.unstubAllGlobals()
    }
  })
})

describe('registration and lobby', () => {
  it('returns to the top once when a mounted phone sees the next tournament generation', async()=>{
    const scroll=vi.spyOn(window,'scrollTo').mockImplementation(()=>undefined)
    vi.stubGlobal('scrollY',240)
    try {
      const initial={...lobby,reset_generation:4}
      const {api,refresh}=phone(initial)
      render(<Phone api={api}/>)
      await screen.findByRole('group',{name:'Ваш профиль'})
      expect(scroll).not.toHaveBeenCalled()
      api.state.mockResolvedValue({...joining,reset_generation:5})
      await act(async()=>refresh())
      expect(await screen.findByRole('textbox',{name:'Имя игрока'})).toHaveProperty('value','')
      expect(scroll).toHaveBeenCalledExactlyOnceWith({top:0,behavior:'instant'})
      await act(async()=>refresh())
      expect(scroll).toHaveBeenCalledTimes(1)
    } finally {
      vi.unstubAllGlobals()
      scroll.mockRestore()
    }
  })

  it.each(['test','live'] as const)('asks the organizer to confirm a %s reset and replaces the pinned start action', async kind=>{
    const initial={...lobby,reset_generation:0,control:{...control,reset_kind:kind}}
    const client=phone(initial)
    render(<Phone api={client.api}/>)
    const start=await screen.findByRole('button',{name:'Начать турнир'})
    fireEvent.click(screen.getByText('Действия турнира'))
    fireEvent.click(screen.getByRole('button',{name:'Сбросить турнир'}))
    const confirmation=screen.getByRole('group',{name:'Подтверждение'})
    expect(confirmation.textContent).toContain(kind==='test'?'тестовый':'основной')
    expect(confirmation.textContent).toMatch(/удален|удалён/)
    expect(start.isConnected).toBe(false)
    expect(client.api.step).not.toHaveBeenCalled()
    fireEvent.click(within(confirmation).getByRole('button',{name:'Отмена'}))
    expect(screen.getByRole('button',{name:'Начать турнир'})).toBeTruthy()
    fireEvent.click(screen.getByRole('button',{name:'Сбросить турнир'}))
    const reset=screen.getByRole('group',{name:'Подтверждение'})
    client.api.state.mockResolvedValue({...joining,reset_generation:1} as MyView)
    fireEvent.click(within(reset).getByRole('button',{name:'Сбросить турнир'}))
    expect(await screen.findByText(/по ссылке организатора/)).toBeTruthy()
    expect(client.api.step).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({action:'reset',control_version:5}))
    expect(client.api.join).not.toHaveBeenCalled()
  })

  it('invalidates a reset confirmation when the confirmed control version changes', async()=>{
    const initial={...lobby,reset_generation:0,control:{...control,reset_kind:'test' as const}}
    const client=phone(initial)
    render(<Phone api={client.api}/>)
    fireEvent.click(await screen.findByText('Действия турнира'))
    fireEvent.click(screen.getByRole('button',{name:'Сбросить турнир'}))
    const submit=within(screen.getByRole('group',{name:'Подтверждение'})).getByRole('button',{name:'Сбросить турнир'})
    client.api.state.mockResolvedValue({...initial,control:{...initial.control,control_version:6}})
    await act(async()=>client.refresh())
    expect(screen.queryByRole('group',{name:'Подтверждение'})).toBeNull()
    fireEvent.click(submit)
    expect(client.api.step).not.toHaveBeenCalled()
  })

  it.each(['removal','reset'] as const)('discards competing confirmations when %s was opened first', async first=>{
    const other={id:'other',nickname:'Валентина Александровна',avatar_key:'fox',status:'active' as const,visible_balance:50}
    const initial={...lobby,reset_generation:0,control:{...control,reset_kind:'test' as const,roster:[other]}}
    const {api}=phone(initial)
    render(<Phone api={api}/>)
    fireEvent.click(await screen.findByText('Действия турнира'))
    const reset=()=>screen.getByRole('button',{name:'Сбросить турнир'})
    const remove=()=>{
      fireEvent.click(screen.getByRole('button',{name:`Действия · ${other.nickname}`}))
      fireEvent.click(screen.getByRole('button',{name:'Удалить регистрацию'}))
    }
    if(first==='removal') {
      remove()
      expect(screen.queryByRole('button',{name:'Сбросить турнир'})).toBeNull()
    } else {
      fireEvent.click(reset())
      remove()
      expect(screen.queryByRole('button',{name:'Сбросить турнир'})).toBeNull()
    }
    fireEvent.click(within(screen.getByRole('group',{name:'Подтверждение'})).getByRole('button',{name:'Отмена'}))
    expect(screen.queryByRole('group',{name:'Подтверждение'})).toBeNull()
    expect(api.step).not.toHaveBeenCalled()
    expect(api.manage).not.toHaveBeenCalled()
  })

  it.each(['committed','undelivered'] as const)('reconciles an uncertain %s reset using the run boundary', async outcome=>{
    const initial={...lobby,reset_generation:0,control:{...control,reset_kind:'test' as const}}
    const empty={...joining,reset_generation:1}
    const {api}=phone(initial)
    api.step.mockImplementationOnce(async()=>{
      if(outcome==='committed') api.state.mockResolvedValue(empty)
      throw new Error('No reply')
    })
    render(<Phone api={api} hostInvite="synthetic-host-invite"/>)
    fireEvent.click(await screen.findByText('Действия турнира'))
    fireEvent.click(screen.getByRole('button',{name:'Сбросить турнир'}))
    fireEvent.click(within(screen.getByRole('group',{name:'Подтверждение'})).getByRole('button',{name:'Сбросить турнир'}))
    if(outcome==='undelivered') {
      const retry=await screen.findByRole('button',{name:'Повторить запрос'})
      api.state.mockResolvedValue(empty)
      fireEvent.click(retry)
      expect(api.step.mock.calls[1]).toEqual(api.step.mock.calls[0])
    }
    expect((await screen.findByRole('textbox',{name:'Имя игрока'}))).toHaveProperty('value','')
    expect(screen.queryByRole('button',{name:'Повторить запрос'})).toBeNull()
    expect(api.step).toHaveBeenCalledTimes(outcome==='committed'?1:2)
    expect(api.join).not.toHaveBeenCalled()
  })

  it('clears unfinished registration and drops an old failed write when the run changes', async()=>{
    const client=phone({...joining,reset_generation:0} as MyView)
    let reject!:(error:Error)=>void
    client.api.join.mockImplementationOnce(()=>new Promise((_resolve,fail)=>{reject=fail}))
    render(<Phone api={client.api}/>)
    fireEvent.change(await screen.findByRole('textbox',{name:'Имя игрока'}),{target:{value:'Старый черновик'}})
    fireEvent.click(screen.getByRole('radio',{name:'Медведь'}))
    fireEvent.click(screen.getByRole('button',{name:'Вступить'}))
    client.api.state.mockResolvedValue({...joining,reset_generation:1} as MyView)
    await act(async()=>client.refresh())
    await act(async()=>reject(new Error('connection closed')))
    expect(screen.getByRole('textbox',{name:'Имя игрока'})).toHaveProperty('value','')
    expect(screen.queryByRole('button',{name:'Повторить запрос'})).toBeNull()
    expect(client.api.join).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({reset_generation:0}))
  })

  it('reduces the pinned action fade only at the end of the phone page',async()=>{
    const observe=vi.fn()
    const disconnect=vi.fn()
    let reachEnd:(visible:boolean)=>void=()=>undefined
    vi.stubGlobal('IntersectionObserver',class {
      constructor(notify:(entries:{isIntersecting:boolean}[])=>void) {
        reachEnd=visible=>notify([{isIntersecting:visible}])
      }
      observe=observe
      disconnect=disconnect
    })
    try {
      const {api}=phone({...lobby,control})
      const {unmount}=render(<Phone api={api}/>)
      await screen.findByRole('button',{name:'Начать турнир'})
      const page=screen.getByRole('main')
      expect(observe).toHaveBeenCalledExactlyOnceWith(page.lastElementChild)
      expect(page.hasAttribute('data-action-end')).toBe(false)
      act(()=>reachEnd(true))
      expect(page.getAttribute('data-action-end')).toBe('true')
      act(()=>reachEnd(false))
      expect(page.hasAttribute('data-action-end')).toBe(false)
      unmount()
      expect(disconnect).toHaveBeenCalledExactlyOnceWith()
    } finally { vi.unstubAllGlobals() }
  })

  it.each([50,150,39825])('keeps a long lobby name, edit caption and %i-chip history distinct', async balance=>{
    const me={...player,nickname:'Александра Константиновна Снежная'}
    const {api}=phone({...lobby,personal:{screen:'lobby',me,balance,profile_version:0,taken_avatars:['bear']}})
    render(<Phone api={api}/>)
    const profile=await screen.findByRole('group',{name:'Ваш профиль'})
    const edit=within(profile).getByRole('button',{name:'Изменить профиль',description:me.nickname})
    const caption=within(edit).getByText('Изменить профиль')
    const name=within(edit).getByText(me.nickname)
    const history=within(profile).getByRole('button',{name:new RegExp(`${balance} фишек.*История`)})
    expect(caption.contains(name)).toBe(false)
    fireEvent.click(edit)
    expect(screen.getByRole('textbox',{name:'Имя игрока'})).toBeTruthy()
    expect(api.history).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button',{name:'Отмена'}))
    fireEvent.click(history)
    expect(await screen.findByRole('button',{name:'Закрыть историю'})).toBeTruthy()
    expect(api.history).toHaveBeenCalledExactlyOnceWith(me.id)
    expect(screen.queryByRole('textbox',{name:'Имя игрока'})).toBeNull()
    expect(api.edit).not.toHaveBeenCalled()
  })

  it.each(['cancel','save','retry'] as const)('keeps tournament start out of profile editing until %s', async exit=>{
    const initial={...lobby,control}
    const {api,connection}=phone(initial)
    const startName={name:'Начать турнир'}
    const editName={name:'Изменить профиль'}
    render(<Phone api={api}/>)
    const start=await screen.findByRole('button',startName)
    if(exit==='cancel') fireEvent.click(start)
    fireEvent.click(screen.getByRole('button',editName))
    const save=screen.getByRole('button',{name:'Сохранить'})
    expect(screen.queryByRole('button',startName)).toBeNull()
    expect(screen.queryByRole('button',{name:'Подтвердить старт'})).toBeNull()

    if(exit==='cancel') {
      fireEvent.click(screen.getByRole('button',{name:'Отмена'}))
      expect(api.edit).not.toHaveBeenCalled()
    } else {
      const nickname='Александра Снежная'
      fireEvent.change(screen.getByRole('textbox',{name:'Имя игрока'}),{target:{value:nickname}})
      if(exit==='save') {
        api.edit.mockResolvedValueOnce({ok:false,error:'name_taken'})
        fireEvent.click(save)
        await screen.findByText('Это имя уже занято.')
        expect(screen.queryByRole('button',startName)).toBeNull()
        await waitFor(()=>expect(save).toHaveProperty('disabled',false))
      } else {
        act(()=>connection('interrupted'))
        expect(save).toHaveProperty('disabled',true)
        expect(screen.queryByRole('button',startName)).toBeNull()
        act(()=>connection('ready'))
        await waitFor(()=>expect(save).toHaveProperty('disabled',false))
        api.edit.mockRejectedValueOnce(new Error('connection closed'))
        fireEvent.click(save)
        const retry=await screen.findByRole('button',{name:'Повторить запрос'})
        await waitFor(()=>expect(retry).toHaveProperty('disabled',false))
        expect(screen.queryByRole('button',startName)).toBeNull()
      }
      api.state.mockResolvedValue({...initial,personal:{screen:'lobby',me:{...player,nickname},
        balance:50,profile_version:1,taken_avatars:['bear']}})
      fireEvent.click(exit==='save'?save:screen.getByRole('button',{name:'Повторить запрос'}))
      expect(await screen.findByRole('button',{...editName,description:nickname})).toBeTruthy()
      if(exit==='retry') expect(api.edit.mock.calls[1]).toEqual(api.edit.mock.calls[0])
    }

    await waitFor(()=>expect(screen.getByRole('button',startName)).toHaveProperty('disabled',false))
    expect(screen.queryByRole('textbox',{name:'Имя игрока'})).toBeNull()
    expect(api.step).not.toHaveBeenCalled()
  })

  it.each([220,144])('reveals the last lobby removal action inside a %ipx list',async listHeight=>{
    const members=Array.from({length:16},(_,index)=>({
      ...player,id:index===0?player.id:`member-${index}`,nickname:index===15?'Александра Константиновна Снежная':`Участник ${index+1}`,
      status:'active' as const,visible_balance:50,
    }))
    const scrollIntoView=vi.fn()
    const descriptor=Object.getOwnPropertyDescriptor(HTMLElement.prototype,'scrollIntoView')
    Object.defineProperty(HTMLElement.prototype,'scrollIntoView',{configurable:true,value:scrollIntoView})
    try {
      const {api}=phone({...lobby,control:{...control,roster:members}})
      render(<Phone api={api}/>)
      const list=await screen.findByRole('list',{name:'Участники'})
      const row=within(list).getAllByRole('listitem').at(-1)!
      Object.defineProperty(list,'clientHeight',{value:listHeight})
      Object.defineProperty(row,'offsetHeight',{value:180})
      const trigger=within(row).getByRole('button',{name:`Действия · ${members[15].nickname}`})
      expect(scrollIntoView).not.toHaveBeenCalled()
      trigger.focus()
      fireEvent.click(trigger)
      const remove=within(row).getByRole('button',{name:'Удалить регистрацию'})
      expect(scrollIntoView).toHaveBeenCalledExactlyOnceWith({block:'nearest'})
      expect(scrollIntoView.mock.contexts[0]).toBe(listHeight===144?remove:row)
      fireEvent.click(trigger)
      expect(within(row).queryByRole('button',{name:'Удалить регистрацию'})).toBeNull()
      expect(document.activeElement).toBe(trigger)
      expect(api.manage).not.toHaveBeenCalled()
    } finally {
      if(descriptor) Object.defineProperty(HTMLElement.prototype,'scrollIntoView',descriptor)
      else Reflect.deleteProperty(HTMLElement.prototype,'scrollIntoView')
    }
  })

  it('keeps a lobby row history separate from its removal menu and confirmation', async()=>{
    const other={...player,id:'other',nickname:'Александра Снежная'}
    const members=[player,other].map(face=>({...face,status:'active' as const,visible_balance:50}))
    const {api}=phone({...lobby,control:{...control,roster:members}})
    render(<Phone api={api}/>)
    const menu=await screen.findByRole('button',{name:`Действия · ${other.nickname}`})
    expect(screen.queryByRole('button',{name:`Действия · ${player.nickname}`})).toBeNull()
    fireEvent.click(menu)
    expect(api.history).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button',{name:'Удалить регистрацию'}))
    expect(api.manage).not.toHaveBeenCalled()
    const confirmation=screen.getByRole('group',{name:'Подтверждение'})
    expect(within(confirmation).getByText(`${other.nickname} исчезнет из списка участников, а аватар снова станет доступен.`)).toBeTruthy()
    expect(within(confirmation).getByRole('button',{name:'Удалить'}).closest('footer')).toBeTruthy()
    expect(screen.queryByRole('button',{name:'Начать турнир'})).toBeNull()
    fireEvent.click(within(confirmation).getByRole('button',{name:'Отмена'}))
    expect(screen.getByRole('button',{name:'Начать турнир'})).toBeTruthy()
    fireEvent.click(screen.getByRole('button',{name:`История · ${other.nickname}`}))
    await waitFor(()=>expect(api.history).toHaveBeenCalledExactlyOnceWith(other.id))
  })

  it('invalidates an open registration removal when the lobby ends',async()=>{
    const other={...player,id:'other',nickname:'Александра Снежная',status:'active',visible_balance:50} as const
    const initial:MyView={...lobby,control:{...control,roster:[other]}}
    const {api,refresh}=phone(initial)
    render(<Phone api={api}/>)
    fireEvent.click(await screen.findByRole('button',{name:`Действия · ${other.nickname}`}))
    fireEvent.click(screen.getByRole('button',{name:'Удалить регистрацию'}))
    expect(screen.getByText('Удалить регистрацию?')).toBeTruthy()
    api.state.mockResolvedValue({...initial,phase:'running',game:'rum_pong',game_id:'game',status:'intro',
      personal:{screen:'playing',me:player,balance:50,task:{kind:'wait'}}})
    await act(async()=>refresh())
    expect(screen.queryByText('Удалить регистрацию?')).toBeNull()
    expect(api.manage).not.toHaveBeenCalled()
  })

  it('provides a labelled registration heading and a waiting spinner while loading',async()=>{
    const {api}=phone(joining)
    let receive!:(view:MyView)=>void
    api.state.mockReturnValueOnce(new Promise(resolve=>{receive=resolve}))
    render(<Phone api={api}/>)
    const loading=await screen.findByRole('status')
    expect(loading.querySelector('[aria-hidden="true"][data-spinner]')).toBeTruthy()
    await act(async()=>receive(joining))
    expect(screen.getByRole('heading',{name:'Вступить в игру'})).toBeTruthy()
  })
  it.each(['phone','TV'])('distinguishes an initial outage from a stale snapshot on %s and recovers',async surface=>{
    const first = new Error('offline')
    const ready:TVView = {at:new Date().toISOString(),game:null,rules_until:null,next:null,
      current:{scene:'lobby',players:[player],registration_url:'/?tournament='+tournament}}
    let interrupt!:()=>void
    const watch:PlayerApi['watch']=(_,connection)=>{
      interrupt=()=>connection('interrupted')
      return ()=>{}
    }
    if(surface==='phone'){
      const {api}=phone(lobby)
      api.state.mockRejectedValueOnce(first)
      render(<Phone api={{...api,watch}}/>)
    }else{
      render(<Television api={{state:vi.fn().mockRejectedValueOnce(first).mockResolvedValue(ready),watch}}/>)
    }
    expect(await screen.findByText('Не удалось загрузить турнир.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button',{name:'Обновить'}))
    await screen.findByText(player.nickname)
    act(interrupt)
    expect(screen.getByText(player.nickname)).toBeTruthy()
    expect(screen.getByRole('status').textContent).toContain('Нет связи')
    fireEvent.click(screen.getByRole('button',{name:'Обновить'}))
    await waitFor(()=>expect(screen.queryByRole('status')).toBeNull())
  })

  it('shows a branded loading status before the application script runs', () => {
    const page = new DOMParser().parseFromString(readFileSync('index.html','utf8'), 'text/html')
    const splash = page.querySelector('#root [role="status"]')
    expect(splash?.textContent).toContain('Загрузка…')
    expect(splash?.querySelector('img')?.alt).toBe('Jingle Bets')
  })

  it('delays progress for slow profile saves, suppresses repeat submits and restores the draft on rejection', async () => {
    const {api} = phone(lobby)
    let finish!: (result:Awaited<ReturnType<PlayerApi['edit']>>) => void
    api.edit.mockReturnValueOnce(new Promise(resolve=>{ finish=resolve }))
    render(<Phone api={api}/>)
    fireEvent.click(await screen.findByRole('button',{name:'Изменить профиль'}))
    const button = screen.getByRole('button',{name:'Сохранить'})
    fireEvent.change(screen.getByRole('textbox'), {target:{value:'Пихта'}})
    vi.useFakeTimers()
    try {
      fireEvent.click(button)
      fireEvent.submit(button.closest('form')!)
      expect(api.edit).toHaveBeenCalledTimes(1)
      act(()=>vi.advanceTimersByTime(299))
      expect(button.textContent).toBe('Сохранить')
      act(()=>vi.advanceTimersByTime(1))
      expect(button.textContent).toBe('Сохраняем…')
      expect(button).toHaveProperty('disabled',true)
      await act(async()=>finish({ok:false,error:'name_taken'}))
      expect(button.textContent).toBe('Сохранить')
      expect(button).toHaveProperty('disabled',false)
      expect(screen.getByRole('textbox')).toHaveProperty('value','Пихта')
      expect(screen.getByRole('alert').textContent).toContain('занято')
      expect(screen.getByRole('alert').closest('aside')).toBeTruthy()
    } finally { vi.useRealTimers() }
  })

  it('marks only the pending bet and clears progress even after a lost reply',async()=>{
    const choices=[player,{...player,id:'other',nickname:'Второй'}]
    const {api}=phone({...lobby,phase:'running',game:'internal_timer',game_id:'game',duel_id:'duel',status:'playing',
      personal:{screen:'playing',me:player,balance:50,task:{kind:'bet',duel_id:'duel',window_no:1,version:0,
        editable:true,ticket:null,choices,stakes:[10,20]}}})
    let loseReply!: () => void
    api.bet.mockReturnValueOnce(new Promise((_,reject)=>{ loseReply=()=>reject(new Error('connection lost')) }))
    let completeRetry!:(reply:typeof ack)=>void
    api.bet.mockReturnValueOnce(new Promise(resolve=>{completeRetry=resolve}))
    render(<Phone api={api}/>)
    fireEvent.click(await screen.findByRole('button',{name:'Второй'}))
    fireEvent.click(screen.getByRole('button',{name:'20'}))
    const submit = screen.getByRole('button',{name:/Поставить 20 фишек/})
    fireEvent.click(submit)
    fireEvent.click(submit)
    expect(api.bet).toHaveBeenCalledTimes(1)
    expect(await screen.findByRole('button',{name:'Отправляем…'})).toBe(submit)
    await act(async()=>loseReply())
    expect(submit.textContent).toContain('Поставить 20 фишек')
    const retry=screen.getByRole('button',{name:'Повторить запрос'})
    expect(retry.closest('aside')).toBeTruthy()
    fireEvent.click(retry)
    expect(retry.querySelector('[data-spinner]')).toBeNull()
    expect((await screen.findByRole('button',{name:'Повторяем…'})).querySelector('[data-spinner][aria-hidden=true]')).toBeTruthy()
    let showRefreshed!:(view:MyView)=>void
    const settled=await api.state()
    api.state.mockReturnValueOnce(new Promise(resolve=>{showRefreshed=resolve}))
    await act(async()=>completeRetry(ack))
    expect(screen.getByRole('status').textContent).toBe('Обновляем данные…')
    expect(screen.queryByText('Повторяем…')).toBeNull()
    expect(submit).toHaveProperty('disabled',true)
    await act(async()=>showRefreshed(settled))
    await waitFor(()=>expect(submit).toHaveProperty('disabled',false))
    expect(api.bet.mock.calls[1]).toEqual(api.bet.mock.calls[0])
  })

  it.each(['place','edit','cancel','close'] as const)('keeps one bet progress indicator through an early Realtime update and a slow final read (%s)',async action=>{
    const opponent={...player,id:'opponent',nickname:'Второй игрок'}
    const hadTicket=action==='edit'||action==='cancel'
    const ticket={pick_id:opponent.id,stake:10,version:1,multiplier:2,status:'open'} as const
    const starting:Extract<MyTask,{kind:'bet'}>={kind:'bet',duel_id:'duel',window_no:1,version:hadTicket?1:0,editable:true,
      choices:[player,opponent],stakes:[10,20],ticket:hadTicket?ticket:null}
    const initial:MyView={...lobby,phase:'running',game:'memory',game_id:'game',duel_id:'duel',status:'playing',
      personal:{screen:'playing',me:player,balance:hadTicket?40:50,task:starting}}
    const next:MyView={...initial,personal:{screen:'playing',me:player,balance:action==='cancel'?50:30,
      task:action==='close'?{kind:'wait'}:{...starting,version:starting.version+1,
        ticket:action==='cancel'?null:{...ticket,stake:20,version:starting.version+1}}}}
    const {api,refresh}=phone(initial)
    let accept!:(acknowledged:typeof ack)=>void
    let completeRead!:(view:MyView)=>void
    api.bet.mockReturnValueOnce(new Promise(resolve=>{accept=resolve}))
    const {container}=render(<Phone api={api}/>)
    const region=await screen.findByRole('region',{name:'Ставка на дуэль'})
    if(action==='edit') fireEvent.click(within(region).getByRole('button',{name:'Изменить'}))
    if(action==='place'||action==='close') fireEvent.click(within(region).getByRole('button',{name:opponent.nickname}))
    if(action!=='cancel') fireEvent.click(within(region).getByRole('button',{name:'20'}))
    const button=within(region).getByRole('button',{name:action==='cancel'?'Отменить ставку'
      :action==='edit'?'Подтвердить изменение':'Поставить 20 фишек'})
    const label=action==='cancel'?'Отменяем…':'Отправляем…'
    const balanceName=new RegExp(`^${action==='cancel'?50:30} фишек`)
    const spinners=()=>container.querySelectorAll('[data-spinner]')
    vi.useFakeTimers()
    try {
      fireEvent.click(button)
      act(()=>vi.advanceTimersByTime(299))
      expect(spinners()).toHaveLength(0)
      act(()=>vi.advanceTimersByTime(1))
      expect(screen.getByRole('button',{name:label})).toBe(button)
      expect(spinners()).toHaveLength(1)
      api.state.mockResolvedValue(next)
      await act(async()=>refresh())
      expect(screen.getByRole('button',{name:balanceName})).toHaveProperty('disabled',true)
      if(action==='place'||action==='edit') expect(screen.getByText('20 фишек')).toBeTruthy()
      else expect(screen.queryByText('Ставка принята')).toBeNull()
      expect(screen.getByRole('status').textContent).toBe('Обновляем данные…')
      expect(screen.queryByText(label,{exact:true})).toBeNull()
      expect(spinners()).toHaveLength(1)
      api.state.mockReturnValueOnce(new Promise(resolve=>{completeRead=resolve}))
      await act(async()=>accept(ack))
      expect(screen.getByRole('status').textContent).toBe('Обновляем данные…')
      expect(spinners()).toHaveLength(1)
      await act(async()=>completeRead(next))
      expect(spinners()).toHaveLength(0)
      expect(screen.getByRole('button',{name:balanceName})).toHaveProperty('disabled',false)
      expect(api.bet).toHaveBeenCalledTimes(1)
    } finally { vi.useRealTimers() }
  })

  it.each(['join','edit'] as const)('keeps one profile progress indicator through a new snapshot and the final read (%s)',async action=>{
    const {api,refresh}=phone(action==='join'?joining:lobby)
    const updated:MyView={...lobby,personal:{screen:'lobby',balance:50,taken_avatars:['bear'],profile_version:1,
      me:{...player,nickname:'Пихта'}}}
    let accept!:(acknowledged:typeof ack)=>void
    let completeRead!:(view:MyView)=>void
    api[action].mockReturnValueOnce(new Promise(resolve=>{accept=resolve}))
    const {container}=render(<Phone api={api}/>)
    if(action==='edit') fireEvent.click(await screen.findByRole('button',{name:'Изменить профиль'}))
    else fireEvent.click(await screen.findByRole('radio',{name:'Медведь'}))
    fireEvent.change(screen.getByRole('textbox',{name:'Имя игрока'}),{target:{value:'Пихта'}})
    const button=screen.getByRole('button',{name:action==='edit'?'Сохранить':'Вступить'})
    const label=action==='edit'?'Сохраняем…':'Отправляем…'
    const spinners=()=>container.querySelectorAll('[data-spinner]')
    vi.useFakeTimers()
    try {
      fireEvent.click(button)
      act(()=>vi.advanceTimersByTime(300))
      expect(screen.getByRole('button',{name:label})).toBe(button)
      api.state.mockResolvedValue(updated)
      await act(async()=>refresh())
      expect(within(screen.getByRole('group',{name:'Ваш профиль'})).getByText('Пихта')).toBeTruthy()
      expect(spinners()).toHaveLength(1)
      if(action==='join') expect(screen.getByRole('status').textContent).toBe('Обновляем данные…')
      else expect(screen.getByRole('button',{name:label})).toBe(button)
      api.state.mockReturnValueOnce(new Promise(resolve=>{completeRead=resolve}))
      await act(async()=>accept(ack))
      expect(screen.getByRole('status').textContent).toBe('Обновляем данные…')
      expect(screen.queryByText(label,{exact:true})).toBeNull()
      expect(spinners()).toHaveLength(1)
      expect(screen.getByRole('button',{name:'Изменить профиль'})).toHaveProperty('disabled',true)
      await act(async()=>completeRead(updated))
      expect(spinners()).toHaveLength(0)
      expect(screen.getByRole('button',{name:'Изменить профиль'})).toHaveProperty('disabled',false)
    } finally { vi.useRealTimers() }
  })

  it('shows the cancellation spinner only for a pending request and removes the accepted ticket on acknowledgement',async()=>{
    const task={kind:'bet',duel_id:'duel',window_no:1,version:1,editable:true,choices:[player,{...player,id:'opponent'}],
      stakes:[10,20],ticket:{pick_id:'opponent',stake:10,version:1,multiplier:2,status:'open'}} as const
    const state:MyView={...lobby,phase:'running',game:'memory',game_id:'game',duel_id:'duel',status:'playing',
      personal:{screen:'playing',me:player,balance:40,task:{...task,choices:[...task.choices],stakes:[...task.stakes]}}}
    const {api}=phone(state)
    let finish!:(reply:typeof ack)=>void
    api.bet.mockReturnValueOnce(new Promise(resolve=>{finish=resolve}))
    render(<Phone api={api}/>)
    const cancel=await screen.findByRole('button',{name:'Отменить ставку'})
    fireEvent.click(cancel)
    expect(cancel.querySelector('[data-spinner]')).toBeNull()
    expect((await screen.findByRole('button',{name:'Отменяем…'})).querySelector('[data-spinner][aria-hidden=true]')).toBeTruthy()
    api.state.mockResolvedValue({...state,personal:{screen:'playing',me:player,balance:50,
      task:{...task,choices:[...task.choices],stakes:[...task.stakes],ticket:null,version:2}}})
    await act(async()=>finish(ack))
    expect(screen.queryByText('Ставка принята')).toBeNull()
    expect(api.bet).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({action:'cancel',bet_version:1,window_no:1}))
  })

  it('offers Hold’em chip issue from its introduction and the physical pot tool during play',async()=>{
    const intro:MyView={...lobby,phase:'running',game:'holdem',game_id:'poker',status:'intro',
      personal:{screen:'playing',me:player,balance:50,task:{kind:'wait'}},control:{...control,can_skip:true}}
    const {api,refresh}=phone(intro)
    render(<Phone api={api}/>)
    fireEvent.click(await screen.findByRole('button',{name:'Выдать фишки'}))
    expect(api.step).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({action:'issue_chips',game_id:'poker'}))
    api.state.mockResolvedValue({...intro,status:'playing',control:{...control,casino_stage:'playing',count_sheet:[]}})
    await act(async()=>refresh())
    const pot=await screen.findByRole('button',{name:'Разделить банк'})
    expect(pot.closest('details')).toBeNull()
    fireEvent.click(pot)
    expect(await screen.findByRole('heading',{name:'Разделить банк'})).toBeTruthy()
    expect(api.casino).not.toHaveBeenCalled()
  })

  it.each([200,190])('reconciles the Hold’em sheet with early collections, warning only for the %i stack mismatch',async second=>{
    const opponent={...player,id:'opponent',nickname:'Другой игрок'}
    const away={...player,id:'left',nickname:'Ушедший игрок'}
    const members=[player,opponent,away]
    const rows=members.map((who,index)=>({player_id:who.id,opening:[200,190,110][index],
      value:[250,second,50][index],version:1,checked:index===2,early:index===2,corrected:false}))
    const {api}=phone({...lobby,phase:'running',game:'holdem',game_id:'poker',status:'review',
      personal:{screen:'playing',me:player,balance:200,task:{kind:'wait'}},control:{...control,
        roster:members.map((person,index)=>({...person,status:index===2?'withdrawn':'active',visible_balance:rows[index].opening})),
        casino_stage:'review',review_ready:true,count_sheet:rows}})
    render(<Phone api={api}/>)
    const sheet=await screen.findByRole('region',{name:'Ведомость фишек'})
    expect(within(sheet).getByText(`Итого собрано · ${second+300}`)).toBeTruthy()
    expect(within(sheet).getByText('Итого выдано · 500')).toBeTruthy()
    expect(within(sheet).getByText('Собрано досрочно · 50')).toBeTruthy()
    if(second===190) expect(within(sheet).getByRole('alert').textContent).toMatch(/не совпадает/)
    else expect(within(sheet).queryByRole('alert')).toBeNull()
    const confirm=screen.getByRole('button',{name:'Подтвердить ведомость'})
    expect(confirm).toHaveProperty('disabled',false)
    fireEvent.click(confirm)
    expect(api.confirm).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({game_id:'poker',duel_id:null}))
  })

  it('keeps long names and separated signed changes in the compact Hold’em sheet while an edit is open',async()=>{
    const members=['Испытатель000001','Испытатель000002','Испытатель000003','Испытатель000004']
      .map((nickname,i)=>({...player,id:`seat-${i}`,nickname}))
    const rows=members.map((who,index)=>({player_id:who.id,opening:[100,150,150,100][index],
      value:[null,50,140,200][index],version:1,checked:index===1,early:index===1,corrected:false}))
    const {api}=phone({...lobby,phase:'running',game:'holdem',game_id:'poker',status:'playing',
      personal:{screen:'playing',me:player,balance:100,task:{kind:'wait'}},control:{...control,
        roster:members.map((person,index)=>({...person,status:index===1?'withdrawn':'active',visible_balance:rows[index].opening})),
        casino_stage:'collecting',count_sheet:rows}})
    render(<Phone api={api}/>)
    const sheet=await screen.findByRole('region',{name:'Ведомость фишек'})
    expect(sheet.classList.contains(styles.holdemSheet)).toBe(true)
    expect(within(sheet).getByText('Итого собрано · 390 · Ожидают подсчёта: 1')).toBeTruthy()
    const table=within(sheet).getByRole('table')
    expect(within(table).getAllByRole('columnheader').map(head=>head.textContent)).toEqual(['Игрок','Выдано','Итог','Изменение'])
    for(const [index,person] of members.entries()){
      const row=within(table).getByRole('rowheader',{name:person.nickname}).closest('tr')!
      const expected=[[100,'Ожидается',''],[150,50,'-100'],[150,140,'-10'],[100,200,'+100']][index].map(String)
      expect(within(row).getAllByRole('cell').map(cell=>cell.textContent)).toEqual(expected)
    }
    fireEvent.click(within(sheet).getByRole('button',{name:`Исправить подсчёт · ${members[0].nickname}`}))
    const field=within(sheet).getByRole('spinbutton',{name:`Подсчёт · ${members[0].nickname}`})
    fireEvent.change(field,{target:{value:'100'}})
    expect(field).toHaveProperty('value','100')
    expect(within(sheet).getByRole('button',{name:'Сохранить подсчёт'})).toHaveProperty('disabled',false)
  })

  it.each(['holdem','blackjack','card_roulette'] as const)('shows only the total and each opening amount when issuing %s chips',async game=>{
    const members=Array.from({length:16},(_,index)=>({...player,id:`holdem-${index}`,
      nickname:`ИспытательЩЩЩЩ${String(index+1).padStart(2,'0')}`}))
    const {api}=phone({...lobby,phase:'running',game,game_id:'casino',status:'playing',
      personal:{screen:'playing',me:player,balance:50,task:{kind:'wait'}},control:{...control,casino_stage:'issued',
        roster:members.map(person=>({...person,status:'active',visible_balance:50})),
        count_sheet:members.map((person,i)=>({player_id:person.id,opening:i===0?10:50,value:null,version:0,checked:false,early:false,corrected:false})),
        allocation:Object.fromEntries(members.map((person,i)=>[person.id,i===0?{5:2}:{5:2,10:2,20:1}]))}})
    render(<Phone api={api}/>)
    const sheet=await screen.findByRole('region',{name:'Ведомость фишек'})
    expect(sheet.classList.contains(styles.holdemSheet)).toBe(true)
    expect(within(sheet).getAllByRole('columnheader').map(head=>head.textContent)).toEqual(['Игрок','К выдаче'])
    expect(within(sheet).getByText('Всего к выдаче · 760')).toBeTruthy()
    expect(sheet.textContent).not.toMatch(/Номиналы|×/)
    const rows=within(sheet).getAllByRole('rowheader')
    expect(rows.map(row=>row.textContent)).toEqual(members.map(person=>person.nickname))
    expect(rows.map(row=>within(row.closest('tr')!).getByRole('cell').textContent)).toEqual(['10',...Array(15).fill('50')])
  })

  it('shows Hold’em rules and the ranked hands on the read-only TV',async()=>{
    const data:TVView={game:'holdem',at:new Date().toISOString(),rules_until:null,next:null,current:{
      scene:'intro',game:'holdem'}}
    render(<Television api={{state:async()=>data,watch:()=>()=>undefined}}/>)
    expect(await screen.findByText(/пять раздач/i)).toBeTruthy()
    expect(screen.getByText(/без блайндов и анте/i)).toBeTruthy()
    expect(screen.getByText(/роял-флеш/i)).toBeTruthy()
    expect(screen.getByText(/старшая карта/i)).toBeTruthy()
    expect(screen.queryAllByRole('button')).toEqual([])
  })

  it('accepts the Hold’em TV scene with a scoped first-player face',async()=>{
    const data:TVView={game:'holdem',at:new Date().toISOString(),rules_until:null,next:null,current:{
      scene:'casino',game:'holdem',first_actor:player}}
    const fetch=vi.spyOn(globalThis,'fetch').mockImplementation(async()=>new Response(JSON.stringify({ok:true,data}),
      {headers:{'Content-Type':'application/json'}}))
    try {
      const transport=tvApi('http://localhost:54821','test-key',tournament,'synthetic-invite')
      await expect(transport.state()).resolves.toEqual(data)
      render(<Television api={{state:transport.state,watch:()=>()=>undefined}}/>)
      expect(await screen.findByText(/Первый ход.*Северный медведь/i)).toBeTruthy()
    } finally { fetch.mockRestore() }
  })

  it('enters Hold’em stacks clockwise, identifies both folded rows of an invalid side pot and clears without any write',async()=>{
    const b={...player,id:'b',nickname:'Второй игрок'}
    const c={...player,id:'c',nickname:'Третий игрок'}
    const members=[player,b,c]
    const {api}=phone({...lobby,phase:'running',game:'holdem',game_id:'poker',status:'playing',
      personal:{screen:'playing',me:player,balance:50,task:{kind:'wait'}},control:{
        ...control,casino_stage:'playing',first_actor:b.id,
        count_sheet:members.map(person=>({player_id:person.id,opening:50,value:null,version:0,checked:false,early:false,corrected:false})),
        roster:members.map(person=>({...person,status:'active',visible_balance:50})),
      }})
    render(<Phone api={api}/>)
    expect(await screen.findByText(/Первый ход в первой раздаче.*Второй игрок/i)).toBeTruthy()
    fireEvent.click(screen.getByRole('button',{name:'Разделить банк'}))
    const panel=await screen.findByRole('region',{name:'Расчёт банка'})
    expect(within(panel).getByText(/отдельной стопкой.*по часовой стрелке/i)).toBeTruthy()
    const seat=within(panel).getByLabelText('Игрок по часовой стрелке')
    for(const [index,person] of members.entries()){
      fireEvent.change(seat,{target:{value:person.id}})
      fireEvent.click(within(panel).getByRole('button',{name:'Добавить игрока'}))
      const row=within(panel).getByRole('group',{name:person.nickname})
      fireEvent.change(within(row).getByLabelText('Вклад'),{target:{value:index===0?'30':'70'}})
      if(index>0) fireEvent.click(within(row).getByRole('checkbox',{name:'Пас'}))
      else fireEvent.change(within(row).getByLabelText('Место'),{target:{value:'1'}})
    }
    fireEvent.click(within(panel).getByRole('button',{name:'Рассчитать'}))
    expect(within(panel).getByRole('alert').textContent).toMatch(/Второй игрок.*Третий игрок.*Проверьте ввод/i)
    expect(within(panel).getByRole('group',{name:b.nickname}).getAttribute('aria-invalid')).toBe('true')
    expect(within(panel).getByRole('group',{name:c.nickname}).getAttribute('aria-invalid')).toBe('true')
    expect(within(panel).queryByText(/Основной банк/)).toBeNull()
    for(const person of [b,c]){
      const row=within(panel).getByRole('group',{name:person.nickname})
      fireEvent.click(within(row).getByRole('checkbox',{name:'Пас'}))
      fireEvent.change(within(row).getByLabelText('Место'),{target:{value:'2'}})
    }
    fireEvent.click(within(panel).getByRole('button',{name:'Рассчитать'}))
    expect(within(panel).getByText('Основной банк · 90')).toBeTruthy()
    expect(within(panel).getByText('Боковой банк 1 · 80')).toBeTruthy()
    fireEvent.click(within(panel).getByRole('button',{name:'Очистить расчёт'}))
    expect(within(panel).queryByText(/Основной банк/)).toBeNull()
    expect(within(panel).queryByRole('group',{name:b.nickname})).toBeNull()
    expect(api.casino).not.toHaveBeenCalled()
    expect(api.count).not.toHaveBeenCalled()
    expect(api.confirm).not.toHaveBeenCalled()
  })

  const minesState:GameStates['minesweeper']={
    teams:{A:[player.id],B:['opponent']},starts:'A',active:'A',mode:'regular',
    scores:{A:-2,B:2},turns:{A:1,B:1},cups_left:{A:15,B:15},
    scouts_left:{A:3,B:3},scouted:false,mines_left:{A:3,B:3},
  }

  it('starts Minesweeper from its own introduction with the existing team command',async()=>{
    const {api}=phone({...lobby,phase:'running',game:'minesweeper',game_id:'mines',status:'intro',
      personal:{screen:'playing',me:player,balance:50,task:{kind:'wait'}},control:{...control,can_skip:true}})
    render(<Phone api={api}/>)
    fireEvent.click(await screen.findByRole('button',{name:'Начать Сапёр'}))
    expect(api.step).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({action:'start_team',game_id:'mines'}))
  })

  it('scouts without advancing and records the declared Minesweeper outcome on the organizer phone',async()=>{
    const opponent={...player,id:'opponent',nickname:'Второй игрок'}
    const view:MyView={...lobby,phase:'running',game:'minesweeper',game_id:'mines',status:'playing',
      personal:{screen:'playing',me:player,balance:50,task:{kind:'wait'}},control:{...control,scoring:minesState,
        roster:[player,opponent].map(person=>({...person,status:'active',visible_balance:50}))}}
    const {api}=phone(view)
    render(<Phone api={api}/>)
    expect(await screen.findByText('Ходит команда А.')).toBeTruthy()
    expect(screen.getByText(/А −2 : 2 Б/)).toBeTruthy()
    api.state.mockResolvedValue({...view,control:{...view.control!,can_undo_step:true,
      scoring:{...minesState,scouted:true,scouts_left:{A:2,B:3}}}})
    fireEvent.click(screen.getByRole('button',{name:'Разведка'}))
    expect(api.score).toHaveBeenLastCalledWith(expect.objectContaining({game_id:'mines',action:'scout'}))
    await waitFor(()=>expect(screen.getByRole('button',{name:'Разведка'})).toHaveProperty('disabled',true))
    expect(screen.getByText('Ходит команда А.')).toBeTruthy()
    expect(screen.getByText(/Разведка · А 2 : 3 Б/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button',{name:/Разминировано/}))
    expect(api.score).toHaveBeenLastCalledWith(expect.objectContaining({game_id:'mines',action:'mine',outcome:'defused'}))
  })

  it('shows a Mini Minesweeper review with exclusions, undo and explicit confirmation',async()=>{
    const opponent={...player,id:'opponent',nickname:'Второй игрок'}
    const view:MyView={...lobby,phase:'running',game:'minesweeper',game_id:'mines',status:'review',
      personal:{screen:'playing',me:player,balance:50,task:{kind:'wait'}},control:{...control,review_ready:true,can_undo_step:true,
        draft:{type:'team',winner:'A',excluded:[]},scoring:{...minesState,mode:'mini',scores:{A:2,B:1},cups_left:{A:3,B:3},
          mines_left:{A:1,B:0}},roster:[player,opponent].map(person=>({...person,status:'active',visible_balance:50}))}}
    const {api}=phone(view)
    render(<Phone api={api}/>)
    expect(await screen.findByText('Мини-сапёр')).toBeTruthy()
    expect(screen.getByText(/Победила команда А/)).toBeTruthy()
    expect(screen.queryByRole('button',{name:'Разведка'})).toBeNull()
    expect(screen.queryByRole('button',{name:/Безопасно/})).toBeNull()
    fireEvent.click(screen.getByRole('button',{name:'Кто не участвовал?'}))
    fireEvent.click(screen.getByRole('checkbox',{name:player.nickname}))
    expect(api.score).toHaveBeenCalledWith(expect.objectContaining({action:'set_exclusions',excluded:[player.id]}))
    await waitFor(()=>expect(screen.getByRole('button',{name:'Отменить последнее действие'})).toHaveProperty('disabled',false))
    fireEvent.click(screen.getByRole('button',{name:'Отменить последнее действие'}))
    expect(api.score).toHaveBeenCalledWith(expect.objectContaining({action:'undo_step'}))
    await waitFor(()=>expect(screen.getByRole('button',{name:'Подтвердить результат'})).toHaveProperty('disabled',false))
    fireEvent.click(screen.getByRole('button',{name:'Подтвердить результат'}))
    expect(api.confirm).toHaveBeenCalledWith(expect.objectContaining({game_id:'mines',duel_id:null}))
  })

  it('renders the signed Minesweeper scores, turns and scouting on the read-only TV without physical locations',async()=>{
    const opponent={...player,id:'opponent',nickname:'Второй игрок'}
    const data:TVView={game:'minesweeper',at:new Date().toISOString(),rules_until:null,next:null,current:{
      scene:'teams',teams:{A:[player],B:[opponent]},starts:'A',award:40,scores:minesState}}
    const fetch=vi.spyOn(globalThis,'fetch').mockImplementation(async()=>new Response(JSON.stringify({ok:true,data}),
      {headers:{'Content-Type':'application/json'}}))
    try{
      const transport=tvApi('http://localhost:54821','test-key',tournament,'synthetic-invite')
      await expect(transport.state()).resolves.toEqual(data)
      render(<Television api={{state:transport.state,watch:()=>()=>undefined}}/>)
      expect(await screen.findByRole('heading',{name:'Сапёр'})).toBeTruthy()
      expect(screen.getByText(/А −2 : 2 Б/)).toBeTruthy()
      expect(screen.getByText(/Ходы · А 1 : 1 Б/)).toBeTruthy()
      expect(screen.queryByText(/Начинает команда/)).toBeNull()
      expect(screen.getByText(/Разведка · А 3 : 3 Б/)).toBeTruthy()
      expect(screen.getByText(/Стаканы · А 15 : 15 Б/)).toBeTruthy()
      expect(screen.queryAllByRole('button')).toEqual([])
    }finally{fetch.mockRestore()}
  })

  it.each([
    [{cups_left:{A:16,B:4},mines_left:{A:4,B:4}},['Безопасно','Ложная тревога']],
    [{cups_left:{A:16,B:9},mines_left:{A:4,B:0}},['Взрыв','Разминировано']],
  ] as const)('blocks only the impossible outcomes on the opposing Minesweeper board',async(field,unavailable)=>{
    const {api}=phone({...lobby,phase:'running',game:'minesweeper',game_id:'mines',status:'playing',
      personal:{screen:'playing',me:player,balance:50,task:{kind:'wait'}},control:{...control,scoring:{...minesState,...field}}})
    render(<Phone api={api}/>)
    const moves=await screen.findByRole('group',{name:'Результат хода'})
    for(const name of ['Безопасно','Взрыв','Разминировано','Ложная тревога'] as const){
      expect(within(moves).getByRole('button',{name:new RegExp(name)})).toHaveProperty('disabled',
        unavailable.some(action=>action===name))
    }
  })

  it('shows the regular and mini Minesweeper rules on TV with the award',async()=>{
    const intro:TVView={game:'minesweeper',at:new Date().toISOString(),rules_until:null,next:null,current:{scene:'intro',game:'minesweeper'}}
    render(<Television api={{state:async()=>intro,watch:()=>()=>undefined}}/>)
    expect(await screen.findByText(/16 стаканов.*4 мины/i)).toBeTruthy()
    expect(screen.getByText(/рукой.*ряд, столбец или квадрат 2 × 2.*без координат/i)).toBeTruthy()
    expect(screen.getByText(/12 ходов/i)).toBeTruthy()
    expect(screen.getByText(/Мини-сапёр.*4 стакана.*одной мине/i)).toBeTruthy()
    expect(screen.getByText(/40 фишек/i)).toBeTruthy()
    expect(screen.getByText(/победителя определяйте после двух ходов/i)).toBeTruthy()
    expect(screen.getByText(/мины ещё скрыты.*оставшихся стаканах/i)).toBeTruthy()
  })

  it('prompts the organizer and TV to set up each new Mini Minesweeper field and clears the prompt on the first reveal',async()=>{
    const opponent={...player,id:'opponent',nickname:'Второй игрок'}
    const fresh:GameStates['minesweeper']={...minesState,mode:'mini',active:'A',scores:{A:0,B:0},
      turns:{A:0,B:0},cups_left:{A:4,B:4},mines_left:{A:1,B:1}}
    const played:GameStates['minesweeper']={...fresh,active:'B',scores:{A:1,B:0},turns:{A:1,B:0},cups_left:{A:4,B:3}}
    const view=(scoring:GameStates['minesweeper']):MyView=>({...lobby,phase:'running',game:'minesweeper',game_id:'mines',status:'playing',
      personal:{screen:'playing',me:player,balance:50,task:{kind:'wait'}},control:{...control,scoring}})
    const broadcast=(scores:GameStates['minesweeper']):TVView=>({game:'minesweeper',at:new Date().toISOString(),rules_until:null,next:null,current:{
      scene:'teams',teams:{A:[player],B:[opponent]},starts:'A',award:40,scores}})
    let tv=broadcast(fresh),notifyTv=()=>{}
    const {api,refresh}=phone(view(fresh))
    const prompt='Поставьте по 4 стакана и спрячьте по одной мине. Счёт с нуля.'
    const organizer=render(<Phone api={api}/>).container
    const television=render(<Television api={{state:async()=>tv,watch:notify=>{notifyTv=notify;return()=>{}}}}/>).container
    expect(await within(organizer).findByText(prompt)).toBeTruthy()
    expect(await within(television).findByText(prompt)).toBeTruthy()
    tv=broadcast(played)
    api.state.mockResolvedValue(view(played))
    await act(async()=>{refresh();notifyTv()})
    expect(screen.queryByText(prompt)).toBeNull()
    tv=broadcast(fresh)
    api.state.mockResolvedValue(view(fresh))
    await act(async()=>{refresh();notifyTv()})
    expect(within(organizer).getByText(prompt)).toBeTruthy()
    expect(within(television).getByText(prompt)).toBeTruthy()
  })

  it('starts Bounce Pong with its own team command from the introduction',async()=>{
    const {api}=phone({...lobby,phase:'running',game:'bounce_pong',game_id:'bounce',status:'intro',
      personal:{screen:'playing',me:player,balance:50,task:{kind:'wait'}},control:{...control,can_skip:true}})
    render(<Phone api={api}/>)
    fireEvent.click(await screen.findByRole('button',{name:'Начать Понг с отскоком'}))
    expect(api.step).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({action:'start_team',game_id:'bounce'}))
  })

  it('uses one shared field on the organizer phone, disables exhausted hits and stops for immediate review',async()=>{
    const opponent={...player,id:'opponent',nickname:'Второй игрок'}
    const view:MyView={...lobby,phase:'running',game:'bounce_pong',game_id:'bounce',status:'playing',
      personal:{screen:'playing',me:player,balance:50,task:{kind:'wait'}},control:{...control,scoring:bounceSetup,
        can_undo_step:true,roster:[player,opponent].map(p=>({...p,status:'active',visible_balance:50}))}}
    const {api}=phone(view)
    render(<Phone api={api}/>)
    expect(await screen.findByText('Ходит команда Б.')).toBeTruthy()
    expect(screen.getByText('2 очка · 0')).toBeTruthy()
    expect(screen.getByRole('button',{name:'2 очка'})).toHaveProperty('disabled',true)
    expect(screen.getByRole('button',{name:'5 очков'})).toHaveProperty('disabled',true)
    api.state.mockResolvedValue({...view,status:'review',control:{...view.control!,review_ready:true,
      draft:{type:'team',winner:'B',excluded:[]}}})
    fireEvent.click(screen.getByRole('button',{name:'3 очка'}))
    expect(api.score).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({action:'throw',game_id:'bounce',points:3}))
    expect(await screen.findByText(/Победила команда Б/)).toBeTruthy()
    expect(screen.queryByRole('button',{name:'Промах'})).toBeNull()
    expect(screen.getByRole('button',{name:'Подтвердить результат'}).closest('footer')).toBeTruthy()
    fireEvent.click(screen.getByRole('button',{name:'Отменить последнее действие'}))
    expect(api.score).toHaveBeenLastCalledWith(expect.objectContaining({action:'undo_step',game_id:'bounce'}))
  })

  it('shows shared Bounce Pong scores, cups and active team on TV using the documented scores payload',async()=>{
    const opponent={...player,id:'opponent',nickname:'Второй игрок'}
    const data:TVView={game:'bounce_pong',at:new Date().toISOString(),rules_until:null,next:null,current:{
      scene:'teams',teams:{A:[player],B:[opponent]},starts:'A',award:80,scores:bounceSetup}}
    const fetch=vi.spyOn(globalThis,'fetch').mockImplementation(async()=>new Response(JSON.stringify({ok:true,data}),
      {headers:{'Content-Type':'application/json'}}))
    try {
      const transport=tvApi('http://localhost:54821','test-key',tournament,'synthetic-invite')
      await expect(transport.state()).resolves.toEqual(data)
      render(<Television api={{state:transport.state,watch:()=>()=>undefined}}/>)
      expect(await screen.findByRole('heading',{name:'Понг с отскоком'})).toBeTruthy()
      expect(screen.getByText('Ходит команда Б.')).toBeTruthy()
      expect(screen.getByText('2 очка · 0')).toBeTruthy()
      expect(screen.getByText(/За победу · 80 фишек/)).toBeTruthy()
      expect(screen.queryAllByRole('button')).toEqual([])
    } finally { fetch.mockRestore() }
  })

  it('explains the single Bounce Pong field, bounce, immediate threshold and award on the introduction',async()=>{
    const intro:TVView={game:'bounce_pong',at:new Date().toISOString(),rules_until:null,next:null,current:{scene:'intro',game:'bounce_pong'}}
    render(<Television api={{state:async()=>intro,watch:()=>()=>undefined}}/>)
    expect(await screen.findByText(/общее поле.*20 стаканов/i)).toBeTruthy()
    expect(screen.getByText(/ровно один отскок/i)).toBeTruthy()
    expect(screen.getByText(/28.*сразу.*80 фишек/i)).toBeTruthy()
  })

  const bounceMembers=Array.from({length:16},(_,index)=>({
    ...player,id:`bounce-player-${index+1}`,nickname:`ДлинноеИмяУчастника${index+1}`,
  }))
  const bounceFullSetup={...bounceSetup,teams:{
    A:bounceMembers.slice(0,8).map(person=>person.id),B:bounceMembers.slice(8).map(person=>person.id),
  }}

  it('keeps Bounce Pong scoring and undo above the full rosters on the organizer phone',async()=>{
    const {api}=phone({...lobby,phase:'running',game:'bounce_pong',game_id:'bounce',status:'playing',
      personal:{screen:'playing',me:player,balance:50,task:{kind:'wait'}},control:{...control,scoring:bounceFullSetup,can_undo_step:true,
        roster:bounceMembers.map(person=>({...person,status:'active',visible_balance:50}))}})
    render(<Phone api={api}/>)
    const scoring=await screen.findByRole('group',{name:'Результат броска'})
    const undo=screen.getByRole('button',{name:'Отменить последнее действие'})
    const rosters=screen.getByRole('list',{name:'Составы команд'})
    expect(within(rosters).getAllByRole('list').map(list=>list.children.length)).toEqual([8,8])
    expect(undo.compareDocumentPosition(rosters)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(scoring.compareDocumentPosition(undo)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByRole('list',{name:'Стаканы на общем поле'}).classList.contains(styles.bounceCups)).toBe(true)
    for(const member of bounceMembers) expect(rosters.textContent).toContain(member.nickname)
  })

  it.each([false,true])('keeps 16 Bounce Pong players and the compact shared cups on TV (review=%s)',async review=>{
    const live=review?{...bounceFullSetup,scores:{A:25,B:29},remaining:{1:1,2:0,3:0,5:0}}:bounceFullSetup
    const view:TVView={game:'bounce_pong',at:new Date().toISOString(),rules_until:null,next:null,current:{
      scene:'teams',teams:{A:bounceMembers.slice(0,8),B:bounceMembers.slice(8)},starts:live.starts,award:80,scores:live}}
    render(<Television api={{state:async()=>view,watch:()=>()=>undefined}}/>)
    const body=(await screen.findByRole('heading',{name:'Понг с отскоком'})).closest('section')!
    const cups=within(body).getByRole('list',{name:'Стаканы на общем поле'})
    expect(body.classList.contains(styles.bounceBroadcast)).toBe(true)
    expect(cups.classList.contains(styles.bounceCups)).toBe(true)
    expect(within(body).queryByText(/Начинает команда/)).toBeNull()
    expect(Boolean(within(body).queryByText('Проверка результата'))).toBe(review)
    expect(within(cups).getAllByRole('listitem')).toHaveLength(4)
    for(const member of bounceMembers) expect(within(body).getByText(member.nickname)).toBeTruthy()
    if(review) {
      expect(within(body).getByText(/25 : 29/)).toBeTruthy()
      expect(within(body).queryByText(/Ходит команда/)).toBeNull()
    }
  })

  it('states the legal target and immediate finish in natural Russian Bounce Pong rules',async()=>{
    const intro:TVView={game:'bounce_pong',at:new Date().toISOString(),rules_until:null,next:null,current:{scene:'intro',game:'bounce_pong'}}
    render(<Television api={{state:async()=>intro,watch:()=>()=>undefined}}/>)
    expect(await screen.findByText(/Цельтесь в любой оставшийся стакан/i)).toBeTruthy()
    expect(screen.getByText(/Уберите стакан, в который попали/i)).toBeTruthy()
    expect(screen.getByText(/без ответного броска/i)).toBeTruthy()
  })
  it.each(['memory','internal_timer'] as const)('reveals outstanding %s spectators on demand and keeps betting closure outside the scroll area',async game=>{
    const spectators=Array.from({length:14},(_,i)=>({...player,id:`guest-${i}`,nickname:`Зритель ${i+1}`}))
    const waiting:MyView={...lobby,phase:'running',game,game_id:'game',duel_id:'duel',status:'playing',
      personal:{screen:'playing',me:player,balance:50,task:{kind:'bet',duel_id:'duel',window_no:1,version:0,
        editable:true,ticket:null,choices:[player,{...player,id:'opponent',nickname:'Соперник'}],stakes:[10,20]}},
      control:{...control,duel_status:'betting_open',
        roster:spectators.map(face=>({...face,status:'active',visible_balance:50})),
        response:{confirmed:3,eligible:4,outstanding:[spectators[0].id]}}}
    const {api,refresh}=phone(waiting)
    render(<Phone api={api}/>)
    expect(await screen.findByText('Ставки · 3 из 4')).toBeTruthy()
    const toggle=screen.getByRole('button',{name:'Кто ещё не поставил'})
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByRole('list',{name:'Ещё не поставили'})).toBeNull()
    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(within(screen.getByRole('list',{name:'Ещё не поставили'})).getByText('Зритель 1')).toBeTruthy()
    fireEvent.click(toggle)
    expect(screen.queryByRole('list',{name:'Ещё не поставили'})).toBeNull()
    api.state.mockResolvedValue({...waiting,control:{...waiting.control!,response:{confirmed:4,eligible:4,outstanding:[]}}})
    await act(async()=>refresh())
    expect(screen.getByText('Ставки · 4 из 4')).toBeTruthy()
    expect(screen.queryByRole('button',{name:'Кто ещё не поставил'})).toBeNull()
    api.state.mockResolvedValue({...waiting,control:{...waiting.control!,response:{confirmed:0,eligible:14,
      outstanding:spectators.map(face=>face.id)}}})
    await act(async()=>refresh())
    fireEvent.click(screen.getByRole('button',{name:'Кто ещё не поставил'}))
    const list=screen.getByRole('list',{name:'Ещё не поставили'})
    expect(within(list).getAllByRole('listitem')).toHaveLength(14)
    const close=screen.getByRole('button',{name:'Закрыть ставки · 0/14'})
    expect(list.contains(close)).toBe(false)
    expect(close.closest('footer')).toBeTruthy()
    expect(close.classList.contains(styles.closeBets)).toBe(true)
    fireEvent.click(close)
    expect(api.duel).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({action:'close_bets'}))
  })

  it('keeps the full names of three betting choices in the stacked trio layout',async()=>{
    const choices=[1,2,3].map(i=>({...player,id:`contestant-${i}`,nickname:`ОченьДлинныйНикУчастникаНомер${i}`}))
    const {api}=phone({...lobby,phase:'running',game:'memory',game_id:'game',duel_id:'duel',status:'playing',
      personal:{screen:'playing',me:player,balance:50,task:{kind:'bet',duel_id:'duel',window_no:1,version:0,
        editable:true,ticket:null,choices,stakes:[10,20,30,40]}}})
    render(<Phone api={api}/>)
    const group=await screen.findByRole('group',{name:'Выберите победителя'})
    expect(group.getAttribute('data-layout')).toBe('trio')
    for(const choice of choices) expect(within(group).getByRole('button',{name:choice.nickname})).toBeTruthy()
  })

  it.each([{amounts:[10,20] as const},{amounts:[10,20,30,40] as const}])('marks a choice and its stake without relying on color ($amounts)',async({amounts})=>{
    const choices=[player,{...player,id:'opponent',nickname:'Лиса в цилиндре'}]
    const {api}=phone({...lobby,phase:'running',game:'internal_timer',game_id:'game',duel_id:'duel',status:'playing',
      personal:{screen:'playing',me:player,balance:50,task:{kind:'bet',duel_id:'duel',window_no:1,version:0,
        editable:true,ticket:null,choices,stakes:[...amounts]}}})
    render(<Phone api={api}/>)
    const opponent=await screen.findByRole('button',{name:choices[1].nickname})
    const stakes=screen.getByRole('group',{name:'Сумма ставки'})
    const twenty=within(stakes).getByRole('button',{name:'20'})
    fireEvent.click(opponent)
    fireEvent.click(twenty)
    expect(opponent.getAttribute('aria-pressed')).toBe('true')
    expect(twenty.getAttribute('aria-pressed')).toBe('true')
    expect(opponent.querySelector('[data-symbol][aria-hidden="true"]')).toBeTruthy()
    expect(twenty.querySelector('[data-symbol][aria-hidden="true"]')).toBeTruthy()
    expect(stakes.querySelector(`[data-options="${amounts.length}"]`)?.children).toHaveLength(amounts.length)
    fireEvent.click(screen.getByRole('button',{name:/Поставить 20 фишек/}))
    expect(api.bet).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({action:'set',pick_id:'opponent',stake:20}))
  })
  it('enters final Memory places with a shared second and sends no scores or mini game actions',async()=>{
    const members=[player,{...player,id:'second',nickname:'Второй игрок'},{...player,id:'third',nickname:'Третий игрок'}]
    const memory:MyView={...lobby,phase:'running',game:'memory',game_id:'memory-game',duel_id:'memory-duel',status:'playing',
      personal:{screen:'playing',me:player,balance:50,task:{kind:'wait'}},control:{...control,duel_status:'playing',
        assigned:members.map(p=>p.id),available:members.map(p=>p.id),active_play:{starts:members[1].id},
        roster:members.map(p=>({...p,status:'active',visible_balance:50}))}}
    const {api}=phone(memory)
    render(<Phone api={api}/>)
    expect(await screen.findByText(/начинает.*Второй игрок/i)).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Первое место'),{target:{value:player.id}})
    fireEvent.click(screen.getByRole('checkbox',{name:'Два вторых места'}))
    fireEvent.click(screen.getByRole('button',{name:'Проверить места'}))
    expect(api.duel).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      action:'memory_result',game_id:'memory-game',duel_id:'memory-duel',places:[{player_id:player.id,place:1},
        {player_id:members[1].id,place:2},{player_id:members[2].id,place:2}],
    }))
    expect(api.confirm).not.toHaveBeenCalled()
  })

  it('walks back two Memory drafts on the same organizer screen without restarting the duel',async()=>{
    const opponent={...player,id:'opponent',nickname:'Второй игрок'}
    const pair=[player,opponent]
    const first={type:'played',places:[{player_id:player.id,place:1},{player_id:opponent.id,place:2}]} as const
    const second={type:'played',places:[{player_id:opponent.id,place:1},{player_id:player.id,place:2}]} as const
    const memory:MyView={...lobby,phase:'running',game:'memory',game_id:'memory-game',duel_id:'memory-duel',status:'playing',
      personal:{screen:'playing',me:player,balance:50,task:{kind:'wait'}},control:{...control,duel_status:'review',
        assigned:pair.map(p=>p.id),available:pair.map(p=>p.id),active_play:{starts:opponent.id},
        draft:{...second,places:[...second.places]},can_undo_step:true,review_ready:true,
        roster:pair.map(p=>({...p,status:'active',visible_balance:50}))}}
    const {api}=phone(memory)
    api.state.mockResolvedValueOnce(memory).mockResolvedValueOnce({...memory,control:{...memory.control!,
      draft:{...first,places:[...first.places]}}}).mockResolvedValue({...memory,control:{...memory.control!,
      duel_status:'playing',draft:null,can_undo_step:false,review_ready:false}})
    render(<Phone api={api}/>)
    fireEvent.click(await screen.findByRole('button',{name:'Отменить последние места'}))
    await waitFor(()=>expect((screen.getByLabelText('Первое место') as HTMLSelectElement).value).toBe(player.id))
    fireEvent.click(screen.getByRole('button',{name:'Отменить последние места'}))
    await waitFor(()=>expect((screen.getByLabelText('Первое место') as HTMLSelectElement).value).toBe(''))
    expect(api.duel.mock.calls.map(([request])=>request.action)).toEqual(['undo_step','undo_step'])
    expect(screen.getByText(/начинает.*Второй игрок/i)).toBeTruthy()
  })

  it('shows the Memory starter and revealed stakes in the active TV scene without online card controls',async()=>{
    const opponent={...player,id:'opponent',nickname:'Второй игрок'}
    const scene:TVView={game:'memory',at:new Date().toISOString(),rules_until:null,next:null,current:{scene:'duel',
      contestants:[player,opponent],starts:opponent.id,matches:[],bets:[{bettor:player,pick_id:opponent.id,stake:40}]}}
    render(<Television api={{state:async()=>scene,watch:()=>()=>undefined}}/>)
    expect(await screen.findByText(/начинает.*Второй игрок/i)).toBeTruthy()
    const revealed=screen.getByRole('list',{name:`Ставки на ${opponent.nickname}`})
    expect(within(revealed).getByText('Северный медведь')).toBeTruthy()
    expect(within(revealed).getByText('40')).toBeTruthy()
    expect(screen.queryAllByRole('button')).toEqual([])
  })

  it('lets the Hockey organizer select only the current match winner, undo and explicitly restart a tied round',async()=>{
    const b={...player,id:'b',nickname:'Второй игрок'}
    const c={...player,id:'c',nickname:'Третий игрок'}
    const members=[player,b,c]
    const tied=[
      {seats:[player.id,b.id] as [string,string],winner:player.id},
      {seats:[b.id,c.id] as [string,string],winner:b.id},
      {seats:[c.id,player.id] as [string,string],winner:c.id},
    ]
    const playing:MyView={...lobby,phase:'running',game:'air_hockey',game_id:'game',duel_id:'duel',status:'playing',
      personal:{screen:'playing',me:player,balance:50,task:{kind:'wait'}},control:{...control,duel_status:'playing',
        assigned:members.map(p=>p.id),available:[c.id,b.id,player.id],active_play:{matches:tied.slice(0,1)},can_undo_step:true,
        roster:members.map(p=>({...p,status:'active',visible_balance:50}))}}
    const tiedView:MyView={...playing,control:{...playing.control!,duel_status:'review',active_play:{matches:tied}}}
    const restarted:MyView={...playing,control:{...playing.control!,active_play:{matches:[]},can_undo_step:false}}
    const {api,refresh}=phone(playing)
    render(<Phone api={api}/>)
    const choices=await screen.findByRole('group',{name:'Победитель матча 2'})
    expect(within(choices).queryByRole('button',{name:player.nickname})).toBeNull()
    fireEvent.click(within(choices).getByRole('button',{name:b.nickname}))
    expect(api.duel).toHaveBeenCalledWith(expect.objectContaining({action:'hockey_win',winner:b.id,game_id:'game',duel_id:'duel'}))
    await waitFor(()=>expect(screen.getByRole('button',{name:'Отменить последний матч'})).toHaveProperty('disabled',false))
    api.state.mockResolvedValue(tiedView)
    await act(async()=>refresh())
    expect(screen.queryByRole('button',{name:'Подтвердить результат'})).toBeNull()
    expect(screen.getByRole('button',{name:'Отменить последний матч'})).toBeTruthy()
    expect(screen.getByText(/Третий игрок.*Северный медведь.*победитель.*Третий игрок/i)).toBeTruthy()
    api.state.mockResolvedValue(restarted)
    fireEvent.click(screen.getByRole('button',{name:'Переиграть круг'}))
    expect(api.duel).toHaveBeenLastCalledWith(expect.objectContaining({action:'start'}))
    const reset=await screen.findByRole('group',{name:'Победитель матча 1'})
    expect(within(reset).getByRole('button',{name:player.nickname})).toBeTruthy()
    expect(screen.queryByRole('button',{name:'Отменить последний матч'})).toBeNull()
  })

  it('renders Hockey match review with all places and a single confirmation',async()=>{
    const b={...player,id:'b',nickname:'Второй игрок'}
    const c={...player,id:'c',nickname:'Третий игрок'}
    const members=[player,b,c]
    const review:MyView={...lobby,phase:'running',game:'air_hockey',game_id:'game',duel_id:'duel',status:'playing',
      personal:{screen:'playing',me:player,balance:50,task:{kind:'wait'}},control:{...control,duel_status:'review',
        assigned:members.map(p=>p.id),available:members.map(p=>p.id),review_ready:true,can_undo_step:true,
        active_play:{matches:[{seats:[player.id,b.id],winner:b.id},{seats:[b.id,c.id],winner:b.id},
          {seats:[c.id,player.id],winner:player.id}]},
        draft:{type:'played',places:[{player_id:b.id,place:1},{player_id:player.id,place:2},{player_id:c.id,place:3}]},
        roster:members.map(p=>({...p,status:'active',visible_balance:50}))}}
    const {api}=phone(review)
    render(<Phone api={api}/>)
    const places=await screen.findByRole('list',{name:'Места в дуэли'})
    expect(within(places).getAllByRole('listitem').map(item=>item.textContent)).toEqual([
      '1-е место · Второй игрок','2-е место · Северный медведь','3-е место · Третий игрок'])
    expect(screen.queryByRole('button',{name:'Переиграть круг'})).toBeNull()
    fireEvent.click(screen.getByRole('button',{name:'Подтвердить результат'}))
    expect(api.confirm).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({game_id:'game',duel_id:'duel'}))
  })

  it('renders Air Hockey matches, the next pairing and revealed bets on the read-only TV',async()=>{
    const b={...player,id:'b',nickname:'Второй игрок'}
    const c={...player,id:'c',nickname:'Третий игрок'}
    const scene:TVView={game:'air_hockey',at:new Date().toISOString(),rules_until:null,next:null,current:{scene:'duel',
      contestants:[player,b,c],starts:null,matches:[{seats:[player.id,b.id],winner:player.id}],
      bets:[{bettor:{...player,id:'fan',nickname:'Зритель'},pick_id:b.id,stake:20}]}}
    render(<Television api={{state:async()=>scene,watch:()=>()=>undefined}}/>)
    const next=(await screen.findByText('Следующий матч')).closest('li')!
    expect(within(next).getByText('Второй игрок — Третий игрок')).toBeTruthy()
    const result=screen.getByText('Победитель: Северный медведь').closest('li')!
    expect(within(result).getByText('Северный медведь — Второй игрок')).toBeTruthy()
    const bettor=screen.getByRole('list',{name:'Ставки на Второй игрок'})
    expect(within(bettor).getByText('Зритель')).toBeTruthy()
    expect(within(bettor).getByText('20')).toBeTruthy()
    expect(screen.queryAllByRole('button')).toEqual([])
  })

  it.each([[12,3],[14,3]])('uses %i revealed Hockey tickets across %i columns without losing names, stakes or match results',async(count,columns)=>{
    const b={...player,id:'b',nickname:'Второй игрок с длинным именем'}
    const c={...player,id:'c',nickname:'Третий игрок с длинным именем'}
    const bettors=Array.from({length:count},(_,i)=>({...player,id:`fan-${i}`,nickname:`ОченьДлинноеИмяБолельщика${i+1}`}))
    const scene:TVView={game:'air_hockey',at:new Date().toISOString(),rules_until:null,next:null,current:{scene:'duel',
      contestants:[player,b,c],starts:null,matches:[
        {seats:[player.id,b.id],winner:player.id},{seats:[b.id,c.id],winner:b.id},{seats:[c.id,player.id],winner:c.id}],
      bets:bettors.map(bettor=>({bettor,pick_id:b.id,stake:20}))}}
    render(<Television api={{state:async()=>scene,watch:()=>()=>undefined}}/>)
    const pick=(await screen.findByRole('heading',{name:b.nickname})).closest('section')!
    expect(pick.style.getPropertyValue('--ticket-columns')).toBe(String(columns))
    const bets=within(pick).getAllByRole('listitem')
    expect(bets).toHaveLength(bettors.length)
    for(const [i,bet] of bets.entries()) {
      expect(within(bet).getByText(bettors[i].nickname)).toBeTruthy()
      expect(within(bet).getByText('20')).toBeTruthy()
    }
    expect(within(screen.getByRole('list',{name:'Результаты матчей'})).getAllByRole('listitem')).toHaveLength(3)
    expect(screen.getByText(/предстоит переигровка/i)).toBeTruthy()
  })

  it.each(['locked','memory'] as const)('adapts %s TV betting groups for 12 long nicknames on the same contestant',async(stage)=>{
    const b={...player,id:'b',nickname:'Второй игрок с длинным именем'}
    const c={...player,id:'c',nickname:'Третий игрок с длинным именем'}
    const contestants=[player,b,c]
    const bettors=Array.from({length:12},(_,i)=>({...player,id:`fan-${i}`,nickname:`ОченьДлинноеИмяБолельщика${i+1}`}))
    const bets=bettors.map(bettor=>({bettor,pick_id:player.id,stake:20 as const}))
    const current:TVView['current']=stage==='locked'?{scene:'locked',choices:contestants,bets,multiplier:3}
      :{scene:'duel',contestants,starts:b.id,matches:[],bets}
    const tv:TVView={game:stage==='locked'?'air_hockey':'memory',at:new Date().toISOString(),rules_until:null,next:null,current}
    render(<Television api={{state:async()=>tv,watch:()=>()=>undefined}}/>)
    const pick=(await screen.findByRole('heading',{name:player.nickname})).closest('section')!
    expect(pick.style.getPropertyValue('--ticket-columns')).toBe('2')
    const tickets=within(pick).getAllByRole('listitem')
    expect(tickets).toHaveLength(bettors.length)
    for (const [i,ticket] of tickets.entries()) {
      expect(within(ticket).getByText(bettors[i].nickname)).toBeTruthy()
      expect(within(ticket).getByText('20')).toBeTruthy()
    }
    expect(screen.getByRole('heading',{name:b.nickname})).toBeTruthy()
    expect(screen.getByRole('heading',{name:c.nickname})).toBeTruthy()
    if(stage==='memory') expect(screen.getByText(/начинает.*Второй игрок/i)).toBeTruthy()
    else expect(screen.getByRole('heading',{name:'Ставки закрыты'})).toBeTruthy()
  })

  it('shows play, fouls, replay and awards in the Air Hockey introduction',async()=>{
    const intro:TVView={game:'air_hockey',at:new Date().toISOString(),rules_until:null,next:null,current:{scene:'intro',game:'air_hockey'}}
    render(<Television api={{state:async()=>intro,watch:()=>()=>undefined}}/>)
    expect(await screen.findByText(/за короткий край/i)).toBeTruthy()
    expect(screen.getByText(/второе нарушение/i)).toBeTruthy()
    expect(screen.getByText(/весь круг/i)).toBeTruthy()
    expect(screen.getByText(/40.*20.*0/)).toBeTruthy()
  })

  it('states the Hockey starting position and restores the prior cup position on a first foul',async()=>{
    const intro:TVView={game:'air_hockey',at:new Date().toISOString(),rules_until:null,next:null,current:{scene:'intro',game:'air_hockey'}}
    render(<Television api={{state:async()=>intro,watch:()=>()=>undefined}}/>)
    expect(await screen.findByText(/со сдутыми шариками у противоположных коротких краёв/i)).toBeTruthy()
    expect(screen.getByText(/первое нарушение.*в прежнее положение/i)).toBeTruthy()
  })

  it('accepts a Hockey duel over the real TV transport and rejects an invalid match winner',async()=>{
    const b={...player,id:'b',nickname:'Второй игрок'}
    const scene:TVView={game:'air_hockey',at:new Date().toISOString(),rules_until:null,next:null,current:{scene:'duel',
      contestants:[player,b],starts:null,matches:[{seats:[player.id,b.id],winner:player.id}],bets:[]}}
    const data=()=>new Response(JSON.stringify({ok:true,data:scene}),{headers:{'Content-Type':'application/json'}})
    const fetch=vi.spyOn(globalThis,'fetch').mockImplementation(async()=>data())
    try {
      const api=tvApi('http://localhost:54821','test-key',tournament,'synthetic-invite')
      await expect(api.state()).resolves.toEqual(scene)
      if(scene.current.scene==='duel') scene.current.matches[0].winner='outsider'
      await expect(api.state()).rejects.toThrow('Invalid RPC response')
    } finally { fetch.mockRestore() }
  })

  it.each(['memory','internal_timer'] as const)('hides postponement when the last %s group is reached, including after reshuffling the queue',async game=>{
    const first=[player.id,'opponent']
    const last=['other','another']
    const intro:MyView={...lobby,phase:'running',game,game_id:'game',status:'intro',
      personal:{screen:'playing',me:player,balance:50,task:{kind:'wait'}},control:{...control,
        schedule:[first,last],assigned:first,available:first,next_duel_id:'first'}}
    const {api,refresh}=phone(intro)
    render(<Phone api={api}/>)
    expect(await screen.findByRole('button',{name:'Перенести дуэль'})).toBeTruthy()
    api.state.mockResolvedValue({...intro,control:{...intro.control!,schedule:[last,first],assigned:last,available:last,next_duel_id:'second'}})
    await act(async()=>refresh())
    expect(screen.getByRole('button',{name:'Перенести дуэль'})).toBeTruthy()
    api.state.mockResolvedValue({...intro,status:'playing',duel_id:'second',control:{...intro.control!,
      duel_status:'settled',schedule:[last,first],assigned:first,available:first,next_duel_id:'first'}})
    await act(async()=>refresh())
    expect(screen.getByRole('button',{name:'Игрок отсутствует'})).toBeTruthy()
    expect(screen.queryByRole('button',{name:'Перенести дуэль'})).toBeNull()
    api.state.mockResolvedValue({...intro,status:'playing',duel_id:'first',control:{...intro.control!,
      duel_status:'betting_open',schedule:[last,first],assigned:first,available:first,next_duel_id:null}})
    await act(async()=>refresh())
    expect(screen.queryByRole('button',{name:'Перенести дуэль'})).toBeNull()
    api.state.mockResolvedValue({...intro,status:'playing',duel_id:'first',control:{...intro.control!,
      duel_status:'review',draft:{type:'absent'},assigned:first,available:[],next_duel_id:null}})
    await act(async()=>refresh())
    expect(screen.getByRole('button',{name:'Игрок отсутствует'})).toBeTruthy()
    expect(screen.queryByRole('button',{name:'Перенести дуэль'})).toBeNull()
  })

  it.each([true,false])('lists every saved Memory place for review and hides it when the pick changes (shared: %s)',async shared=>{
    const members=[player,{...player,id:'second',nickname:'Второй игрок'},{...player,id:'third',nickname:'Третий игрок'}]
    const review:MyView={...lobby,phase:'running',game:'memory',game_id:'game',duel_id:'duel',status:'playing',
      personal:{screen:'playing',me:player,balance:50,task:{kind:'wait'}},control:{...control,duel_status:'review',review_ready:true,
        available:members.map(p=>p.id),active_play:{starts:player.id},roster:members.map(p=>({...p,status:'active',visible_balance:50})),
        draft:{type:'played',places:[{player_id:player.id,place:1},{player_id:members[1].id,place:2},
          {player_id:members[2].id,place:shared?2:3}]}}}
    const {api}=phone(review)
    render(<Phone api={api}/>)
    const list=await screen.findByRole('list',{name:'Сохранённые места'})
    expect(getComputedStyle(list).listStyleType).toBe('none')
    expect(within(list).getAllByRole('listitem').map(row=>row.textContent)).toEqual([
      `1-е место · ${player.nickname}`,`2-е место · ${members[1].nickname}`,`${shared?2:3}-е место · ${members[2].nickname}`,
    ])
    expect(screen.getByRole('button',{name:'Подтвердить результат'})).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Первое место'),{target:{value:members[2].id}})
    expect(screen.queryByRole('list',{name:'Сохранённые места'})).toBeNull()
    expect(screen.queryByRole('button',{name:'Подтвердить результат'})).toBeNull()
  })

  it('shows the Memory board and awards in the TV introduction',async()=>{
    const intro:TVView={game:'memory',at:new Date().toISOString(),rules_until:null,next:null,current:{scene:'intro',game:'memory'}}
    render(<Television api={{state:async()=>intro,watch:()=>()=>undefined}}/>)
    expect(await screen.findByText(/4 × 5.*20 карт/i)).toBeTruthy()
    expect(screen.getByText(/80.*40.*по 20/i)).toBeTruthy()
  })
  it('offers Blackjack issuance and play through the shared casino controls', async () => {
    const intro:MyView={...lobby,phase:'running',game:'blackjack',game_id:'blackjack',status:'intro',
      personal:{screen:'playing',me:player,balance:50,task:{kind:'wait'}},control:{...control,can_skip:true}}
    const {api}=phone(intro)
    api.state.mockResolvedValueOnce(intro).mockResolvedValue({...intro,status:'playing',control:{...control,casino_stage:'issued',
      allocation:{[player.id]:{'10':3,'20':1}},count_sheet:[{player_id:player.id,opening:50,value:null,
        checked:false,early:false,corrected:false,version:0}],roster:[{...player,status:'active',visible_balance:50}]}})
    render(<Phone api={api}/>)
    fireEvent.click(await screen.findByRole('button',{name:'Выдать фишки'}))
    expect(api.step).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({action:'issue_chips',game_id:'blackjack'}))
    expect(await screen.findByText('Всего к выдаче · 50')).toBeTruthy()
    expect(screen.getByRole('cell').textContent).toBe('50')
    fireEvent.click(screen.getByRole('button',{name:'Начать Блэкджек'}))
    expect(api.casino).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({action:'play',game_id:'blackjack'}))
  })

  it('uses the shared count form for a Blackjack departure and tells the organizer to finish the hand first', async () => {
    const leaving={...player,id:'leaving',nickname:'Выбывший игрок'}
    const {api}=phone({...lobby,phase:'running',game:'blackjack',game_id:'blackjack',status:'playing',
      personal:{screen:'playing',me:player,balance:50,task:{kind:'wait'}},control:{...control,casino_stage:'playing',
        roster:[{...leaving,status:'withdrawn',visible_balance:50}],count_sheet:[{player_id:leaving.id,opening:50,value:null,
          checked:false,early:false,corrected:false,version:0}]}})
    render(<Phone api={api}/>)
    fireEvent.click(await screen.findByRole('button',{name:'Собрать досрочно · Выбывший игрок'}))
    expect(screen.getByText(/ушёл, не закончив ход.*не давайте ему карт/i)).toBeTruthy()
    expect(screen.getByText(/завершите текущую раздачу/i)).toBeTruthy()
    fireEvent.change(screen.getByRole('spinbutton',{name:'Подсчёт · Выбывший игрок'}),{target:{value:'40'}})
    fireEvent.click(screen.getByRole('button',{name:'Сохранить подсчёт'}))
    expect(api.casino).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({action:'collect_early',game_id:'blackjack',total:40}))
  })

  it('shows physical Blackjack rules and names the Blackjack settlement on the TV', async () => {
    const active:TVView={game:'blackjack',at:new Date().toISOString(),rules_until:null,next:null,
      current:{scene:'casino',game:'blackjack',first_actor:null}}
    const read=vi.fn().mockResolvedValue(active)
    let refresh=()=>{}
    render(<Television api={{state:read,watch:notify=>{refresh=notify;return ()=>undefined}}}/>)
    expect(await screen.findByText(/5 раздач.*10 или 20.*пропустить/i)).toBeTruthy()
    expect(screen.getByText(/21 без перебора.*возьмите карту или остановитесь/i)).toBeTruthy()
    expect(screen.getByText(/дилер.*отдельно от банка/i)).toBeTruthy()
    expect(screen.getByText(/×2.*ничья.*возврат ставки/i)).toBeTruthy()
    expect(screen.queryAllByRole('button')).toEqual([])
    read.mockResolvedValue({...active,current:{scene:'result',outcome:'casino',winning_team:null,winner:null,awards:[],bets:[]}})
    await act(async()=>refresh())
    expect(screen.getByRole('heading',{name:'Блэкджек завершён'})).toBeTruthy()
    read.mockResolvedValue({...active,game:'card_roulette',current:{scene:'result',outcome:'casino',winning_team:null,winner:null,awards:[],bets:[]}})
    await act(async()=>refresh())
    expect(screen.getByRole('heading',{name:'Карточная рулетка завершена'})).toBeTruthy()
  })
  it('requires explicit confirmation to finish and can cancel the warning', async () => {
    const {api}=phone({...lobby,phase:'running',game:'card_roulette',game_id:'casino',status:'completed',
      personal:{screen:'playing',me:player,balance:50,task:{kind:'wait'}},control:{...control,can_finish:true}})
    render(<Phone api={api}/>)
    fireEvent.click(await screen.findByText('Действия турнира'))
    fireEvent.click(screen.getByRole('button',{name:'Завершить турнир'}))
    expect(api.step).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button',{name:'Отмена'}))
    expect(api.step).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button',{name:'Завершить турнир'}))
    const confirmation=screen.getByRole('group',{name:'Подтверждение'})
    fireEvent.click(within(confirmation).getByRole('button',{name:'Завершить турнир'}))
    expect(api.step).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({action:'finish',control_version:5}))
  })

  it.each([
    ['Исправить результат','Отменить результат'], ['Пропустить игру','Пропустить игру'],
  ])('shows the exact action label when confirming %s and cancels without writing',async(trigger,label)=>{
    const {api}=phone({...lobby,phase:'running',game:'memory',game_id:'game',status:'intro',
      personal:{screen:'playing',me:player,balance:50,task:{kind:'wait'}},
      control:{...control,can_skip:true,undoable:{game_id:'previous',duel_id:null,result_id:'result'}}})
    render(<Phone api={api}/>)
    fireEvent.click(await screen.findByText('Действия турнира'))
    fireEvent.click(screen.getByRole('button',{name:trigger}))
    const dialog=screen.getByRole('group',{name:'Подтверждение'})
    expect(within(dialog).getByRole('button',{name:label})).toBeTruthy()
    fireEvent.click(within(dialog).getByRole('button',{name:'Отмена'}))
    expect(api.step).not.toHaveBeenCalled()
    expect(screen.queryByRole('group',{name:'Подтверждение'})).toBeNull()
  })

  it('uses the same decorative chevron on both native phone disclosures',async()=>{
    const {api}=phone({...timerView(),control:{...control,duel_status:'playing',
      active_play:{contenders:[player.id],target_s:30,fixed:[],attempts:{[player.id]:1}}}})
    render(<Phone api={api}/>)
    for(const label of ['Перезапуск попытки','Действия турнира']) {
      const summary=await screen.findByText(label)
      expect(summary.querySelectorAll('[data-symbol="chevron"][aria-hidden="true"]')).toHaveLength(1)
      const details=summary.closest('details')!
      expect(details.open).toBe(false)
      fireEvent.click(summary)
      expect(details.open).toBe(true)
    }
    expect(api.duel).not.toHaveBeenCalled()
  })

  it('closes a personal history immediately when the last game enters the embargo before awards', async () => {
    const before:MyView={...lobby,phase:'running',game:'holdem',game_id:'last',status:'playing',
      personal:{screen:'playing',me:player,balance:50,task:{kind:'wait'}}}
    const {api,refresh}=phone(before)
    render(<Phone api={api}/>)
    fireEvent.click(await screen.findByRole('button',{name:/50 фишек/}))
    expect(await screen.findByRole('region',{name:/История/})).toBeTruthy()
    api.state.mockResolvedValue({...before,status:'completed',personal:{screen:'awards'}})
    await act(async()=>refresh())
    expect(screen.getByText('Подводим итоги.')).toBeTruthy()
    expect(screen.queryByRole('region',{name:/История/})).toBeNull()
    expect(screen.queryByText(/Начисление при вступлении/)).toBeNull()
  })

  it('offers only the next occupied award place and reopens only before its reveal',async()=>{
    const entered_at=new Date().toISOString()
    const base:MyView={...lobby,phase:'awards',game:'card_roulette',game_id:'game',status:'completed',
      personal:{screen:'awards'},control:{...control,finish:{step:'ready',entered_at,ordered:[
        {player_id:player.id,balance:100,rank:1},{player_id:'second',balance:90,rank:2}],
        fixed_places:{1:player.id,2:'second'},tie:null}}}
    const {api,refresh}=phone(base)
    render(<Phone api={api}/>)
    expect(await screen.findByRole('button',{name:'Объявить 2-е место'})).toBeTruthy()
    expect(screen.queryByRole('button',{name:'Объявить 1-е место'})).toBeNull()
    expect(screen.getByRole('button',{name:'Продолжить турнир'})).toBeTruthy()
    api.state.mockResolvedValue({...base,control:{...base.control!,finish:{...base.control!.finish!,step:'second'}}})
    fireEvent.click(screen.getByRole('button',{name:'Объявить 2-е место'}))
    expect(api.award).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({action:'reveal',place:2}))
    await act(async()=>refresh())
    expect(screen.queryByRole('button',{name:'Продолжить турнир'})).toBeNull()
  })

  it('publishes automatically on an organizer reload after podium playback',async()=>{
    const base:MyView={...lobby,phase:'awards',game:'card_roulette',game_id:'game',status:'completed',
      personal:{screen:'awards'},control:{...control,finish:{step:'first',entered_at:new Date(Date.now()-60000).toISOString(),
        ordered:[{player_id:player.id,balance:100,rank:1}],fixed_places:{1:player.id},tie:null}}}
    const {api,refresh}=phone(base)
    api.award.mockImplementation(async()=>{
      api.state.mockResolvedValue({...base,phase:'finished',personal:{screen:'finished',me:player,balance:100,rank:1}})
      return ack
    })
    render(<Phone api={api}/>)
    expect(await screen.findByText('Итоговое место · 1')).toBeTruthy()
    await act(async()=>refresh())
    expect(api.award).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({action:'publish',control_version:5}))
  })

  it('reconciles and retries the same automatic publish after a lost request',async()=>{
    const base:MyView={...lobby,phase:'awards',game:'card_roulette',game_id:'game',status:'completed',
      personal:{screen:'awards'},control:{...control,finish:{step:'first',entered_at:new Date(Date.now()-60000).toISOString(),
        ordered:[{player_id:player.id,balance:100,rank:1}],fixed_places:{1:player.id},tie:null}}}
    const {api}=phone(base)
    api.award.mockRejectedValueOnce(new Error('Request lost')).mockImplementation(async()=>{
      api.state.mockResolvedValue({...base,phase:'finished',personal:{screen:'finished',me:player,balance:100,rank:1}})
      return ack
    })
    render(<Phone api={api}/>)
    expect(await screen.findByText('Итоговое место · 1',undefined,{timeout:3000})).toBeTruthy()
    expect(api.award).toHaveBeenCalledTimes(2)
    expect(api.award.mock.calls[1]).toEqual(api.award.mock.calls[0])
  })

  it('automatically publishes a first-place reveal whose acknowledgement was lost',async()=>{
    const base:MyView={...lobby,phase:'awards',game:'card_roulette',game_id:'game',status:'completed',
      personal:{screen:'awards'},control:{...control,finish:{step:'ready',entered_at:new Date().toISOString(),
        ordered:[{player_id:player.id,balance:100,rank:1}],fixed_places:{1:player.id},tie:null}}}
    const {api}=phone(base)
    api.award.mockImplementationOnce(async()=>{
      api.state.mockResolvedValue({...base,control:{...base.control!,control_version:6,
        finish:{...base.control!.finish!,step:'first',entered_at:new Date(Date.now()-30000).toISOString()}}})
      throw new Error('Reveal was stored but reply was lost')
    }).mockImplementationOnce(async()=>{
      api.state.mockResolvedValue({...base,phase:'finished',personal:{screen:'finished',me:player,balance:100,rank:1}})
      return ack
    })
    render(<Phone api={api}/>)
    fireEvent.click(await screen.findByRole('button',{name:'Объявить 1-е место'}))
    expect(await screen.findByText('Итоговое место · 1')).toBeTruthy()
    expect(api.award.mock.calls.map(([request])=>request.action)).toEqual(['reveal','publish'])
    expect(api.award.mock.calls[1][0].control_version).toBe(6)
    expect(screen.queryByRole('button',{name:'Повторить запрос'})).toBeNull()
  })

  it('requires confirmation with the player name and a millimeter-accurate length before sending a measurement',async()=>{
    const {api}=phone({...lobby,phase:'awards',game:'card_roulette',game_id:'game',status:'completed',
      personal:{screen:'awards'},control:{...control,roster:[{...player,status:'active',visible_balance:null}],
        finish:{step:'ties',entered_at:new Date().toISOString(),ordered:[{player_id:player.id,balance:100,rank:1}],
          fixed_places:{},tie:{place:1,target_cm:50,contenders:[player.id],measurements_cm:{}}}}})
    render(<Phone api={api}/>)
    const input=await screen.findByRole('textbox',{name:`Длина · ${player.nickname}`})
    fireEvent.change(input,{target:{value:'49,81'}})
    const preview=screen.getByRole('button',{name:'Проверить замер'})
    expect((preview as HTMLButtonElement).disabled).toBe(true)
    expect(input.getAttribute('aria-describedby')).toBe(screen.getByRole('alert').id)
    expect(screen.getByRole('alert').id).not.toBe('')
    fireEvent.change(input,{target:{value:'49,8'}})
    fireEvent.click(preview)
    expect(screen.getByText(new RegExp(`${player.nickname}.*49,8`))).toBeTruthy()
    expect(api.award).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button',{name:'Подтвердить замер'}))
    expect(api.award).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({action:'measure',player_id:player.id,length_cm:49.8}))
  })

  it('shows on TV only the faces whose places have been announced',async()=>{
    const view:TVView={game:'card_roulette',at:new Date().toISOString(),rules_until:null,next:null,
      current:{scene:'awards',step:'third',revealed:[{player,place:3}]}}
    render(<Television api={{state:async()=>view,watch:()=>()=>undefined}} />)
    expect(await screen.findByText(player.nickname)).toBeTruthy()
    expect(screen.getByText('3-е место')).toBeTruthy()
    expect(screen.queryByText('1-е место')).toBeNull()
    expect(screen.queryAllByRole('button')).toEqual([])
  })

  it('restarts the existing TV reveal animation at the second and first place steps',async()=>{
    const state=(step:'third'|'second'|'first'):TVView=>({game:'card_roulette',at:new Date().toISOString(),rules_until:null,next:null,
      current:{scene:'awards',step,revealed:[{player,place:3},...(step==='third'?[]:[
        {player:{...player,id:'second',nickname:'Второй игрок'},place:2}]),...(step!=='first'?[]:[
        {player:{...player,id:'first',nickname:'Первый игрок'},place:1}])]}})
    const read=vi.fn().mockResolvedValue(state('third'))
    let refresh=()=>{}
    render(<Television api={{state:read,watch:notify=>{refresh=notify;return ()=>undefined}}}/>)
    const third=await screen.findByRole('list')
    read.mockResolvedValue(state('second'))
    await act(async()=>refresh())
    const second=screen.getByRole('list')
    expect(second).not.toBe(third)
    read.mockResolvedValue(state('first'))
    await act(async()=>refresh())
    expect(screen.getByRole('list')).not.toBe(second)
  })
  it('submits a personal casino count of zero and asks the player to recount 63', async () => {
    const {api}=phone({...lobby,phase:'running',game:'card_roulette',game_id:'casino',status:'playing',
      personal:{screen:'playing',me:player,balance:80,task:{kind:'count',game_id:'casino',value:null,version:4,editable:true}}})
    render(<Phone api={api}/>)
    const input=await screen.findByRole('spinbutton',{name:'Ваш подсчёт'})
    const send=screen.getByRole('button',{name:'Сохранить подсчёт'})
    expect((send as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(input,{target:{value:'63'}})
    expect(screen.getByText(/пересчитайте фишки/i)).toBeTruthy()
    expect((send as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(input,{target:{value:'0'}})
    fireEvent.click(send)
    expect(api.count).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({game_id:'casino',count_version:4,total:0}))
  })

  it('keeps organizer counts private, shares the personal form and reviews unchecked zero totals', async () => {
    const partner={...player,id:'partner',nickname:'Другой игрок'}
    const {api}=phone({...lobby,phase:'running',game:'card_roulette',game_id:'casino',status:'playing',
      personal:{screen:'playing',me:player,balance:80,task:{kind:'count',game_id:'casino',value:0,version:1,editable:true}},
      control:{...control,casino_stage:'collecting',roster:[player,partner].map(face=>({...face,status:'active',visible_balance:80})),
        count_sheet:[player,partner].map(face=>({player_id:face.id,opening:80,value:0,version:1,checked:false,corrected:false,early:false}))}})
    render(<Phone api={api}/>)
    expect((await screen.findByRole('spinbutton',{name:'Ваш подсчёт'}) as HTMLInputElement).value).toBe('0')
    expect(screen.getByText(/Итого собрано · 0/)).toBeTruthy()
    const review=screen.getByRole('button',{name:'Проверить ведомость'})
    expect((review as HTMLButtonElement).disabled).toBe(false)
    fireEvent.click(review)
    expect(api.casino).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({game_id:'casino',action:'review',control_version:5}))
  })

  it('shows issuance and the separate start control with the shared inventory warning', async () => {
    const intro: MyView={...lobby,phase:'running',game:'card_roulette',game_id:'casino',status:'intro',
      personal:{screen:'playing',me:player,balance:80,task:{kind:'wait'}},control:{...control,can_skip:true}}
    const {api}=phone(intro)
    api.state.mockResolvedValueOnce(intro).mockResolvedValue({...intro,status:'playing',
      control:{...control,casino_stage:'issued',shortage:true,count_sheet:[]}})
    render(<Phone api={api}/>)
    fireEvent.click(await screen.findByRole('button',{name:'Выдать фишки'}))
    expect(api.step).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({action:'issue_chips',game_id:'casino'}))
    expect(await screen.findByText(/не хватает фишек/i)).toBeTruthy()
    expect(screen.getByRole('button',{name:'Начать Карточную рулетку'})).toBeTruthy()
    expect(screen.queryByRole('button',{name:'Пропустить игру'})).toBeNull()
  })

  it('shows five physical draws and the roulette multipliers on TV', async () => {
    const view:TVView={game:'card_roulette',at:new Date().toISOString(),rules_until:null,next:null,
      current:{scene:'casino',game:'card_roulette',first_actor:null}}
    render(<Television api={{state:async()=>view,watch:()=>()=>undefined}} />)
    expect(await screen.findByRole('heading',{name:'Карточная рулетка'})).toBeTruthy()
    expect(screen.getByText(/5 розыгрышей/)).toBeTruthy()
    expect(screen.getByText(/цвет.*×2.*масть.*×4.*достоинство.*×13/i)).toBeTruthy()
    expect(screen.queryAllByRole('button')).toEqual([])
  })
  it('lets an unregistered visitor request recovery without replacing the existing profile', async () => {
    const {api}=phone({...joining,recovery:{players:[player],pending_player_id:null,organizer_registered:true}} as MyView)
    render(<Phone api={api}/>)
    fireEvent.click(await screen.findByRole('button',{name:'Я уже участвую'}))
    fireEvent.click(screen.getByRole('radio',{name:player.nickname}))
    fireEvent.click(screen.getByRole('button',{name:'Запросить восстановление'}))
    await waitFor(()=>expect(api.recover).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      action:'request',tournament_id:tournament,player_id:player.id,operation_id:expect.any(String),
    })))
    expect(api.join).not.toHaveBeenCalled()
  })

  it('requires the explicit organizer recovery button even with the secret link', async () => {
    const {api}=phone({...joining,recovery:{players:[],pending_player_id:null,organizer_registered:true}} as MyView)
    render(<Phone api={api} hostInvite="synthetic-link"/>)
    const button=await screen.findByRole('button',{name:'Восстановить управление'})
    expect(api.recover).not.toHaveBeenCalled()
    fireEvent.click(button)
    await waitFor(()=>expect(api.recover).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      action:'host',tournament_id:tournament,host_invite:'synthetic-link',operation_id:expect.any(String),
    })))
  })

  it('offers closing and starting a duel in separate organizer states', async () => {
    const base: MyView = {...lobby,phase:'running',game:'internal_timer',game_id:'game',duel_id:'duel',status:'playing',
      personal:{screen:'playing',me:player,balance:50,task:{kind:'wait'}},
      control:{...control,duel_status:'betting_open',response:{confirmed:0,eligible:13,outstanding:[]}}}
    const {api} = phone(base)
    api.state.mockResolvedValueOnce(base).mockResolvedValue({...base,control:{...base.control!,duel_status:'locked'}})
    render(<Phone api={api}/>)
    const close = await screen.findByRole('button',{name:'Закрыть ставки · 0/13'})
    expect(screen.queryByRole('button',{name:'Начать дуэль'})).toBeNull()
    fireEvent.click(close)
    expect(await screen.findByRole('button',{name:'Начать дуэль'})).toBeTruthy()
    expect(api.duel).toHaveBeenCalledWith(expect.objectContaining({action:'close_bets',duel_id:'duel'}))
  })

  it('replaces organizer controls when a live schedule opens a duel and returns to the queue', async () => {
    const schedule: MyView = {...lobby,phase:'running',game:'internal_timer',game_id:'game',status:'intro',
      personal:{screen:'playing',me:player,balance:50,task:{kind:'wait'}},
      control:{...control,next_duel_id:'duel',schedule:[[player.id,'opponent']]}}
    const opened: MyView = {...schedule,duel_id:'duel',status:'playing',
      control:{...schedule.control!,control_version:6,next_duel_id:null,duel_status:'betting_open'}}
    const settled: MyView = {...opened,
      control:{...opened.control!,control_version:7,next_duel_id:'next',duel_status:'settled',
        roster:[{...player,status:'active',visible_balance:50}],
        assigned:[player.id],available:[player.id]}}
    const {api,refresh}=phone(schedule)
    render(<Phone api={api}/>)
    await screen.findByRole('button',{name:'Следующая дуэль'})
    api.state.mockResolvedValue(opened)
    await act(async()=>refresh())
    expect(screen.getAllByRole('region',{name:'Управление дуэлью'})).toHaveLength(1)
    expect(screen.getByRole('button',{name:'Закрыть ставки'}).closest('footer')).toBeTruthy()
    expect(screen.queryByRole('button',{name:'Следующая дуэль'})).toBeNull()

    api.state.mockResolvedValue(settled)
    await act(async()=>refresh())
    expect(screen.getByRole('button',{name:'Следующая дуэль'}).closest('footer')).toBeTruthy()
    expect(screen.queryByRole('button',{name:'Закрыть ставки'})).toBeNull()
    fireEvent.click(screen.getByRole('button',{name:'Игрок отсутствует'}))
    expect((screen.getByRole('checkbox',{name:player.nickname}) as HTMLInputElement).checked).toBe(true)

    api.state.mockResolvedValue({...schedule,control:{...schedule.control!,control_version:8,next_duel_id:'next'}})
    await act(async()=>refresh())
    expect(screen.getAllByRole('region',{name:'Управление дуэлью'})).toHaveLength(1)
  })

  it('holds only an already running stop offline and submits once after the same attempt is reconciled', async () => {
    const state: MyView = {...lobby,phase:'running',game:'internal_timer',game_id:'game',duel_id:'duel',status:'playing',
      personal:{screen:'playing',me:player,balance:50,task:{kind:'timer',duel_id:'duel',attempt_no:1,target_s:30,can_start:true,mine_submitted:false}}}
    const client=phone(state)
    render(<Phone api={client.api}/>)
    fireEvent.click(await screen.findByRole('button',{name:'СТАРТ'}))
    act(()=>client.connection('interrupted'))
    fireEvent.click(screen.getByRole('button',{name:'СТОП'}))
    expect(client.api.stop).not.toHaveBeenCalled()
    act(()=>client.connection('ready'))
    await waitFor(()=>expect(client.api.stop).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      tournament_id:tournament,duel_id:'duel',attempt_no:1,elapsed_cs:expect.any(Number),
    })))
  })

  it('discards an offline stop when reconnect returns a replacement attempt', async () => {
    const timer = {kind:'timer',duel_id:'duel',attempt_no:1,target_s:30,can_start:true,mine_submitted:false} as const
    const state: MyView = {...lobby,phase:'running',game:'internal_timer',game_id:'game',duel_id:'duel',status:'playing',
      personal:{screen:'playing',me:player,balance:50,task:timer}}
    const client=phone(state)
    render(<Phone api={client.api}/>)
    fireEvent.click(await screen.findByRole('button',{name:'СТАРТ'}))
    act(()=>client.connection('interrupted'))
    fireEvent.click(screen.getByRole('button',{name:'СТОП'}))
    client.api.state.mockResolvedValue({...state,personal:{screen:'playing',me:player,balance:50,task:{...timer,attempt_no:2}}})
    act(()=>client.connection('ready'))
    fireEvent.click(await screen.findByRole('button',{name:'СТАРТ'}))
    expect(client.api.stop).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button',{name:'СТОП'}))
    await waitFor(()=>expect(client.api.stop).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({attempt_no:2})))
  })

  it('reconciles an uncertain stop on a live connection and resends exactly the same payload once', async () => {
    const {api}=phone(timerView())
    api.stop.mockRejectedValueOnce(new Error('Request lost'))
    await stopFromPhone(api)
    await waitFor(()=>expect(api.stop).toHaveBeenCalledTimes(2))
    expect(api.stop.mock.calls[1]).toEqual(api.stop.mock.calls[0])
    expect(api.state.mock.invocationCallOrder[1]).toBeGreaterThan(api.stop.mock.invocationCallOrder[0])
    expect(api.state.mock.invocationCallOrder[1]).toBeLessThan(api.stop.mock.invocationCallOrder[1])
  })

  it('acknowledges a stop only once accepted, without implying that opponents are still playing', async () => {
    const {api}=phone(timerView())
    let accept!: () => void
    api.stop.mockImplementationOnce(()=>new Promise(resolve=>{accept=()=>resolve(ack)}))
    await stopFromPhone(api)
    await waitFor(()=>expect(api.stop).toHaveBeenCalledTimes(1))
    expect(screen.queryByText(/Замер принят/)).toBeNull()
    await act(async()=>accept())
    expect(screen.getByText('Замер принят. Результаты — на ТВ.')).toBeTruthy()
    expect(screen.queryByText(/Ожидаем завершения замеров/)).toBeNull()
  })

  it('shows the organizer’s accepted time alongside revealed results without a stale wait message', async () => {
    const {api}=phone({...timerView(player,'duel',1,true),control:{...control,duel_status:'review',
      timer_results:[{player_id:player.id,elapsed_cs:276},{player_id:'other',elapsed_cs:206}]}})
    render(<Phone api={api}/>)
    expect(await screen.findByRole('list',{name:'Замеры игроков'})).toBeTruthy()
    expect(screen.queryByText(/Ожидаем завершения замеров/)).toBeNull()
    expect(screen.getByText('Замер принят. Результаты — на ТВ.')).toBeTruthy()
  })

  it('does not resend an uncertain stop already recorded by the server', async () => {
    const {api}=phone(timerView())
    api.stop.mockImplementationOnce(async()=>{
      api.state.mockResolvedValue(timerView(player,'duel',1,true))
      throw new Error('Reply lost')
    })
    await stopFromPhone(api)
    await waitFor(()=>expect(api.state).toHaveBeenCalledTimes(2))
    expect(api.stop).toHaveBeenCalledTimes(1)
    expect(screen.getByText('Замер принят. Результаты — на ТВ.')).toBeTruthy()
  })

  it.each([
    ['player',timerView({...player,id:'another-player'},'duel',1)],
    ['duel',timerView(player,'new-duel',1)],
    ['attempt',timerView(player,'duel',2)],
  ])('drops an uncertain stop after reconciliation changes the %s', async (_field,replacement) => {
    const {api}=phone(timerView())
    api.stop.mockImplementationOnce(async()=>{
      api.state.mockResolvedValue(replacement)
      throw new Error('Request lost')
    })
    await stopFromPhone(api)
    expect(await screen.findByRole('button',{name:'СТАРТ'})).toBeTruthy()
    expect(api.stop).toHaveBeenCalledTimes(1)
  })

  it.each([true,false])('offers manual retry after a second failure (already recorded: %s)', async recorded => {
    const {api}=phone(timerView())
    api.stop.mockRejectedValue(new Error('Request lost'))
    await stopFromPhone(api)
    const retry=await screen.findByRole('button',{name:'Повторить запрос'})
    expect(api.stop).toHaveBeenCalledTimes(2)
    api.state.mockResolvedValue(timerView(player,'duel',1,recorded))
    api.stop.mockResolvedValue(ack)
    await act(async()=>fireEvent.click(retry))
    expect(api.state.mock.invocationCallOrder[3]).toBeGreaterThan(api.stop.mock.invocationCallOrder[1])
    expect(api.stop).toHaveBeenCalledTimes(recorded?2:3)
    if (!recorded) {
      expect(api.stop.mock.invocationCallOrder[2]).toBeGreaterThan(api.state.mock.invocationCallOrder[3])
      expect(api.stop.mock.calls[2]).toEqual(api.stop.mock.calls[0])
    }
  })

  it('waits for a successful state read before resending an uncertain stop', async () => {
    const client=phone(timerView())
    const {api}=client
    api.stop.mockImplementationOnce(async()=>{
      api.state.mockRejectedValueOnce(new Error('Read failed'))
      throw new Error('Request lost')
    })
    await stopFromPhone(api)
    expect(await screen.findByText('Замер сохранён до восстановления связи.')).toBeTruthy()
    expect(api.stop).toHaveBeenCalledTimes(1)
    await act(async()=>client.connection('ready'))
    expect(api.stop).toHaveBeenCalledTimes(2)
    expect(api.stop.mock.calls[1]).toEqual(api.stop.mock.calls[0])
  })

  it('does not inherit another player’s interrupted timer marker', async () => {
    const state=timerView()
    const client=phone(state)
    const view=render(<Phone api={client.api}/>)
    fireEvent.click(await screen.findByRole('button',{name:'СТАРТ'}))
    view.unmount()
    client.api.state.mockResolvedValue(timerView({...player,id:'another-player'}))
    render(<Phone api={client.api}/>)
    expect(await screen.findByRole('button',{name:'СТАРТ'})).toBeTruthy()
    expect(client.api.stop).not.toHaveBeenCalled()
  })

  it('requires organizer confirmation before starting or applying a Rum Pong result', async () => {
    const game = 'rum-game'
    const hostLobby = { ...lobby, control }
    const { api } = phone(hostLobby)
    api.state.mockResolvedValueOnce(hostLobby).mockResolvedValue({
      ...hostLobby, phase: 'running', status: 'review', game: 'rum_pong', game_id: game,
      control: { ...control, scoring: { teams: { A: [player.id], B: ['opponent'] }, starts: 'A' },
        draft: { type: 'team', winner: 'A', excluded: [] }, review_ready: true },
    })
    render(<Phone api={api} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Начать турнир' }))
    expect(api.step).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Подтвердить старт' }))
    const result = await screen.findByRole('button', { name: 'Подтвердить результат' })
    expect(screen.getByText(/Победила команда А\./)).toBeTruthy()
    expect(api.confirm).not.toHaveBeenCalled()
    fireEvent.click(result)
    await waitFor(() => expect(api.confirm).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      tournament_id: tournament, game_id: game, duel_id: null, control_version: 5,
    })))
  })

  it('keeps the Cyrillic team designations uppercase in TV sentences', async () => {
    const base = { at: new Date().toISOString(), game: 'rum_pong', next: null, rules_until: null } as const
    const teams: TVView = { ...base, current: {
      scene: 'teams', teams: { A: [player], B: [] }, starts: 'B', scores: null, award: 40,
    } }
    const view = render(<Television api={{ state: async () => teams, watch: () => () => undefined }} />)
    expect(await screen.findByText(/Начинает команда Б\./)).toBeTruthy()
    view.unmount()
    const result: TVView = { ...base, current: {
      scene: 'result', outcome: 'team', winning_team: 'A', awards: [], bets: [], winner: null,
    } }
    render(<Television api={{ state: async () => result, watch: () => () => undefined }} />)
    expect(await screen.findByRole('heading', { name: 'Победила команда А' })).toBeTruthy()
  })

  it('shows the automatic standings after result playback on a reloaded TV', async () => {
    const view: TVView = {
      at: new Date(Date.now() - 6000).toISOString(), game: 'rum_pong', rules_until: null,
      current: { scene: 'result', outcome: 'team', winning_team: 'A', awards: [], bets: [], winner: null },
      next: { scene: 'standings', rows: [{ ...player, player_id: player.id, rank: 1, balance: 90, delta: 40, rank_gain: 0 }] },
    }
    render(<Television api={{ state: async () => view, watch: () => () => undefined }} />)
    expect(await screen.findByRole('heading', { name: 'Турнирная таблица' })).toBeTruthy()
    expect(screen.getByText('Место · Фишки · Изменение баланса')).toBeTruthy()
    expect(screen.getByText(player.nickname)).toBeTruthy()
    expect(screen.queryAllByRole('button')).toEqual([])
  })

  it('registers one profile, restores the personal balance and reads only its history', async () => {
    const { api } = phone(joining)
    api.state.mockResolvedValueOnce(joining).mockResolvedValue(lobby)
    const view = render(<Phone api={api} />)
    const name = await screen.findByRole('textbox', { name: 'Имя игрока' })
    expect((screen.getByRole('radio', { name: 'Лиса' }) as HTMLInputElement).disabled).toBe(true)
    fireEvent.change(name, { target: { value: 'Северный медведь' } })
    fireEvent.click(screen.getByRole('radio', { name: 'Медведь' }))
    fireEvent.click(screen.getByRole('button', { name: 'Вступить' }))
    await screen.findByRole('button', { name: /50 фишек/ })
    expect(api.join).toHaveBeenCalledExactlyOnceWith({
      tournament_id: tournament, operation_id: expect.any(String),
      nickname: 'Северный медведь', avatar_key: 'bear',
    })

    view.unmount()
    render(<Phone api={api} />)
    fireEvent.click(await screen.findByRole('button', { name: /50 фишек/ }))
    await screen.findByText('Начисление при вступлении')
    expect(api.history).toHaveBeenCalledExactlyOnceWith(player.id)
    expect(api.join).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('heading', { name: 'Участники' })).toBeNull()
  })

  it.each(['registration', 'profile editing'])('shows portraits without captions and keeps accessible names during %s', async mode => {
    const editing = mode === 'profile editing'
    const {api}=phone(editing ? lobby : joining)
    render(<Phone api={api}/>)
    if (editing) fireEvent.click(await screen.findByRole('button', { name: 'Изменить профиль' }))
    const avatars=await screen.findByRole('group',{name:'Аватар'})
    expect(avatars.textContent?.trim()).toBe('Аватар')
    expect(within(avatars).getAllByRole('radio', { name: /\S/ })).toHaveLength(20)
    const portraits=[...avatars.querySelectorAll('img')]
    expect(portraits).toHaveLength(20)
    for (const portrait of portraits) {
      expect(portrait.getAttribute('src')).toMatch(/\/assets\/sanitized\/ui\/portraits\/[a-z]+\.png/)
      expect(portrait.closest('[aria-hidden="true"]')).toBeTruthy()
    }
    const bear=within(avatars).getByRole('radio',{name:'Медведь'}) as HTMLInputElement
    if (!editing) {
      const taken=within(avatars).getByRole('radio',{name:'Лиса'})
      expect(taken.closest('label')?.querySelector('[data-symbol][aria-hidden="true"]')).toBeTruthy()
      expect(bear.closest('label')?.querySelector('[data-symbol]')).toBeNull()
    }
    expect(bear.checked).toBe(editing)
    fireEvent.click(bear.closest('label')!.querySelector('img')!)
    expect(bear.checked).toBe(true)
    expect(bear.closest('label')?.querySelector('[data-symbol][aria-hidden="true"]')).toBeTruthy()
  })

  it('keeps scoring outside the closed roster menu and shows pending requests inline when opened', async () => {
    const pending = { ...player, status: 'pending', visible_balance: 0 } as const
    const own = { ...player, id: 'host', nickname: 'Организатор' }
    const active = Array.from({ length: 15 }, (_, index) => ({
      ...player, id: `active-${index}`, nickname: `Участник ${index + 1}`,
      status: 'active' as const, visible_balance: 50,
    }))
    const withdrawn = { ...player, id: 'withdrawn', nickname: 'Вышедший участник', status: 'withdrawn' as const, visible_balance: 50 }
    const host: MyView = {
      ...lobby, phase: 'running', status: 'playing', game: 'rum_pong', game_id: 'rum-game',
      personal: { screen: 'playing', me: own, balance: 50, task: { kind: 'wait' } },
      control: { ...control,
        scoring: { teams: { A: [own.id], B: [active[0].id] }, starts: 'A' },
        roster: [{ ...own, status: 'active', visible_balance: 50 }, ...active, withdrawn, pending] },
    }
    const { api } = phone(host)
    render(<Phone api={api} />)
    const menu = await screen.findByText(/Действия турнира.*Заявки: 1/)
    const details = menu.closest('details')!
    expect(details.open).toBe(false)
    expect(details.contains(screen.getByRole('button', { name: 'Команда А' }))).toBe(false)
    fireEvent.click(details.querySelector('summary')!)
    const roster = await screen.findByRole('list', { name: 'Участники' })
    expect(details.contains(roster)).toBe(true)
    expect(within(roster).getAllByRole('listitem')).toHaveLength(18)
    const member = within(roster).getByText(player.nickname).closest('li')!
    expect(within(member).getByText(player.nickname)).toBeTruthy()
    expect(within(member).getByRole('button', { name: 'Отклонить' })).toBeTruthy()
    expect(within(roster).getAllByRole('button', { name: 'Отметить уход' })).toHaveLength(16)
    expect(within(roster).getAllByRole('button', { name: 'История' })).toHaveLength(17)
    expect(within(roster).getByRole('button', { name: 'Вернуть' })).toBeTruthy()
    fireEvent.click(within(member).getByRole('button', { name: 'Принять' }))
    await waitFor(() => expect(api.manage).toHaveBeenCalledExactlyOnceWith({
      tournament_id: tournament, operation_id: expect.any(String),
      player_id: player.id, action: 'approve', control_version: 5,
    }))
  })

  it.each(['completed', null] as const)('offers the roster menu while running with game status %s', async status => {
    const { api } = phone({ ...lobby, phase: 'running', status,
      personal: { screen: 'playing', me: player, balance: 50, task: { kind: 'wait' } }, control })
    render(<Phone api={api} />)
    const menu = await screen.findByText('Действия турнира')
    expect(menu.closest('details')?.open).toBe(false)
    fireEvent.click(menu)
    expect(menu.closest('details')?.contains(await screen.findByRole('list', { name: 'Участники' }))).toBe(true)
  })

  it('preserves stale data and disables controls until a fresh read after reconnect', async () => {
    const client = phone(lobby)
    render(<Phone api={client.api} />)
    const edit = await screen.findByRole('button', { name: 'Изменить профиль' })
    act(() => client.connection('interrupted'))
    expect(screen.getByRole('status').textContent).toMatch(/нет связи/i)
    expect((edit as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByText(player.nickname)).toBeTruthy()

    let finish!: (value: MyView) => void
    client.api.state.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    act(() => client.connection('ready'))
    expect((edit as HTMLButtonElement).disabled).toBe(true)
    await act(async () => finish({
      ...lobby, personal: { screen: 'lobby', me: player, balance: 60, profile_version: 1, taken_avatars: ['bear'] },
    }))
    expect(screen.getByRole('button', { name: /60 фишек/ })).toBeTruthy()
    expect((edit as HTMLButtonElement).disabled).toBe(false)
  })

  it('hides stale history and rereads it with the recovered balance', async () => {
    const client = phone(lobby)
    const beginning = { seq: 1, reason: 'entry', delta: 50, balance_after: 50, created_at: '2026-01-01T00:00:00Z' } as const
    client.api.history.mockResolvedValueOnce([beginning]).mockResolvedValue([
      { ...beginning, seq: 2, reason: 'team_award', delta: 40, balance_after: 90 },
      beginning,
    ])
    render(<Phone api={client.api} />)
    fireEvent.click(await screen.findByRole('button', { name: /50 фишек/ }))
    await screen.findByText('Начисление при вступлении')
    act(() => client.connection('interrupted'))
    expect(screen.queryByText('Начисление при вступлении')).toBeNull()
    client.api.state.mockResolvedValue({
      ...lobby, personal: { screen: 'lobby', me: player, balance: 90, profile_version: 0, taken_avatars: ['bear'] },
    })
    act(() => client.connection('ready'))
    await screen.findByRole('button', { name: /90 фишек/ })
    await screen.findByText('Командная награда')
    expect(client.api.history).toHaveBeenCalledTimes(2)
  })

  it('retries an uncertain registration with exactly the original operation and input', async () => {
    const { api } = phone(joining)
    api.join.mockRejectedValueOnce(new Error('connection closed'))
    render(<Phone api={api} />)
    fireEvent.change(await screen.findByRole('textbox', { name: 'Имя игрока' }), { target: { value: 'Медведь' } })
    fireEvent.click(screen.getByRole('radio', { name: 'Медведь' }))
    fireEvent.click(screen.getByRole('button', { name: 'Вступить' }))
    const retry = await screen.findByRole('button', { name: 'Повторить запрос' })
    await waitFor(() => expect((retry as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(retry)
    await waitFor(() => expect(api.join).toHaveBeenCalledTimes(2))
    expect(api.join.mock.calls[1]).toEqual(api.join.mock.calls[0])
  })

  it('renders 16 long Cyrillic names on TV with a public registration QR and no writes', async () => {
    const players = Array.from({ length: 16 }, (_, index) => ({
      ...player, id: String(index), nickname: `Северный медведь из новогодней команды ${index + 1}`,
    }))
    const view: TVView = {
      at: '2026-01-01T00:00:00Z', game: null, next: null, rules_until: null,
      current: { scene: 'lobby', players, registration_url: `/?tournament=${tournament}` },
    }
    render(<Television api={{ state: async () => view, watch: () => () => undefined }} />)
    expect((await screen.findAllByRole('listitem')).length).toBe(16)
    expect(screen.getByText(players[15].nickname)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Открыть регистрацию' }).getAttribute('href')).toBe(
      `http://localhost:3000/?tournament=${tournament}`,
    )
    expect(screen.getByRole('img', { name: 'QR-код регистрации' }).tagName.toLowerCase()).toBe('svg')
    const logo=screen.getByRole('img',{name:'Jingle Bets · Новогоднее казино'})
    expect(logo.getAttribute('src')).toMatch(/\/assets\/sanitized\/ui\/logo\.png/)
    expect(screen.getByRole('list',{name:'Зарегистрированные игроки'}).querySelectorAll('img')).toHaveLength(16)
    expect(screen.queryAllByRole('button')).toEqual([])
  })

  it('shows only the game, contestants and public summary while the TV betting window is open',async()=>{
    const choices=[{...player,balance:150},{...player,id:'second',nickname:'ОченьДлинноеИмяСоперника',balance:75}]
    const spectator={...player,id:'spectator',nickname:'Не раскрывать зрителя'}
    const view:TVView={game:'air_hockey',at:new Date().toISOString(),rules_until:null,
      current:{scene:'betting',choices,confirmed:1,award:40,multiplier:2},
      next:{scene:'locked',choices,multiplier:2,bets:[{bettor:spectator,pick_id:player.id,stake:20}]}}
    render(<Television api={{state:async()=>view,watch:()=>()=>undefined}}/>)
    expect(await screen.findByRole('heading',{name:'Воздушный хоккей'})).toBeTruthy()
    expect(screen.getByText('Ставки открыты')).toBeTruthy()
    expect(screen.getByText('Ставок · 1')).toBeTruthy()
    expect(screen.getByText('За победу · 40 фишек')).toBeTruthy()
    expect(screen.getByText('Выплата ×2')).toBeTruthy()
    const contestants=screen.getByRole('list',{name:'Участники дуэли'})
    expect(contestants.getAttribute('data-layout')).toBe('pair')
    for (const face of choices) {
      expect(within(contestants).getByText(face.nickname)).toBeTruthy()
      expect(within(contestants).getByText(`Баланс до ставок · ${face.balance} фишек`)).toBeTruthy()
    }
    expect(screen.queryByText(spectator.nickname)).toBeNull()
    expect(screen.queryByText('20')).toBeNull()
  })

  it.each([
    {distribution:[8,6],columns:[1,1]},
    {distribution:[14,0],columns:[2,1]},
    {distribution:[5,4,4],columns:[1,1,1]},
  ])('reveals every bettor, pick and stake in groups sized for $distribution',async({distribution,columns})=>{
    const contestants=distribution.map((_,i)=>({...player,id:`seat-${i}`,nickname:`Соперник ${i+1}`}))
    const groups=distribution.map((size,i)=>Array.from({length:size},(_,j)=>({
      bettor:{...player,id:`fan-${i}-${j}`,nickname:`ОченьДлинныйНик${i}${j}`},
      pick_id:contestants[i].id,stake:(j%2?10:20) as 10|20,
    })))
    const view:TVView={game:'air_hockey',at:new Date().toISOString(),rules_until:null,next:null,
      current:{scene:'locked',choices:contestants,multiplier:contestants.length===3?3:2,bets:groups.flat()}}
    render(<Television api={{state:async()=>view,watch:()=>()=>undefined}}/>)
    await screen.findByRole('heading',{name:'Воздушный хоккей'})
    expect(screen.getByText('Ожидаем старта')).toBeTruthy()
    expect(screen.getByText(`Выплата ×${contestants.length}`)).toBeTruthy()
    expect(screen.queryByText('Проверка результата')).toBeNull()
    for (const [i,contestant] of contestants.entries()) {
      const list=screen.getByRole('list',{name:`Ставки на ${contestant.nickname}`})
      expect(list.closest('section')?.style.getPropertyValue('--ticket-columns')).toBe(String(columns[i]))
      const rows=within(list).queryAllByRole('listitem')
      expect(rows).toHaveLength(distribution[i])
      for(const [j,row] of rows.entries()) {
        expect(within(row).getByText(groups[i][j].bettor.nickname)).toBeTruthy()
        expect(within(row).getByText(String(groups[i][j].stake))).toBeTruthy()
      }
    }
  })

  it('shows technical review without guessing a multiplier from the original trio',async()=>{
    const choices=[player,{...player,id:'b',nickname:'Второй'},{...player,id:'c',nickname:'Третий'}]
    const bettor={...player,id:'fan',nickname:'Зритель'}
    const view:TVView={game:'air_hockey',at:new Date().toISOString(),rules_until:null,next:null,
      current:{scene:'locked',choices,multiplier:null,bets:[{bettor,pick_id:player.id,stake:10}]}}
    render(<Television api={{state:async()=>view,watch:()=>()=>undefined}}/>)
    expect(await screen.findByRole('heading',{name:'Проверка результата'})).toBeTruthy()
    expect(screen.queryByText(/Ожидаем старта|Выплата ×/)).toBeNull()
    expect(screen.getByText('Ставок · 1')).toBeTruthy()
    expect(screen.getByText(bettor.nickname)).toBeTruthy()
    expect(screen.getByText('Третий')).toBeTruthy()
  })

  it('requires an explicit locked TV multiplier or null for review in either scene',async()=>{
    const locked={scene:'locked',choices:[player,{...player,id:'b'}],bets:[]}
    const view={game:'memory',at:new Date().toISOString(),rules_until:null,
      current:{...locked,multiplier:2},next:{...locked,multiplier:null as unknown}}
    const fetch=vi.spyOn(globalThis,'fetch').mockImplementation(async()=>new Response(
      JSON.stringify({ok:true,data:view}),{headers:{'Content-Type':'application/json'}}))
    try {
      const api=tvApi('http://localhost:54821','test-key',tournament,'synthetic-invite')
      await expect(api.state()).resolves.toEqual(view)
      for(const invalid of [undefined,0,1,4,'2',false]){
        view.next.multiplier=invalid
        await expect(api.state()).rejects.toThrow('Invalid RPC response')
      }
    } finally { fetch.mockRestore() }
  })

  it('shows a locked personal ticket with the original pick and possible payout without allowing changes',async()=>{
    const opponent={...player,id:'opponent',nickname:'Лиса в цилиндре'}
    const {api}=phone({...lobby,phase:'running',game:'internal_timer',game_id:'game',duel_id:'duel',status:'playing',
      personal:{screen:'playing',me:player,balance:30,task:{kind:'bet',duel_id:'duel',window_no:1,version:1,
        editable:false,choices:[player,opponent],stakes:[10,20],
        ticket:{pick_id:opponent.id,stake:20,version:1,multiplier:2,status:'locked'}}}})
    render(<Phone api={api}/>)
    const ticket=await screen.findByRole('region',{name:'Ставка на дуэль'})
    expect(within(ticket).getByText('Ставки закрыты')).toBeTruthy()
    expect(within(ticket).getByText(opponent.nickname)).toBeTruthy()
    expect(within(ticket).getByText('Выплата со ставкой')).toBeTruthy()
    expect(within(ticket).getByText('40')).toBeTruthy()
    expect(within(ticket).queryAllByRole('button')).toHaveLength(0)
    expect(api.bet).not.toHaveBeenCalled()
  })

  it('renders an accepted ticket before offering an editor and dismisses that editor at lock',async()=>{
    const opponent={...player,id:'opponent',nickname:'Лиса в цилиндре'}
    const task={kind:'bet',duel_id:'duel',window_no:1,version:1,editable:true,choices:[player,opponent],stakes:[10,20],
      ticket:{pick_id:opponent.id,stake:20,version:1,multiplier:2,status:'open'}} as const
    const data:MyView={...lobby,phase:'running',game:'internal_timer',game_id:'game',duel_id:'duel',status:'playing',
      personal:{screen:'playing',me:player,balance:30,task:{...task,choices:[...task.choices],stakes:[...task.stakes]}},
      control:{...control,duel_status:'betting_open',assigned:task.choices.map(face=>face.id),available:task.choices.map(face=>face.id),
        roster:task.choices.map(face=>({...face,status:'active',visible_balance:50})),response:{confirmed:14,eligible:14,outstanding:[]}}}
    const {api,refresh}=phone(data)
    render(<Phone api={api}/>)
    const ticket=await screen.findByRole('region',{name:'Ставка на дуэль'})
    expect(within(ticket).getByText('Ставка принята')).toBeTruthy()
    expect(within(ticket).queryByRole('group',{name:'Сумма ставки'})).toBeNull()
    expect(within(ticket).getByRole('button',{name:'Отменить ставку'})).toBeTruthy()
    const missing=screen.getByRole('button',{name:'Игрок отсутствует'})
    fireEvent.click(missing)
    const availability=screen.getByRole('group',{name:'Кто может сыграть?'})
    expect(within(availability).getAllByRole('checkbox')).toHaveLength(2)
    expect(within(availability).getByRole('button',{name:'Сохранить состав'})).toBeTruthy()
    fireEvent.click(within(availability).getByRole('button',{name:'Отмена'}))
    expect(document.activeElement).toBe(missing)
    expect(api.duel).not.toHaveBeenCalled()
    fireEvent.click(within(ticket).getByRole('button',{name:'Изменить'}))
    const save=within(ticket).getByRole('button',{name:'Подтвердить изменение'})
    expect(save).toHaveProperty('disabled',true)
    fireEvent.click(within(ticket).getByRole('button',{name:'10'}))
    expect(save).toHaveProperty('disabled',false)
    expect(screen.getByRole('button',{name:'Закрыть ставки · 14/14'}).closest('footer')).toBeTruthy()
    api.state.mockResolvedValue({...data,control:{...data.control!,duel_status:'locked'},
      personal:{screen:'playing',me:player,balance:30,task:{...task,choices:[...task.choices],stakes:[...task.stakes],editable:false,ticket:{...task.ticket,status:'locked'}}}})
    await act(async()=>refresh())
    expect(within(ticket).getByText('Ставки закрыты')).toBeTruthy()
    expect(within(ticket).queryAllByRole('button')).toHaveLength(0)
    expect(api.bet).not.toHaveBeenCalled()
  })

  it('presents each personal history movement and resulting balance independently',async()=>{
    const {api}=phone(lobby)
    render(<Phone api={api}/>)
    fireEvent.click(await screen.findByRole('button',{name:/50 фишек/}))
    const history=await screen.findByRole('list',{name:'Операции с фишками'})
    expect(document.activeElement).toBe(screen.getByRole('button',{name:'Закрыть историю'}))
    const movement=within(history).getByRole('listitem')
    expect(within(movement).getByText('Начисление при вступлении')).toBeTruthy()
    expect(within(movement).getByText('+50')).toBeTruthy()
    expect(within(movement).getByText('Баланс · 50 фишек')).toBeTruthy()
    expect(api.history).toHaveBeenCalledExactlyOnceWith(player.id)
  })

  it('announces an actual ledger request as loading without showing unreceived balances',async()=>{
    const {api}=phone(lobby)
    let complete:(entries:Awaited<ReturnType<PlayerApi['history']>>)=>void=()=>undefined
    api.history.mockReturnValue(new Promise(resolve=>{complete=resolve}))
    render(<Phone api={api}/>)
    fireEvent.click(await screen.findByRole('button',{name:/50 фишек/}))
    const panel=screen.getByRole('region',{name:/История ·/})
    const waiting=within(panel).getByRole('status')
    expect(waiting.textContent).toContain('Загрузка истории')
    expect(waiting.querySelector('[data-spinner][aria-hidden=true]')).toBeTruthy()
    expect(within(panel).queryByRole('list')).toBeNull()
    await act(async()=>complete([]))
    expect(within(panel).queryByRole('status')).toBeNull()
    expect(within(panel).getByText('Операций пока нет.')).toBeTruthy()
  })

  it('keeps the timer target and elapsed readings in separate TV states',async()=>{
    const view:TVView={game:'internal_timer',at:new Date().toISOString(),rules_until:null,next:null,
      current:{scene:'timer',target_s:30,contestants:[player]}}
    const state=vi.fn().mockResolvedValue(view)
    let refresh=()=>{}
    render(<Television api={{state,watch:wake=>{refresh=wake;return ()=>{}}}}/>)
    expect(await screen.findByRole('heading',{name:'Внутренний таймер'})).toBeTruthy()
    expect(screen.getByRole('list',{name:'Участники замера'})).toBeTruthy()
    expect(screen.queryByText('29.75 с')).toBeNull()
    state.mockResolvedValue({...view,current:{scene:'timer_results',readings:[{player,elapsed_cs:2975,error_cs:25}]}})
    await act(async()=>refresh())
    const results=screen.getByRole('list',{name:'Результаты замеров'})
    expect(within(results).getByText(player.nickname)).toBeTruthy()
    expect(within(results).getByText('29.75 с')).toBeTruthy()
    expect(within(results).getByText('0.25 с')).toBeTruthy()
    expect(screen.queryByRole('list',{name:'Участники замера'})).toBeNull()
  })

  it('uses the compact brand and personal balance card in an active game',async()=>{
    const {api}=phone({...lobby,phase:'running',game:'bounce_pong',game_id:'game',status:'playing',
      personal:{screen:'playing',me:player,balance:50,task:{kind:'wait'}}})
    render(<Phone api={api}/>)
    const balance=await screen.findByRole('button',{name:/50 фишек/})
    expect(screen.getByRole('img',{name:'Jingle Bets'})).toBeTruthy()
    expect(balance.closest(`.${styles.personalIdentity}`)).toBeTruthy()
    expect(balance.querySelector('img[aria-hidden="true"]')).toBeTruthy()
  })

  it('announces a pending access recovery without exposing the registration form',async()=>{
    const {api}=phone({...joining,recovery:{players:[],pending_player_id:player.id,organizer_registered:false}})
    render(<Phone api={api}/>)
    const pending=await screen.findByText('Запрос на восстановление ожидает решения организатора.')
    expect(pending.closest('[role="status"]')).toBeTruthy()
    expect(screen.queryByRole('textbox',{name:'Имя игрока'})).toBeNull()
    expect(api.recover).not.toHaveBeenCalled()
  })
})
