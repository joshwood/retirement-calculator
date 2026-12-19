import test from 'node:test'
import assert from 'node:assert/strict'
import {reviewLegacy} from '../src/review.js'
import {parsePlan,snapshot} from '../src/files.js'

function example(type='401(k) / 403(b)'){
  return {format:'retirement-calculator',version:1,household:1,savingsYears:30,
    accounts:[{id:'example-retirement',name:'Retirement savings',type,balance:50000,
      monthlyContribution:500,priceGrowth:4,incomeYield:2}],
    access:{'example-retirement':{taxableBasis:null,rothBasis:0,rothFirstYear:null,separationDate:'',rule55:false,planAllows:false,priorYearBalance:null}},
    plan:{startYear:2026,birthDate:'1986-01-01',retirementAgeMonths:780,years:50,salary:80000,
      spending:40000,inflation:2.5,mode:'spending',withdrawalPercent:4,filing:'single',strategy:'spending',
      magiTarget:60000,magiAddbacks:0,income:{socialSecurityMonthly:0,socialSecurityStart:'2053-01-01',
        socialSecurityCola:0,taxExemptInterest:0,separateLivedTogether:true,rmdEnabled:true,rmd1959Age:73,
        sepp:{enabled:false,accountId:'',firstPayment:'2026-01-01',method:'verified',annualPayment:20000,rate:4,acknowledged:false}}}}
}
// Restrict the fake to the three DOM operations the review form uses.
function submit(src,answers={}){
  const original=globalThis.FormData
  globalThis.FormData=class{constructor(){return Object.entries(answers)}}
  const error={},form={querySelector:k=>k==='[role=alert]'?error:{}}
  const root={insertAdjacentHTML(_,text){this.html=text},querySelector:()=>form}
  try{
    let result
    reviewLegacy(root,JSON.stringify(src),value=>{result=value})
    form.onchange()
    form.onsubmit({preventDefault(){}})
    return {result,html:root.html,error:error.textContent}
  }finally{globalThis.FormData=original}
}

test('old factory employer plan needs specific authorization or explicit exclusion',()=>{
  const src=example()
  assert.throws(()=>parsePlan(JSON.stringify(src)),/permission/)
  assert.equal(submit(src).result,undefined)
  assert.equal(submit(src,{a0work:'rule55'}).result,undefined)
  const {plan,notes}=submit(src,{a0work:'normal'}).result
  assert.equal(plan.accounts[0].balance,50000)
  assert.equal(plan.accounts[0].contribution,500)
  assert.equal(plan.accounts[0].rule55,false)
  assert.equal(plan.accounts[0].type,'work')
  assert.ok(notes[0].includes('permission')||notes[0].includes('permitted'))
  assert.deepEqual(parsePlan(snapshot(plan)).plan,plan)
  const excluded=submit(src,{a0omit:'yes'}).result
  assert.equal(excluded.plan.accounts.length,0)
  assert.match(excluded.notes[0],/Excluded Retirement savings/)
  assert.deepEqual(src,example())
})
test('old locked brokerage and Other assets need basis or assignment',()=>{
  const src=example('Taxable brokerage')
  assert.equal(submit(src).result,undefined)
  assert.equal(submit(src,{a0basis:'0'}).result.plan.accounts[0].basis,0)
  src.accounts[0].type='Other'
  assert.equal(submit(src,{a0type:'Taxable brokerage'}).result,undefined)
  assert.equal(submit(src,{a0type:'Taxable brokerage',a0basis:'41000'}).result.plan.accounts[0].basis,41000)
  const a=submit(src,{a0type:'Savings / cash',a0apr:'4.5'}).result.plan.accounts[0]
  assert.equal(a.type,'cash')
  assert.equal(a.growth,0)
  assert.equal(a.yield,4.5)
})
test('unsupported assumptions require separate decisions',()=>{
  const src=example('Traditional IRA')
  Object.assign(src.plan,{filing:'head',magiAddbacks:1200,withdrawalPercent:40,mode:'percent'})
  Object.assign(src.plan.income,{taxExemptInterest:3000,rmdEnabled:false})
  const answers={filing:'single',addbacks:'confirm',exempt:'confirm',rate:'8',a0rmd:'confirm'}
  for(const key of Object.keys(answers))assert.equal(submit(src,{...answers,[key]:''}).result,undefined)
  const {plan,notes}=submit(src,answers).result
  assert.equal(plan.filing,'single')
  assert.equal(plan.percent,8)
  assert.equal(plan.laterPercent,8)
  assert.ok(notes.some(note=>note.includes('automatic distributions')))
})
test('recalculated SEPP cannot auto-convert to fixed payments',()=>{
  const src=example('Traditional IRA')
  src.accounts[0].monthlyContribution=0
  Object.assign(src.plan,{birthDate:'1973-07-01',retirementAgeMonths:630})
  Object.assign(src.plan.income.sepp,{accountId:'example-retirement',enabled:true,method:'rmd',acknowledged:true})
  assert.equal(submit(src,{a0sepp:'fixed'}).result,undefined)
  const p=submit(src,{a0sepp:'fixed',a0payment:'3700'}).result.plan
  assert.equal(p.accounts[0].sepp,3700)
  assert.equal(p.accounts[0].type,'sepp')
  assert.equal(submit(src,{a0sepp:'ordinary'}).result.plan.accounts[0].type,'ira')
})
test('invalid files cannot enter review and untrusted labels render as plain text',()=>{
  for(const change of [
    s=>s.version=2,s=>s.accounts[0].type='constructor',s=>s.access.extra={},
    s=>s.plan.filing='prototype',s=>s.plan.birthDate='1986-02-31',
    s=>s.plan.magiAddbacks='0',s=>s.plan.magiAddbacks=-1,s=>s.accounts[0].balance=-500,
    s=>s.access['example-retirement'].rule55='yes',s=>s.plan.secret='bad']){
    const src=example();change(src)
    assert.throws(()=>submit(src,{a0omit:'yes'}))
  }
  const src=example()
  src.accounts[0].name='<img src=x>'
  assert.doesNotMatch(submit(src).html,/<img/)
  assert.match(submit(src).html,/&lt;img/)
})
