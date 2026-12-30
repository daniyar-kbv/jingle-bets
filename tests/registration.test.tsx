// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Control, Face, MyView, TVView } from '../src/contracts'
import type { Connection, PlayerApi } from '../src/registration/api'
import { Phone, Television } from '../src/registration/views'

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
    watch: (refresh, update) => {
      notify = refresh
      connection = update
      return () => undefined
    },
    watchAvatars: () => () => undefined,
  } satisfies PlayerApi
  return { api, refresh: () => notify(), connection: (state: Connection) => connection(state) }
}

afterEach(cleanup)

describe('registration and lobby', () => {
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

  it('shows pending requests inside the organizer roster and uses scoped approval', async () => {
    const pending = { ...player, status: 'pending', visible_balance: 0 } as const
    const own = { ...player, id: 'host', nickname: 'Организатор' }
    const host: MyView = {
      ...lobby, phase: 'running', personal: { screen: 'playing', me: own, balance: 50, task: { kind: 'wait' } },
      control: { ...control, roster: [pending] },
    }
    const { api } = phone(host)
    render(<Phone api={api} />)
    const roster = await screen.findByRole('list', { name: 'Участники' })
    const member = within(roster).getByRole('listitem')
    expect(within(member).getByText(player.nickname)).toBeTruthy()
    fireEvent.click(within(member).getByRole('button', { name: 'Принять' }))
    await waitFor(() => expect(api.manage).toHaveBeenCalledExactlyOnceWith({
      tournament_id: tournament, operation_id: expect.any(String),
      player_id: player.id, action: 'approve', control_version: 5,
    }))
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
    expect(screen.queryAllByRole('button')).toEqual([])
  })
})
