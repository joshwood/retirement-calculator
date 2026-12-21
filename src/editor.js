import {account, accountTypes, income, incomeTypes, expense, strategies, modes, month, iso} from './model.js'
import {esc, money, dateLabel, pct, icon} from './ui.js'
import {seriesDates} from './sepp/schedule.js'
import {validateSeries} from './validate.js'

const groups = {
  accounts:{title:'Accounts', singular:'account', limit:20, symbol:'wallet'},
  incomes:{title:'Income sources', singular:'income source', limit:20, symbol:'bank'},
  expenses:{title:'Additional expenses', singular:'expense', limit:40, symbol:'receipt'}
}
const types = {accounts:accountTypes, incomes:incomeTypes}
const validMonth = d => /^\d{4}-(0[1-9]|1[0-2])$/.test(d)
const year = d => Number(d.slice(0,4))
const choice = (value, options) => Object.entries(options).map(([key,label]) =>
  `<option value="${esc(key)}" ${String(value)===key?'selected':''}>${esc(label)}</option>`).join('')
const grid = (...fields) => `<div class="edit-grid">${fields.join('')}</div>`
const explain = text => `<div class="edit-help">${text}</div>`
const notice = text => `<div class="warn small">${text}</div>`
const card = (title,content) => `<section class="panel pad edit-block"><h2>${title}</h2>${content}</section>`
const number = (n,min=0,max=1e9) => Number.isFinite(n) && n>=min && n<=max
const seppMethods={amortization:'Fixed amortization',annuitization:'Fixed annuitization',rmd:'RMD method'}
const exactDollars=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'})

function ageHelper(caption) {
  return `<details class="edit-age">
    <summary>${caption}</summary>
    <div class="edit-age-fields">
      <label class="edit-field"><span>Years</span><span class="edit-control">
        <input data-age-year inputmode="numeric" maxlength="3" autocomplete="off" placeholder="59">
      </span></label>
      <label class="edit-field"><span>Months</span><span class="edit-control">
        <input data-age-month inputmode="numeric" maxlength="2" autocomplete="off" placeholder="0">
      </span></label>
      <button class="btn" type="button" data-edit-action="age">Use age</button>
      <span role="status" class="edit-help"></span>
    </div>
  </details>`
}
function byAge(helper,p) {
  const y=helper.querySelector('[data-age-year]').value.trim()
  const m=helper.querySelector('[data-age-month]').value.trim() || '0'
  const output=helper.querySelector('[role="status"]')
  if (!validMonth(p.birth) || !/^\d{1,3}$/.test(y) || +y>120 || !/^\d{1,2}$/.test(m) || +m>11) {
    output.textContent='Check the birth month and use 0–120 years and 0–11 months.'
    return null
  }
  const date=iso(month(p.birth)+Number(y)*12+Number(m))
  output.textContent=dateLabel(date)
  return date
}
function interval(months) {
  const y=Math.floor(months/12), m=months%12
  return `${y}${m?' yr '+m+' mo':' yr'}`
}

// Bind a path to an input. All paths are internal and every display value is escaped.
function fields(record, path='') {
  const field = (k,title,control,hint='') => `<label class="edit-field">
    <span>${title}</span><span class="edit-control">${control}</span>
    ${hint?`<span class="edit-hint">${hint}</span>`:''}</label>`
  const input = (k,attrs) => `<input data-field="${path+k}" value="${esc(record[k])}" ${attrs} autocomplete="off">`
  const num = (k,label,min,max,unit='',hint='',step='any') => field(k,label,
    (unit==='$'?'<span aria-hidden="true">$</span>':'')+
    input(k,`type="number" aria-label="${label}${unit==='$'?' in dollars':unit==='%'?' in percent':unit==='yr'?' in years':''}" required min="${min}" max="${max}" step="${step}"`)+
    (unit && unit!=='$'?`<span aria-hidden="true">${unit}</span>`:''),hint)
  return {
    name: label => field('name',label,input('name','type="text" maxlength="60" required')),
    num,
    usd: (k,label,hint='',min=0) => num(k,label,min,1e9,'$',hint),
    rate: (k,label,min=0,max=30,hint='') => num(k,label,min,max,'%',hint),
    select: (k,label,options,hint='') => field(k,label,`<select data-field="${path+k}">${choice(record[k],options)}</select>`,hint),
    when: (k,label,hint='',min='1900-01',max='2250-12') => field(k,label,
      input(k,`type="month" placeholder="YYYY-MM" pattern="[0-9]{4}-(0[1-9]|1[0-2])" title="Year and month, e.g. 2030-01" ${k==='end'?'':'required'} min="${min}" max="${max}"`),hint),
    check: (k,label) => `<label class="edit-check"><input type="checkbox" data-field="${path+k}" ${record[k]?'checked':''}><span>${label}</span></label>`
  }
}

