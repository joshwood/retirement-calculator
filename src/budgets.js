import {month,iso} from './model.js'
import {money,pct} from './ui.js'
export const scenarios=[
 ['Early market loss',{shock:-30},'A 30% drop in noncash assets in the retirement month. Normal returns resume immediately.'],
 ['Lost decade',{sequence:Array(10).fill(-5)},'Annual growth falls by 5 percentage points for the first ten retirement years.'],
 ['Persistent inflation',{inflationShift:2},'Inflation rises by 2 points from the projection start. Independent income adjustments remain unchanged.'],
 ['Lower returns',{returnShift:-2},'Annual growth falls by 2 points for all noncash accounts from the projection start.'],
 ['Losses first',{sequence:[-25,-12,4,12,21]},'Annual growth shifts by −25, −12, +4, +12 and +21 points over the first five retirement years.'],
 ['Gains first',{sequence:[21,12,4,-12,-25]},'The same shifts in reverse order. Compare with Losses first to isolate sequence risk.'],
 ['Market drop + inflation + lower growth',{shock:-20,inflationShift:1,returnShift:-1},'Noncash assets drop 20% at retirement. From the start of the projection, inflation runs 1 percentage point higher and annual noncash growth runs 1 point lower.']
]
export const boundary=p=>month(p.birth)+(p.split?p.transition:714)
export const ageLabel=n=>Math.floor(n/12)+(n%12===6?'½':n%12?'y '+n%12+'m':'')
export const budgetText=p=>{
  const early=p.mode==='percent'?pct(p.percent):money(p.spend)
  const later=p.mode==='percent'?pct(p.laterPercent):money(p.laterSpend)
  return p.split?early+' until '+ageLabel(p.transition)+' · '+later+' from then':early
}
export const stageLabel=key=>({early:'Early retirement',later:'Later retirement',working:'Working',single:'Retirement'}[key])
export function spendingPeriods(p){
  const split=boundary(p),start=month(p.retire),end=month(p.birth)+p.endAge*12
  return [['early',start,Math.min(split,end)],['later',Math.max(start,split),end]].map(([key,a,b])=>{
    return {key,active:b>a,from:iso(a),to:iso(b-1),months:Math.max(0,b-a)}
  })
}
