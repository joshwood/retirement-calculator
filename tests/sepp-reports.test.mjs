import {test} from 'node:test'
import assert from 'node:assert/strict'
import {account,plan} from '../src/model.js'
import {validate,seriesQuote} from '../src/validate.js'
import {project} from '../src/engine.js'
import {renderGuide,renderTaxes,printGuide,seppSchedules} from '../src/guide.js'
import {renderCompare} from '../src/analysis.js'
import {status} from '../src/overview.js'

const base={...plan,birth:'1970-01',retire:'2027-07',salary:0,health:0,spend:0,endAge:63}
const ira={...account,type:'sepp',name:'Manual',balance:298000,sepp:12000,growth:0,yield:0,basis:0}
function dedicated(name,settings={}){
  const series={method:'amortization',table:'single',birthMonth:base.birth,beneficiaryBirthMonth:'',
    firstPaymentMonth:'2027-04',rate:0,suppliedRates:[],allowAssumption:false,valuation:ira.balance,
    frequency:'quarterly',switchYear:0,firstYear:'prorated',birthDay:0,firstDay:18,
    valuationDate:'2026-12-31',...settings}
  return {...ira,name,series,sepp:Math.round(seriesQuote(series).payment*100)/100}
}
const view=()=>({querySelector:()=>({}),querySelectorAll:()=>[]})

test('year and month guides keep per-IRA timing, including working months and a switch to RMD',()=>{
  const p=validate({...base,accounts:[ira,dedicated('Bridge <A>',{switchYear:2029})]})
  const x=project(p),root=view()
  renderGuide(root,p,x,'2027-04')
  assert.match(root.innerHTML,/Manual fixed amount · \$12,000.00 per full year/)
  assert.match(root.innerHTML,/Bridge &lt;A&gt; · 2027/)
  assert.match(root.innerHTML,/2027-04-18 · Modeled release 2032-04-18 · Other draws from May 2032/)
  assert.match(root.innerHTML,/g-active"><th scope="row"><button class="g-link" data-open-period="2027-04">Apr.*\$2,500.00/)
  assert.match(root.innerHTML,/Active months<\/th><td>\$7,500.00<\/td><td>\$7,500.00/)
  assert.doesNotMatch(root.innerHTML,/\$22,000 per full year|<A>/)
  renderGuide(root,p,x,2029)
  assert.match(root.innerHTML,/switches to the SEPP RMD method/)
  assert.match(root.innerHTML,/RMD method · \$10,017.86 per full year.*\$280,500.00 valuation · Factor 28/)
  renderTaxes(root,p,x)
  assert.match(root.innerHTML,/SEPP portion of pretax withdrawals<\/dt><dd>\$13,500.00/)
})

test('Early access, print and comparison show independent methods and annual balances',()=>{
  const p=validate({...base,accounts:[dedicated('Joint "A"',{method:'annuitization',table:'joint',
    beneficiaryBirthMonth:'1973-09',rate:5}),dedicated('Variable',{method:'rmd',rate:null})]})
  const x=project(p),html=seppSchedules(p,x)
  assert.match(html,/Fixed annuitization · 5% · Joint and last survivor · Beneficiary born Sep 1973/)
  assert.match(html,/data-guide="2028">2028<\/button><small>RMD method<\/small>.*\$290,500.*28.9/)
  const print=printGuide(p,x)
  assert.match(print,/72\(t\) payment schedules/)
  assert.match(print,/Joint &quot;A&quot;/)
  assert.match(print,/2032<small>RMD method/)
  assert.doesNotMatch(print,/data-guide|<button|NaN|Infinity|undefined/)
  const root=view()
  renderCompare(root,p,x,{...base,endAge:64,accounts:[ira]})
  assert.match(root.innerHTML,/SEPP accounts.*Fixed annuitization.*RMD method.*manually entered/)
  assert.match(root.innerHTML,/SEPP due \/ paid.*\$60,000 \/ \$60,000/)
})

test('reports distinguish depletion, payment shortfall and uncovered spending',()=>{
  const p=validate({...base,retire:base.start,accounts:[dedicated('Variable',{method:'rmd',rate:null,
    firstPaymentMonth:base.start,frequency:'annual'})]})
  const x=project(p,{shock:-100})
  assert.match(status(p,x),/SEPP depletion/)
  assert.match(printGuide(p,x),/Projected depletion in Jan 2027/)
  assert.doesNotMatch(printGuide(p,x),/First payment shortfall/)
  const fixed=validate({...p,accounts:[dedicated('Fixed',{firstPaymentMonth:base.start})]})
  const y=project(fixed,{shock:-100}),root=view()
  renderTaxes(root,fixed,y)
  assert.match(root.innerHTML,/SEPP portion of pretax withdrawals<\/dt><dd>\$2,500.00/)
  assert.match(root.innerHTML,/SEPP shortfall of \$7,500.00 is excluded from income/)
  const report=printGuide(fixed,y)
  assert.match(report,/No modeled funding gap/)
  assert.match(report,/Projected depletion in Jan 2027 · First payment shortfall in Apr 2027/)
})

test('the release year closes the schedule before any discretionary IRA draws',()=>{
  const p=validate({...base,spend:2000,accounts:[dedicated('Bridge')]})
  const x=project(p)
  const last=x.months.find(m=>m.date==='2032-03').accounts[0]
  assert.equal(last.balance,248000)
  assert.ok(x.years.at(-1).accounts[0].balance<last.balance)
  assert.match(printGuide(p,x),/2032<small>Fixed amortization<\/small>.*\$2,500.00.*\$248,000<\/td><\/tr>/)
})
