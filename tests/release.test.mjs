import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,readdirSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {Script} from 'node:vm'
import {examples,blank} from '../src/examples.js'
import {project} from '../src/engine.js'
import {solveSpending} from '../src/analysis.js'
import {amortized} from '../src/sepp.js'
import {printGuide} from '../src/guide.js'
import {snapshot,parsePlan,csv} from '../src/files.js'
import {account} from '../src/model.js'

test('current file round trips with no result history or example data',()=>{
  for(const {plan} of examples){
    const text=snapshot(plan)
    assert.deepEqual(parsePlan(text).plan,plan)
    assert.deepEqual(Object.keys(JSON.parse(text)),['format','version','plan'])
  }
  assert.throws(()=>parsePlan('{"version":2}'))
  assert.throws(()=>parsePlan(snapshot({...blank,accounts:[{...account,unknown:0}]})))
})
test('annual, monthly and printed reports handle complex plans and hostile labels',()=>{
  const p=structuredClone(examples[1].plan)
  p.accounts[0].name='Reserve "A" <img src=x>'
  const x=project(p),html=printGuide(p,x)
  assert.ok(!html.includes('<img'))
  assert.ok(html.includes('&lt;img src=x&gt;'))
  assert.ok(html.includes('Annual withdrawal instructions'))
  assert.ok(html.includes(String(x.years.at(-1).year)))
  for(const annual of [true,false]){
    const text=csv(p,x,annual),lines=text.split('\r\n')
    assert.equal(lines.length,(annual?x.years:x.months).length+1)
    assert.ok(lines[0].includes('Reserve ""A""'))
    for(const row of lines.slice(1))assert.equal(row.split(',').length,lines[0].split(',').length)
    assert.doesNotMatch(text,/NaN|undefined|Infinity/)
  }
})
test('early access excludes principal floor and shows opening regular Roth contributions',()=>{
  const p=examples[0].plan, first=project(p).months.find(m=>m.retired)
  assert.equal(first.accounts[0].openingAccess,90000)
  assert.equal(first.accounts[2].openingAccess,0)
  assert.equal(first.accounts[3].openingAccess,108000)
})
test('spending search meets legacy constraint and refuses impossible target',()=>{
  const p={...blank,retire:'2027-01',birth:'1967-01',endAge:61,accounts:[{...account,type:'cash',balance:120000,yield:0}]}
  assert.equal(solveSpending(p,{},12000),9000)
  assert.equal(solveSpending(p,{},120001),null)
})
test('IRS fixed amortization example and reciprocal goal',()=>{
  const ex=amortized(50,400000,4,21102)
  assert.equal(Math.round(ex.payment),21102)
  assert.ok(Math.abs(ex.principal-400000)<10)
  assert.equal(amortized(53,334000,0,10000).payment,10000)
  assert.throws(()=>amortized(53,334000,8,0))
})
test('no runtime storage or API clients and export actions are wired',()=>{
  const js=readdirSync('src',{recursive:true}).filter(k=>k.endsWith('.js')).map(k=>readFileSync('src/'+k,'utf8')).join('\n')
  assert.doesNotMatch(js,/\b(localStorage|sessionStorage|indexedDB|XMLHttpRequest|sendBeacon|WebSocket|postMessage|EventSource|serviceWorker|document\.cookie|fetch\s*\(|eval\s*\()/)
  for(const action of ['print','monthly','annual','offline','json','import'])assert.ok(js.includes("case '"+action+"':"))
})
test('for each example and every monthly record, funds used and end balances reconcile',()=>{
  for(const {plan} of examples){
    for(const r of project(plan).months){
      const receipts=r.pension+r.ss+r.other+r.paidInterest+r.paidDividends+r.withdrawals
      assert.ok(Math.abs(receipts+r.gap-r.spending-r.taxes-r.saved)<.001)
      const ending=r.opening+r.contributions+r.growth+r.interest+r.dividends+r.pension+r.ss+r.other-r.spending-r.taxes+r.gap
      assert.ok(Math.abs(ending-r.balance)<.001)
      assert.ok(r.accessible<=r.balance+.0001)
    }
  }
})
test('interest attribution holds other income constant, includes retained interest and does not add tax twice',()=>{
  for(const name of ['Spend the interest','Hold the interest']){
    const p=examples.find(e=>e.title===name).plan
    const y=project(p).years[0]
    assert.equal(Math.round(y.interest),4000)
    // 2027 joint age 65 deduction = 33,200 + 3,400 + 12,000.
    // Spent yield leaves $1,000 taxable. Retaining the yield also requires
    // $1,200 of spending and its tax from the IRA, so t=.10*(2200+t).
    const expected=name==='Spend the interest'?100:2200/9
    assert.ok(Math.abs(y.interestTax-expected)<.001)
    assert.ok(Math.abs(y.taxes-y.tax.total)<.001)
  }
})
