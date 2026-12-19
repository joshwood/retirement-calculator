import {read,migrate} from './legacy.js'
import {month,iso} from './model.js'
import {dateLabel,money,esc} from './ui.js'
import {rmdAge} from './tax.js'

// Only the incompatible v1 path uses this worksheet. It never changes the
// selected file or the running plan. Re-run normal migration on a fresh copy
// each time so failed reviews and retries cannot silently alter assumptions.
const work='401(k) / 403(b)',cash='Savings / cash',ira='Traditional IRA'
const broker='Taxable brokerage',roth='Roth IRA'
const labels={head:'Head of household',survivor:'Qualifying surviving spouse',separate:'Married filing separately'}
function check(ok,msg='Invalid version 1 scenario. Choose an original planner export.'){
  if(!ok)throw new Error(msg)
}
function day(s){
  const d=new Date(s+'T00:00:00Z')
  check(/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(+d)&&d.toISOString().slice(0,10)===s)
  return d.getUTCDate()
}
function inspect(text){
  check(typeof text==='string'&&new TextEncoder().encode(text).length<=256*1024)
  const src=JSON.parse(text)
  read(src,true)
  const p=src.plan,i=p.income,sp=i.sepp
  const born=month(p.birthDate),birthDay=day(p.birthDate),birthYear=Math.floor(born/12)
  const start=p.startYear*12, first=born+(birthDay>1?1:0)
  const retire=Math.max(start,first+p.retirementAgeMonths)
  check(start-first>=216&&start-first<=1200&&start+12*p.years-first<=1440)
  check(['joint','single'].includes(p.filing)||Object.hasOwn(labels,p.filing))
  check([p.magiAddbacks,i.taxExemptInterest].every(x=>x>=0&&x<=1e8))
  if(i.socialSecurityMonthly)check(day(i.socialSecurityStart)&&i.socialSecurityStart>=p.birthDate)
  check(src.accounts.filter(a=>a.type===roth).length<=1)
  for(const a of src.accounts){
    check([work,cash,ira,broker,roth,'Other'].includes(a.type)&&a.name.trim()&&a.balance>=0&&a.balance<=1e9)
    check(a.priceGrowth>=-99&&a.priceGrowth<=30&&a.incomeYield>=0&&a.incomeYield<=30)
    const o=src.access[a.id]
    if(a.type===work&&o.separationDate)day(o.separationDate)
  }
  if(sp.enabled){
    check(src.accounts.some(a=>a.id===sp.accountId&&a.type===ira&&!a.monthlyContribution))
    check(sp.acknowledged&&['rmd','amortization','verified'].includes(sp.method))
    check(day(sp.firstPayment)&&month(sp.firstPayment)>=start&&month(sp.firstPayment)<start+12*p.years)
    if(sp.method==='verified')check(sp.annualPayment>0&&sp.annualPayment<=1e8)
    if(sp.method==='amortization')check(sp.rate>=0&&sp.rate<=5)
  }
  return {src,p,i,sp,retire,born,birthDay,birthYear,start}
}
function worksheet(text){
  const {src,p,i,sp,retire,born,birthDay,birthYear,start}=inspect(text)
  const requiredYear=Math.ceil(birthYear+rmdAge(birthYear))
  const issues=[]
  const add=(id,label,apply,props={})=>issues.push({id,label,apply,...props})
  const amount=(min=0,max=1e9)=>({min,max})
  const yes={confirm:'I accept this change'}
  const retireLabel=dateLabel(iso(retire))
  const years=Math.max(p.years,Math.floor((retire-start)/12)+1)
  const reachesRmd=born+12*(p.startYear+years-birthYear)>requiredYear*12
  if(years>p.years){
    check(years<=80,'Retirement falls beyond the 80-year import window. Select an earlier retirement in the original file.')
    add('years','The projection ends before retirement. Extend it through '+(p.startYear+years-1)+' to include '+retireLabel+'.',
      d=>{d.plan.years=years;return 'Extended the projection to include retirement.'},{choices:yes})
  }
  if(Object.hasOwn(labels,p.filing))add('filing',labels[p.filing]+' is unavailable. Choose a proxy for estimates only.',
    (d,v)=>{d.plan.filing=v;return 'Replaced the filing status with a '+v+' estimate.'},
    {choices:{single:'Single',joint:'Married filing jointly'}})
  if(p.magiAddbacks)add('addbacks','Omit '+money(p.magiAddbacks)+' in annual MAGI addbacks. This lowers modeled income.',
    d=>{d.plan.magiAddbacks=0;return 'Excluded previous MAGI addbacks.'},{choices:yes})
  if(i.taxExemptInterest)add('exempt','Omit '+money(i.taxExemptInterest)+' of tax-exempt interest from the benefits and MAGI calculations.',
    d=>{d.plan.income.taxExemptInterest=0;return 'Excluded tax-exempt interest.'},{choices:yes})
  if(p.strategy==='magi'&&!p.magiTarget)add('magi','The old MAGI target was $0. Enter a positive annual target in dollars.',
    (d,v)=>{d.plan.magiTarget=v;return 'Set the annual MAGI target to '+money(v)+'.'},amount(.01,1e8))
  if(p.withdrawalPercent>30)add('rate','The original '+p.withdrawalPercent+'% rate exceeds the current 30% maximum. Enter a replacement percentage.',
    (d,v)=>{d.plan.withdrawalPercent=v;return 'Changed the withdrawal rate to '+v+'%.'},amount(0,30))
  const adjustment=(1+p.inflation/100)**(Math.floor(retire/12)-p.startYear)
  if(p.spending*adjustment/12>1e9)add('spending','Inflation pushes retirement spending above the current limit. Enter a lower annual amount in start-year dollars.',
    (d,v)=>{d.plan.spending=v;return 'Updated initial annual spending to '+money(v)+'.'},amount(0,Math.floor(12e9/adjustment)))
  for(const [index,a] of src.accounts.entries()){
    const key='a'+index, o=src.access[a.id]
    const choices={}, local=[]
    const offer=(id,label,apply,props={})=>local.push({id:key+id,label,apply,...props})
    if(a.name.length>60||/[\u0000-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069]/u.test(a.name)||/^[=+@-]/.test(a.name.trim())){
      offer('label','Enter a short, spreadsheet-safe label.',(acct,opt,v)=>{acct.name=v;return 'Updated the account label.'},{text:true})
    }
    if(a.type===work&&(!o.planAllows||!o.separationDate||month(o.separationDate)>retire||
      (o.rule55&&+o.separationDate.slice(0,4)<birthYear+55)||month(o.separationDate)>Math.max(start,requiredYear*12))){
      const allow=retire<=Math.max(start,requiredYear*12)
      const reason='The old plan '+(!o.planAllows?'did not confirm access':!o.separationDate?'had no separation date':'used separation on '+o.separationDate)+'. '
      if(allow){
        choices.normal='Confirm access at retirement, age 59½ minimum'
        if(o.rule55&&Math.floor(retire/12)>=birthYear+55)choices.rule55='Confirm access and Rule of 55 eligibility'
      }
      offer('work',reason+(allow?'Confirm plan permission and separation in '+retireLabel+' or exclude this account. This changes access.':'Separation conflicts with the first required payment. This account can only be excluded.'),
        (acct,opt,v)=>{
          Object.assign(opt,{planAllows:true,separationDate:iso(retire)+'-01',rule55:v==='rule55'})
          return 'Assumed permitted distributions after separation in '+retireLabel+(opt.rule55?' with the Rule of 55.':' without the Rule of 55.')
        },{choices})
    }
    if(a.type===broker&&o.taxableBasis===null)offer('basis','The brokerage was locked. Enter verified cost basis ($) to enable sales. Zero treats all proceeds as gains.',
      (acct,opt,v)=>{opt.taxableBasis=v;return 'Enabled brokerage sales with basis of '+money(v)+'.'},amount())
    if(a.type===roth&&o.rothFirstYear===null)offer('year','Enter the verified first Roth contribution year for earnings access.',
      (acct,opt,v)=>{opt.rothFirstYear=v;return 'Set first contribution year to '+v+'.'},{...amount(1998,p.startYear),integer:true})
    if(a.type==='Other'){
      offer('type','Other accounts were locked. Select a tax category to enable withdrawals, or exclude this account.',
        (acct,opt,v)=>{acct.type=v;return 'Reclassified as '+v+' and enabled eligible withdrawals.'},
        {choices:{[broker]:broker,[cash]:cash,[ira]:ira}})
      offer('basis','Enter verified brokerage cost basis ($). Zero treats all proceeds as gains.',
        (acct,opt,v)=>{opt.taxableBasis=v;return 'Set basis to '+money(v)+'.'},{...amount(),only:broker})
    }
    if((a.type===cash&&a.priceGrowth!==0)||a.type==='Other')offer('apr','Replace growth of '+a.priceGrowth+'% and yield of '+a.incomeYield+'% with taxable simple annual interest (%).',
      (acct,opt,v)=>{acct.priceGrowth=0;acct.incomeYield=v;return 'Changed cash to '+v+'% simple interest.'},
      {...amount(0,30),only:a.type==='Other'?cash:null})
    if(a.type!==cash&&a.priceGrowth< -50)offer('growth','Price growth was '+a.priceGrowth+'%. Enter a value from −50% through '+(30-a.incomeYield)+'%.',
      (acct,opt,v)=>{acct.priceGrowth=v;return 'Changed growth to '+v+'%.'},{...amount(-50,30-a.incomeYield),except:cash})
    if(sp.enabled&&a.id===sp.accountId&&(sp.method!=='verified'||month(sp.firstPayment)!==retire||retire>=born+714||
      (birthDay>day(sp.firstPayment)&&born+714>=retire+60))){
      const methods={ordinary:'Remove SEPP and model a traditional IRA'}
      const date=iso(retire)+'-'+String(birthDay).padStart(2,'0')
      if(retire<born+714&&new Date(date+'T00:00:00Z').toISOString().slice(0,10)===date)methods.fixed='Use a verified fixed amount starting '+retireLabel
      offer('sepp','The '+sp.method+' SEPP starting '+sp.firstPayment+' cannot transfer as entered. A change here affects projected access only. Never alter a real schedule based on this import.',
        (acct,opt,v,d)=>{const s=d.plan.income.sepp
          if(v==='ordinary'){s.enabled=false;return 'Removed SEPP. Regular IRA restrictions apply.'}
          s.method='verified';s.firstPayment=date;return 'Replaced SEPP with fixed payments starting '+retireLabel+'.'
        },{choices:methods})
      offer('payment','Verified fixed annual SEPP amount ($). Confirm timing separately.',
        (acct,opt,v,d)=>{d.plan.income.sepp.annualPayment=v;return 'Set SEPP to '+money(v)+' per year.'},
        {...amount(.01,1e8),depends:key+'sepp',only:'fixed'})
    }
    if([work,ira,'Other'].includes(a.type)&&reachesRmd){
      if(!i.rmdEnabled||(birthYear===1959&&i.rmd1959Age!==73))offer('rmd','Apply automatic required distributions from '+requiredYear+' instead of the prior override.',
        (acct,opt,v,d)=>{Object.assign(d.plan.income,{rmdEnabled:true,rmd1959Age:73});return 'Enabled automatic distributions.'},
        {choices:yes,only:a.type==='Other'?ira:null})
      if(p.startYear>=requiredYear&&o.priorYearBalance!==null&&o.priorYearBalance!==a.balance)
        offer('prior','Use '+money(a.balance)+' instead of '+money(o.priorYearBalance)+' to estimate the first required distribution.',
          (acct,opt)=>{opt.priorYearBalance=null;return 'First RMD estimate uses the opening balance.'},{choices:yes,only:a.type==='Other'?ira:null})
    }
    if(!local.length)continue
    issues.push({id:key,account:a,fields:local})
  }
  check(issues.length,'This version 1 scenario has incompatible settings. Review the original file.')
  return {src,issues}
}

