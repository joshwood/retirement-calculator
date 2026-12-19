import {test} from 'node:test'
import assert from 'node:assert/strict'
import {plan,account,iso,month} from '../src/model.js'
import {accountHistory,renderBalances} from '../src/balances.js'
import {project} from '../src/engine.js'
import {examples,blank} from '../src/examples.js'

function fixture(values,overrides={}){
  const p={...plan,start:'2027-01',retire:'2027-01',birth:'1968-01',
    accounts:[{...account,balance:values[0],...overrides}]}
  const x={months:values.slice(1).map((balance,i)=>({
    date:iso(month(p.start)+i),retired:1,buffer:0,saved:0,bufferDraw:0,
    accounts:[{opening:values[i],openingAccess:values[i],balance,accessible:balance,
      contribution:Math.max(0,balance-values[i]),growth:0,interest:0,dividends:0,draw:Math.max(0,values[i]-balance)}]}))}
  return {p,x,history:accountHistory(p,x).accounts[0]}
}

test('a monthly low survives a full recovery and a higher subsequent peak',()=>{
  const {history:a}=fixture([100,70,10,110,200,195])
  assert.equal(a.peak,4)
  assert.equal(a.low,2)
  assert.equal(a.fall,2)
  assert.equal(a.decline,90)
  assert.deepEqual(a.event,['Near zero',2,'near'])
  assert.deepEqual(a.data.map(d=>d.relative),[100,70,10,100,100,97.5])
})

test('pre-funding zeroes do not trigger a depletion or produce a misleading ratio',()=>{
  const {history:never}=fixture([0,0,0])
  assert.equal(never.decline,null)
  assert.equal(never.low,null)
  assert.equal(never.peak,null)
  assert.deepEqual(never.event,['Unfunded',null,'idle'])
  const {history:built}=fixture([0,0,100,200,50])
  assert.deepEqual(built.data.map(d=>d.relative),[null,null,100,100,25])
  assert.equal(built.low,4)
  assert.equal(built.decline,75)
  const {history:drained}=fixture([0,60,45,0,250,0])
  assert.equal(drained.low,3)
  assert.deepEqual(drained.event,['Depleted',3,'empty'])
  assert.equal(drained.decline,100)
})

test('a protected balance is distinct from depletion and an IRA lock',()=>{
  const p={...blank,retire:'2027-01',endAge:53,spend:500,accounts:[
    {...account,type:'cash',name:'Reserve',floor:2000,yield:0,balance:3000},
    {...account,type:'ira',name:'Locked IRA',growth:0,yield:0,balance:50000}]}
  const x=project(p),[reserve,locked]=accountHistory(p,x).accounts
  assert.deepEqual(reserve.event,['At floor',2,'floor'])
  assert.equal(reserve.data[2].balance,2000)
  assert.equal(reserve.data[2].accessible,0)
  assert.equal(locked.data[0].accessible,0)
  assert.equal(locked.data[0].balance,50000)
  assert.equal(locked.decline,0)
  assert.equal(locked.event[2],'ok')
  assert.ok(x.firstGap)
})

test('periods slice exactly at the selected month and preserve the next opening',()=>{
  const {p,x}=fixture([100,80,40,0,0,0,0,0,0,0])
  const early=accountHistory(p,x,'early'),later=accountHistory(p,x,'later')
  assert.equal(early.rows.length,6)
  assert.equal(later.rows[0].date,'2027-07')
  assert.equal(later.accounts[0].event[0],'Already empty')
  const changed={...p,split:true,transition:59*12+2}
  assert.equal(accountHistory(changed,x,'early').rows.length,2)
  const after=accountHistory(changed,x,'later')
  assert.equal(after.rows[0].date,'2027-03')
  assert.equal(after.accounts[0].data[0].balance,40)
  assert.equal(after.accounts[0].event[1],1)
  assert.deepEqual(accountHistory({...p,birth:'1960-01'},x,'early'),{rows:[],accounts:[]})
})

test('monthly balances reconcile through earnings, payouts, deposits, distributions and surplus recycling',()=>{
  for(const {plan:p} of examples){
    const x=project(p)
    const {rows,accounts}=accountHistory(p,x)
    for(const [i,r] of rows.entries()){
      let total=0,access=0
      for(const a of accounts){
        const d=a.data[i+1]
        assert.ok(Math.abs(d.opening+d.contribution+d.earnings-d.paid-d.draw-d.balance)<.006)
        assert.ok(Math.abs(d.opening-a.data[i].balance)<.006)
        total+=d.balance
        access+=d.accessible
      }
      assert.ok(Math.abs(r.balance-total)<.01)
      assert.ok(Math.abs(r.accessible-access)<.01)
    }
  }
})

test('a completely blank plan offers the account editor',()=>{
  const root={innerHTML:''}
  renderBalances(root,blank,project(blank))
  assert.match(root.innerHTML,/data-nav="accounts"/)
})