function milestones(p) {
  if (![p.birth,p.start,p.retire].every(validMonth) || !Number.isInteger(p.endAge)) return ''
  const born=month(p.birth), retire=month(p.retire), until=born+12*p.endAge
  if (retire<born || retire>=until || retire<month(p.start)) return notice('Check the dates. Spending must start during the projection.')
  const events=[
    ['Age at retirement',interval(retire-born)],
    ['Age 59½',dateLabel(iso(born+714))],
    ['Final month',dateLabel(iso(until-1))],
    ['Retirement length',interval(until-retire)]
  ]
  return '<div class="edit-stats">'+events.map(([k,v])=>`<div><span>${k}</span><strong>${v}</strong></div>`).join('')+'</div>'+
    (p.split?explain('Later spending target from '+dateLabel(iso(born+p.transition))+' · '+(born+p.transition<=retire?'Only the later target is active.':born+p.transition>=until?'Only the early target is active.':'Both spending targets are active.')):'')+
    (p.accounts.some(a=>a.type==='work' && a.rule55) && year(p.retire)<year(p.birth)+55
      ?notice('The selected employer plan cannot use the Rule of 55 at this separation date.'):'')+
    (p.accounts.some(a=>a.type==='sepp'&&!a.series)
      ?retire-born>=714
        ?notice('Manual SEPP payments must start before age 59½. Review the account before moving retirement later.')
        :explain('Manual SEPP payments start at retirement. Recheck the payment if you change the date.')
      :'')+
    seriesTiming(p)
}

function seriesTiming(p) {
  const calculated=p.accounts.filter(a=>a.series)
  if(!calculated.length)return ''
  const dates=calculated.map(a=>esc(a.name)+' · '+dateLabel(a.series.firstPaymentMonth))
  let hint=explain('Calculated SEPPs keep their own start dates when retirement changes. '+dates.join(' / ')+'. Recheck valuations if you move the projection start.')
  for(const a of calculated){
    try{validateSeries(a,a.name,p)}
    catch(error){hint+=notice(esc(error.message)+' Review or remove the SEPP settings in Accounts before changing these dates.')}
  }
  return hint
}

function birthdayFields(p) {
  const f=fields(p)
  const owner=p.birth.endsWith('-01')?f.check('jan1','My birthday is January 1'):''
  const spouse=p.filing==='joint'?f.check('spouseJan1','My spouse’s birthday is January 1'):''
  return owner||spouse?owner+spouse+explain('January 1 birthdays qualify for age-65 deductions one tax year earlier. Account access and healthcare dates stay the same.'):''
}

function timeline(p) {
  const f=fields(p)
  return card('Planning horizon',grid(
    f.name('Plan name'),
    f.when('birth','Birth month','Use the account owner’s month and year.'),
    f.when('start','Projection begins','Balances are measured at this point.','2026-01','2100-12'),
    f.when('retire','Retirement begins','First month of spending and discretionary withdrawals.'),
    f.num('endAge','End age',19,120,'yr','Ends just before this birthday.',1),
    f.usd('salary','Gross annual salary','Tax context only. Stops at retirement.')
  )+'<div class="row edit-shortcuts"><button type="button" class="btn" data-edit-action="now">Retire at projection start</button>'+ageHelper('Set retirement by age')+'</div>'+
    '<div data-update="milestones">'+milestones(p)+'</div>'+
    explain('Already retired? Set retirement to the projection start. Enter your current budget and balances. Age changes on the first of the month. Check actual distribution dates before using early access.'))+
    card('Tax and inflation assumptions',grid(
      f.select('filing','Federal filing status',{single:'Single',joint:'Married filing jointly'},'Joint filing assumes a same-age spouse and one account owner.'),
      f.rate('state','State income tax',0,20,'Flat estimate on federal AGI. Use 0 for no tax.'),
      f.rate('inflation','Annual inflation',0,20,'Increases the retirement budget and healthcare costs.')
    )+'<div data-update="birthdays">'+birthdayFields(p)+'</div>'+explain('Salary pays its own estimated tax. Working expenses are outside the plan. Monthly account contributions come from separate savings, so only enter amounts you expect to invest.'))
}

function yieldHint(a) {
  if(!number(a.ordinaryPct,0,100)||!number(a.rocPct,0,100)||a.ordinaryPct+a.rocPct>100)
    return notice('Enter two shares totaling at most 100%.')
  const qualified=100-(a.ordinaryPct+a.rocPct)
  return `<div class="edit-callout"><b>${pct(qualified)} qualified dividends</b> · ${pct(a.ordinaryPct)} ordinary income · ${pct(a.rocPct)} return of capital</div>`
}

function plannerLink(a,i) {
  const action=a.series?'Review SEPP':'Calculate SEPP'
  return `<div class="row"><button type="button" class="btn" data-nav="sepp" data-sepp-index="${i}"
    aria-label="${action} for ${esc(a.name)}">${icon('calculator',16)} ${action}</button>
    <span class="edit-hint">Apply or discard account edits before opening the planner.${a.type==='sepp'&&!a.sepp?' To calculate a payment first, save this account as a traditional IRA.':''}</span></div>`
}

