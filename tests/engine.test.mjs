import test from 'node:test'
import assert from 'node:assert/strict'
import {account, income, expense, plan} from '../src/model.js'
import {project} from '../src/engine.js'
import {validate} from '../src/validate.js'

// Use simple, zero-growth cases with dollar expectations independent of the solver.
const asset=(type,balance,fields={})=>({...account,name:type,type,balance,growth:0,yield:0,basis:0,...fields})
const pension=(amount,fields={})=>({...income,start:'2027-01',amount,...fields})
const scenario=(fields={})=>({...plan,start:'2027-01',retire:'2027-01',birth:'1966-01',endAge:62,
  inflation:0,health:0,medicare:0,salary:0,spend:0,...fields})
const run=fields=>project(validate(scenario(fields)))
const sum=(rows,k)=>rows.reduce((n,r)=>n+r[k],0)
function near(value,expected,where='') {
  const tolerance=Math.max(0.0001,Math.abs(expected)*1e-10)
  assert.ok(Number.isFinite(value)&&Math.abs(value-expected)<=tolerance,
    where+' expected '+expected+', got '+value)
}

test('swept interest is ordinary income once, with principal protected and incremental taxes funded',()=>{
  const a=asset('cash',120000,{name:'Reserve',yield:4,floor:120000,payout:true})
  const p={spend:5100,incomes:[pension(5000)],accounts:[a,asset('cash',10000)]}
  const y=run(p).years[0]
  near(y.interest,4800)
  near(y.paidInterest,4800)
  near(y.ordinary,64800)
  near(y.taxes,2560+6000*.12)
  near(y.accounts[0].draw,0)
  near(y.accounts[0].balance,120000)
  near(y.gap,0)
  const baseline=run({...p,accounts:[{...a,yield:0},p.accounts[1]]}).years[0]
  near(y.taxes-baseline.taxes,576)
  near(y.balance-baseline.balance,4800-576)
})

test('retained cash interest does not earn interest, and reserve floor can leave a gap',()=>{
  const a=asset('cash',100000,{yield:6,floor:100000,payout:false})
  const retained=run({accounts:[a],endAge:63})
  near(retained.ending,112000)
  for(const y of retained.years){
    near(y.interest,6000)
    near(y.ordinary,6000)
    near(y.paidInterest,0)
  }
  const paid=run({accounts:[{...a,payout:true}],spend:600})
  near(paid.gap,1200)
  near(paid.ending,100000)
  assert.equal(paid.firstGap.date,'2027-01')
})

test('a pension and expense use inclusive dates, anniversary COLA, and a partial retirement year',()=>{
  const p=run({retire:'2027-11',endAge:64,
    incomes:[pension(1000,{start:'2027-12',end:'2028-12',cola:3,taxable:50})],
    expenses:[{...expense,start:'2028-01',end:'2028-01',amount:400}]})
  assert.equal(p.years[0].retired,2)
  near(p.years[0].pension,1000)
  near(p.years[1].pension,12030)
  near(p.years[1].ordinary,6015)
  near(p.years[2].pension,0)
  near(p.years[1].extras,400)
  near(p.ending,12630)
})

test('IRA cannot fund January through June of the age-59 year',()=>{
  const result=run({birth:'1968-01',endAge:60,spend:1000,accounts:[asset('ira',100000)]})
  near(result.gap,6000)
  near(result.months[5].withdrawals,0)
  near(result.months[6].withdrawals,1000)
  near(result.ending,94000)
})

test('Rule of 55 is employer-specific and tied to separation year, not current age',()=>{
  const work=asset('work',100000,{rule55:true})
  const p={birth:'1972-12',endAge:57,spend:1000,accounts:[asset('ira',100000),work]}
  const eligible=run(p)
  near(eligible.years[0].accounts[0].draw,0)
  near(eligible.years[0].accounts[1].draw,12000)
  near(eligible.gap,0)
  const ineligible=run({...p,birth:'1973-01'})
  near(ineligible.gap,36000)
  near(ineligible.years[1].withdrawals,0)
  near(run({...p,accounts:[{...work,rule55:false}]}).years[0].gap,12000)
})