function control(q){
  const style='style="width:100%;white-space:normal"'
  const name='name="'+q.id+'"'
  const options=q.choices&&Object.entries(q.choices)
  const field=options?(options.length?'<select '+name+' '+style+'><option value="">Choose an option</option>'+
    options.map(([v,s])=>'<option value="'+esc(v)+'">'+esc(s)+'</option>').join('')+'</select>':''):
    '<input '+name+' '+style+' '+(q.text?'type="text" maxlength="60"':'type="number" step="'+(q.integer?1:'any')+'" min="'+q.min+'" max="'+q.max+'"')+'>'
  return '<label class="small" data-question="'+q.id+'">'+esc(q.label)+field+'</label>'
}
function active(q,key,values){
  const selected=values[q.depends||key+'type']
  return (!q.only||selected===q.only)&&(!q.except||selected!==q.except)
}
function response(q,values){
  const v=values[q.id]
  check(typeof v==='string'&&v.trim(),'Complete each visible choice before continuing.')
  if(q.choices){check(Object.hasOwn(q.choices,v),'Choose a listed option.');return v}
  if(q.text)return v.trim()
  const n=Number(v)
  check(Number.isFinite(n)&&n>=q.min&&n<=q.max&&(!q.integer||Number.isInteger(n)),q.label)
  return n
}
function resolve({src,issues},values){
  const d=structuredClone(src),notes=[]
  for(const q of issues){
    if(!q.fields){notes.push(q.apply(d,response(q,values)));continue}
    const acct=d.accounts.find(a=>a.id===q.account.id), opt=d.access[acct.id]
    if(values[q.id+'omit']==='yes'){
      d.accounts=d.accounts.filter(a=>a.id!==acct.id);delete d.access[acct.id]
      if(d.plan.income.sepp.accountId===acct.id)d.plan.income.sepp.enabled=false
      notes.push('Excluded '+acct.name+' and its contributions and distributions.')
      continue
    }
    for(const field of q.fields)if(active(field,q.id,values)){
      const note=field.apply(acct,opt,response(field,values),d)
      notes.push(acct.name+' · '+note)
    }
  }
  // migrate validates a nonempty v1 list. An explicitly empty plan is valid
  // in the current format. A temporary zero entry is never handed to the app.
  const empty=!d.accounts.length
  if(empty){
    d.accounts.push({id:'empty',name:'Empty',balance:0,type:cash,monthlyContribution:0,priceGrowth:0,incomeYield:0})
    d.access.empty={taxableBasis:null,rothBasis:0,rothFirstYear:null,separationDate:'',rule55:false,planAllows:false,priorYearBalance:null}
  }
  const result=migrate(d)
  if(empty)result.plan.accounts=[]
  return {plan:result.plan,notes:[...notes,...result.notes]}
}

