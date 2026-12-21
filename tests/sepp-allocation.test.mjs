import test from 'node:test'
import assert from 'node:assert/strict'
import {account, plan} from '../src/model.js'
import {project} from '../src/engine.js'
import {allocateSeries} from '../src/seppAllocation.js'
import {estimateSepp} from '../src/sepp/calculator.js'

const ira = {...account, name:'Rollover', type:'ira', balance:100000, basis:3700.01,
  contribution:200, growth:4, yield:2}
const p = {...plan, birth:'1980-07', start:'2032-01', retire:'2033-07', strategy:'custom',
  accounts:[{...account, name:' Dedicated SEPP IRA '}, ira, {...account, name:'Traditional IRA'}]}
const s = {method:'amortization', table:'single', birthMonth:p.birth, beneficiaryBirthMonth:'',
  firstPaymentMonth:p.retire, rate:5, suppliedRates:[], allowAssumption:false, valuation:53000,
  frequency:'quarterly', switchYear:0, firstYear:'prorated', birthDay:0, firstDay:0,
  valuationDate:'2032-12-31'}

test('preview preserves assets, basis, contributions and custom order, with no shared state', () => {
  const before = structuredClone({p,s})
  const {plan:next,index,allocated,remainder} = allocateSeries(p,1,s)
  assert.equal(index,2)
  assert.equal(allocated,50000)
  assert.equal(remainder,50000)
  const [first,ordinary,dedicated,last] = next.accounts
  assert.deepEqual([first,last],[p.accounts[0],p.accounts[2]])
  assert.deepEqual(ordinary,{...ira,balance:50000,basis:1850})
  assert.equal(dedicated.name,'Dedicated SEPP IRA 2')
  assert.equal(dedicated.basis,1850.01)
  assert.equal(dedicated.contribution,0)
  assert.equal(dedicated.type,'sepp')
  assert.equal(dedicated.sepp,Math.round(53000 * 5 / (1 - 1.05 ** -33.4)) / 100)
  assert.deepEqual(dedicated.series,s)
  const projection = project(next)
  const january = projection.months.find(m => m.date === '2033-01')
  assert.equal(Math.round(january.accounts[index].opening * 100),5300000)
  assert.equal(january.contributions,200)
  dedicated.series.suppliedRates.push({month:'2033-06',rate:6})
  ordinary.balance = first.balance = 1
  assert.deepEqual({p,s},before)
})

test('other statement dates use the valuation month opening, even for joint annuitization', () => {
  const joint = {...s, method:'annuitization', table:'joint', beneficiaryBirthMonth:'1983-09',
    valuationDate:'2033-06-15', valuation:45720.11}
  const {plan:next,index,allocated,remainder} = allocateSeries(p,1,joint)
  assert.equal(allocated,Math.round(4572011 / 1.06 ** (17/12))/100)
  assert.equal(Math.round((allocated + remainder)*100),10000000)
  const quote = estimateSepp({...joint,solveFor:'payment',balance:joint.valuation})
  assert.equal(next.accounts[index].sepp,Math.round(quote.payment*100)/100)
})

test('RMD can use the preceding December close when projection starts mid-year', () => {
  const midyear = {...p,start:'2033-04'}
  const rmd = {...s,method:'rmd',rate:null,valuation:66800}
  const {plan:next,index,allocated,remainder} = allocateSeries(midyear,1,rmd)
  assert.equal(allocated,66800)
  assert.equal(remainder,33200)
  assert.equal(next.accounts[index].sepp,2000)
  assert.throws(() => allocateSeries(midyear,1,{...s,valuationDate:'2033-03-10'}),/valuation/)
})

test('revising a manual or calculated SEPP leaves only the excess in an adjacent ordinary IRA', () => {
  const manual = {...p,accounts:[{...ira,type:'sepp',sepp:1234,contribution:0},p.accounts[2]]}
  const first = allocateSeries(manual,0,s)
  assert.equal(first.index,0)
  const [dedicated,ordinary] = first.plan.accounts
  assert.equal(dedicated.name,ira.name)
  assert.deepEqual(ordinary,{...ira,name:'Traditional IRA 2',balance:50000,basis:1850,contribution:0})
  assert.equal(allocateSeries(first.plan,0,s).plan.accounts.length,3)
  const revised = allocateSeries(first.plan,0,{...s,valuation:26500})
  assert.equal(revised.allocated,25000)
  assert.equal(revised.remainder,25000)
  assert.equal(revised.plan.accounts[1].name,'Traditional IRA 3')
  assert.equal(revised.plan.accounts[1].type,'ira')
  assert.ok(!Object.hasOwn(revised.plan.accounts[1],'series'))
  assert.equal(revised.plan.accounts.reduce((sum,a) => sum+a.balance,0),200000)
  assert.throws(() => allocateSeries(first.plan,0,{...s,valuation:53001}),/insufficient/)
})

test('full allocation retains a contributing IRA but replaces a noncontributing one', () => {
  const full = {...s,valuation:106000}
  const kept = allocateSeries(p,1,full)
  assert.deepEqual(kept.plan.accounts[1],{...ira,balance:0,basis:0})
  assert.equal(kept.index,2)
  const losing = {...p,accounts:[{...ira,contribution:0,balance:100000.01,growth:-50,yield:0}]}
  const replaced = allocateSeries(losing,0,{...s,valuation:50000.01})
  assert.equal(replaced.index,0)
  assert.equal(replaced.remainder,0)
  assert.equal(replaced.allocated,100000.01)
  assert.equal(replaced.plan.accounts.length,1)
  assert.equal(replaced.plan.accounts[0].basis,ira.basis)
  const tie = {...p,accounts:[{...ira,contribution:0,balance:100000.50,growth:-3}]}
  const january = project(tie).months.find(m => m.date === '2033-01')
  const valuation = Math.round(january.accounts[0].opening * 100) / 100
  assert.equal(allocateSeries(tie,0,{...s,valuation}).remainder,0)
})

test('rejects ineligible sources, invalid terms, underfunding, subcent payments and excess accounts', () => {
  for (const i of [-1,0,'1',1.1,3]) assert.throws(() => allocateSeries(p,i,s),/IRA/)
  assert.throws(() => allocateSeries(p,1,{...s,valuation:106000.01}),/insufficient/)
  assert.throws(() => allocateSeries({...p,accounts:[{...ira,balance:0}]},0,s),/insufficient/)
  assert.throws(() => allocateSeries(p,1,{...s,valuation:0}))
  assert.throws(() => allocateSeries(p,1,{...s,valuation:0.01}),/payment/)
  assert.throws(() => allocateSeries(p,1,{...s,frequency:'weekly'}))
  const full = {...p,accounts:Array.from({length:20},(_,i) => ({...ira,name:'IRA '+i}))}
  assert.throws(() => allocateSeries(full,0,s),/20 accounts/)
  assert.equal(full.accounts.length,20)
})
