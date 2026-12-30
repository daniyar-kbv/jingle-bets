import { describe, expect, it } from 'vitest'
import { splitHoldemPot, type PotSeat } from '../src/registration/holdem-pot'

const seat=(id:string,contribution:number,place:number|null,folded=false):PotSeat=>({id,contribution,place,folded})

describe('physical Hold’em pot',()=>{
  it('pays a short all-in winner 90 from the main pot and splits the 80 side pot',()=>{
    const seats=[seat('a',30,1),seat('b',70,2),seat('c',70,2)]
    expect(splitHoldemPot(seats,'a')).toEqual({ok:true,total:170,pots:[
      {chips:90,awards:[{id:'a',chips:90}]},{chips:80,awards:[{id:'b',chips:40},{id:'c',chips:40}]},
    ],distribution:[
      {id:'a',payout:90,refund:0},{id:'b',payout:40,refund:0},{id:'c',payout:40,refund:0},
    ]})
  })

  it('uses clockwise priority for each pot independently and keeps folded contributions in all covered tiers',()=>{
    const seats=[seat('a',5,2),seat('b',10,1),seat('c',15,1),seat('d',15,1),seat('e',15,null,true)]
    expect(splitHoldemPot(seats,'d')).toEqual({ok:true,total:60,pots:[
      {chips:25,awards:[{id:'d',chips:10},{id:'b',chips:10},{id:'c',chips:5}]},
      {chips:20,awards:[{id:'d',chips:10},{id:'b',chips:5},{id:'c',chips:5}]},
      {chips:15,awards:[{id:'d',chips:10},{id:'c',chips:5}]},
    ],distribution:[
      {id:'a',payout:0,refund:0},{id:'b',payout:15,refund:0},{id:'c',payout:15,refund:0},
      {id:'d',payout:30,refund:0},{id:'e',payout:0,refund:0},
    ]})
  })

  it('returns unmatched excess separately from the contested pots',()=>{
    const seats=[seat('a',30,1),seat('b',70,2),seat('c',100,2),seat('d',70,null,true)]
    const result=splitHoldemPot(seats,'a')
    expect(result).toEqual({ok:true,total:270,pots:[
      {chips:120,awards:[{id:'a',chips:120}]},
      {chips:120,awards:[{id:'b',chips:60},{id:'c',chips:60}]},
    ],distribution:[
      {id:'a',payout:120,refund:0},{id:'b',payout:60,refund:0},{id:'c',payout:60,refund:30},{id:'d',payout:0,refund:0},
    ]})
    expect(splitHoldemPot(seats,'a')).toEqual(result)
    expect(seats.map(player=>player.contribution)).toEqual([30,70,100,70])
  })

  it('splits a hundred as 35, 35, 30 from the first physical seat even if that seat folded',()=>{
    const players=[seat('a',25,1),seat('b',25,null,true),seat('c',25,1),seat('d',25,1)]
    expect(splitHoldemPot(players,'b')).toMatchObject({ok:true,pots:[{chips:100,awards:[
      {id:'c',chips:35},{id:'d',chips:35},{id:'a',chips:30},
    ]}]})
  })

  it('merges folded-only levels before splitting, so two tied hands receive 55 each',()=>{
    const seats=[seat('a',30,1),seat('b',30,1),seat('c',5,null,true),
      seat('d',10,null,true),seat('e',15,null,true),seat('f',20,null,true)]
    expect(splitHoldemPot(seats,'b')).toMatchObject({ok:true,total:110,pots:[{chips:110,awards:[
      {id:'b',chips:55},{id:'a',chips:55},
    ]}]})
  })

  it('awards a sole remaining player without any hand ranks and handles an empty checked-through hand',()=>{
    expect(splitHoldemPot([seat('a',35,null),seat('b',20,null,true)],'b')).toMatchObject({ok:true,total:55,pots:[
      {chips:40,awards:[{id:'a',chips:40}]},
    ],distribution:[{id:'a',payout:40,refund:15},{id:'b',payout:0,refund:0}]})
    expect(splitHoldemPot([seat('a',0,null),seat('b',0,null)],'a')).toMatchObject({ok:true,total:0,pots:[]})
  })

  it('names both covered folded contributors when a side pot has no eligible hand',()=>{
    const result=splitHoldemPot([seat('a',30,1),seat('b',70,null,true),seat('c',70,null,true)],'a')
    expect(result).toEqual({ok:false,error:'no_eligible',ids:['b','c']})
  })

  it.each([-5,13,12.5,NaN,Infinity,Number.MAX_SAFE_INTEGER-1])('rejects an invalid amount or unsafe total %s',amount=>{
    expect(splitHoldemPot([seat('a',amount,1),seat('b',25,2)],'a')).toEqual({ok:false,error:'invalid_amount'})
  })

  it('requires an unambiguous clockwise list and a valid ranking when the pot is contested',()=>{
    expect(splitHoldemPot([seat('a',10,1),seat('a',10,2)],'a')).toEqual({ok:false,error:'invalid_order'})
    expect(splitHoldemPot([seat('a',10,1),seat('b',10,2)],'missing')).toEqual({ok:false,error:'invalid_order'})
    expect(splitHoldemPot([seat('a',10,1),seat('b',10,null)],'a')).toEqual({ok:false,error:'missing_place'})
    expect(splitHoldemPot([seat('a',10,0),seat('b',10,2)],'b')).toEqual({ok:false,error:'invalid_place'})
  })
})