test('Roth IRA taps only remaining contribution basis until both age and tax-year tests pass',()=>{
  const roth=asset('roth',50000,{basis:2500,firstYear:2023})
  const p=run({accounts:[roth],spend:1000,endAge:63})
  near(p.years[0].withdrawals,2500)
  near(p.months[2].gap,500)
  near(p.years[1].withdrawals,12000)
  near(p.years[1].ordinary,0)
  const young=run({accounts:[{...roth,firstYear:2010}],spend:1000,birth:'1971-01',endAge:58})
  near(young.years[0].withdrawals,2500)
  near(young.years[1].withdrawals,0)
})

test('SEPP begun at 57 excludes other draws through age 62 even after reaching 59½',()=>{
  const p=run({birth:'1970-01',endAge:63,accounts:[asset('sepp',150000,{sepp:12000})],spend:1500})
  near(p.gap,60*500)
  near(p.months[59].sepp,1000)
  near(p.months[59].accounts[0].accessible,0)
  near(p.months[60].sepp,0)
  near(p.months[60].withdrawals,1500)
  near(p.years[2].ordinary,12000)
  near(p.ending,72000)
})

test('SEPP begun at 52½ lasts seven years and cannot create money after exhaustion',()=>{
  const fields={birth:'1980-07',start:'2033-01',retire:'2033-01',endAge:60,spend:1000,accounts:[asset('sepp',180000,{sepp:12000})]}
  const p=run(fields)
  near(p.months[83].sepp,1000)
  near(p.months[84].sepp,0)
  near(p.months[84].withdrawals,1000)
  const empty=run({...fields,accounts:[asset('sepp',750,{sepp:12000})]})
  near(empty.months[0].sepp,750)
  near(empty.years[0].seppGap,11250)
  near(empty.years[0].gap,11250)
  near(empty.ending,0)
})

test('RMD applies in year of 75th birthday for 1960, per account, avoiding Roth and double draws',()=>{
  const result=run({birth:'1960-12',start:'2034-01',retire:'2034-01',endAge:76,spend:500,
    accounts:[asset('cash',6000),asset('ira',246000),asset('work',123000),asset('roth',100000)]})
  const [before,due]=result.years
  near(before.rmd,0)
  near(due.accounts[1].rmd,10000)
  near(due.accounts[2].rmd,5000)
  near(due.accounts[3].rmd,0)
  near(due.ordinary,15000)
  near(due.buffer,9000)
  near(due.balance,before.balance-6000)
  near(due.gap,0)
})

test('gross-up funds taxes from taxable draws and uses cost basis on pro-rata brokerage sales',()=>{
  const ira=run({spend:5000,accounts:[asset('ira',100000)]}).years[0]
  const gross=(60000+2560-.12*(33200+25600))/.88
  near(ira.withdrawals,gross)
  near(ira.taxes,gross-60000)
  near(ira.gap,0)
  const broker=run({spend:5000,accounts:[asset('brokerage',100000,{basis:60000})]}).years[0]
  near(broker.gains,24000)
  near(broker.ordinary,0)
  near(broker.balance,40000)
})

test('annual guardrail cuts and raises carry forward within bounds, without scaling special expenses',()=>{
  const fields={mode:'guardrails',spend:1000,endAge:65,min:85,max:115,
    expenses:[{...expense,amount:500,start:'2028-01',end:'2028-01'}]}
  const high=run({...fields,accounts:[asset('cash',120000)]})
  near(high.months[11].base,1000)
  near(high.months[12].base,900)
  near(high.months[12].spending,1400)
  near(high.months[24].base,850)
  near(high.months[36].base,850)
  assert.equal(high.cuts,2)
  const low=run({...fields,accounts:[asset('cash',1200000)]})
  near(low.months[12].base,1100)
  near(low.months[24].base,1150)
  near(low.months[36].base,1150)
  assert.equal(low.raises,2)
})

