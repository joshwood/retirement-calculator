import test from 'node:test'
import assert from 'node:assert/strict'
import {account,plan} from '../src/model.js'
import {project} from '../src/engine.js'
import {validate} from '../src/validate.js'

const near=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-5,actual+' vs '+expected)
const asset=(type,balance,fields={})=>({...account,type,name:type,balance,growth:0,yield:0,basis:0,...fields})
const base={...plan,birth:'1970-01',start:'2027-01',retire:'2027-01',endAge:64,
  spend:0,health:0,medicare:0,salary:0,inflation:0}
const dedicated=(method,balance,sepp,fields={})=>asset('sepp',balance,{name:method,sepp,
  series:{method,table:'single',birthMonth:base.birth,beneficiaryBirthMonth:'',firstPaymentMonth:base.start,
    rate:method==='rmd'?null:0,suppliedRates:[],allowAssumption:false,valuation:balance,
    frequency:'monthly',switchYear:0,firstYear:'prorated',birthDay:0,firstDay:0,
    valuationDate:'2026-12-31',...fields}})

test('independent SEPP dates, including payments while working, retain their own taxes and locks',()=>{
  const accounts=[
    dedicated('amortization',298000,10000,{frequency:'quarterly'}),
    dedicated('rmd',149000,5000,{firstPaymentMonth:'2027-10',firstDay:8,frequency:'annual'}),
    asset('sepp',90000,{name:'Manual',sepp:10000.01})
  ]
  const x=project(validate({...base,accounts,retire:'2027-07',salary:120000}))
  const row=date=>x.months.find(m=>m.date===date)
  const january=row('2027-01'),october=row('2027-10'),first=x.years[0]
  assert.equal(january.retired,0)
  assert.equal(january.sepp,2500)
  near(january.saved,2500*.88)
  assert.equal(row('2027-02').sepp,0)
  assert.equal(january.accounts[1].seppMethod,null)
  assert.equal(october.accounts[1].seppDue,1250)
  assert.equal(october.accounts[2].sepp,10000.01/12)
  assert.deepEqual(first.accounts.map(a=>a.seppMethod),['amortization','rmd','manual'])
  assert.deepEqual(first.accounts.map(a=>a.seppAnnual),[10000,5000,10000.01])
  near(first.sepp,10000+1250+10000.01/2)
  near(first.ordinary,60000+first.sepp)
  near(first.taxes,first.sepp*.12)
  near(first.buffer,first.sepp-first.taxes)
  assert.equal(first.rmd,0)
  assert.ok(row('2032-01').accounts[0].openingAccess>0)
  assert.equal(row('2032-01').accounts[1].openingAccess,0)
  assert.equal(row('2032-06').accounts[2].openingAccess,0)
  assert.ok(row('2032-07').accounts[2].openingAccess>0)
  const release=row('2032-10').accounts[1]
  assert.equal(release.seppMethod,null)
  assert.equal(release.openingAccess,0)
  assert.ok(row('2032-11').accounts[1].openingAccess>0)
  const partial=x.years[5].accounts[1]
  assert.equal(partial.seppMethod,'rmd')
  near(partial.seppDue,Math.round(partial.seppAnnual*100*9/12)/100)
  near(partial.sepp,partial.seppDue)
})

test('52½ bridge fixes both $20,000 quotes until a switch revalues just one stressed IRA',()=>{
  const fields={birthMonth:'1974-07',rate:5}
  const p={...base,birth:fields.birthMonth,endAge:60,accounts:[
    dedicated('amortization',321596.15,20000,{...fields,switchYear:2029}),
    dedicated('annuitization',306132.95,20000,fields)
  ]}
  const before=structuredClone(p),stress={shock:-25,sequence:[-5,2,6]}
  const normal=project(validate(p)),x=project(p,stress)
  assert.deepEqual(p,before)
  assert.deepEqual(project(p,stress),x)
  for(const year of x.years.slice(0,2)){
    near(year.sepp,40000)
    near(year.ordinary,40000)
    for(const [i,a] of year.accounts.entries()){
      near(a.seppDue,20000)
      near(a.seppValuation,p.accounts[i].balance)
      assert.equal(a.seppGap,0)
    }
  }
  const [switched,fixed]=x.years[2].accounts
  assert.equal(switched.seppMethod,'rmd')
  assert.equal(switched.seppFactor,31.6)
  assert.equal(switched.seppValuation,x.years[1].accounts[0].balance)
  near(switched.sepp,Math.round(switched.opening/31.6*100)/100)
  assert.ok(switched.sepp<normal.years[2].accounts[0].sepp)
  assert.equal(fixed.seppMethod,'annuitization')
  assert.equal(fixed.seppFactor,x.years[0].accounts[1].seppFactor)
  near(fixed.sepp,20000)
  assert.equal(x.months[84].sepp,0)
  for(const m of x.months){
    near(m.balance,m.opening+m.growth-m.taxes)
    near(m.withdrawals,m.sepp)
    for(const a of m.accounts)near(a.seppDue*100,Math.round(a.seppDue*100))
  }
})

