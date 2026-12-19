import {month,iso} from './model.js'
import {money,pct} from './ui.js'
import {project} from './engine.js'
export const scenarios=[
 ['Early market loss',{shock:-30},'A 30% drop in noncash assets in the retirement month. Normal returns resume immediately.'],
 ['Lost decade',{sequence:Array(10).fill(-5)},'Annual growth falls by 5 percentage points for the first ten retirement years.'],
 ['Persistent inflation',{inflationShift:2},'Inflation rises by 2 points from the projection start. Independent income adjustments remain unchanged.'],
 ['Lower returns',{returnShift:-2},'Annual growth falls by 2 points for all noncash accounts from the projection start.'],
 ['Losses first',{sequence:[-25,-12,4,12,21]},'Annual growth shifts by −25, −12, +4, +12 and +21 points over the first five retirement years.'],
 ['Gains first',{sequence:[21,12,4,-12,-25]},'The same shifts in reverse order. Compare with Losses first to isolate sequence risk.'],
 ['Market drop + inflation + lower growth',{shock:-20,inflationShift:1,returnShift:-1},'Noncash assets drop 20% at retirement. From the start of the projection, inflation runs 1 percentage point higher and annual noncash growth runs 1 point lower.']
]
export const paths=[['Base case',{},'Uses your plan’s growth and inflation assumptions.'],...scenarios]
export const boundary=p=>month(p.birth)+(p.split?p.transition:714)
export const ageLabel=n=>Math.floor(n/12)+(n%12===6?'½':n%12?'y '+n%12+'m':'')
export const budgetText=p=>{
  const early=p.mode==='percent'?pct(p.percent):money(p.spend)
  const later=p.mode==='percent'?pct(p.laterPercent):money(p.laterSpend)
  return p.split?early+' until '+ageLabel(p.transition)+' · '+later+' from then':early
}
export const stageLabel=key=>({early:'Early retirement',later:'Later retirement',working:'Working',single:'Retirement',level:'One level budget'}[key])
export function spendingPeriods(p,x){
  const split=boundary(p),start=month(p.retire),end=month(p.birth)+p.endAge*12
  return [['early',start,Math.min(split,end)],['later',Math.max(start,split),end]].map(([key,a,b])=>{
    const first=b>a?x.months[a-month(p.start)]:null
    const value=p.mode==='percent'?first?.base/(1+p.inflation/100)**Math.floor((a-start)/12):key==='early'||!p.split?p.spend:p.laterSpend
    return {key,active:b>a,from:iso(a),to:iso(b-1),months:Math.max(0,b-a),amount:first?(p.mode==='percent'?Number(value.toFixed(2)):value):null}
  })
}
// A percentage plan has no fixed dollar targets. Freeze each baseline phase's
// actual first payment in retirement-start dollars before varying the other one.
export function referencePlan(p,x){
  const [early,later]=spendingPeriods(p,x)
  return {...p,mode:'fixed',split:true,transition:p.split?p.transition:714,
    spend:early.amount??0,laterSpend:later.amount??0}
}
export function withLimit(ref,kind,amount){
  if(kind==='level')return {...ref,split:false,mode:'fixed',spend:amount}
  const other=ref.split?ref.laterSpend:ref.spend
  return {...ref,split:true,transition:ref.split?ref.transition:714,mode:'fixed',
    spend:kind==='early'?amount:ref.spend,laterSpend:kind==='later'?amount:other}
}
// Yield between complete trials to keep large plans responsive. The same
// generator drives the synchronous test API and the interactive calculation.
function* search(ref,options,goal,kind){
  const start=month(ref.retire),end=month(ref.birth)+ref.endAge*12
  if((kind==='early'&&start>=boundary(ref))||(kind==='later'&&end<=boundary(ref)))return {inactive:true,amount:null}
  const ok=n=>project(withLimit(ref,kind,n),{...options,feasibility:true,goal})
  if(!ok(0)){
    const x=project(withLimit(ref,kind,0),{...options,feasibility:false})
    const gap=x.months.find(m=>m.gap>.005||m.rmdGap>.005||m.seppGap>.005)
    return {amount:null,failed:gap?.date||'reserve'}
  }
  let lo=0,hi=10000
  const cap=1000000000
  for(;;){
    yield
    if(!ok(hi))break
    if(hi===cap)return {amount:cap,capped:true}
    lo=hi
    hi=Math.min(hi*2,cap)
  }
  while(hi-lo>1){
    yield
    const mid=Math.floor((lo+hi)/2)
    if(ok(mid))lo=mid
    else hi=mid
  }
  return {amount:lo}
}
export function calculateLimit(ref,options={},goal=0,kind='level'){
  const it=search(ref,options,goal,kind)
  let step
  do{step=it.next()}while(!step.done)
  return step.value
}
export const runLimit=(ref,options,goal,kind)=>search(ref,options,goal,kind)
export function lowestLimit(entries){
  if(!entries.length||entries.some(r=>!r))return null
  return entries.reduce((a,b)=>a.amount===null||b.amount!==null&&b.amount>=a.amount?a:b)
}
