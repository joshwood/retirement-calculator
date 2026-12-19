import test from 'node:test'
import assert from 'node:assert/strict'
import {account,plan,month,expense} from '../src/model.js'
import {examples} from '../src/examples.js'
import {project} from '../src/engine.js'
import {fundingByPhase,runAssessment,runPhaseLimit,spendingPeriods} from '../src/budgets.js'
import {renderLimits} from '../src/limits.js'
const finish=it=>{
  let result
  do{result=it.next()}while(!result.done)
  return result.value
}
const summarize=p=>finish(runAssessment(p,project(p)))
const demo=examples.find(e=>e.title==='Cash bridge, later shortfall').plan
const cash={...account,name:'Reserve',type:'cash',growth:0,yield:0,balance:12000}
const simple={...plan,birth:'1968-01',start:'2027-01',retire:'2027-01',salary:0,endAge:60,
  spend:500,laterSpend:1000,split:true,health:0,medicare:0,inflation:0,accounts:[cash]}

test('a zero-interest bridge is funded in all eight paths even when the lifetime early search fails',()=>{
  const rows=summarize(demo),shock=rows.at(-1)
  assert.equal(rows.length,8)
  assert.ok(rows.every(r=>!r.issues.early))
  assert.equal(rows.filter(r=>r.issues.later).length,3)
  assert.equal(shock.issues.later.date,'2054-05')
  assert.equal(Math.round(shock.issues.later.gap),5765)
  assert.equal(shock.phase.early.amount,4900)
  assert.equal(shock.phase.later.amount,4064)
  assert.equal(shock.lifetime.early.amount,null)
  assert.equal(shock.lifetime.early.failed,'2061-11')
  assert.equal(shock.lifetime.early.issue.phase,'later')
  const original=project(demo,shock.options)
  const early=original.months.filter(m=>m.stage==='early')
  assert.equal(early.length,60)
  assert.equal(early.at(-1).accounts[0].balance.toFixed(2),'55151.76')
  assert.ok(early.every(m=>m.accounts[1].draw===0))
  const years=Array.from({length:5},(_,i)=>1.01**i).reduce((a,b)=>a+b)
  assert.equal(Math.floor(300000/(12*years)),shock.phase.early.amount)
  assert.equal((4901*12*years-300000).toFixed(2),'0.31')
  const lower=summarize({...demo,laterSpend:4000}).at(-1)
  assert.equal(lower.phase.early.amount,shock.phase.early.amount)
  assert.equal(lower.phase.later.amount,shock.phase.later.amount)
  assert.equal(lower.issues.later,null)
  assert.equal(lower.lifetime.early.amount,4274)
})
test('an IRA lock can cause only an early gap even with enough lifetime assets',()=>{
  const p={...simple,accounts:[{...cash,type:'ira'}]}
  const base=summarize(p)[0]
  assert.equal(base.issues.early.date,'2027-01')
  assert.equal(base.issues.early.locked,12000)
  assert.equal(base.issues.later,null)
  assert.equal(base.phase.early.amount,0)
  assert.equal(base.phase.later.amount,2000)
  assert.equal(base.lifetime.later.issue.phase,'early')
})
test('dollar ceilings preserve floors, stage-specific bills, and the actual timing of later needs',()=>{
  const p={...simple,accounts:[{...cash,floor:1200}],expenses:[{...expense,amount:600,start:'2027-06',end:'2027-06'}]}
  const base=summarize(p)[0]
  assert.equal(base.phase.early.amount,1700)
  assert.equal(base.phase.later.amount,1200)
  assert.equal(base.lifetime.early.amount,700)
  assert.equal(base.lifetime.later.amount,1200)
  assert.equal(base.lifetime.level.amount,850)
  const impossible=summarize({...p,health:2000})[0]
  assert.equal(impossible.phase.early.amount,null)
  assert.equal(impossible.phase.early.issue.phase,'early')
  assert.equal(impossible.issues.early.locked,1200)
})
test('missed required payments are diagnosed even when cash covers spending',()=>{
  const p={...simple,accounts:[cash,{...cash,name:'Dedicated',type:'sepp',balance:600,sepp:1200}]}
  const base=summarize(p)[0]
  assert.equal(base.issues.early,null)
  assert.equal(base.issues.later.date,'2027-07')
  assert.equal(base.issues.later.sepp,100)
  assert.equal(base.issues.later.gap,0)
  assert.equal(base.phase.later.issue.sepp,100)
  assert.equal(base.lifetime.early.issue.phase,'later')
})
test('a working-period shortfall stays separate from retirement',()=>{
  const p={...simple,retire:'2027-02',accounts:[{...cash,type:'ira'}],spend:0}
  const x=project(p)
  x.months[0].gap=25
  const gaps=fundingByPhase(p,x)
  assert.equal(gaps.working.date,'2027-01')
  assert.equal(gaps.early,null)
  assert.equal(gaps.later,null)
})
test('later capacity preserves actual dynamic early spending through an off-anniversary transition',()=>{
  for(const mode of ['percent','guardrails']){
    const p={...simple,endAge:62,transition:725,inflation:3,spend:400,mode,percent:10,accounts:[{...cash,balance:50000}]}
    const x=project(p),later=spendingPeriods(p,x)[1]
    const options={inflationShift:1}
    const original=project(p,options)
    const {amount}=finish(runPhaseLimit(p,options,later))
    for(const n of [amount,amount+1]){
      const test=project(p,{...options,phaseTrial:{from:month(later.from),until:month(later.to)+1,amount:n}})
      assert.deepEqual(test.months.slice(0,17),original.months.slice(0,17))
      assert.equal(test.months[17].base,n*1.04)
      assert.equal(test.months.some(r=>r.gap>.005),n>amount)
    }
  }
})
test('scenario selection separates planned gaps from zero-budget trial dates without changing plan',()=>{
  const previous=globalThis.setTimeout,pending=[]
  globalThis.setTimeout=fn=>pending.push(fn)
  const p=structuredClone(demo)
  const root={'.phase-grid':{},'.limit-grid':{isConnected:true},'.scope-description':{},select:{value:'-1'},tbody:{},'[role=status]':{},querySelector(k){return this[k]}}
  try{
    renderLimits(root,p,project(p))
    while(pending.length)pending.shift()()
    const phases=root['.phase-grid'],life=root['.limit-grid']
    assert.match(phases.innerHTML,/Funded 8 of 8/)
    assert.match(phases.innerHTML,/Gap in 3 of 8/)
    assert.match(phases.innerHTML,/May 2054/)
    assert.doesNotMatch(phases.innerHTML,/Nov 2061/)
    assert.match(life.innerHTML,/fixed later budget runs short in Nov 2061/)
    assert.doesNotMatch(root.tbody.innerHTML+life.innerHTML,/No fit/)
    root.select.value='7'
    root.select.onchange()
    assert.match(phases.innerHTML,/Fully funded/)
    assert.match(phases.innerHTML,/Underfunded/)
    assert.ok(phases.innerHTML.includes('$4,900')&&phases.innerHTML.includes('$4,064')&&phases.innerHTML.includes('$936'))
    root.select.value='0'
    root.select.onchange()
    assert.doesNotMatch(phases.innerHTML,/Underfunded/)
    assert.deepEqual(p,demo)
  }finally{globalThis.setTimeout=previous}
})
