import test from 'node:test'
import assert from 'node:assert/strict'
import {month} from '../src/model.js'
import {seriesDates, seriesYear} from '../src/sepp/schedule.js'

const plan = {start:'2023-01', birth:'1973-11', retire:'2023-01'}
const account = (settings = {}, sepp = 21101.63) => ({
  type:'sepp', sepp,
  series:{
    method:'amortization', table:'single', birthMonth:plan.birth, firstPaymentMonth:plan.retire,
    birthDay:0, firstDay:0, beneficiaryBirthMonth:'', rate:4, valuation:400000,
    valuationDate:'2022-12-31', suppliedRates:[], allowAssumption:false,
    frequency:'monthly', switchYear:0, firstYear:'full', ...settings
  }
})
const cents = row => row.due.reduce((sum,value) => sum + Math.round(value * 100), 0)
const months = row => row.due.flatMap((x,i) => x ? [i + 1] : [])

test('manual plans retain retirement start, unrounded twelfths and month-only access', () => {
  const p = {...plan, retire:'2023-11'}
  const manual = {type:'sepp',sepp:20000}
  assert.deepEqual(seriesDates(p,manual), {
    start:month('2023-11'),release:month('2033-05'),unlock:month('2033-05'),releaseDate:'2033-05'
  })
  const first = seriesYear(p,manual,2023,400000)
  assert.equal(first.method,'manual')
  assert.deepEqual(first.due,[...Array(10).fill(0),20000/12,20000/12])
  assert.deepEqual(months(seriesYear(p,manual,2033,100000)),[1,2,3,4])
})

test('later of age 59½ and five years, clamping short months without timezone rollover', () => {
  const age = account({birthMonth:'1972-08',birthDay:31,firstDay:1})
  const anniversary = account({firstPaymentMonth:'2032-02',firstDay:29})
  assert.deepEqual(seriesDates(plan,age), {
    start:month('2023-01'),release:month('2032-02'),unlock:month('2032-03'),releaseDate:'2032-02-29'
  })
  assert.deepEqual(seriesDates(plan,anniversary), {
    start:month('2032-02'),release:month('2037-02'),unlock:month('2037-03'),releaseDate:'2037-02-28'
  })
  assert.deepEqual(months(seriesYear(plan,anniversary,2037,400000)),[1])
  const dayOne = seriesDates(plan,account({birthDay:1,firstDay:31}))
  assert.equal(dayOne.releaseDate,'2033-05-01')
  assert.equal(dayOne.unlock,dayOne.release)
})

test('same-month thresholds use the later day and preserve uncertainty', () => {
  const dates = (birthDay,firstDay) => seriesDates(plan,account({firstPaymentMonth:'2028-05',birthDay,firstDay}))
  assert.equal(dates(10,21).releaseDate,'2033-05-21')
  assert.equal(dates(30,21).releaseDate,'2033-05-30')
  assert.equal(dates(0,21).releaseDate,'2033-05')
  assert.equal(dates(30,0).unlock,month('2033-06'))
})

test('IRS SoSEPP Q&A 7 recalculates RMD with attained ages and January openings', () => {
  const a = account({method:'rmd',rate:null},11049.72)
  const first = seriesYear(plan,a,2023,400000)
  const second = seriesYear(plan,a,2024,408304)
  assert.equal(first.factor,36.2)
  assert.equal(first.annual,11049.72)
  assert.equal(second.factor,35.3)
  assert.equal(second.valuation,408304)
  assert.equal(second.annual,11566.69)
  assert.equal(cents(second),1156669)
  assert.equal(seriesYear(plan,a,2025,0).annual,0)
  assert.equal(cents(seriesYear(plan,a,2025,0)),0)
})

test('RMD uses recorded valuation only when the January opening is unavailable', () => {
  const a = account({method:'rmd',rate:null,firstPaymentMonth:'2023-06'},11049.72)
  const late = {...plan,start:'2023-04'}
  assert.equal(seriesYear(plan,a,2023,362000).annual,10000)
  assert.equal(seriesYear(late,a,2023,362000).annual,11049.72)
  assert.equal(seriesYear(late,a,2024,353000).annual,10000)
})

test('both fixed methods preserve original factor and target until a one-way switch', () => {
  for (const [method,payment,factor] of [['amortization',21101.63,'18.9559'],['annuitization',22030.33,'18.1568']]) {
    const a = account({method,switchYear:2025},payment)
    const fixed = seriesYear(plan,a,2024,0)
    assert.equal(fixed.method,method)
    assert.equal(fixed.valuation,400000)
    assert.equal(fixed.factor.toFixed(4),factor)
    assert.equal(fixed.annual,payment)
    assert.equal(cents(fixed),Math.round(payment*100))
    const changed = seriesYear(plan,a,2025,343000)
    assert.equal(changed.method,'rmd')
    assert.equal(changed.factor,34.3)
    assert.equal(changed.annual,10000)
    assert.equal(seriesYear(plan,a,2026,0).method,'rmd')
  }
})

test('uniform and joint RMDs advance both lives, including after switching methods', () => {
  const uniform = account({method:'rmd',table:'uniform',rate:null},8247.42)
  assert.equal(seriesYear(plan,uniform,2024,400000).factor,47.5)
  const joint = account({table:'joint',beneficiaryBirthMonth:'1977-01',switchYear:2024})
  assert.equal(seriesYear(plan,joint,2024,435000).factor,43.5)
  assert.equal(seriesYear(plan,joint,2025,425000).factor,42.5)
  const older = account({table:'joint',beneficiaryBirthMonth:'1903-01',switchYear:2024})
  assert.ok(seriesYear(plan,older,2025,400000).factor > 0)
})

test('first and final stubs, January resets, and cent totals for each installment frequency', () => {
  for (const [frequency,initial,full,final] of [
    ['monthly',[8,9,10,11,12],[1,2,3,4,5,6,7,8,9,10,11,12],[1,2,3,4]],
    ['quarterly',[8,11],[1,4,7,10],[1,4]],
    ['annual',[8],[1],[1]]
  ]) {
    for (const firstYear of ['full','prorated']) {
      const a = account({frequency,firstYear,firstPaymentMonth:'2023-08'})
      for (const [year,when,total] of [
        [2022,[],0],[2023,initial,firstYear === 'full' ? 2110163 : 879235],
        [2024,full,2110163],[2033,final,703388],[2034,[],0]
      ]) {
        const row = seriesYear(plan,a,year,400000)
        assert.equal(row.due.length,12)
        assert.deepEqual(months(row),when)
        assert.equal(cents(row),total)
        assert.ok(row.due.every(x => x >= 0 && Number(x.toFixed(2)) === x))
      }
    }
  }
  const tiny = seriesYear(plan,account({},0.01),2023,1)
  assert.equal(cents(tiny),1)
  assert.equal(tiny.due[0],0.01)
})