function calculatedAccount(a,i,p,f) {
  const s=a.series, dates=seriesDates(p,a)
  const table={single:'Single life',joint:'Joint and last survivor',uniform:'Uniform lifetime'}[s.table]
  const first=s.firstDay?s.firstPaymentMonth+'-'+String(s.firstDay).padStart(2,'0'):dateLabel(s.firstPaymentMonth)
  const release=dates.releaseDate.length===7?dateLabel(dates.releaseDate):dates.releaseDate
  const rate=s.rate===null?'':' · '+Number(s.rate.toFixed(6))+'%'+(s.allowAssumption?' (hypothetical)':s.suppliedRates.length?' (manual rate data)':'')
  return grid(f.name('Account label'),
    f.rate('growth','Annual price growth',-50,30,'Exclude the yield entered separately.'),
    f.rate('yield','Annual yield',0,30,'Enter 0 if growth already includes yield.'))+
    `<div class="edit-series">
      <div class="between"><h3>${seppMethods[s.method]}</h3><span class="small">${table}${rate} · ${esc(s.frequency)} payments</span></div>
      <div class="edit-stats">
        <div><span>Starting balance</span><strong>${exactDollars.format(a.balance)}</strong><span>${dateLabel(p.start)}</span></div>
        <div><span>SEPP valuation</span><strong>${exactDollars.format(s.valuation)}</strong><span>${esc(s.valuationDate)}</span></div>
        <div><span>Initial annual estimate</span><strong>${exactDollars.format(a.sepp)}</strong><span>${s.firstYear==='full'?'Full':'Prorated'} first year</span></div>
        <div><span>First payment</span><strong>${esc(first)}</strong><span>Est. release ${esc(release)}</span></div>
      </div>
      ${s.method==='rmd'?explain('Payments recalculate each year using projected January balances when available.'):
        s.switchYear?explain('Switches to the RMD method in '+s.switchYear+' and recalculates payments annually.') : ''}
      ${explain('Changing growth or yield updates projections and leaves the saved valuation fixed. Use the planner to adjust this SEPP.')}
      ${plannerLink(a,i)}
    </div>
    <details class="edit-remove-series">
      <summary>Remove SEPP settings</summary>
      <div class="edit-series">
        ${notice('This clears the payment and schedule from the projection and keeps the IRA balance. Changing a real SEPP can trigger additional tax and interest. Check with a tax professional first.')}
        <div><button type="button" class="btn" data-edit-action="unlink">Convert to traditional IRA</button></div>
      </div>
    </details>`
}

function accountFields(a,i,p) {
  const f=fields(a,`accounts.${i}.`)
  if(a.series)return calculatedAccount(a,i,p,f)
  let body=grid(f.name('Account label'),f.select('type','Account type',accountTypes),f.usd('balance','Starting balance'))
  if (a.type==='cash') return body+grid(
    f.rate('yield','Simple annual interest',0,30,'APR applied monthly to remaining principal.'),
    f.usd('floor','Protected principal','Never withdraw below this dollar amount.'),
    f.usd('contribution','Monthly contribution','While working only.')
  )+f.check('payout','Use interest for spending')+explain('Interest is taxable as ordinary income and never compounds. If unchecked, it stays in this account until a withdrawal reaches it. Held interest is drawn before principal.')+
    '<div data-update="cash">'+cashExample(a)+'</div>'
  body+=grid(
    f.rate('growth','Annual price growth',-50,30,'Exclude the yield entered separately.'),
    f.rate('yield','Annual yield',0,30,'Enter 0 if growth already includes yield.'),
    a.type==='sepp'?f.usd('sepp','Verified annual SEPP','Fixed gross amount paid in 12 installments.',0.01):
      f.usd('contribution','Monthly contribution','While working only.')
  )
  if (a.type==='brokerage') return body+grid(
    f.usd('basis','Total cost basis','Include reinvestments and prior basis adjustments.'),
    f.rate('ordinaryPct','Ordinary income share',0,100,'Use 100% for fully taxable interest or nonqualified dividends.'),
    f.rate('rocPct','Return of capital share',0,100,'Reduces basis. Excess counts as a long-term gain.'))+
    '<div data-update="mix">'+yieldHint(a)+'</div>'+
    explain('Enter shares of the payout. The remainder is qualified dividends. For example, enter 40% ordinary and 0% return of capital for a 60% qualified dividend mix. Yield is reinvested while working and paid out in retirement.')
  if (a.type==='roth') return body+grid(
    f.usd('basis','Regular contribution basis','Remaining after prior distributions. Exclude conversions and earnings.'),
    f.num('firstYear','First contribution tax year',1998,year(p.start),'','Earliest Roth IRA contribution year.',1))+
    explain('Combine Roth IRAs in one account. Regular contributions are available first. Earnings stay locked until age 59½ and five tax years from the first contribution. Conversion lots are excluded.')
  if (a.type==='work') return body+f.check('rule55','I have verified this employer plan permits Rule of 55 withdrawals.')+
    explain('The model assumes separation at retirement and blocks discretionary draws from this plan until then. Early access requires separation in or after the calendar year you turn 55. The exception does not follow money rolled into an IRA.')+
    (year(p.retire)<year(p.birth)+55?notice('Separation is too early for the Rule of 55. This plan will keep early withdrawals locked.'):'')
  if (a.type==='sepp') return body+notice('Manual payments start at retirement, before age 59½. Use a dedicated traditional IRA with a professionally verified amount. No contributions or extra draws until both five years and age 59½ pass. Changing the schedule can trigger retroactive taxes and interest.')+plannerLink(a,i)
  return body+explain('Traditional IRA withdrawals count as ordinary income. Discretionary access begins at age 59½. Required minimum distributions follow the account owner’s age.')+plannerLink(a,i)
}
function cashExample(a) {
  if (!number(a.balance) || !number(a.yield,0,30)) return ''
  const amount=a.balance*a.yield/100
  return `<div class="edit-callout">At a constant principal, ${money(a.balance)} × ${pct(a.yield)} earns <b>${money(amount)}/year</b> or <b>${money(amount/12)}/month</b> before tax.</div>`
}
function flowFields(a,i,p,group) {
  const f=fields(a,`${group}.${i}.`), isIncome=group==='incomes'
  return grid(f.name(isIncome?'Source label':'Expense label'),
    isIncome?f.select('type','Income type',incomeTypes):'',
    f.usd('amount',isIncome?'Gross monthly income':'Monthly expense','In dollars at the start of this schedule.'),
    f.when('start',isIncome?'First payment':'First month'),
    f.when('end','Last month','Inclusive. Leave blank to continue.'),
    f.rate('cola',isIncome?'Annual COLA':'Annual increase',-10,20,'Use 0 for a level amount.'),
    isIncome && a.type!=='ss'?f.rate('taxable','Taxable share',0,100,'Percent treated as ordinary income.'):'')+
    `<div class="row edit-shortcuts">
      <button type="button" class="btn" data-edit-action="start">Start at retirement</button>
      <button type="button" class="btn" data-edit-action="once">One month only</button>
      ${ageHelper('Set start by age')}
    </div>`+
    (isIncome && a.type==='ss'?explain('Enter estimated gross benefits at the chosen start date, before Medicare deductions. Federal taxable benefits are calculated from household income. Benefit eligibility and claiming adjustments are up to you.'):'')+
    '<div data-update="flow">'+flowHint(a,p,isIncome)+'</div>'
}
function flowHint(a,p,isIncome) {
  if (!validMonth(a.start) || a.end && !validMonth(a.end)) return ''
  if (a.end && a.end<a.start) return notice('The last month cannot be earlier than the first month.')
  const age=month(a.start)-month(p.birth)
  if (month(a.start)>=month(p.birth)+p.endAge*12 || a.end && a.end<(isIncome?p.start:p.retire)) return notice('This schedule falls outside the modeled months.')
  if (isIncome && a.type==='ss' && age<744) return notice('Benefits begin before age 62. Check the first payment date and eligibility, especially for standard retirement benefits.')
  return age>=0?explain(`Starts at age ${interval(age)}${a.end===a.start?' · One payment':a.end?' · '+(month(a.end)-month(a.start)+1)+' scheduled months':''}`):''
}

