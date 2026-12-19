import test from 'node:test'
import assert from 'node:assert/strict'
import {migrate,read} from '../src/legacy.js'
import {parsePlan,snapshot} from '../src/files.js'
import {validate} from '../src/validate.js'
import {project} from '../src/engine.js'

// Fixture generated from the previous exportScenario schema. No legacy
// runtime or TypeScript files are needed to load these tests.
function versionOne() {
  return {
    format:'retirement-calculator', version:1, household:1, savingsYears:30,
    accounts:[{id:'a',name:'Main',type:'Traditional IRA',balance:500000,
      monthlyContribution:0,priceGrowth:4,incomeYield:2}],
    access:{a:{taxableBasis:null,rothBasis:0,rothFirstYear:null,separationDate:'',
      rule55:false,planAllows:false,priorYearBalance:null}},
    plan:{startYear:2026,birthDate:'1986-01-01',retirementAgeMonths:780,years:50,
      salary:80000,spending:40000,inflation:2.5,mode:'spending',withdrawalPercent:4,
      filing:'single',strategy:'spending',magiTarget:60000,magiAddbacks:0,
      income:{socialSecurityMonthly:0,socialSecurityStart:'2053-01-01',
        socialSecurityCola:0,taxExemptInterest:0,separateLivedTogether:true,
        rmdEnabled:true,rmd1959Age:73,sepp:{enabled:false,accountId:'',
          firstPayment:'2026-01-01',method:'verified',annualPayment:20000,rate:4,
          acknowledged:false}}}
  }
}

test('legacy annual spending converts to monthly retirement dollars, retaining the full projection', () => {
  const input = versionOne()
  const {plan,notes} = migrate(input)
  assert.deepEqual(input,versionOne())
  assert.equal(plan.retire,'2051-01')
  assert.equal(plan.birth,'1986-01')
  assert.equal(plan.jan1,true)
  assert.equal(plan.endAge,90)
  assert.equal(plan.spend,40000 * 1.025**25/12)
  assert.equal(plan.health+plan.medicare,0)
  assert.equal(validate(plan),plan)
  assert.ok(notes.length>0 && notes.every(note=>typeof note==='string'))
  assert.equal(project(plan).months.length,600)
})

test('legacy payroll and Social Security use first full month on or after the effective date', () => {
  const input = versionOne()
  input.plan.birthDate='1986-12-22'
  Object.assign(input.plan.income,{socialSecurityMonthly:2000,socialSecurityStart:'2053-12-22',socialSecurityCola:2})
  const {plan}=migrate(input)
  assert.equal(plan.retire,'2052-01')
  assert.equal(plan.spend,40000 * 1.025**26/12)
  assert.equal(plan.incomes[0].start,'2054-01')
  assert.equal(plan.incomes[0].amount,2040)
  input.plan.birthDate='1956-02-29'
  input.plan.years=20
  assert.equal(migrate(input).plan.retire,'2026-01')
})

test('legacy account priority, basis and eligible access survive the transfer', () => {
  const input=versionOne()
  const add = (id,type,fields={},access={}) => {
    input.accounts.push({...input.accounts[0],id,name:id,type,...fields})
    input.access[id]={...input.access.a,...access}
  }
  add('employer','401(k) / 403(b)',{monthlyContribution:600},
    {separationDate:'2041-01-01',planAllows:true,rule55:true})
  add('taxable','Taxable brokerage',{},{taxableBasis:300000})
  add('Roth','Roth IRA',{},{rothFirstYear:2010,rothBasis:70000})
  add('Bank','Savings / cash',{priceGrowth:0,incomeYield:4})
  const {plan:p,notes}=migrate(input)
  assert.equal(p.strategy,'custom')
  assert.deepEqual(p.accounts.map(a=>a.type),['cash','brokerage','roth','ira','work'])
  assert.equal(p.accounts[0].payout,false)
  assert.equal(p.accounts[0].yield,4)
  assert.equal(p.accounts[1].basis,300000)
  assert.equal(p.accounts[2].basis,70000)
  assert.equal(p.accounts[2].firstYear,2010)
  assert.equal(p.accounts[4].rule55,true)
  assert.equal(p.accounts[4].contribution,600)
  assert.ok(notes.some(n=>n.includes('simple interest')))
  assert.ok(notes.some(n=>n.includes('qualified dividends')))
})

test('eligible SEPP remains dedicated and MAGI is disclosed as a target', () => {
  const input=versionOne()
  Object.assign(input.plan,{birthDate:'1973-07-01',retirementAgeMonths:630,strategy:'magi',mode:'percent'})
  Object.assign(input.plan.income.sepp,{enabled:true,acknowledged:true,annualPayment:24000,accountId:'a'})
  const {plan:p,notes}=migrate(input)
  assert.equal(p.retire,'2026-01')
  assert.equal(p.accounts[0].type,'sepp')
  assert.equal(p.accounts[0].sepp,24000)
  assert.equal(project(p).months.filter(m=>m.sepp>0).length,84)
  assert.equal(p.strategy,'magi')
  assert.equal(p.mode,'percent')
  assert.ok(notes.some(n=>n.includes('MAGI')))
  input.plan.income.sepp.method='amortization'
  assert.throws(()=>migrate(input),/SEPP/)
  input.plan.income.sepp.method='verified'
  input.plan.income.sepp.firstPayment='2026-02-01'
  assert.throws(()=>migrate(input),/SEPP/)
})

