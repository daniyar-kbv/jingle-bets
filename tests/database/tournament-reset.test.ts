import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { fixture, ok, sql } from './duel-fixture'

const currentVersion = (room: string) =>
  Number(sql(`select control_version from jingle.tournaments where id='${room}'`))

describe('tournament reset', () => {
  it.each(['lobby', 'running', 'awards', 'finished'] as const)(
    'returns a %s tournament to an empty lobby without old profiles or entries', async phase => {
      const run = fixture([90, 130, 20, 0])
      const independent = fixture([70, 60])
      const independentBefore = await independent.state()
      const gamesBefore = sql(`select string_agg(id::text,',' order by ordinal) from jingle.games where tournament_id='${run.room}'`).split(',')
      sql(`update jingle.players set status='withdrawn' where id='${run.ids[3]}';
        update jingle.players set status='pending' where id='${run.ids[2]}';
        update jingle.tournaments set phase='${phase}' where id='${run.room}'`)
      const control_version = currentVersion(run.room)
      const operation = randomUUID()
      const request = { action: 'reset', control_version }
      expect(await run.send('tournament_step', request, 1)).toEqual({ ok: false, error: 'access_denied' })
      expect(ok(await run.send('tournament_step', request, 0, operation))).toEqual({
        operation_id: operation, duplicate: false,
      })
      expect(await run.state()).toMatchObject({
        phase: 'lobby', game_id: null, duel_id: null, personal: { screen: 'join', taken_avatars: [] },
        control: null, recovery: { players: [], pending_player_id: null, organizer_registered: false },
      })
      expect(sql(`select (select count(*) from jingle.players where tournament_id='${run.room}'),
        (select count(*) from jingle.transactions where tournament_id='${run.room}')`)).toBe('0|0')
      const freshGames = sql(`select string_agg(id::text,',' order by ordinal) from jingle.games
        where tournament_id='${run.room}' and status='pending' and state is null and cardinality(roster)=0`).split(',')
      expect(freshGames).toHaveLength(9)
      expect(freshGames.some(id => gamesBefore.includes(id))).toBe(false)
      expect(await run.historyReply(0)).toEqual({ ok: false, error: 'access_denied' })
      expect(await run.screen()).toMatchObject({ current: {
        scene: 'lobby', registration_url: `/?tournament=${run.room}`, players: [],
      } })
      expect(await independent.state()).toEqual(independentBefore)
      expect(ok(await run.send('tournament_step', request, 0, operation)).duplicate).toBe(true)
      expect(await run.send('tournament_step', { ...request, control_version: control_version + 1 }, 0, operation))
        .toEqual({ ok: false, error: 'operation_conflict' })
      expect(currentVersion(run.room)).toBe(control_version + 1)
    },
  )

  it('serializes competing reset requests and accepts only the confirmed control version', async () => {
    const run = fixture()
    sql(`update jingle.tournaments set kind='live' where id='${run.room}'`)
    const control_version = currentVersion(run.room)
    const request = { action: 'reset', control_version }
    const results = await Promise.all([run.send('tournament_step', request), run.send('tournament_step', request)])
    expect(results.filter(result => result.ok)).toHaveLength(1)
    expect(results.filter(result => !result.ok)).toEqual([{ ok: false, error: 'access_denied' }])
    expect(currentVersion(run.room)).toBe(control_version + 1)
  })

  it('requires a fresh registration after reset and fences old profile and recovery commands', async () => {
    const run = fixture([90, 60])
    const hostInvite = randomUUID()
    sql(`update jingle.tournaments set host_invite_hash=jingle.digest_text('${hostInvite}'),
      recovery_requests=jsonb_build_object('${run.ids[1]}',jsonb_build_object('request_id', gen_random_uuid(),
        'auth_user_id',(select auth_user_id from jingle.players where id='${run.ids[0]}')))
      where id='${run.room}'`)
    const old = { action:'reset', control_version:currentVersion(run.room) }
    const operation = randomUUID()
    expect(ok(await run.send('tournament_step',old,0,operation)).duplicate).toBe(false)
    const snapshot = await run.state()
    expect(snapshot).toMatchObject({ reset_generation:1, personal:{screen:'join'}, control:null })
    const stale = { ok:false, error:'stale_state' }
    const hostProfile = { nickname:'Новый организатор', avatar_key:'penguin', host_invite:hostInvite }
    expect(await run.send('join_tournament',hostProfile)).toEqual(stale)
    expect(await run.send('join_tournament',{...hostProfile,reset_generation:0})).toEqual(stale)
    expect(ok(await run.send('join_tournament',{...hostProfile,reset_generation:1})).duplicate).toBe(false)
    expect(await run.send('recover_access',{action:'host',host_invite:hostInvite,reset_generation:0},5)).toEqual(stale)
    expect(await run.send('recover_access',{action:'request',player_id:run.ids[1],reset_generation:0},5)).toEqual(stale)
    expect(await run.send('edit_profile',{nickname:'Старый отзыв',avatar_key:'penguin',profile_version:0,reset_generation:0})).toEqual(stale)
    const refreshed = await run.state()
    expect(refreshed).toMatchObject({personal:{screen:'lobby',balance:50},control:{reset_kind:'test',recovery_requests:[]}})
    const organizer = refreshed.personal
    if (organizer.screen !== 'lobby') throw new Error('Expected a new organizer registration')
    expect(organizer.me.id).not.toBe(run.ids[0])
    expect(ok(await run.send('tournament_step',old,0,operation)).duplicate).toBe(true)
    expect(await run.send('tournament_step',old)).toEqual(stale)
    const ledger = sql(`select string_agg(concat_ws(':',reason,delta,balance_after),'|')
      from jingle.transactions where tournament_id='${run.room}'`)
    expect(ledger).toBe('entry:50:50')
    expect(await run.state()).toEqual(refreshed)
  })

  it('removes linked game data and delivers private refresh hints to affected sessions', async () => {
    const run = fixture([60, 60, 50, 50])
    const [duel] = run.fixed([1,2])
    ok(await run.step(duel,'advance'))
    ok(await run.ticket(duel,3,1,20))
    ok(await run.step(duel,'close_bets'))
    ok(await run.step(duel,'start'))
    ok(await run.send('recover_access',{action:'request',player_id:run.ids[1]},5))
    const previous = currentVersion(run.room)
    sql(`insert into jingle.submissions(tournament_id,game_id,player_id,kind,value)
      values ('${run.room}','${run.next}','${run.ids[1]}','count',75)`)

    const events:unknown[][] = [[],[],[],[],[]]
    const receive = (index:number)=>(payload:unknown)=>events[index].push(payload)
    const channels = [run.watchTv(receive(0)),run.watchPlayer(0,receive(1)),run.watchPlayer(3,receive(2)),
      run.watchPlayer(5,receive(3)),run.watchAvatars(4,receive(4))]
    try {
      await Promise.all(channels.map(channel=>new Promise<void>((resolve,reject)=>channel.subscribe(status=>{
        if(status==='SUBSCRIBED') resolve()
        if(status==='CHANNEL_ERROR'||status==='TIMED_OUT') reject(new Error(status))
      }))))
      ok(await run.send('tournament_step',{action:'reset',control_version:previous}))
      await expect.poll(()=>events.map(items=>items.length),{timeout:7000}).toEqual([1,1,1,1,1])
      for (const [payload] of events) expect(payload).toEqual({id:expect.stringMatching(/^[0-9a-f-]{36}$/)})
    } finally {
      await Promise.all(channels.map(channel=>channel.unsubscribe()))
    }
    for (const table of ['players','transactions','duels','submissions','bets']) {
      expect(sql(`select count(*) from jingle.${table} where tournament_id='${run.room}'`)).toBe('0')
    }
    expect((await run.state(3)).personal.screen).toBe('join')
    expect((await run.state(5)).recovery?.pending_player_id).toBeNull()
    expect(await run.screen()).toMatchObject({current:{scene:'lobby',players:[]},next:null})
  }, 15_000)
})