export function reviewLegacy(root,text,onReady){
  const sheet=worksheet(text)
  root.insertAdjacentHTML('beforeend','<form class="stack" autocomplete="off" spellcheck="false" novalidate>'+
    '<div class="warn"><b>Review version 1 settings</b><p>Choose how to handle unsupported assumptions. Nothing changes until you approve the preview.</p></div>'+
    sheet.issues.map(q=>q.fields?
    '<section class="stack panel pad"><b style="overflow-wrap:anywhere">'+esc(q.account.name)+' · '+money(q.account.balance)+'</b>'+
    q.fields.map(control).join('')+'<label class="small"><input type="checkbox" name="'+q.id+'omit" value="yes"> Exclude this account, its contributions and any distributions</label></section>':control(q)).join('')+
    '<p class="bad small" role="alert"></p><button type="submit" class="btn primary">Preview reviewed plan</button></form>')
  const form=root.querySelector('form')
  const values=()=>Object.fromEntries(new FormData(form))
  form.onchange=()=>{
    const v=values()
    for(const q of sheet.issues)for(const field of q.fields||[]){
      form.querySelector('[data-question="'+field.id+'"]').hidden=v[q.id+'omit']==='yes'||!active(field,q.id,v)
    }
  }
  form.onchange()
  form.onsubmit=e=>{
    e.preventDefault()
    let result
    try{result=resolve(sheet,values())}
    catch(error){form.querySelector('[role=alert]').textContent=error.message;return}
    onReady(result)
  }
  return true
}