function phaseAge(p) {
  return {years:Math.floor(p.transition/12),months:p.transition%12}
}
function transitionControl(age) {
  const options=Array.from({length:12},(_,i)=>`<option value="${i}" ${i===age.months?'selected':''}>${i} mo</option>`).join('')
  return `<fieldset class="edit-phase-age">
    <legend>Later retirement begins at age</legend>
    <div>
      <label class="edit-control"><input type="number" data-phase="years" aria-label="Transition age in years" value="${esc(age.years)}" min="18" max="${age.months?119:120}" step="1" required autocomplete="off"><span>yr</span></label>
      <label class="edit-control"><select data-phase="months" aria-label="Additional transition months">${options}</select></label>
    </div>
  </fieldset>`
}
function stageHint(p) {
  if(!Number.isInteger(p.transition)||!number(p.transition,216,1440))return notice('Set a transition age between 18 and 120 years.')
  const retire=month(p.retire), change=month(p.birth)+p.transition, end=month(p.birth)+p.endAge*12
  const dated=m=>dateLabel(iso(m))
  const active=(first,last)=>first>=last?'Outside plan':first===last-1?dated(first):dated(first)+' – '+dated(last-1)
  const range=(early,a,b)=>`<div><span>${early?'Early':'Later'} retirement</span><b>${active(a,b)}</b></div>`
  const bands=`<div class="edit-stage-dates">${range(true,retire,Math.min(change,end))}${range(false,Math.max(change,retire),end)}</div>`
  if(change<=retire)return bands+explain('You reach the transition age by retirement. Only the later target applies.')
  if(change>=end)return bands+explain('The transition is beyond the last plan month. Only the early target applies.')
  if(p.mode==='percent'||!number(p.inflation,0,20)||!number(p.laterSpend))return bands
  const escalated=p.laterSpend*(1+p.inflation/100)**Math.floor((change-retire)/12)
  return bands+explain(`The later base starts at <b>${money(escalated)} per month</b> in ${dated(change)} after inflation.`)
}
function spending(p,age) {
  const f=fields(p)
  const percent=p.mode==='percent'
  const single=percent?f.rate('percent','Annual portfolio share',0,30,'Sets the base budget for each retirement year.'):
      f.usd('spend','Monthly base budget','After tax, excluding healthcare and additional expenses.')
  let body=grid(f.select('mode','Spending method',modes),
    p.split?transitionControl(age):single,
    f.rate('inflation','Annual inflation',0,20,'Shared with the timeline assumptions.'))
  body=f.check('split','Set different targets for early and later retirement')+body
  if(p.split){
    const target=(early)=>{
      const phase=early?'Early':'Later'
      return percent?f.rate(early?'percent':'laterPercent',phase+' annual portfolio share'):
        f.usd(early?'spend':'laterSpend',phase+' monthly base')
    }
    body+=grid(target(true),target(false))+
      explain((percent?'Each rate applies to the opening balance at the start of its phase and resets annually.':'Use retirement-start dollars for both targets. Inflation applies on each retirement anniversary.')+
        ' Healthcare, taxes and additional expenses are separate. The transition age only changes the spending target.')+
      '<div class="edit-stage-info" role="status" data-update="phases">'+stageHint(p)+'</div>'
  }
  if (p.mode==='guardrails') body+=
    '<div class="edit-divider"><h3>Annual guardrail review</h3></div>'+
    explain((p.split?'Each phase starts at its own inflation-adjusted target, with the first review 12 months later. ':'')+'At each review, the plan divides annualized base spending and healthcare, less scheduled outside income, by opening assets. A low rate raises the base budget and a high rate cuts it. Healthcare and extra expenses are never cut.')+
    grid(f.rate('lower','Raise below',0,100,'Lower draw rate.'),
      f.rate('upper','Cut above',0,100,'Upper draw rate.'),
      f.rate('step','Adjustment size',.01,100,'Change to the prior budget.'),
      f.rate('min','Minimum budget',0,100,'Share of inflation-adjusted base.'),
      f.rate('max','Maximum budget',100,500,'Share of inflation-adjusted base.'))+
    '<div data-update="rails">'+railsHint(p)+'</div>'
  if (p.mode==='fixed'&&!p.split) body+=explain('The base budget starts in retirement dollars and increases with inflation. Choose Spending guardrails to adjust it as portfolio needs change.')
  if (percent) body+=explain('Your budget can fall as assets decline. Income sources help fund that budget. Healthcare and additional expenses are added separately.')
  return card('Retirement spending',body)+card('Monthly healthcare',grid(
    f.usd('health','Before age 65','Include premiums and out-of-pocket costs.'),
    f.usd('medicare','Age 65 and later','Include Medicare and supplemental costs.'))+
    explain('Enter both estimates in retirement-start dollars. Healthcare costs rise with the plan inflation rate.'))+list(p,'expenses')
}
function railsHint(p) {
  if (![p.lower,p.upper,p.min,p.max,p.spend,p.step].every(n=>number(n))||p.split&&!number(p.laterSpend)) return ''
  if (p.lower>=p.upper) return notice('The upper rate must exceed the lower rate.')
  const band=n=>`<b>${money(n*p.min/100)} – ${money(n*p.max/100)}</b>`
  return `<div class="edit-callout">Monthly range in retirement-start dollars · ${p.split?'Early '+band(p.spend)+' · Later '+band(p.laterSpend):band(p.spend)}</div>`
}

