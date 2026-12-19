import test from 'node:test'
import assert from 'node:assert/strict'
import {plan,account,income,expense} from '../src/model.js'
import {project} from '../src/engine.js'
import {solveSpending} from '../src/analysis.js'
import {validate} from '../src/validate.js'
import {parsePlan,snapshot,csv} from '../src/files.js'
import {status,risk} from '../src/overview.js'
import {printGuide} from '../src/guide.js'
import {examples} from '../src/examples.js'

const cash={...account,type:'cash',name:'Cash',balance:100000,growth:0,yield:0,basis:0}
const ira={...cash,type:'ira',name:'IRA',balance:1000000}
const roth={...cash,type:'roth',name:'Roth',balance:200000}
const stock={...cash,type:'brokerage',name:'Stock',balance:250000,basis:250000,yield:8}
const base={...plan,birth:'1967-01',start:'2027-01',retire:'2027-01',endAge:61,filing:'single',
  health:0,medicare:0,inflation:0,salary:0,spend:0}
const run=patch=>project(validate({...base,...patch}))
const near=(a,b)=>assert.ok(Math.abs(a-b)<.0001,a+' vs '+b)

test('exact upper and lower guardrails hold, actual breaches still adjust',()=>{
  const guard=(balance,lower=3,upper=5)=>run({birth:'1972-01',endAge:57,accounts:[{...cash,balance}],
    mode:'guardrails',lower,upper,inflation:2.75,spend:3000}).months[12].guard
  near(guard(775800).after,3082.50)
  near(guard(775799.99).after,2774.25)
  near(guard(775800,5,7).after,3082.50)
  near(guard(775800.01,5,7).after,3390.75)
})

test('SEPP depletion and a later cash shortfall have separate dates across reports',()=>{
  const p={...base,birth:'1977-01',endAge:60,spend:2000,accounts:[
    {...ira,type:'sepp',balance:400000,growth:-15,sepp:21102},{...cash,balance:300000}]}
  const x=project(validate(p))
  assert.equal(x.firstSeppShortfall.date,'2035-09')
  assert.equal(x.gap,0)
  assert.equal(risk(x),null)
  assert.match(status(p,x),/SEPP shortfall.*Funded/)
  assert.match(printGuide(p,x),/No modeled funding gap.*\s+.*SEPP distributions fall below schedule in Sep 2035/)
  assert.ok(solveSpending(p,{},0)>=2000)
  const y=project({...p,accounts:[p.accounts[0],{...cash,balance:45000}]})
  assert.ok(y.firstGap.date>y.firstSeppShortfall.date)
  assert.equal(risk(y),y.firstGap)
})

test('birthday-year strategy continues to December and leaves healthcare unchanged',()=>{
  const x=run({birth:'1962-07',endAge:66,magi:58000,spend:7000,strategy:'magi',accounts:[ira,roth]})
  const y=x.years[0]
  near(y.tax.magi,58000)
  near(y.accounts[1].draw,29740)
  assert.equal(y.magiExceeded,false)
  assert.equal(x.years[1].accounts[1].draw,0)
  assert.equal(x.gap,0)
})

test('MAGI reserves growing dividends and still flags unavoidable excess',()=>{
  const x=run({magi:58000,strategy:'magi',spend:9000,accounts:[cash,{...stock,growth:8,yield:4,balance:500000,basis:500000},ira]})
  near(x.years[0].tax.magi,58000)
  assert.equal(x.years[0].magiExceeded,false)
  const demo=examples.find(e=>e.title==='MAGI before Medicare').plan
  assert.ok(project(demo).years.filter(y=>y.year>=2035&&y.year<=2039).every(y=>y.tax.magi<=58000.005))
  const high=run({magi:40000,strategy:'magi',spend:6000,accounts:[ira]})
  assert.equal(high.years[0].magiExceeded,true)
  assert.equal(high.gap,0)
})

