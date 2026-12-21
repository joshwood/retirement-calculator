import test from 'node:test'
import assert from 'node:assert/strict'
import {illustrateSeries} from '../src/seppIllustration.js'
import {allocateSeries} from '../src/seppAllocation.js'
import {account,plan} from '../src/model.js'
import {project} from '../src/engine.js'

const s = {method:'rmd',table:'single',birthMonth:'1970-07',beneficiaryBirthMonth:'',
  firstPaymentMonth:'2023-07',rate:null,suppliedRates:[],allowAssumption:false,valuation:668000,
  frequency:'quarterly',switchYear:0,firstYear:'prorated',birthDay:1,firstDay:1,valuationDate:'2022-12-31'}
const fixed = {...s,method:'amortization',rate:5,birthMonth:'1980-01',firstPaymentMonth:'2033-07',
  valuationDate:'2033-05-11',firstYear:'full',frequency:'annual'}

test('standalone RMD starts from the prior December close and recalculates from IRA assets only', () => {
  const before = structuredClone(s)
  const result = illustrateSeries(s,0)
  assert.deepEqual(s,before)
  assert.equal(result.months[0].date,'2023-01')
  assert.equal(result.months[0].accounts[0].opening,668000)
  assert.equal(result.years[0].accounts[0].seppAnnual,20000)
  assert.equal(result.years[0].accounts[0].sepp,10000)
  assert.equal(result.years[1].accounts[0].seppValuation,658000)
  assert.deepEqual(result.months.slice(0,12).filter(m=>m.sepp).map(m=>m.date),['2023-07','2023-10'])
  assert.equal(result.months.filter(m=>m.accounts[0].seppMethod).at(-1).date,'2029-12')
  assert.ok(result.months.some(m=>m.date === '2030-01' && m.accounts[0].accessible > 0))
  assert.ok(result.months.every(m=>m.accounts.length === 1 && m.spending === 0 && m.withdrawals === m.sepp))
})

test('standalone fixed series use valuation-month opening and match a dedicated account through a switch', () => {
  const series = {...fixed,switchYear:2035}
  const standalone = illustrateSeries(series,6)
  const p = {...plan, start:'2033-05', retire:'2033-07', birth:series.birthMonth, jan1:true,
    salary:0,spend:0,health:0,medicare:0,accounts:[{...account,type:'ira',balance:668000,growth:4,yield:2}]}
  const linked = project(allocateSeries(p,0,series).plan)
  assert.equal(standalone.months[0].date,'2033-05')
  assert.equal(standalone.months[0].accounts[0].opening,668000)
  assert.equal(standalone.years[2].accounts[0].seppMethod,'rmd')
  for (const [i,row] of standalone.months.entries()) {
    assert.deepEqual(row.accounts[0],linked.months[i].accounts[0])
  }
})

test('standalone return assumptions expose depletion, missed payments and both growth boundaries', () => {
  const loss = illustrateSeries(fixed,-50)
  assert.ok(loss.firstSeppDepletion)
  assert.ok(loss.firstSeppShortfall)
  assert.equal(loss.months.at(-1).accounts[0].balance,0)
  const high = illustrateSeries(fixed,50)
  assert.equal(high.firstSeppShortfall,null)
  assert.ok(high.months.at(-1).accounts[0].balance > fixed.valuation)
  for (const rate of [-51,51,NaN,Infinity,null,'5']) {
    assert.throws(() => illustrateSeries(fixed,rate),/return/)
  }
})

test('standalone schedules enforce the same dates and terms as linked schedules', () => {
  for (const invalid of [{valuationDate:'2023-01-01'},{frequency:'weekly'},{switchYear:2024},
    {birthDay:32},{firstDay:32},{firstPaymentMonth:'2022-05'},{valuation:0.01}]) {
    assert.throws(() => illustrateSeries({...s,...invalid},5))
  }
  assert.throws(() => illustrateSeries({...fixed,valuationDate:'2033-07-02'},5),/valuation/)
})
