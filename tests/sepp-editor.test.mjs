import test from 'node:test'
import assert from 'node:assert/strict'
import {account,plan} from '../src/model.js'
import {renderEditor} from '../src/editor.js'
import {validate} from '../src/validate.js'

const linked={...account,name:'Bridge <IRA>',type:'sepp',balance:298000,growth:0,yield:0,sepp:10000,
  series:{method:'amortization',table:'single',rate:0,birthMonth:'1970-01',beneficiaryBirthMonth:'',
    firstPaymentMonth:'2027-04',birthDay:0,firstDay:8,valuation:298000,valuationDate:'2026-12-31',
    suppliedRates:[],allowAssumption:false,frequency:'quarterly',firstYear:'prorated',switchYear:2029}}
const manual={...account,type:'sepp',name:'Manual IRA',sepp:12000}
const sample=validate({...plan,birth:'1970-01',retire:'2027-08',accounts:[
  {...account,type:'ira',name:'Regular IRA'},linked,manual]})

// Exercise the actual draft and submit handlers without a browser dependency.
function editor(page,p=sample) {
  const handlers={}, planner={}, root={dataset:{},replaceChildren(){}}
  const form={
    addEventListener:(event,handler)=>{handlers[event]=handler},
    setAttribute(){},querySelector:()=>({focus(){}}),
    querySelectorAll:selector=>selector==='[data-sepp-index]'?[planner]:[]
  }
  const previous=globalThis.document
  globalThis.document={createElement:()=>form}
  let applied
  try{renderEditor(root,page,p,next=>{applied=validate(next)})}
  finally{
    if(previous)globalThis.document=previous
    else delete globalThis.document
  }
  return {
    form,planner,
    click(editAction,index){
      const button={dataset:{editAction},closest:()=>({dataset:{index}})}
      handlers.click({target:{closest:()=>button}})
    },
    submit(){handlers.submit({preventDefault(){}});return applied}
  }
}

test('each eligible IRA opens its own planner and calculated fields are protected',()=>{
  const {innerHTML:html}=editor('accounts').form
  for(const index of [0,1,2])assert.match(html,new RegExp('data-nav="sepp" data-sepp-index="'+index+'"'))
  assert.match(html,/Review SEPP for Bridge &lt;IRA&gt;/)
  assert.doesNotMatch(html,/<IRA>|data-field="accounts\.1\.(type|balance|sepp|contribution)"/)
  assert.match(html,/data-field="accounts\.2\.sepp"/)
  for(const label of ['Fixed amortization','$10,000.00','quarterly','2027-04-08','2032-04-08','2029']){
    assert.ok(html.includes(label))
  }
})

test('removing a calculated SEPP is reversible in the draft and keeps the IRA funded',()=>{
  const session=editor('accounts')
  session.click('unlink',1)
  assert.equal(session.planner.disabled,true)
  assert.match(session.form.innerHTML,/data-field="accounts\.1\.balance"/)
  session.click('discard')
  assert.equal(session.planner.disabled,false)
  assert.equal(session.submit(),undefined)
  session.click('unlink',1)
  const {series,...rest}=linked
  assert.deepEqual(session.submit().accounts[1],{...rest,type:'ira',sepp:0})
  assert.equal(sample.accounts[1].series.method,'amortization')
})

test('RMD accounts describe yearly recalculation without displaying a fixed rate',()=>{
  const rmd={...linked,series:{...linked.series,method:'rmd',rate:null,switchYear:0}}
  const html=editor('accounts',validate({...sample,accounts:[rmd]})).form.innerHTML
  assert.match(html,/Payments recalculate each year/)
  assert.doesNotMatch(html,/Single life · [\d.]+%|Switches to|data-edit-action="copy"/)
})

test('timeline separates retirement-driven payments from independent dates and flags conflicts',()=>{
  const p={...sample,accounts:[linked],retire:'2031-01'}
  const html=editor('timeline',p).form.innerHTML
  assert.match(html,/Bridge &lt;IRA&gt; · Apr 2027/)
  assert.doesNotMatch(html,/Manual SEPP/)
  assert.match(editor('timeline').form.innerHTML,/Manual SEPP payments start at retirement/)
  assert.match(editor('timeline',{...p,start:'2028-01'}).form.innerHTML,/within the projection/)
  assert.match(editor('rules',p).form.innerHTML,/other draws from May 2032/)
})