test('annual MAGI target reserves headroom for future scheduled pension before choosing pretax draws',()=>{
  const y=run({strategy:'magi',magi:40000,spend:7000,incomes:[pension(2000)],
    accounts:[asset('ira',100000),asset('cash',100000)]}).years[0]
  near(y.tax.magi,40000)
  near(y.accounts[0].draw,16000)
  near(y.gap,0)
  assert.equal(y.magiExceeded,false)
})

test('MAGI remains a warning when income alone exceeds it, including SS paid after turning 65',()=>{
  const y=run({strategy:'magi',magi:20000,birth:'1962-07',endAge:66,
    incomes:[pension(2000,{type:'ss'})]}).years[0]
  near(y.tax.magi,24000)
  near(y.tax.agi,0)
  assert.equal(y.magiExceeded,true)
})

test('validation rejects invalid timing, incompatible early access settings, malformed imported plans',()=>{
  for (const fields of [
    {birth:'1966-13'},{retire:'2026-12'},{endAge:61},{spend:Infinity},
    {accounts:[asset('ira',10000,{rule55:true})]},
    {accounts:[asset('cash',10000,{floor:10001})]},
    {accounts:[asset('roth',1),asset('roth',2)]},
    {accounts:[asset('sepp',10000,{sepp:2000})]},
    {birth:'1970-01',accounts:[asset('sepp',10000,{sepp:2000,contribution:1})]},
    {incomes:[pension(500,{end:'2026-12'})]},
    {upper:3,lower:3},{strategy:'magi',magi:0},
    {unknown:1},{name:' =SUM(A1)'},{strategy:'constructor'}
  ]) assert.throws(()=>validate(scenario(fields)))
})

test('cash-flow and wealth conservation survive mixed accounts, pre-retirement, shocks and depletion',()=>{
  const p=scenario({birth:'1971-05',start:'2027-04',retire:'2028-08',endAge:89,
    salary:105000,state:4,spend:6200,inflation:2.8,health:700,medicare:400,magi:68000,
    accounts:[asset('cash',40000,{name:'Reserve',yield:4,floor:12000}),asset('cash',40000,{yield:3,payout:false}),
      asset('brokerage',220000,{basis:170000,growth:3,yield:2,contribution:300}),
      asset('ira',300000,{growth:4}),asset('work',180000,{growth:4,rule55:true,contribution:700}),
      asset('roth',160000,{basis:80000,growth:6}),asset('sepp',150000,{sepp:8000,growth:4})],
    incomes:[pension(1500,{start:'2031-05',cola:1.2}),pension(2300,{name:'SS',type:'ss',start:'2038-05',cola:2})],
    expenses:[{...expense,amount:1300}]})
  for(const [strategy,mode] of [['standard','fixed'],['magi','guardrails'],['custom','percent'],['roth','fixed'],['deferred','guardrails']]){
    const fields=validate({...p,strategy,mode})
    const initial=structuredClone(fields)
    const result=project(fields,{shock:-25,sequence:[-7,5,10],inflationShift:.5,returnShift:-.25})
    assert.deepEqual(fields,initial,'projection must not mutate inputs')
    let prior=sum(p.accounts,'balance')
    for(const r of result.months){
      const where=strategy+' '+r.date
      near(r.opening,prior,where+' opening')
      const outside=r.ss+r.pension+r.other
      near(r.balance,r.opening+r.contributions+r.growth+r.dividends+r.interest+outside+r.gap-r.taxes-r.spending,where+' wealth')
      near(r.balance,sum(r.accounts,'balance')+r.buffer,where+' total')
      near(r.spending+r.taxes+r.saved,r.withdrawals+outside+r.paidInterest+r.paidDividends+r.gap,where+' sources and uses')
      near(r.withdrawals,sum(r.accounts,'draw')+r.bufferDraw,where+' draws')
      for(const a of r.accounts)assert.ok(a.balance>=0&&a.accessible>=0&&a.accessible<=a.balance+.0001,where)
      assert.ok(r.accounts[0].balance>=12000-.0001,where+' reserve floor')
      prior=r.balance
    }
    for(const y of result.years){
      near(y.taxes+y.wageTax,y.tax.total,'tax reconciliation '+y.year)
      const rows=result.months.filter(r=>r.year===y.year)
      for(const key of ['taxes','withdrawals','gap','spending','rmd','sepp','interest','dividends','contributions']){
        near(y[key],sum(rows,key),key+' '+y.year)
      }
      near(y.balance,rows.at(-1).balance)
    }
    near(result.ending,prior)
    near(result.gap,sum(result.years,'gap'))
  }
})

