import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { beforeAll } from 'vitest'
import type { Ack, HistoryItem, MyView, Reply, TVView } from '../../src/contracts'

const endpoint='http://127.0.0.1:54821'
const env={...process.env,DOCKER_HOST:`unix://${homedir()}/.colima/jingle-bets-stage1/docker.sock`,DOCKER_CONTEXT:''}
const avatars=['penguin','fox','lion','cat','deer','owl','raccoon','hare','bear','panda','wolf','squirrel','walrus','tiger','mouse','bulldog']
let users:SupabaseClient[],actors:string[],tv:SupabaseClient

export function sql(input:string) {
  return execFileSync('docker',['exec','-i','supabase_db_jingle-bets-stage1','psql','-XAt','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1'],
    {env,input,encoding:'utf8',stdio:['pipe','pipe','pipe']}).trim()
}

async function rpc<T>(user:SupabaseClient,name:string,args:object):Promise<Reply<T>> {
  const {data,error}=await user.rpc(name,args)
  if(error) throw new Error(error.message)
  return data
}

export function ok<T>(reply:Reply<T>) {
  if(!reply.ok) throw new Error(reply.error)
  return reply.data
}

beforeAll(async()=>{
  const local=JSON.parse(execFileSync('./node_modules/.bin/supabase',['status','-o','json'],{env,encoding:'utf8',stdio:['ignore','pipe','pipe']}))
  if(local.API_URL!==endpoint) throw new Error('Expected the isolated Jingle Bets stack')
  const session=()=>createClient(endpoint,local.ANON_KEY,{auth:{persistSession:false,autoRefreshToken:false}})
  tv=session()
  users=Array.from({length:6},session)
  actors=await Promise.all(users.map(async user=>{
    const {data,error}=await user.auth.signInAnonymously()
    if(error) throw error
    return data.user!.id
  }))
})

