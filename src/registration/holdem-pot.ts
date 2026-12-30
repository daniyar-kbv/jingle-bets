export type PotSeat = { id:string; contribution:number; folded:boolean; place:number|null }
type PotAward = { id:string; chips:number }
type Pot = { chips:number; awards:PotAward[] }
type Distribution = { id:string; payout:number; refund:number }
export type SplitResult = { ok:true; total:number; pots:Pot[]; distribution:Distribution[] }
  | { ok:false; error:'invalid_amount'|'invalid_order'|'invalid_place'|'missing_place' }
  | { ok:false; error:'no_eligible'; ids:string[] }

const chipUnit=5

export function splitHoldemPot(seats:readonly PotSeat[], firstId:string):SplitResult {
  const first=seats.findIndex(seat=>seat.id===firstId)
  if(first<0||seats.some(seat=>!seat.id)||new Set(seats.map(seat=>seat.id)).size!==seats.length) {
    return {ok:false,error:'invalid_order'}
  }
  const total=seats.reduce((sum,seat)=>sum+seat.contribution,0)
  if(!Number.isSafeInteger(total)||seats.some(({contribution})=>
    !Number.isSafeInteger(contribution)||contribution<0||contribution%chipUnit!==0)) {
    return {ok:false,error:'invalid_amount'}
  }
  if(seats.some(({place,folded})=>!folded&&place!==null&&(!Number.isSafeInteger(place)||place<1||place>seats.length))) {
    return {ok:false,error:'invalid_place'}
  }

  const clockwise=[...seats.slice(first),...seats.slice(0,first)]
  const distribution=seats.map(({id})=>({id,payout:0,refund:0}))
  const byId=new Map(distribution.map(row=>[row.id,row]))
  const levels=[...new Set(seats.map(seat=>seat.contribution).filter(value=>value>0))].sort((a,b)=>a-b)
  const banks:{chips:number; contenders:PotSeat[]}[]=[]
  let previousLevel=0
  for(const level of levels){
    const covered=clockwise.filter(seat=>seat.contribution>=level)
    const chips=(level-previousLevel)*covered.length
    previousLevel=level
    if(covered.length===1){
      byId.get(covered[0].id)!.refund+=chips
      continue
    }
    const contenders=covered.filter(seat=>!seat.folded)
    if(!contenders.length) return {ok:false,error:'no_eligible',ids:covered.map(seat=>seat.id)}
    const previous=banks.at(-1)
    // Contenders can only drop out as the covered contribution rises.
    if(previous?.contenders.length===contenders.length) previous.chips+=chips
    else banks.push({chips,contenders})
  }

  const pots:Pot[]=[]
  for(const {chips,contenders} of banks){
    if(contenders.length>1&&contenders.some(seat=>seat.place===null)) return {ok:false,error:'missing_place'}
    const best=Math.min(...contenders.map(seat=>seat.place??1))
    const winners=contenders.filter(seat=>(seat.place??1)===best)
    const wholeUnits=chips/chipUnit
    const equalShare=Math.floor(wholeUnits/winners.length)
    const extras=wholeUnits%winners.length
    const awards=winners.map(({id},position)=>{
      const payout=(equalShare+(position<extras?1:0))*chipUnit
      byId.get(id)!.payout+=payout
      return {id,chips:payout}
    })
    pots.push({chips,awards})
  }
  return {ok:true,total,pots,distribution}
}