test('an empty portfolio has an unavailable guardrail rate and cannot fund a raise',()=>{
  const p=run({mode:'guardrails',spend:1000,endAge:63})
  assert.equal(p.months[12].guard.rate,null)
  assert.equal(p.years[1].guard.rate,null)
  assert.equal(p.raises,0)
  near(p.months[12].gap,p.months[12].spending)
  near(p.ending,0)
})

test('retirement-year wages consume MAGI headroom but their baseline taxes stay outside withdrawals',()=>{
  const y=run({strategy:'magi',magi:70000,retire:'2027-07',salary:120000,spend:5000,
    accounts:[asset('ira',100000),asset('cash',100000)]}).years[0]
  near(y.salary,60000)
  near(y.wageTax,2560+1200*.12)
  near(y.tax.magi,70000)
  near(y.accounts[0].draw,10000)
  near(y.taxes,1200)
  near(y.accounts[1].draw,21200)
  near(y.gap,0)
})

test('an annuity starting in December and interest from untouched principal both consume MAGI room',()=>{
  const y=run({strategy:'magi',magi:40000,spend:7000,incomes:[pension(3000,{start:'2027-12'})],
    accounts:[asset('ira',100000),asset('cash',120000,{name:'Reserve',yield:5,floor:120000}),asset('cash',100000)]}).years[0]
  near(y.tax.magi,40000)
  near(y.accounts[0].draw,31000)
  near(y.interest,6000)
  near(y.pension,3000)
  near(y.gap,0)
})

test('MAGI strategy prefers accessible Roth over avoidable capital gains above the limit',()=>{
  const y=run({strategy:'magi',magi:40000,spend:7000,incomes:[pension(2000)],
    accounts:[asset('ira',100000),asset('brokerage',100000,{basis:10000}),asset('roth',100000,{basis:10000})]}).years[0]
  near(y.tax.magi,40000)
  near(y.accounts[0].draw,16000)
  near(y.accounts[1].draw,0)
  near(y.accounts[2].draw,44680)
  near(y.gap,0)
  assert.equal(y.magiExceeded,false)
})

test('opening portfolio rate includes spent yield and avoids double-counting recycled RMD cash',()=>{
  const paid=run({accounts:[asset('cash',120000,{yield:5,floor:120000})],spend:500})
  near(paid.firstRate,5)
  const rmd=run({birth:'1951-01',endAge:77,accounts:[asset('ira',237000)],spend:500})
  near(rmd.years[0].rmd,10000)
  near(rmd.years[0].buffer,4000)
  near(rmd.firstRate,100*6000/237000)
})

test('percentage spending resets once per retirement year and healthcare changes in the birthday month',()=>{
  const p=run({birth:'1962-07',endAge:67,mode:'percent',percent:6,
    accounts:[asset('cash',200000)],health:750,medicare:250})
  near(p.months[5].spending,1750)
  near(p.months[6].spending,1250)
  near(p.months[11].base,1000)
  near(p.months[12].base,(200000-6*1750-6*1250)*.06/12)
})

test('retirement shocks only affect market assets, and repeated runs are identical',()=>{
  const fields=validate(scenario({accounts:[asset('cash',20000),asset('brokerage',100000)]}))
  const shock=project(fields,{shock:-30})
  near(shock.months[0].accounts[0].balance,20000)
  near(shock.months[0].accounts[1].balance,70000)
  near(shock.ending,90000)
  near(project(fields).ending,120000)
  assert.deepEqual(project(fields,{shock:-30}),shock)
})