export function fixture(balances:number[]=Array(6).fill(50),gameCode:'memory'|'air_hockey'|'holdem'|'bounce_pong'|'minesweeper'='memory') {
  const room=randomUUID(), token=randomUUID(), game=randomUUID(), prior=randomUUID(), next=randomUUID()
  const ids=balances.map(()=>randomUUID())
  const identities=balances.map((_,i)=>actors[i]??randomUUID())
  const introOrdinal={memory:8,air_hockey:5,holdem:9,bounce_pong:7,minesweeper:4}[gameCode]
  const successors={
    air_hockey:{code:'blackjack',ordinal:6},bounce_pong:{code:'memory',ordinal:8},
    minesweeper:{code:'air_hockey',ordinal:5},
    memory:{code:'holdem',ordinal:9},holdem:null,
  }
  const nextGame=successors[gameCode]
  sql(`INSERT INTO jingle.tournaments(id,kind,phase,tv_invite_hash) VALUES
    ('${room}','test','running','${createHash('sha256').update(token).digest('hex')}');
    INSERT INTO jingle.games(id,tournament_id,ordinal,code,status) VALUES
      ('${prior}','${room}',1,'rum_pong','completed'),('${game}','${room}',${introOrdinal},'${gameCode}','intro')
      ${nextGame?`,('${next}','${room}',${nextGame.ordinal},'${nextGame.code}','pending')`:''};
    ${identities.length>6?`INSERT INTO auth.users(id,is_anonymous) VALUES ${identities.slice(6).map(id=>`('${id}',true)`).join(',')};`:''}
    INSERT INTO jingle.players(id,tournament_id,auth_user_id,nickname,avatar_key,role,status,balance) VALUES
      ${ids.map((id,i)=>`('${id}','${room}','${identities[i]}','Игрок ${i+1}','${avatars[i]}','${i?'player':'organizer'}','active',${balances[i]})`).join(',')};
    INSERT INTO jingle.transactions(tournament_id,player_id,operation_id,reason,delta,balance_after)
      SELECT '${room}',id,gen_random_uuid(),'entry',balance,balance FROM jingle.players WHERE tournament_id='${room}' AND balance>0;
    UPDATE jingle.games SET roster=ARRAY[${ids.map(id=>`'${id}'::uuid`).join(',')}] WHERE id='${game}';
    UPDATE jingle.tournaments SET current_game_id='${game}' WHERE id='${room}';`)
  const state=async(who=0)=>ok(await rpc<MyView>(users[who],'get_state',{p_tournament_id:room}))
  const screen=async()=>ok(await rpc<TVView>(tv,'get_tv',{p_tournament_id:room,p_tv_invite:token}))
  const tvTopic='jingle:tv:'+createHash('sha256').update(
    `jingle-tv:${createHash('sha256').update(token).digest('hex')}`).digest('hex')
  const watchTv=(refresh:(payload:unknown)=>void)=>tv.channel(tvTopic,{config:{private:true}})
    .on('broadcast',{event:'refresh'},event=>refresh(event.payload))
  const watchPlayer=(who:number, refresh:(payload:unknown)=>void)=>users[who]
    .channel(`jingle:player:${room}:${actors[who]}`,{config:{private:true}})
    .on('broadcast',{event:'refresh'},event=>refresh(event.payload))
  const watchAvatars=(who:number, refresh:(payload:unknown)=>void)=>users[who]
    .channel(`jingle:avatars:${room}`,{config:{private:true}})
    .on('broadcast',{event:'refresh'},event=>refresh(event.payload))
  const historyReply=(who:number,player=who)=>rpc<HistoryItem[]>(users[who],'get_history',
    {p_tournament_id:room,p_player_id:ids[player]})
  const history=async(who:number,player=who)=>ok(await historyReply(who,player))
  const send=(name:string,fields:object,who=0,operation_id:string=randomUUID())=>
    rpc<Ack>(users[who],name,{p_request:{tournament_id:room,operation_id,...fields}})
  const host=async(name:string,fields:object)=>send(name,{control_version:(await state()).control!.control_version,...fields})
  const progress=(action:string,fields:object={})=>host('tournament_step',{action,...fields})
  const step=(duel_id:string,action:string,fields:object={})=>host('duel_step',{game_id:game,duel_id,action,...fields})
  const ticket=(duel_id:string,who:number,player:number,stake:number,window_no=1,bet_version=0)=>
    send('write_bet',{duel_id,window_no,bet_version,action:'set',pick_id:ids[player],stake},who)
  const confirm=(duel_id:string)=>host('confirm_result',{game_id:game,duel_id})
  const fixed=(...groups:number[][])=>{
    const duels=groups.map(()=>randomUUID())
    sql(`INSERT INTO jingle.duels(id,tournament_id,game_id,code,queue_position,assigned_ids,available_ids) VALUES
      ${groups.map((group,i)=>{const list=`ARRAY[${group.map(index=>`'${ids[index]}'::uuid`).join(',')}]`
        return `('${duels[i]}','${room}','${game}','${gameCode}',${i+1},${list},${list})`}).join(',')};
      UPDATE jingle.games SET state='{"schedule_shown":true,"revealed_bet_ids":[]}' WHERE id='${game}';`)
    return duels
  }
  const age=(duel:string,seconds=12)=>sql(`WITH stamp AS (SELECT now()-make_interval(secs=>${seconds}) AS at), aged AS (
    UPDATE jingle.duels SET result=jsonb_set(result,'{confirmed_at}',to_jsonb(stamp.at)) FROM stamp WHERE id='${duel}' RETURNING 1)
    UPDATE jingle.tournaments SET stage_at=stamp.at FROM stamp,aged WHERE id='${room}';`)
  const balancesNow=()=>ids.map(id=>Number(sql(`SELECT balance FROM jingle.players WHERE id='${id}'`)))
  const places=(...entries:[number,number][])=>entries.map(([player,place])=>({player_id:ids[player],place}))
  return {room,game,next,ids,state,screen,watchTv,watchPlayer,watchAvatars,history,historyReply,send,host,progress,step,ticket,confirm,fixed,age,balancesNow,places}
}