function accessInfo(a,p) {
  const born=month(p.birth), normal=born+714, retirement=month(p.retire)
  if (a.type==='cash') return a.floor?money(a.floor)+' protected':'Immediate'
  if (a.type==='brokerage') return 'Immediate'
  if (a.type==='roth') return `Basis first · full from ${dateLabel(iso(Math.max(normal,(a.firstYear+5)*12)))}`
  if (a.type==='sepp') {
    const {unlock}=seriesDates(p,a)
    const payment=a.series?seppMethods[a.series.method]:money(a.sepp/12)+'/mo'
    return `${payment} · other draws from ${dateLabel(iso(unlock))}`
  }
  if (a.type==='work') {
    if (a.rule55 && year(p.retire)>=year(p.birth)+55 && retirement<normal) return 'Rule of 55 · '+dateLabel(p.retire)
    return dateLabel(iso(Math.max(retirement,normal)))
  }
  return normal<=month(p.start)?'Immediate':dateLabel(iso(normal))
}
function orderPreview(p) {
  const order={standard:['cash','brokerage','ira','roth'],deferred:['ira','cash','brokerage','roth'],
    roth:['roth','cash','brokerage','ira'],magi:['cash','brokerage','ira','roth']}[p.strategy]
  const rank = a => order?.indexOf(['sepp','work'].includes(a.type)?'ira':a.type) ?? 0
  const rows=p.accounts.slice().sort((a,b)=>rank(a)-rank(b))
  return card('Account priority',explain('After income, required payments and surplus cash, the plan draws only from eligible balances. Ties follow your account list order.')+
    (p.strategy==='magi'?explain('The annual target applies through December of any year with a retired month before age 65. The planner reserves room for income and yield, then tries pretax withdrawals within the target, cash, taxable sales and Roth funds. If the year goes over, it also tests Roth and cash first. The table shows the standard order outside those years.'):'')+
    (rows.length?`<div class="scroll"><table><thead><tr><th>Account</th><th>Type</th><th>Discretionary access</th></tr></thead><tbody>
      ${rows.map((a,i)=>`<tr><td>${i+1}. ${esc(a.name)}</td><td>${accountTypes[a.type]}</td><td>${accessInfo(a,p)}</td></tr>`).join('')}
    </tbody></table></div>`:explain('No accounts yet. Income and surplus cash are the only available resources.'))+
    '<div><button type="button" class="btn" data-nav="accounts">'+icon('wallet')+' Edit account order</button></div>')
}
function rules(p) {
  const f=fields(p)
  return card('Withdrawal strategy',grid(
    f.select('strategy','Account order',strategies,'Choose Account list order to use your own sequence.'),
    f.usd('magi','Annual ACA MAGI target','Enter 0 to disable alerts unless using MAGI target.',p.strategy==='magi' ? .01 : 0)
  )+explain('The annual target tracks modified adjusted gross income for Marketplace coverage before 65. Wages, benefits, interest, gains or mandatory draws can put you above target. It does not estimate subsidies or guarantee a cap.'))+
    orderPreview(p)+card('Spending policy',`<div class="between"><span>${modes[p.mode]}${p.mode==='guardrails'?' · '+pct(p.lower)+' to '+pct(p.upper):''}</span>
    <button type="button" class="btn" data-nav="spending">${icon('sliders')} Edit spending</button></div>`)
}