test('MAGI retry uses lower-tax sources while preserving every month and asset',()=>{
  const p={...base,magi:40000,strategy:'magi',spend:6000,accounts:[ira,{...stock,yield:0,basis:200000}]}
  const x=project(validate(p))
  near(x.years[0].tax.magi,14400)
  near(x.years[0].accounts[0].draw,0)
  near(x.years[0].accounts[1].draw,72000)
  assert.equal(x.months.length,12)
  assert.ok(project(p,{feasibility:true,goal:x.ending}))
  assert.equal(project(p,{feasibility:true,goal:x.ending+.01}),false)
})

test('ordinary and qualified yield have different rates on identical payments',()=>{
  const scenario=ordinaryPct=>run({spend:3000,incomes:[{...income,start:base.start,amount:40000/12}],
    accounts:[{...stock,ordinaryPct}]}).years[0]
  near(scenario(0).tax.federal,2552)
  near(scenario(100).tax.federal,4952)
  near(scenario(50).tax.federal,3752)
  near(scenario(50).tax.magi,60000)
  near(scenario(50).paidDividends,20000)
})

test('ROC reduces basis, only excess taxable, cash tax attribution preserves ordinary brokerage NIIT',()=>{
  const p=validate({...base,accounts:[{...stock,ordinaryPct:25,rocPct:50,basis:7500},
    {...cash,yield:5}],incomes:[{...income,start:base.start,amount:20000}]})
  const x=project(p),y=x.years[0]
  near(y.ordinaryYield,5000)
  near(y.qualifiedYield,5000)
  near(y.returnedBasis,7500)
  near(y.excessROC,2500)
  near(y.accounts[0].endingBasis,0)
  near(y.tax.magi,257500)
  near(y.tax.niit,17500*.038)
  const noInterest=project({...p,accounts:[p.accounts[0],cash]}).years[0]
  near(y.interestTax,y.tax.total-noInterest.tax.total)
  assert.deepEqual(parsePlan(snapshot(p)).plan,p)
  assert.match(csv(p,x,true),/ordinaryYield.*returnedBasis.*excessROC.*endingBasis/)
  for(const bad of [{rocPct:76},{ordinaryPct:-1},{type:'ira'}]){
    const q={...p,accounts:[{...p.accounts[0],...bad}]}
    assert.throws(()=>parsePlan(snapshot(q)))
  }
})

test('reinvested return of capital has no double basis increase, later sales use adjusted basis',()=>{
  const x=run({retire:'2027-02',accounts:[{...stock,rocPct:100,basis:50000}],spend:3000})
  near(x.months[0].accounts[0].endingBasis,50000)
  const d=x.months[1].accounts[0]
  near(d.endingBasis,(50000-d.returnedBasis)*(1-d.draw/d.opening))
})

test('gross draw covers high marginal taxes without introducing a phantom deficit',()=>{
  const p=validate({...base,birth:'1962-01',endAge:66,filing:'joint',state:20,spend:9600,
    incomes:[{...income,type:'ss',start:base.start,amount:9600}],
    expenses:[{...expense,start:'2027-12',end:'2027-12',amount:35000}],
    accounts:[{...ira,balance:2e6},{...stock,yield:0,balance:32500,basis:0}]})
  const x=project(p)
  assert.equal(x.firstGap,null)
  assert.ok(project(p,{feasibility:true}))
  near(x.ending,1945862.4717)
  near(x.years[0].withdrawals,35000+x.taxes)
})

test('January 1 applies senior deductions independently and keeps the actual account clock',()=>{
  const p={...base,start:'2026-01',retire:'2026-01',birth:'1962-01',endAge:66,
    incomes:[{...income,start:'2026-01',amount:5000}],health:300,medicare:100}
  const y=patch=>run({...p,...patch}).years[0]
  near(y({}).tax.federal,5020)
  near(y({jan1:true}).tax.federal,4054)
  near(y({jan1:true}).health,3600)
  near(y({filing:'joint',spouseJan1:true}).tax.deduction,39850)
  near(y({filing:'joint',jan1:true,spouseJan1:true}).tax.deduction,47500)
  assert.throws(()=>validate({...p,birth:'1962-02',jan1:true}))
  assert.throws(()=>validate({...p,spouseJan1:true}))
})
