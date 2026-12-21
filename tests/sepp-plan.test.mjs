import test from 'node:test'
import assert from 'node:assert/strict'
import {examples} from '../src/examples.js'
import {snapshot,parsePlan} from '../src/files.js'
import {project} from '../src/engine.js'
import {makeSeries,previewSeries,scheduleMarkup} from '../src/seppPlan.js'
import {compareSepp,initialSeppInputs} from '../src/sepp/compare.js'

const bridge = examples.find(item=>item.title==='SEPP bridge at 52½').plan
const settings = {frequency:'monthly',switchYear:0,firstYear:'prorated',birthDay:0,firstDay:0,valuationDate:'2032-12-31'}
function series(method,inputs={},extra={}) {
  const state = {...initialSeppInputs(bridge,project(bridge)),payment:20000,...inputs}
  const q = compareSepp(state).find(row=>row.method===method).quote
  return makeSeries(state,q,{...settings,...extra})
}

test('20k reverse estimate previews before replacing the original manual schedule and survives JSON',()=>{
  const before = snapshot(bridge)
  const base = project(bridge)
  const preview = previewSeries(bridge,0,series('amortization'),4)
  const {plan,allocated,remainder} = preview.allocation
  assert.equal(allocated,321596.15)
  assert.equal(remainder,378403.85)
  assert.equal(preview.flow.months.length,84)
  assert.equal(preview.flow.years.length,7)
  assert.equal(Math.round(preview.flow.paid*100),14000000)
  assert.equal(plan.accounts[0].sepp,20000)
  assert.equal(snapshot(bridge),before)
  const reopened = parsePlan(snapshot(plan)).plan
  assert.deepEqual(project(reopened).years,preview.result.years)
  const html = scheduleMarkup(bridge,base,preview,true)
  assert.match(html,/\$321,596.15/)
  assert.match(html,/\$378,403.85/)
  assert.match(html,/New MAGI/)
  assert.match(html,/Dec 2039/)
  assert.doesNotMatch(html,/undefined|NaN|Infinity|<details/)
})

test('ineligible funding gives a standalone illustration with no plan actions or tax projections',()=>{
  const unfunded = previewSeries(bridge,3,series('rmd'),5.5)
  assert.equal(unfunded.allocation,undefined)
  assert.match(unfunded.error,/insufficient/)
  assert.equal(unfunded.flow.years[0].seppAnnual,20000)
  assert.notEqual(unfunded.flow.years[1].seppAnnual,20000)
  const html = scheduleMarkup(bridge,project(bridge),unfunded)
  assert.match(html,/Cannot apply/)
  assert.doesNotMatch(html,/New MAGI/)
  const standalone = previewSeries(bridge,null,series('rmd',{rate:NaN,suppliedRates:[{month:'2032-11',rate:7}]}),0)
  assert.deepEqual(standalone.s.suppliedRates,[])
  assert.equal(standalone.s.rate,null)
  assert.equal(standalone.flow.years.length,7)
})

test('switch comparison uses identical funding and reports only active closing balances',()=>{
  const s = series('annuitization',{firstPaymentMonth:'2033-07'},{switchYear:2035,frequency:'quarterly'})
  const preview = previewSeries(bridge,0,s,4)
  assert.equal(preview.flow.months[0].seppDue,5000)
  assert.equal(preview.flow.years[0].seppDue,10000)
  assert.equal(preview.flow.years[2].seppMethod,'rmd')
  assert.equal(preview.fixed.years[2].seppMethod,'annuitization')
  assert.equal(preview.fixed.years[0].last,preview.flow.years[0].last)
  assert.notEqual(preview.flow.paid,preview.fixed.paid)
  assert.equal(preview.flow.last.date,'2039-12')
  const worked = examples.find(item=>item.title==='SEPP with a one-time RMD switch').plan
  const applied = previewSeries(worked,0,worked.accounts[0].series,4)
  assert.deepEqual(applied.allocation.plan,worked)
  assert.equal(applied.flow.years[3].seppMethod,'rmd')
})

test('rate solver precision, unverified sources, invalid dates and escaped account names in reports',()=>{
  const s = series('amortization',{solveFor:'rate',balance:350000})
  const p = structuredClone(bridge)
  p.accounts[0].name='Test <script> & IRA'
  const trial = previewSeries(p,0,s,4)
  assert.equal(trial.allocation.plan.accounts[0].sepp,20000)
  assert.match(scheduleMarkup(p,project(p),trial),/Test &lt;script&gt; &amp; IRA/)
  assert.throws(()=>previewSeries(p,0,{...s,birthDay:32},4),/Day of birth/)
  assert.throws(()=>previewSeries(p,0,{...s,valuationDate:'2033-01-15'},4),/valuation/)
  const manual = series('amortization',{rate:6.5,suppliedRates:[{month:'2032-11',rate:6.5}]})
  const estimated = previewSeries(p,0,manual,4)
  assert.match(scheduleMarkup(p,project(p),estimated),/unverified/)
})
