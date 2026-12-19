import {validate} from './validate.js'
import {migrate} from './legacy.js'
export function download(data,name,type){
  const a=document.createElement('a'),url=URL.createObjectURL(new Blob([data],{type}))
  a.href=url
  a.download=name
  a.click()
  setTimeout(()=>URL.revokeObjectURL(url),10000)
}
export const snapshot=p=>JSON.stringify({format:'retirement-calculator',version:2,plan:p},null,2)
export function parsePlan(text){
  let obj
  try{obj=JSON.parse(text)}catch{throw new Error('Choose a valid planner JSON file.')}
  if(obj?.format==='retirement-calculator'){
    if(obj.version===1)return migrate(obj)
    if(obj.version===2&&Object.keys(obj).length===3&&Object.hasOwn(obj,'plan'))return {plan:validate(obj.plan),notes:[]}
  }
  throw new Error('This file is not a supported planner export.')
}
const cell=value=>typeof value==='number'?value.toFixed(2):'"'+String(value??'').replaceAll('"','""')+'"'
const fields='opening salary contributions growth pension ss other interest paidInterest dividends paidDividends withdrawals rmd sepp bufferDraw base health extras spending taxes saved gap seppGap rmdGap balance accessible buffer'.split(' ')
const accountFields='opening contribution interest dividends growth draw rmd sepp balance accessible'.split(' ')
const taxFields='agi magi taxableSS taxable deduction federal stateTax niit total'.split(' ')
export function csv(p,x,annual){
  const labels=['Period','Age (years)','Months retired',...fields,'Guardrail change','Guardrail rate (%)',...(annual?[...taxFields,'interestTax']:[]),
    ...p.accounts.flatMap(a=>accountFields.map(k=>'Account '+a.name+' / '+k)),
    ...p.incomes.map(i=>'Income / '+i.name),...p.expenses.map(i=>'Expense / '+i.name)]
  const data=(annual?x.years:x.months).map(r=>[String(annual?r.year:r.date),r.age,r.retired,...fields.map(k=>r[k]),r.guard?.change,r.guard?.rate,
    ...(annual?[...taxFields.map(k=>r.tax[k]),r.interestTax]:[]),...r.accounts.flatMap(a=>accountFields.map(k=>a[k])),...r.incomes,...r.expenses])
  return [labels,...data].map(row=>row.map(cell).join(',')).join('\r\n')
}
