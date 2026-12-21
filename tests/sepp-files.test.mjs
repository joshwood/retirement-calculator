import {test} from 'node:test'
import assert from 'node:assert/strict'
import {account, plan} from '../src/model.js'
import {validate, seriesQuote} from '../src/validate.js'
import {snapshot, parsePlan, csv} from '../src/files.js'
import {project} from '../src/engine.js'

const standard = {
  method:'amortization', table:'single', birthMonth:'1974-07', beneficiaryBirthMonth:'',
  firstPaymentMonth:'2027-01', valuationDate:'2026-12-31', valuation:760000,
  rate:5, suppliedRates:[], allowAssumption:false, frequency:'quarterly', switchYear:0,
  firstYear:'full', birthDay:0, firstDay:0
}
function calculated(options = {}) {
  const series = {...standard, ...options}
  const sepp = Math.round(seriesQuote(series).payment * 100) / 100
  const ira = {...account, type:'sepp', name:'Bridge', balance:760000, series, sepp}
  return {...plan, birth:series.birthMonth, retire:'2035-01', endAge:65, accounts:[ira]}
}
function rejectPatch(p, patch) {
  const altered = structuredClone(p)
  Object.assign(altered.accounts[0].series, patch)
  assert.throws(() => validate(altered), undefined, JSON.stringify(patch))
  assert.throws(() => parsePlan(snapshot(altered)), undefined, JSON.stringify(patch))
}

test('manual accounts keep v4 and only v5 accepts calculated accounts, including mixed plans', () => {
  const p = calculated()
  assert.equal(p.accounts[0].sepp, 47264.25)
  assert.equal(Object.hasOwn(account, 'series'), false)
  const manual = {...account, name:'Manual', type:'sepp', sepp:20000}
  const old = {...p, retire:'2030-01', accounts:[manual]}
  assert.equal(JSON.parse(snapshot(old)).version, 4)
  assert.deepEqual(parsePlan(snapshot(old)).plan, old)
  const mixed = {...old, accounts:[manual, ...p.accounts]}
  const saved = JSON.parse(snapshot(mixed))
  assert.equal(saved.version, 5)
  assert.deepEqual(parsePlan(JSON.stringify(saved)), {plan:mixed, notes:[]})
  assert.throws(() => parsePlan(JSON.stringify({...saved, version:4})))
  assert.throws(() => parsePlan(JSON.stringify({...saved, plan:old})))
  const {jan1, spouseJan1, ...v3} = mixed
  v3.accounts = mixed.accounts.map(({ordinaryPct, rocPct, ...a}) => a)
  const {split, transition, laterSpend, laterPercent, ...v2} = v3
  for (const [version, plan] of [[3,v3], [2,v2]]) {
    assert.throws(() => parsePlan(JSON.stringify({...saved, version, plan})))
  }
})

test('v5 supports all three methods, including first payments while working and explicit rate assumptions', () => {
  for (const options of [
    {switchYear:2033, table:'uniform', frequency:'annual'},
    {method:'annuitization', table:'joint', beneficiaryBirthMonth:'1976-02', birthDay:31, firstDay:17},
    {method:'rmd', rate:null, frequency:'monthly', firstYear:'prorated'},
    {firstPaymentMonth:'2050-09', birthMonth:'2000-01', valuationDate:'2049-12-31',
      rate:6.3, suppliedRates:[{month:'2050-07', rate:6.3}]},
    {firstPaymentMonth:'2052-03', birthMonth:'2000-01', valuationDate:'2052-02-29', rate:7, allowAssumption:true}
  ]) {
    const p = calculated(options)
    const text = snapshot(p)
    assert.deepEqual(parsePlan(text), {plan:p, notes:[]})
    assert.equal(snapshot(parsePlan(text).plan), text)
  }
})

