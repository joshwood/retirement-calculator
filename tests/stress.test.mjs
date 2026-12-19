import {test} from 'node:test'
import assert from 'node:assert/strict'
import {plan,account} from '../src/model.js'
import {project} from '../src/engine.js'
import {examples} from '../src/examples.js'
import {snapshot,csv} from '../src/files.js'
import {printGuide} from '../src/guide.js'
import {scenarios,spendingPeriods} from '../src/budgets.js'
import {solveSpending} from '../src/analysis.js'
import {spendingHighlights} from '../src/overview.js'

const cash={...account,name:'Reserve',type:'cash',growth:0,yield:0,balance:12000}
const simple={...plan,birth:'1968-01',start:'2027-01',retire:'2027-01',salary:0,endAge:60,
  spend:500,laterSpend:1000,split:true,health:0,medicare:0,inflation:0,accounts:[cash]}

const paths=[{},...scenarios.map(([,options])=>options)]
test('level budget handles account floors, zero accessible cash and unreachable reserves',()=>{
  assert.equal(solveSpending(simple,{},0),1000)
  assert.equal(solveSpending(simple,{},1000),916)
  assert.equal(solveSpending({...simple,accounts:[{...cash,floor:1000}]},{},0),916)
  assert.equal(solveSpending(simple,{},20000),null)
  const locked={...simple,accounts:[{...cash,type:'ira'}]}
  assert.equal(solveSpending(locked,{},0),0)
  const {months}=project(locked)
  assert.ok(months.slice(0,6).every(m=>m.gap===500))
  assert.ok(months.slice(6).every(m=>m.gap===0))
})
test('level budget in each scenario covers the full plan and the next dollar fails',()=>{
  const p=examples.find(e=>e.title==='Two spending targets').plan,original=snapshot(p)
  for(const options of paths){
    const amount=solveSpending(p,options,1000)
    assert.notEqual(amount,null)
    for(const spend of [amount,amount+1]){
      const x=project({...p,mode:'fixed',split:false,spend},options)
      assert.equal(x.ending>=1000&&!x.months.some(m=>Math.max(m.gap,m.rmdGap)>.005),spend===amount)
    }
  }
  assert.equal(snapshot(p),original)
})
test('zero-interest cash covers every early month even when later spending runs short',()=>{
  const demo=examples.find(e=>e.title==='Cash bridge, later shortfall').plan
  const results=paths.map(options=>project(demo,options))
  assert.ok(results.every(x=>!x.firstGap||x.firstGap.stage==='later'))
  assert.equal(results.filter(x=>x.firstGap).length,3)
  const shock=results.at(-1)
  assert.equal(shock.firstGap.date,'2054-05')
  assert.equal(Math.round(shock.firstGap.gap),5765)
  const early=shock.months.filter(m=>m.stage==='early')
  assert.equal(early.length,60)
  assert.equal(early.at(-1).accounts[0].balance.toFixed(2),'55151.76')
  assert.ok(early.every(m=>m.interest===0&&m.accounts[1].draw===0&&m.gap===0))
  assert.equal(project({...demo,laterSpend:4000},paths.at(-1)).firstGap,null)
})
test('a missed SEPP payment stays visible while other funds cover the budget',()=>{
  const p={...simple,accounts:[cash,{...cash,name:'Dedicated',type:'sepp',balance:600,sepp:1200}]}
  const missed=project(p).months.find(m=>m.seppGap>0)
  assert.equal(missed.date,'2027-07')
  assert.equal(missed.seppGap,100)
  assert.equal(missed.gap,0)
  assert.equal(solveSpending(p,{},0),1050)
  assert.equal(project(p).firstSeppShortfall.date,'2027-07')
  assert.equal(project(p).firstGap,null)
})
test('printed and CSV timing reflect actual phases and exclude analysis',()=>{
  const x=project(simple)
  const html=printGuide(simple,x)
  assert.match(html,/Early retirement · Jan 2027 – Jun 2027 · \$500/)
  assert.match(html,/Later retirement · Jul 2027 – Dec 2027 · \$1,000/)
  assert.match(html,/Account low points/)
  assert.doesNotMatch(html,/Lowest tested|Scenario limits/)
  assert.match(csv(simple,x,true),/"early \+ later"$/)
  assert.equal(csv(simple,x,false).split('\r\n').filter(r=>r.endsWith('"later"')).length,6)
  assert.deepEqual(spendingPeriods(simple).map(r=>r.months),[6,6])
})
test('overview uses each active phase’s first cash-flow month with healthcare, inflation and extras',()=>{
  const p={...simple,transition:720,endAge:61,health:200,inflation:10,expenses:[{name:'Visit',amount:150,start:'2028-01',end:'2028-01',cola:0}]}
  const rows=spendingHighlights(p,project(p))
  assert.equal(rows.length,2)
  assert.match(rows[0],/Early spending.*data-guide="2027-01".*\$700<small>\/mo/)
  assert.match(rows[1],/Later spending.*data-guide="2028-01".*\$1,470<small>\/mo/)
  const one={...p,split:false}
  assert.match(spendingHighlights(one,project(one))[1],/data-guide="2027-07".*\$700<small>\/mo/)
  for(const transition of [708,744]){
    const q={...p,transition}
    const active=spendingHighlights(q,project(q))
    assert.equal(active.length,1)
    assert.match(active[0],transition===708?/Later spending/:/Early spending/)
  }
})