const work=asset('work',100000,{rule55:true})
test('MAGI reserves the full December installment before allowing Rule of 55 draws',()=>{
  const late=dedicated('rmd',298000,10000,{firstPaymentMonth:'2027-12',frequency:'annual',firstYear:'full'})
  const p={...base,endAge:58,spend:7000,strategy:'magi',magi:40000,accounts:[late,work,asset('cash',100000)]}
  const x=project(validate(p)),year=x.years[0]
  assert.equal(x.months[10].sepp,0)
  assert.equal(x.months[11].sepp,10000)
  near(year.accounts[1].draw,30000)
  near(year.accounts[2].draw,11*7000-30000)
  near(year.buffer,10000-7000-680)
  near(year.tax.magi,40000)
  assert.equal(year.magiExceeded,false)
  assert.equal(x.firstGap,null)
})

test('MAGI retry restores opening balances and pays each RMD-method installment once',()=>{
  const p={...base,endAge:59,spend:6000,strategy:'magi',magi:40000,
    accounts:[dedicated('rmd',143040,4800),work,asset('brokerage',250000,{basis:200000})]}
  const x=project(validate(p)),[first,second]=x.years
  assert.equal(x.months.length,24)
  near(first.accounts[1].draw,0)
  near(first.accounts[2].draw,67200)
  near(first.tax.magi,4800+67200*.2)
  near(first.accounts[0].balance,138240)
  near(second.accounts[0].seppValuation,138240)
  near(second.sepp,Math.round(138240/28.9*100)/100)
  assert.ok(project(p,{feasibility:true,goal:x.ending}))
  assert.equal(project(p,{feasibility:true,goal:x.ending+.01}),false)
})

test('depletion is distinct from missed payments and from a spending gap',()=>{
  const p={...base,endAge:59,spend:500,accounts:[
    dedicated('rmd',298000,10000,{frequency:'annual'}),asset('cash',50000)]}
  const x=project(validate(p),{shock:-100})
  assert.equal(x.firstSeppDepletion.date,'2027-01')
  assert.equal(x.years[0].accounts[0].seppDepleted,true)
  assert.equal(x.years[1].accounts[0].seppAnnual,0)
  assert.equal(x.firstSeppShortfall,null)
  assert.equal(x.firstGap,null)
  const y=project(validate({...p,accounts:[...p.accounts,dedicated('amortization',298000,10000)]}),{shock:-100})
  assert.equal(y.firstSeppShortfall.date,'2027-02')
  assert.equal(y.firstSeppShortfall.accounts[0].seppGap,0)
  assert.equal(y.firstSeppShortfall.accounts[2].seppGap,833.33)
  near(y.years[0].seppGap,10000-833.33)
  near(y.years[0].ordinary,10000+833.33)
  assert.equal(y.firstGap,null)
})

test('ordinary retirement RMDs still apply to a released SEPP IRA',()=>{
  const x=project(validate({...base,endAge:76,accounts:[dedicated('rmd',298000,10000)]}))
  const last=x.years.at(-1)
  assert.equal(last.year,2045)
  assert.equal(last.sepp,0)
  assert.equal(last.accounts[0].seppMethod,null)
  near(last.rmd,last.accounts[0].opening/24.6)
  near(last.ordinary,last.rmd)
})