const listHelp={
  accounts:'Open a row to edit balances, returns and access. Use the move controls to set priority within a type or for the account list strategy.',
  incomes:'Enter gross payments, including pensions, Social Security or part-time income. Payments before retirement go to surplus cash after taxes. Enter working salary only on Timeline.',
  expenses:'Add scheduled costs such as travel, home repairs or a loan. Only months in retirement count. Use the same first and last month for a one-time expense.'
}
function summary(a,group) {
  const title=esc(a.name || 'Untitled')
  const detail=group==='accounts'?accountTypes[a.type]+(a.type==='sepp'?' · '+(a.series?seppMethods[a.series.method]:'Manual'):''):
    [incomeTypes[a.type],validMonth(a.start)?dateLabel(a.start):'Pick date',a.end===a.start?'One time':(validMonth(a.end)?dateLabel(a.end):'Ongoing')].filter(Boolean).join(' · ')
  const amount=group==='accounts'?money(a.balance):money(a.amount)+(a.end===a.start?'':'/mo')
  return `<span class="edit-caption"><b>${title}</b><span>${detail}</span></span><strong>${amount}</strong>`
}
function item(a,i,p,group) {
  const {singular,limit}=groups[group]
  const title=esc(a.name||singular)
  const action=(type,symbol,label,disabled=false)=>`<button type="button" class="btn ghost icon" data-edit-action="${type}" aria-label="${label} ${title}" title="${label}" ${disabled?'disabled':''}>${icon(symbol,16)}</button>`
  return `<article class="edit-item" data-index="${i}">
    <div class="edit-top">
      <button type="button" data-edit-action="toggle" class="edit-toggle" aria-expanded="false" aria-controls="edit-${group}-${i}">
        ${icon('chevron',16)}<span class="edit-summary">${summary(a,group)}</span>
      </button>
      <div class="edit-actions">
        ${group==='accounts'?action('up','up','Move up',!i)+action('down','down','Move down',i===p[group].length-1):''}
        ${a.type==='roth'||a.series?'':action('copy','copy','Duplicate',p[group].length>=limit)}
        ${action('remove','trash','Remove')}
      </div>
    </div>
    <div class="edit-detail" id="edit-${group}-${i}" hidden>${group==='accounts'?accountFields(a,i,p):flowFields(a,i,p,group)}</div>
  </article>`
}
function totals(p) {
  const sum=k=>money(p.accounts.reduce((s,a)=>s+(Number(a[k])||0),0))
  return `<strong>${sum('balance')}</strong> initial assets <span>·</span> <strong>${sum('contribution')}/mo</strong> while working`
}
function list(p,group) {
  const {title,singular,limit,symbol}=groups[group], size=p[group].length
  return `<section class="panel edit-list" data-group="${group}">
    <div class="pad edit-intro">
      <div class="between"><h2>${title} <span class="edit-count">${size}</span></h2>
      <button type="button" class="btn" data-edit-action="add" ${size>=limit?'disabled':''}>${icon('plus',16)} Add ${singular}</button></div>
      ${explain(listHelp[group])}
      ${group==='accounts'&&size?`<div class="edit-callout" data-update="totals">${totals(p)}</div>`:''}
      ${size>=limit?explain('You have reached the limit of '+limit+' '+title.toLowerCase()+'.'):''}
    </div>
    ${size?p[group].map((a,i)=>item(a,i,p,group)).join(''):`<div class="edit-empty">${icon(symbol,20)} No ${title.toLowerCase()} yet.</div>`}
  </section>`
}
function uniqueName(list,preferred,except) {
  const names=new Set(list.filter(a=>a!==except).map(x=>x.name.trim().toLowerCase()))
  const base=preferred.trim() || 'New item'
  let next=base, i=2
  while(names.has(next.toLowerCase())) next=base.slice(0,55)+' '+i++
  return next
}
function nextRecord(group,p,source) {
  const record=source?{...source}:group==='accounts'?{...account,balance:0,basis:0,name:accountTypes.brokerage}:
    group==='incomes'?{...income,start:p.retire,amount:0}:{...expense,start:p.retire,end:p.retire,amount:0,name:'New expense'}
  record.name=uniqueName(p[group],record.name)
  return record
}
const render={timeline,accounts:p=>list(p,'accounts'),income:p=>list(p,'incomes'),spending,rules}
export function renderEditor(root,page,plan,apply) {
  let p=structuredClone(plan)
  let age=phaseAge(plan)
  // Matching values remain paired until a separate target has been entered.
  let linkDollars=!plan.split&&plan.spend===plan.laterSpend
  let linkRate=!plan.split&&plan.percent===plan.laterPercent
  const form=document.createElement('form')
  form.className='edit-form'
  form.autocomplete='off'
  form.spellcheck=false
  form.setAttribute('autocorrect','off')
  root.replaceChildren(form)
  delete root.dataset.dirty
  const opened=new Set()
  const sameMonth=new WeakSet()
  const group=page==='accounts'?'accounts':page==='income'?'incomes':'expenses'
  const rowAt=i=>form.querySelector(`[data-index="${i}"]`)
  function expand(el,open) {
    const record=p[group][Number(el.dataset.index)]
    if (open) opened.add(record)
    else opened.delete(record)
    el.querySelector('.edit-detail').hidden=!open
    el.querySelector('[data-edit-action="toggle"]').setAttribute('aria-expanded',String(open))
  }
  function refreshDirty() {
    const dirty=JSON.stringify(p)!==JSON.stringify(plan)
    if (dirty) root.dataset.dirty='true'
    else delete root.dataset.dirty
    const status=form.querySelector('[data-state]'), title=dirty?'Changes pending':'No pending changes'
    if(status.textContent!==title)status.textContent=title
    form.querySelector('[data-edit-action="discard"]').disabled=!dirty
    form.querySelector('[type="submit"]').disabled=!dirty
    // A draft reorder or insertion can point at a different applied account.
    form.querySelectorAll('[data-sepp-index]').forEach(button=>{button.disabled=dirty})
  }
  function draw() {
    form.innerHTML=render[page](p,age)+
      `<div class="edit-bar panel">
        <span data-state aria-live="polite"></span>
        <button type="button" class="btn ghost" data-edit-action="discard">Discard</button>
        <button type="submit" class="btn primary">${icon('check',17)} Apply changes</button>
      </div>`
    form.querySelectorAll('[data-index]').forEach(el=>{
      if(opened.has(p[group][Number(el.dataset.index)])) expand(el,true)
    })
    refreshDirty()
  }
  function redrawField(key) {
    draw()
    form.querySelector(`[data-field="${key}"]`)?.focus({preventScroll:true})
  }
  function change(e) {
    const el=e.target, path=el.dataset.field
    if(el.dataset.phase){
      const key=el.dataset.phase
      age[key]=el.value===''?'':Number(el.value)
      const total=age.years*12+age.months
      p.transition=Number.isInteger(age.years)&&number(total,216,1440)?total:null
      form.querySelector('[data-phase="years"]').max=age.months?119:120
      form.querySelector('[data-update="phases"]').innerHTML=stageHint(p)
      refreshDirty()
      return
    }
    if(el.matches('[data-age-month],[data-age-year]')){
      byAge(el.closest('.edit-age'),p)
      return
    }
    if(!path || (e.type==='input' && el.tagName==='SELECT'))return
    const parts=path.split('.'), k=parts.pop(), obj=parts.reduce((x,key)=>x[key],p)
    const value=el.type==='number'?(el.value===''?'':el.valueAsNumber):el.type==='checkbox'?el.checked:el.value
    if (obj[k]===value) return
    const old=obj[k]
    if(parts.length && k==='end')sameMonth.delete(obj)
    if(parts.length && k==='start' && (sameMonth.has(obj) || (validMonth(old) && obj.end===old))){
      if(validMonth(value))sameMonth.delete(obj)
      else sameMonth.add(obj)
      obj.end=value
      el.closest('.edit-item').querySelector('[data-field$=".end"]').value=value
    }
    obj[k]=value
    if(page==='spending'&&!parts.length){
      if(k==='laterSpend')linkDollars=false
      if(k==='laterPercent')linkRate=false
      if(!p.split&&k==='spend'&&linkDollars&&number(value))p.laterSpend=value
      if(!p.split&&k==='percent'&&linkRate&&number(value,0,30))p.laterPercent=value
      if(k==='split'){
        if(!p.split){
          if(!number(p.laterSpend))p.laterSpend=plan.laterSpend
          if(!number(p.laterPercent,0,30))p.laterPercent=plan.laterPercent
          if(!Number.isInteger(p.transition)){
            p.transition=plan.transition
            age=phaseAge(plan)
          }
        }else{
          if(linkDollars&&number(p.spend))p.laterSpend=p.spend
          if(linkRate&&number(p.percent,0,30))p.laterPercent=p.percent
        }
        redrawField(path)
        return
      }
    }
    if(k==='type') {
      if(obj.name===types[group][old] || !obj.name.trim())obj.name=uniqueName(p[group],types[group][value],obj)
      if(group==='accounts'){
        if(value!=='work')obj.rule55=false
        if(value==='sepp')obj.contribution=0
        if(value!=='sepp')obj.sepp=0
        if(value!=='cash')obj.floor=0
        if(value!=='brokerage'){obj.ordinaryPct=0;obj.rocPct=0}
        if(value==='cash')obj.growth=0
        if(value!=='roth')obj.firstYear=account.firstYear
        if(value!=='brokerage' || old==='roth') obj.basis=0
      }else if(value==='ss')obj.taxable=100
      redrawField(path)
      return
    }
    if(k==='mode' || k==='strategy'){
      if(k==='mode'){
        const limits={lower:[0,100],upper:[0,100],max:[100,500],min:[0,100],step:[.01,100],percent:[0,30],spend:[0,1e9],laterPercent:[0,30],laterSpend:[0,1e9]}
        for(const [key,range] of Object.entries(limits)){
          if(!number(obj[key],...range))obj[key]=plan[key]
        }
        if(obj.upper<=obj.lower && value!=='guardrails') {
          obj.lower=plan.lower; obj.upper=plan.upper
        }
      }
      redrawField(path)
      return
    }
    const update=(name,html)=> {
      const target=(el.closest('.edit-item')||form).querySelector(`[data-update="${name}"]`)
      if(target)target.innerHTML=html
    }
    if(parts.length) {
      el.closest('.edit-item').querySelector('.edit-summary').innerHTML=summary(obj,group)
      if(group==='accounts'){
        form.querySelector('[data-update="totals"]').innerHTML=totals(p)
        if(obj.type==='cash')update('cash',cashExample(obj))
        if(obj.type==='brokerage')update('mix',yieldHint(obj))
      }else update('flow',flowHint(obj,p,group==='incomes'))
    }else if(page==='timeline'){
      if(k==='birth'||k==='filing'){
        if(!p.birth.endsWith('-01'))p.jan1=false
        if(p.filing!=='joint')p.spouseJan1=false
        update('birthdays',birthdayFields(p))
      }
      update('milestones',milestones(p))
    }
    else if(page==='spending'){
      update('rails',railsHint(p))
      if(p.split)update('phases',stageHint(p))
    }
    refreshDirty()
  }
  form.addEventListener('toggle',e=>{
    const helper=e.target
    if(!helper.matches('.edit-age') || !helper.open)return
    const item=helper.closest('.edit-item')
    const date=item?p[group][Number(item.dataset.index)].start:p.retire
    if(!validMonth(date) || !validMonth(p.birth))return
    const age=month(date)-month(p.birth)
    if(age<0 || age>1451)return
    helper.querySelector('[data-age-year]').value=Math.floor(age/12)
    helper.querySelector('[data-age-month]').value=age%12
    byAge(helper,p)
  },true)
  form.addEventListener('input',change)
  form.addEventListener('change',change)
  form.addEventListener('keydown',e=>{
    if(e.key==='Enter' && e.target.matches('[data-age-month],[data-age-year]')){
      e.preventDefault()
      e.target.closest('.edit-age').querySelector('[data-edit-action="age"]').click()
    }
  })
  form.addEventListener('click',e=>{
    const button=e.target.closest('[data-edit-action]')
    if(!button || button.disabled)return
    const action=button.dataset.editAction
    if(action==='discard'){
      p=structuredClone(plan)
      age=phaseAge(plan)
      linkDollars=!plan.split&&plan.spend===plan.laterSpend
      linkRate=!plan.split&&plan.percent===plan.laterPercent
      opened.clear()
      draw()
      return
    }
    const row=button.closest('.edit-item'), list=p[group]
    let i=Number(row?.dataset.index), rec=list[i]
    if(action==='now' || action==='age'){
      const date=action==='now'?p.start:byAge(button.closest('.edit-age'),p)
      if(!date)return
      if(!row){
        p.retire=date
        redrawField('retire')
      }else{
        if(rec.start && rec.start===rec.end || sameMonth.has(rec))rec.end=date
        rec.start=date
        redrawField(group+'.'+i+'.start')
      }
      return
    }
    if(action==='toggle'){
      expand(row,!opened.has(rec))
      return
    }
    if(action==='unlink'&&rec.series){
      delete rec.series
      rec.sepp=0
      rec.type='ira'
      if(rec.name===accountTypes.sepp)rec.name=uniqueName(list,accountTypes.ira,rec)
      redrawField('accounts.'+i+'.type')
      return
    }
    if(action==='add'||action==='copy'){
      if(list.length>=groups[group].limit)return
      i=action==='add'?list.length:i+1
      rec=nextRecord(group,p,rec)
      list.splice(i,0,rec)
      opened.add(rec)
      draw()
      rowAt(i).scrollIntoView({block:'nearest'})
      const name=rowAt(i).querySelector('input')
      name.focus({preventScroll:true})
      name.select()
      return
    }
    if(action==='remove'){
      list.splice(i,1)
      opened.delete(rec)
      draw()
      ;(rowAt(Math.min(i,list.length-1))?.querySelector('[data-edit-action="toggle"]') || form.querySelector('[data-edit-action="add"]')).focus()
      return
    }
    if(action==='up'||action==='down'){
      const j=i+(action==='up'?-1:1)
      if(!list[j])return
      ;[list[i],list[j]]=[list[j],list[i]]
      draw()
      const next=rowAt(j).querySelector(`[data-edit-action="${action}"]`)
      ;(next.disabled?rowAt(j).querySelector('[data-edit-action="toggle"]'):next).focus()
      return
    }
    if(action==='start'||action==='once'){
      if(action==='start'){
        const once=rec.start && rec.end===rec.start || sameMonth.has(rec)
        rec.start=p.retire
        if(once)rec.end=rec.start
      }else rec.end=rec.start
      redrawField(group+'.'+i+'.'+(action==='start'?'start':'end'))
    }
  })
  form.addEventListener('invalid',e=>{
    const row=e.target.closest('.edit-item')
    if(row)expand(row,true)
  },true)
  form.addEventListener('submit',e=>{
    e.preventDefault()
    if(root.dataset.dirty==='true')apply(structuredClone(p))
  })
  draw()
}
