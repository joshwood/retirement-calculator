import {validate,upgradePrevious} from './validate.js'
import {migrate} from './legacy.js'
export function download(data,name,type){
  const a=document.createElement('a'),url=URL.createObjectURL(new Blob([data],{type}))
  a.href=url
  a.download=name
  a.click()
  setTimeout(()=>URL.revokeObjectURL(url),10000)
}
// Keep manual plans readable by v4. A v5 plan must actually carry a
// calculated series, so a partial export cannot silently become manual.
const versionOf=p=>p.accounts.some(a=>Object.hasOwn(a,'series'))?5:4
export const snapshot=p=>JSON.stringify({format:'retirement-calculator',version:versionOf(p),plan:p},null,2)
export function parsePlan(text){
  let obj
  try{obj=JSON.parse(text)}catch{throw new Error('Choose a valid planner JSON file.')}
  if(obj?.format==='retirement-calculator'&&Object.hasOwn(obj,'format')&&Object.hasOwn(obj,'version')){
    if(obj.version===1)return migrate(obj)
    if(Object.keys(obj).length===3&&Object.hasOwn(obj,'plan')){
      if(obj.version===2||obj.version===3){
        const plan=upgradePrevious(obj.plan,obj.version),notes=[]
        if(obj.version===2)notes.push('Your original spending policy applies throughout retirement. Enable separate targets in Spending to change it.')
        if(plan.accounts.some(a=>a.type==='brokerage'&&a.yield))notes.push('Brokerage yield keeps its original 100% qualified dividend treatment. You can change the mix in Accounts.')
        if(plan.birth.endsWith('-01')||plan.filing==='joint')notes.push('If a birthday falls on January 1, check the tax settings on Timeline.')
        if(plan.strategy==='magi')notes.push('MAGI planning now covers the full year of any pre-65 retirement months. Withdrawal amounts may change.')
        return {plan,notes}
      }
      if(obj.version===4||obj.version===5){
        const plan=validate(obj.plan)
        if(obj.version!==versionOf(plan))throw new Error('The file version does not match its SEPP schedules.')
        return {plan,notes:[]}
      }
    }
  }
  throw new Error('This file is not a supported planner export.')
}
const cell=value=>typeof value==='number'?value.toFixed(2):'"'+String(value??'').replaceAll('"','""')+'"'
const fields='opening salary contributions growth pension ss other interest paidInterest dividends paidDividends withdrawals rmd sepp bufferDraw base health extras spending taxes saved gap seppGap rmdGap balance accessible buffer ordinaryYield qualifiedYield returnedBasis excessROC'.split(' ')
const accountFields='opening contribution interest dividends growth draw rmd sepp balance accessible ordinaryYield qualifiedYield returnedBasis excessROC endingBasis'.split(' ')
const seppFields=[...accountFields,'seppMethod','seppValuation','seppFactor','seppAnnual','seppDue','seppGap','seppDepleted']
const taxFields='agi magi taxableSS taxable deduction federal stateTax niit total'.split(' ')
export function csv(p,x,annual){
  const columns=p.accounts.map(a=>a.type==='sepp'?seppFields:accountFields)
  const stages=new Map()
  if(annual)for(const r of x.months){
    if(!stages.has(r.year))stages.set(r.year,new Set())
    stages.get(r.year).add(r.stage)
  }
  const labels=['Period','Age (years)','Months retired',...fields,'Guardrail change','Guardrail rate (%)',...(annual?[...taxFields,'interestTax']:[]),
    ...p.accounts.flatMap((a,i)=>columns[i].map(k=>'Account '+a.name+' / '+k)),
    ...p.incomes.map(i=>'Income / '+i.name),...p.expenses.map(i=>'Expense / '+i.name),'Spending phase']
  const data=(annual?x.years:x.months).map(r=>[String(annual?r.year:r.date),r.age,r.retired,...fields.map(k=>r[k]),r.guard?.change,r.guard?.rate,
    ...(annual?[...taxFields.map(k=>r.tax[k]),r.interestTax]:[]),
    ...r.accounts.flatMap((a,i)=>columns[i].map(k=>k==='seppFactor'&&a[k]!=null?String(a[k]):a[k])),
    ...r.incomes,...r.expenses,annual?[...stages.get(r.year)].join(' + '):r.stage])
  return [labels,...data].map(row=>row.map(cell).join(',')).join('\r\n')
}
