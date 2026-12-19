import {test} from 'node:test'
import assert from 'node:assert/strict'
import {account,plan,expense,income} from '../src/model.js'
import {project} from '../src/engine.js'
import {validate} from '../src/validate.js'
import {examples} from '../src/examples.js'

const cash={...account,type:'cash',name:'Reserve',balance:200000,growth:0,yield:0}
const basic=patch=>validate({...plan,birth:'1968-01',start:'2027-01',retire:'2027-01',salary:0,
  endAge:63,spend:1000,laterSpend:1250,percent:6,laterPercent:4,split:true,transition:714,
  inflation:0,health:0,medicare:0,accounts:[cash],...patch})
const run=patch=>project(basic(patch))
const near=(actual,expected)=>assert.ok(Math.abs(actual-expected)<.00001,actual+' ≠ '+expected)

test('two targets split the calendar year on the selected month, no overlap or gap',()=>{
  const x=run({retire:'2027-03'})
  assert.deepEqual(x.months.slice(0,7).map(m=>m.stage),['working','working','early','early','early','early','later'])
  assert.equal(x.months[5].base,1000)
  assert.equal(x.months[6].base,1250)
  assert.equal(x.years[0].base,4*1000+6*1250)
  assert.equal(x.years[0].withdrawals,x.years[0].base)
  assert.equal(x.years[1].base,12*1250)
  assert.equal(x.ending,200000-4*1000-42*1250)
})

test('fixed dollars retain the original inflation clock through a midyear switch and independently scheduled costs',()=>{
  const x=run({inflation:10,transition:726,health:200,expenses:[{...expense,amount:300,start:'2028-07',end:'2028-07'}]})
  near(x.months[12].base,1100)
  near(x.months[17].base,1100)
  near(x.months[18].base,1375)
  near(x.months[18].spending,1375+220+300)
  near(x.months[19].spending,1375+220)
  near(x.months[24].base,1512.5)
  near(x.months[30].base,1512.5)
})

test('one active phase, one-month periods, entirely zero phases and disabled split all work',()=>{
  for(const transition of [18*12,59*12]){
    const x=run({transition})
    assert.ok(x.months.every(m=>m.stage==='later'&&m.base===1250))
  }
  for(const transition of [63*12,120*12]){
    const x=run({transition})
    assert.ok(x.months.every(m=>m.stage==='early'&&m.base===1000))
  }
  for(const transition of [59*12+1,63*12-1]){
    const x=run({transition,laterSpend:0})
    const earlyMonths=transition-59*12
    assert.equal(x.months.filter(m=>m.stage==='early').length,earlyMonths)
    near(x.ending,200000-earlyMonths*1000)
  }
  near(run({spend:0}).ending,200000-42*1250)
  assert.ok(run({split:false}).months.every(m=>m.base===1000&&m.stage==='single'))
})

test('guardrails reset at a new target and resume after 12 phase months, independent of CPI',()=>{
  const x=run({mode:'guardrails',inflation:10,transition:726})
  near(x.months[12].base,990)
  near(x.months[18].base,1375)
  assert.equal(x.months[18].guard,null)
  assert.equal(x.months[24].guard,null)
  near(x.months[24].base,1250*1.21)
  near(x.months[30].guard.before,1250*1.21)
  near(x.months[30].base,1250*1.21*.9)
  near(x.months[36].base,1250*1.331*.9)
  assert.deepEqual(x.months.filter(m=>m.guard).map(m=>m.date),['2028-01','2029-07','2030-07'])
  const onReview=run({mode:'guardrails',transition:720})
  assert.equal(onReview.months[12].guard,null)
  near(onReview.months[12].base,1250)
  assert.ok(onReview.months[24].guard)
})

test('percent spending resets from current assets on the new phase date and each following anniversary',()=>{
  const x=run({mode:'percent',inflation:20})
  near(x.months[0].base,1000)
  near(x.months[6].base,194000*4/1200)
  near(x.months[12].base,x.months[6].base)
  near(x.months[17].base,x.months[6].base)
  near(x.months[18].base,194000*.96*4/1200)
  near(run({mode:'percent',transition:216}).months[0].base,200000*4/1200)
})

test('custom spending age leaves actual IRA access, pension start and age-65 health change independent',()=>{
  const x=run({endAge:66,health:600,medicare:250,transition:710,
    accounts:[{...cash,type:'ira'}],incomes:[{...income,start:'2027-05',amount:50}]})
  assert.equal(x.months[2].stage,'later')
  assert.equal(x.months[2].withdrawals,0)
  assert.equal(x.months[4].gap,1250+600-50)
  assert.equal(x.months[6].gap,0)
  assert.equal(x.months[6].withdrawals,1250+600-50)
  assert.equal(x.months[71].health,600)
  assert.equal(x.months[72].health,250)
})

test('fast feasibility trials exactly match cash-flow simulation, stress paths, mandatory payments and legacy goals',()=>{
  const scenarios=[basic(),basic({mode:'guardrails'}),basic({mode:'percent'}),
    basic({accounts:[{...cash,type:'sepp',balance:50,sepp:12000}, {...cash,name:'Backup'}]}),
    ...examples.slice(0,4).map(e=>e.plan)]
  for(const p of scenarios){
    for(const opts of [{},{shock:-30,returnShift:-2,inflationShift:1},{sequence:[8,-18,-7,3]}]){
      const x=project(p,opts)
      const funded=!x.months.some(m=>m.gap>.005||m.rmdGap>.005||m.seppGap>.005)
      for(const goal of [0,x.ending,x.ending+.01])assert.equal(project(p,{...opts,goal,feasibility:true}),funded&&x.ending>=goal)
    }
  }
})