test('legacy import never silently unlocks protected accounts or invents missing tax assumptions', () => {
  for (const change of [
    x=>{x.accounts[0].type='Other'},
    x=>{x.accounts[0].type='Taxable brokerage'},
    x=>{x.accounts[0].type='401(k) / 403(b)'},
    x=>{x.accounts[0].type='Roth IRA'},
    x=>{x.accounts[0].type='Savings / cash'},
    x=>{x.plan.income.rmdEnabled=false},
    x=>{x.plan.filing='head'},
    x=>{x.plan.magiAddbacks=1},
    x=>{x.plan.income.taxExemptInterest=100},
    x=>{x.plan.birthDate='1950-01-01';x.plan.years=10;x.access.a.priorYearBalance=750000},
    x=>{x.accounts[0].type='401(k) / 403(b)';Object.assign(x.access.a,{planAllows:true,separationDate:'2053-01-01'})},
  ]) {
    const x=versionOne()
    change(x)
    assert.throws(()=>migrate(x),undefined,change.toString())
  }
})

test('malformed prior files cannot inject extra data into the new plan', () => {
  for (const change of [
    x=>{x.version=2},
    x=>{x.household='1'},
    x=>{x.plan.birthDate='1985-02-29'},
    x=>{x.plan.retirementAgeMonths=36},
    x=>{x.accounts[0].name='=A1'},
    x=>{x.accounts[0].balance=Infinity},
    x=>{x.accounts[0].id='__proto__'},
    x=>{x.accounts[0].type='constructor'},
    x=>{x.accounts.push(x.accounts[0]);x.access.b=x.access.a},
    x=>{delete x.plan.income.sepp},
    x=>{x.access.a.rule55='true'},
    x=>{x.access.a.unknown=0},
    x=>{x.plan.secret='never copied'},
  ]) {
    const x=versionOne()
    change(x)
    assert.throws(()=>migrate(x),undefined,change.toString())
  }
})

test('a version 1 file opens with its original single spending target and resaves in the current schema',()=>{
  for (const mode of ['spending','percent']){
    const file=versionOne()
    Object.assign(file.plan,{mode,withdrawalPercent:5.75,spending:73520})
    const {plan}=parsePlan(JSON.stringify(file))
    assert.equal(plan.split,false)
    assert.equal(plan.transition,714)
    assert.equal(plan.laterSpend,plan.spend)
    assert.equal(plan.laterPercent,5.75)
    const saved=snapshot(plan)
    assert.equal(JSON.parse(saved).version,4)
    assert.deepEqual(parsePlan(saved).plan,plan)
  }
})

test('distinct legacy accounts with repeated names receive separate traceable labels',()=>{
  const input=versionOne()
  input.accounts.push({...input.accounts[0],id:'b',balance:63178})
  input.access.b={...input.access.a}
  const {plan,notes}=migrate(input)
  assert.deepEqual(plan.accounts.map(a=>[a.name,a.balance]),[['Main',500000],['Main (2)',63178]])
  assert.ok(notes.some(n=>n.includes('numbered')))
  assert.equal(input.accounts[1].name,'Main')
})

test('legacy RMD setting may differ when it has no effect throughout the converted horizon',()=>{
  const input=versionOne()
  input.plan.income.rmdEnabled=false
  input.plan.years=35
  const {plan,notes}=migrate(input)
  assert.equal(plan.endAge,75)
  assert.ok(project(plan).months.every(m=>m.rmd===0))
  assert.ok(notes.some(n=>n.includes('Extending')))
  input.plan.years=36
  assert.throws(()=>migrate(input),/Required distributions/)
  // For a later birthday, conversion adds months after the prior December.
  input.plan.years=35
  input.plan.birthDate='1986-06-01'
  assert.throws(()=>migrate(input),/Required distributions/)
})

test('review can expose validated legacy assumptions without accepting them as a current projection',()=>{
  for(const filing of ['survivor','head','separate']){
    const input=versionOne()
    Object.assign(input.plan,{filing,magiAddbacks:100})
    input.plan.income.taxExemptInterest=500
    assert.equal(read(input,true),input)
    assert.throws(()=>migrate(input))
    input.plan.magiAddbacks=-1
    assert.throws(()=>read(input,true))
    input.plan.magiAddbacks=0
    input.plan.filing='unknown'
    assert.throws(()=>read(input,true))
    input.plan.filing='joint'
    input.plan.income.taxExemptInterest=1e10
    assert.throws(()=>read(input,true))
    input.plan.income.taxExemptInterest=0
    input.plan.unknown='secret'
    assert.throws(()=>read(input,true))
  }
})