test('v5 rejects omitted, stale, mixed or unrecognized fields before projection', () => {
  const p = calculated()
  for (const key of Object.keys(standard)) {
    const copy = structuredClone(p)
    delete copy.accounts[0].series[key]
    assert.throws(() => parsePlan(snapshot(copy)), undefined, key)
  }
  for (const patch of [
    {series:null}, {series:[]}, {type:'ira'}, {sepp:47264.24}, {sepp:47264.251}, {contribution:1}
  ]) {
    assert.throws(() => parsePlan(snapshot({...p, accounts:[{...p.accounts[0], ...patch}]})))
  }
  assert.throws(() => parsePlan(snapshot({...p, birth:'1974-08'})), /birth month/)
  for (const patch of [
    {unknown:true}, {method:'manual'}, {table:'constructor'}, {frequency:'weekly'}, {firstYear:null},
    {beneficiaryBirthMonth:'1995-01'}, {table:'joint', beneficiaryBirthMonth:'1906-01'},
    {table:'joint', beneficiaryBirthMonth:'2027-02'}, {method:'annuitization', table:'uniform'},
    {valuation:0}, {valuation:'760000'}, {valuation:600000}, {rate:'5'}, {allowAssumption:1},
    {suppliedRates:null}, {suppliedRates:[null]}, {suppliedRates:[{month:'2026-12', rate:5}]}
  ]) rejectPatch(p, patch)
  const future = calculated({firstPaymentMonth:'2050-03', birthMonth:'2000-01', valuationDate:'2049-12-31'})
  const item = {month:'2050-02', rate:5.1}
  for (const suppliedRates of [[item,item], [{...item, extra:true}], [{...item, month:'2049-12'}]]) {
    rejectPatch(future, {suppliedRates})
  }
})

test('valuation window, calendar days, projection dates and switch year are enforced', () => {
  const p = calculated({firstPaymentMonth:'2028-03', valuationDate:'2028-03-01'})
  for (const patch of [
    {birthDay:32}, {birthDay:-1}, {firstDay:'1'}, {firstDay:1.5},
    {valuationDate:'2027-12-30'}, {valuationDate:'2028-02-30'}, {valuationDate:'2028-2-7'},
    {valuationDate:'2028-03-02'}, {firstDay:10, valuationDate:'2028-03-11'},
    {switchYear:2028}, {switchYear:2029.1}, {switchYear:'2029'}, {switchYear:2034}
  ]) rejectPatch(p, patch)
  assert.doesNotThrow(() => validate(calculated({...p.accounts[0].series, firstDay:10, valuationDate:'2028-03-10'})))
  assert.throws(() => validate({...p, start:'2028-04'}), /projection/)
  assert.throws(() => validate({...p, retire:'2027-01', endAge:53}), /projection/)
  const late = calculated()
  rejectPatch(late, {firstPaymentMonth:'2034-01', valuationDate:'2033-12-31'})
  const rmd = calculated({method:'rmd', rate:null})
  for (const patch of [
    {rate:0}, {switchYear:2029}, {valuationDate:'2027-01-01'}, {allowAssumption:true},
    {suppliedRates:[{month:'2026-11', rate:6}]}
  ]) rejectPatch(rmd, patch)
})

test('owner day must agree with Timeline and other schedules when known', () => {
  const p = calculated({birthDay:10})
  const second = structuredClone(p.accounts[0])
  second.name = 'Bridge B'
  p.accounts.push(second)
  assert.doesNotThrow(() => validate(p))
  second.series.birthDay = 11
  assert.throws(() => parsePlan(snapshot(p)), /birthday/)
  second.series.birthDay = 0
  assert.doesNotThrow(() => validate(p))
  const january = calculated({birthMonth:'1974-01', birthDay:1})
  assert.throws(() => validate(january), /January 1/)
  assert.doesNotThrow(() => validate({...january, jan1:true}))
  const young = calculated({birthMonth:'2009-01', birthDay:25, firstDay:24})
  assert.throws(() => validate(young), /18th birthday/)
})

test('monthly and annual ledgers include calculated SEPP details with unrounded factors', () => {
  const p = calculated({switchYear:2028})
  p.accounts.unshift({...account})
  const x = project(validate(p))
  for (const annual of [false, true]) {
    const [header, ...rows] = csv(p, x, annual).split('\r\n').map(line => line.split(','))
    const col = field => header.indexOf('"Account Bridge / ' + field + '"')
    assert.ok(!header.includes('"Account Brokerage / seppDue"'))
    assert.ok(rows.every(row => row.length === header.length))
    assert.equal(rows[0][col('seppMethod')], '"amortization"')
    assert.equal(rows[annual ? 1 : 12][col('seppMethod')], '"rmd"')
    assert.equal(rows[0][col('seppAnnual')], '47264.25')
    assert.equal(rows[0][col('seppValuation')], '760000.00')
    assert.equal(rows[0][col('seppDue')], annual ? '47264.25' : '11816.06')
    assert.equal(rows[0][col('seppGap')], '0.00')
    assert.equal(rows[0][col('sepp')], rows[0][col('seppDue')])
    assert.equal(Number(JSON.parse(rows[0][col('seppFactor')])), seriesQuote(standard).factor)
  }
})
