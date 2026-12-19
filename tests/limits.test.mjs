import {test} from 'node:test'
import assert from 'node:assert/strict'
import {plan,account} from '../src/model.js'
import {project} from '../src/engine.js'
import {examples} from '../src/examples.js'
import {snapshot,csv} from '../src/files.js'
import {printGuide} from '../src/guide.js'
import {paths,withLimit,calculateLimit,lowestLimit,referencePlan,spendingPeriods} from '../src/budgets.js'
import {renderLimits} from '../src/limits.js'

const cash={...account,name:'Reserve',type:'cash',growth:0,yield:0,balance:12000}
const simple={...plan,birth:'1968-01',start:'2027-01',retire:'2027-01',salary:0,endAge:60,
  spend:500,laterSpend:1000,split:true,health:0,medicare:0,inflation:0,accounts:[cash]}
const amounts=(p,goal=0)=>['early','later','level'].map(k=>calculateLimit(p,{},goal,k).amount)
test('conditional maxima hold the opposite phase fixed and cannot both be spent',()=>{
  assert.deepEqual(amounts(simple),[1000,1500,1000])
  assert.equal(project({...simple,spend:1000,laterSpend:1500}).gap,3000)
  assert.deepEqual(amounts(simple,1000),[833,1333,916])
  assert.deepEqual(amounts({...simple,accounts:[{...cash,floor:1000}]}),[833,1333,916])
  assert.equal(calculateLimit(simple,{},20000,'level').failed,'reserve')
})
test('zero is distinct from a failed bridge or an inactive phase',()=>{
  const locked={...simple,accounts:[{...cash,type:'ira'}]}
  assert.deepEqual(amounts(locked),[0,null,0])
  assert.equal(calculateLimit(locked,{},0,'later').failed,'2027-01')
  assert.deepEqual(amounts({...simple,transition:708}),[null,1000,1000])
  assert.deepEqual(amounts({...simple,transition:720}),[1000,null,1000])
  assert.equal(lowestLimit([]),null)
  assert.equal(lowestLimit([{amount:99},{amount:0}]).amount,0)
  assert.equal(lowestLimit([{amount:99},{amount:null}]).amount,null)
})
test('analysis uses constant real targets, preserving guardrail and percent plans',()=>{
  const p={...simple,mode:'percent',inflation:5,percent:10,laterPercent:5,transition:720,endAge:61}
  const x=project(p),ref=referencePlan(p,x)
  assert.equal(ref.spend,100)
  assert.equal(ref.laterSpend,42.86)
  assert.equal(ref.mode,'fixed')
  assert.equal(p.mode,'percent')
  const guards={...simple,mode:'guardrails',split:false}
  const q=referencePlan(guards,project(guards))
  assert.equal(q.laterSpend,q.spend)
  assert.equal(q.mode,'fixed')
  assert.equal(q.split,true)
})
test('every whole-dollar maximum funds the full path and the next dollar fails',()=>{
  const p=examples.find(e=>e.title==='Two spending targets').plan,original=snapshot(p)
  const ref=referencePlan(p,project(p))
  for(const [,options] of paths)for(const key of ['early','later','level']){
    const {amount}=calculateLimit(ref,options,1000,key)
    assert.notEqual(amount,null)
    for(const n of [amount,amount+1]){
      const x=project(withLimit(ref,key,n),options)
      assert.equal(x.ending>=1000&&!x.months.some(m=>Math.max(m.gap,m.seppGap,m.rmdGap)>.005),n===amount)
    }
  }
  assert.equal(snapshot(p),original)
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
  assert.deepEqual(spendingPeriods(simple,x).map(r=>r.months),[6,6])
})
const make=()=>({'.phase-grid':{},'.scope-description':{},select:{value:'-1'},'.limit-grid':{isConnected:true},tbody:{querySelectorAll:()=>[]},'[role=status]':{},querySelector(k){return this[k]}})
test('spending limits read the active plan directly and show each fixed monthly amount',()=>{
  const pending=[],timer=globalThis.setTimeout
  globalThis.setTimeout=fn=>pending.push(fn)
  try{
    for(const p of [simple,{...simple,spend:750,laterSpend:900}]){
      const root=make(),saved=snapshot(p)
      renderLimits(root,p,project(p))
      while(pending.length)pending.shift()()
      const cards=root['.limit-grid'].innerHTML
      assert.doesNotMatch(root.innerHTML+cards,/<input|<form|Recalculate|Reset|Worst case tested/)
      assert.equal(cards.match(/Worst case ceiling/g).length,3)
      const [early,later,level]=cards.split('<section').slice(1)
      const usd=n=>'$'+n.toLocaleString('en-US')
      assert.ok(early.includes('Holds later spending at</span><strong>'+usd(p.laterSpend)))
      assert.ok(later.includes('Holds early spending at</span><strong>'+usd(p.spend)))
      assert.doesNotMatch(level,/Holds/)
      for(const [i,n] of amounts(p).entries())assert.ok([early,later,level][i].includes('Base ceiling</span><strong>'+usd(n)+'</strong>'))
      assert.equal(snapshot(p),saved)
    }
  }finally{globalThis.setTimeout=timer}
})
test('single-phase screen finishes, reopens from cache, and cancels stale computations',()=>{
  const pending=[],timer=globalThis.setTimeout
  globalThis.setTimeout=fn=>pending.push(fn)
  try{

    for(const transition of [708,720]){
      const p={...simple,transition},x=project(p),root=make()
      renderLimits(root,p,x)
      root['.limit-grid'].isConnected=false
      while(pending.length)pending.shift()()
      assert.doesNotMatch(root['[role=status]'].textContent,/8 paths checked/)
      for(let i=0;i<2;i++){
        const next=make()
        renderLimits(next,p,x)
        if(i)assert.equal(pending.length,0)
        while(pending.length)pending.shift()()
        assert.match(next['[role=status]'].textContent,/8 paths checked/)
        assert.match(next['.limit-grid'].innerHTML,/No months in this phase/)
        assert.match(next['.limit-grid'].innerHTML,/\$1,000/)
      }
    }
  }finally{globalThis.setTimeout=timer}
})

import {spendingHighlights} from '../src/overview.js'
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
