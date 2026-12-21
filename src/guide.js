import {stageLabel,spendingPeriods} from './budgets.js'
import {accountHistory} from './balances.js'
import {esc,money,dateLabel,pct,icon} from './ui.js'
import {iso,month,strategies,accountTypes,incomeTypes,modes} from './model.js'
import {seriesDates} from './sepp/schedule.js'
import {rateSource,rateWindow} from './sepp/rules.js'

// Amounts in these views come from the same month and year records as the
// projection. Keep mandatory payments inside gross distributions everywhere.
const sum=(rows,get)=>rows.reduce((a,r)=>a+get(r),0)
const present=n=>n>.005
const amt=n=>present(Math.abs(n))?money(n):'<span class="g-dash">—</span>'
const shortMonth=s=>dateLabel(s).slice(0,3)
const income=r=>r.pension+r.ss+r.other
const yieldPaid=r=>r.paidInterest+r.paidDividends
const phase=r=>r.count===1?stageLabel(r.stage):r.retired===0?'Working':r.retired<r.count?'Transition':'Retired'
const when=(p,date)=>{
  const n=month(date)-month(p.birth)
  return 'Age '+Math.floor(n/12)+(n%12?' yr '+n%12+' mo':'')
}
const yearsOf=(d)=>Number(d.slice(0,4))
const heading=(label,text='')=>'<div class="g-heading"><h2>'+label+'</h2>'+(text?'<div class="small muted">'+text+'</div>':'')+'</div>'
const scroll=(label,headers,rows,extra='')=>`<div class="scroll g-table" tabindex="0" role="region" aria-label="${label}">
  <table aria-label="${label}"><thead><tr>${headers.map(t=>'<th scope="col">'+t+'</th>').join('')}</tr></thead>
  <tbody>${rows.join('')}</tbody>${extra}</table></div>`
const line=(label,value,cls='')=>`<div class="g-line ${cls}"><dt>${label}</dt><dd>${value}</dd></div>`
const total=(label,value)=>line(label,money(value),'g-total')
const item=(label,value,cls='')=>present(value)?line(label,money(value),cls):''
const metric=(label,value,cls='')=>`<div><span class="small muted">${label}</span><strong class="${cls}">${value}</strong></div>`
const byYear=(result,year)=>result.years.find(r=>r.year===Number(year))
const inYear=(result,year)=>result.months.filter(r=>r.year===year)
const atDate=(result,date)=>result.months.find(r=>r.date===date)
const partial=r=>r.count<12?' · '+r.count+' mo':''
const first=(rows,test)=>rows.find(test)?.date
const accountLabel=(p,i)=>esc(p.accounts[i].name)
const nav=(to,caption)=>`<button type="button" class="btn" data-nav="${to}">${caption}</button>`
const usd=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'})
const cash=n=>usd.format(n)
const methods={manual:'Manual fixed amount',amortization:'Fixed amortization',annuitization:'Fixed annuitization',rmd:'RMD method'}
const tables={single:'Single life',uniform:'Uniform lifetime',joint:'Joint and last survivor'}
const factor=d=>d.seppFactor===null?'—':Number(d.seppFactor.toFixed(6))

export function seppTerms(p,a){
  const {start,unlock}=seriesDates(p,a),s=a.series
  const method=s?methods[s.method]+(s.switchYear?' → RMD in '+s.switchYear:''):money(a.sepp)+'/yr manually entered'
  return method+'<br>Starts '+dateLabel(iso(start))+' · Other draws from '+dateLabel(iso(unlock))
}
function assumptions(p,a){
  const s=a.series,{start,releaseDate,unlock}=seriesDates(p,a)
  const from=s?.firstDay?iso(start)+'-'+String(s.firstDay).padStart(2,'0'):dateLabel(iso(start))
  const timing=`First payment ${from} · Modeled release ${releaseDate} · Other draws from ${dateLabel(iso(unlock))}`
  if(!s)return 'Manual fixed amount · '+cash(a.sepp)+' per full year · Monthly<br>'+timing
  const rate=s.rate===null?'':rateSource(s.rate,rateWindow(s.firstPaymentMonth,s.suppliedRates),s.allowAssumption)
  const source={standard:'',published:' (within published limit)',manual:' (user-supplied limit)',hypothetical:' (hypothetical)'}
  const beneficiary=s.table==='joint'?' · Beneficiary born '+dateLabel(s.beneficiaryBirthMonth):''
  return methods[s.method]+(rate?' · '+Number(s.rate.toFixed(6))+'%'+source[rate]:'')+' · '+tables[s.table]+beneficiary+
    (s.switchYear?' · Switch to RMD in '+s.switchYear:'')+' · '+s.frequency+' · '+s.firstYear+' first year<br>'+
    timing+'<br>Recorded valuation '+cash(s.valuation)+(s.valuationDate?' on '+esc(s.valuationDate):'')
}

// Read due, paid and effective method from the projection, including partial
// years, a one-time method switch, and years when a depleted IRA pays zero.
export function seppSchedules(p,result,{year,selected,paper=false}={}){
  const blocks=[]
  for(const [i,a] of p.accounts.entries()){
    if(a.type!=='sepp'||(year&&!year.accounts[i].seppMethod))continue
    const active=r=>r.accounts[i].seppMethod
    const months=result.months.filter(active)
    const rows=year?months.filter(m=>m.year===year.year):result.years.filter(active)
    if(!rows.length)continue
    // In the release year subsequent discretionary draws belong to the
    // account ledger. Match the estimator's last active balance here.
    const close=new Map(months.map(m=>[m.year,m.accounts[i].balance]))
    const title=accountLabel(p,i)+(year?' · '+year.year:'')
    const headers=year?['Month','Opening']:['Year','Valuation','Factor','Full year']
    headers.push('Due','Paid','Shortfall','End balance')
    const cells=rows.map(r=>{
      const d=r.accounts[i],label=year?shortMonth(r.date):r.year
      const link=year?'data-open-period="'+r.date+'"':'data-guide="'+r.year+'"'
      const row=[paper?label:'<button class="g-link" '+link+'>'+label+'</button>']
      if(year)row.push(money(d.opening))
      else{
        row[0]+='<small>'+methods[d.seppMethod]+'</small>'
        row.push(d.seppValuation===null?'—':money(d.seppValuation),factor(d),cash(d.seppAnnual))
      }
      return [...row,cash(d.seppDue),cash(d.sepp),present(d.seppGap)?'<b class="bad">'+cash(d.seppGap)+'</b>':'—',money(year?d.balance:close.get(r.year))]
    })
    const d=year?.accounts[i]
    const quote=d?'<br><b>'+methods[d.seppMethod]+' · '+cash(d.seppAnnual)+' per full year</b>'+
      (d.seppFactor===null?'':' · '+cash(d.seppValuation)+' valuation · Factor '+factor(d)):''
    const empty=first(months,m=>m.accounts[i].seppDepleted)
    const missed=first(months,m=>present(m.accounts[i].seppGap))
    const alerts=[empty&&'Projected depletion in '+dateLabel(empty),missed&&'First payment shortfall in '+dateLabel(missed)].filter(Boolean)
    const detail=assumptions(p,a)+quote+(alerts.length?'<br><b class="bad">'+alerts.join(' · ')+'</b>':'')
    if(paper){
      blocks.push('<h3>'+title+'</h3><p>'+detail+'</p>'+paperTable(headers,cells,[0]))
      continue
    }
    const footer=d?`<tfoot><tr><th colspan="2" scope="row">Active months</th><td>${cash(d.seppDue)}</td><td>${cash(d.sepp)}</td><td>${cash(d.seppGap)}</td><td></td></tr></tfoot>`:''
    const body=cells.map(([label,...values],j)=>`<tr class="${selected===rows[j]?'g-active':''}"><th scope="row">${label}</th>${values.map(v=>'<td>'+v+'</td>').join('')}</tr>`)
    blocks.push('<section class="g-series"><h3>'+title+'</h3><p class="small muted">'+detail+'</p>'+scroll('72(t) schedule for '+title,headers,body,footer)+'</section>')
  }
  if(!blocks.length)return ''
  const note='Due covers only active months in the projection. Paid is already included in gross withdrawals. End balances stop at the last active month. Verify payment dates and partial years before taking distributions.'
  const rmd=p.accounts.some(a=>a.series?.method==='rmd'||a.series?.switchYear)?' The SEPP RMD method recalculates each year using the January opening balance when available, otherwise the recorded valuation.':''
  if(paper)return '<h2 class="g-page">72(t) payment schedules</h2><p>'+note+rmd+'</p>'+blocks.join('')
  return '<section class="guide panel">'+heading('72(t) payment schedules',year?'Select a month to review cash flow.':'Select a year to review individual payments.')+blocks.join('')+'<div class="g-foot muted">'+note+rmd+'</div></section>'
}

const switchDate=(p,result)=>p.split&&month(p.birth)+p.transition>month(p.retire)?first(result.months,r=>r.stage==='later'):null
function milestones(p,result){
  const events=[
    [p.start,'Plan begins'],[p.retire,'Retirement'],
    [iso(month(p.birth)+714),'Age 59½'],[iso(month(p.birth)+780),'Age 65'],
    ...p.incomes.map(i=>[i.start,i.name+' begins']),
    ...p.expenses.map(e=>[e.start,e.name+' begins']),
    [first(result.months,r=>present(r.rmd)),'First RMD'],
    [first(result.months,r=>present(r.gap)),'First funding gap'],
    [result.firstSeppShortfall?.date,'First SEPP schedule shortfall'],
    [first(result.months,r=>r.guard?.after<r.guard?.before),'First spending cut'],
    [result.months.at(-1).date,'Plan ends']
  ]
  events.push([switchDate(p,result),'Later spending target begins'])
  for(const [i,a] of p.accounts.entries()){
    if(a.type!=='sepp')continue
    const dates=seriesDates(p,a)
    events.push([iso(dates.start),a.name+' · SEPP begins'],
      [iso(dates.unlock),a.name+' · Other draws modeled'],
      [first(result.months,r=>r.accounts[i].seppDepleted),a.name+' · Projected depletion'])
    if(a.series?.switchYear)events.push([a.series.switchYear+'-01',a.name+' · Switch to SEPP RMD method'])
  }
  return events.filter(([d])=>d && atDate(result,d)).sort((a,b)=>a[0].localeCompare(b[0]))
}

function yearControls(result,y){
  const delta=(n,d,caption)=>`<button type="button" class="btn icon g-${d}" data-delta="${n}" aria-label="${caption} year" ${byYear(result,y.year+n)?'':'disabled'}>${icon('chevron')}</button>`
  return `<div class="g-year">${delta(-1,'prev','Previous')}
  <select class="g-select" aria-label="Plan year" data-year-select>${result.years.map(r=>`<option value="${r.year}" ${r===y?'selected':''}>${r.year} · Age ${Math.floor(r.age)}</option>`).join('')}</select>
  ${delta(1,'next','Next')}</div>`
}
function periodControls(p,result,y,m,rows){
  const tab=(key,label)=>`<button type="button" data-period="${key}" aria-pressed="${key===(m?.date||'')}">${label}</button>`
  return `<div class="panel g-period">
    <div class="between">${yearControls(result,y)}
    <select aria-label="Jump to a milestone" class="g-select g-jump" data-jump><option value="">Jump to milestone</option>
    ${milestones(p,result).map(([d,label])=>`<option value="${d}">${dateLabel(d)} · ${esc(label)}</option>`).join('')}</select></div>
    <div class="g-tabs" role="group" aria-label="Period within ${y.year}">
      ${tab('','Full year')}${rows.map(r=>tab(r.date,shortMonth(r.date))).join('')}
    </div></div>`
}
function guardText(g){
  if(!g)return ''
  const action=g.after<g.before?'Cut':g.after>g.before?'Raise':'Hold'
  const change=action==='Hold'?'at '+money(g.after):'from '+money(g.before)+' to '+money(g.after)
  return action+' monthly base spending '+change+' at the '+(Number.isFinite(g.rate)?pct(g.rate):'unfunded')+' review rate.'
}
function actionNotes(p,y,r,rows){
  const warnings=[], notes=[]
  if(y===undefined)throw Error('Select a modeled year.')
  if(y.year===+p.start.slice(0,4)&&!p.start.endsWith('-01'))warnings.push('This opening year omits earlier income and taxes.'+(y.rmd>0?' The RMD estimate uses the starting balance and assumes no earlier payments. Verify the prior December balance and actual distributions.':''))
  if(present(r.gap))warnings.push('Unfunded amount of '+money(r.gap)+'. Revisit spending or accessible funds before following this schedule.')
  if(present(r.seppGap))warnings.push('SEPP payments fall '+cash(r.seppGap)+' below schedule. Only amounts left uncovered after other withdrawals count as funding gaps. Verify the SEPP schedule separately.')
  if(present(r.rmdGap))warnings.push('Required distributions fall short by '+money(r.rmdGap)+'. Check balances and timing.')
  if(y.magiExceeded)warnings.push(y.year+' ACA MAGI of '+money(y.tax.magi)+' exceeds the '+money(p.magi)+' target.')
  const active=rows.filter(m=>r===y||m===r)
  for(const m of active){
    const events=[]
    if(m.date===p.retire)events.push('Retirement spending begins.')
    if(m.stage==='later'&&month(m.date)===month(p.birth)+p.transition&&m.date!==p.retire)events.push('Switch to the later target. Monthly base spending is now '+money(m.base)+'.')
    if(month(m.date)===month(p.birth)+714)events.push('Age 59½. Confirm the exact access date and any remaining restrictions.')
    if(month(m.date)===month(p.birth)+780 && m.retired)events.push('Healthcare spending switches to the age 65 budget.')
    for(const i of p.incomes){
      if(m.date===i.start)events.push(esc(i.name)+' starts.')
      if(i.end && m.date===i.end)events.push('Last payment from '+esc(i.name)+'.')
    }
    if(m.guard)events.push(guardText(m.guard))
    p.accounts.forEach((a,i)=>{
      if(a.series?.switchYear===m.year&&m.date.endsWith('-01'))events.push(accountLabel(p,i)+' switches to the SEPP RMD method. Recalculate each year.')
    })
    if(present(m.rmd))events.push('This period includes '+money(m.rmd)+' in required minimum distributions (RMDs).')
    if(events.length)notes.push('<b>'+shortMonth(m.date)+'</b> · '+events.join(' '))
  }
  if(r!==y && !present(r.gap) && present(y.gap))warnings.push('A funding gap of '+money(y.gap)+' occurs in other months of '+y.year+'. Review the annual schedule.')
  if(r.accounts.some((a,i)=>p.accounts[i].type==='work'&&a.draw>0&&p.accounts[i].rule55) && active.some(m=>m.age<59.5))notes.push('Employer plan access assumes a qualifying separation and plan permission under the Rule of 55.')
  if(!r.retired)notes.push('Salary covers working expenses and wage tax outside this ledger. Account contributions are funded separately.')
  else if(r.retired<r.count)notes.push('Spending covers '+r.retired+' retired month'+(r.retired===1?'':'s')+'. Earnings and working expenses stay outside this ledger.')
  return [warnings,notes].map((list,i)=>list.length?`<div class="${i?'note':'warn'} g-notes">${icon(i?'info':'alert')}<div>${list.map(s=>'<div>'+s+'</div>').join('')}</div></div>`:'').join('')
}

function drawLines(p,r){
  const blocks=[]
  if(present(r.bufferDraw))blocks.push(item('Use surplus cash',r.bufferDraw))
  r.accounts.forEach((a,i)=>{
    const name=accountLabel(p,i)
    const verb=({cash:'Use cash',brokerage:'Sell holdings',roth:'Draw from Roth',ira:'Distribute',work:'Distribute',sepp:'Distribute'})[p.accounts[i].type]
    blocks.push(item('RMD · '+name,a.rmd),item('72(t) · '+name,a.sepp),item(verb+' · '+name,a.draw-a.rmd-a.sepp))
  })
  return blocks.join('')
}
function cashLedger(p,y,r,rows){
  const moneyIn=income(r)+yieldPaid(r)+r.withdrawals
  const period=r===y?String(y.year):dateLabel(r.date)
  const inflows=p.incomes.map((a,i)=>item(esc(a.name),r.incomes[i])).join('')
  const paid=p.accounts.map((a,i)=>a.type==='cash'&&a.payout?
    item('Interest · '+esc(a.name),r.accounts[i].interest):'').join('')
  const proceeds=drawLines(p,r)
  return `<section class="panel">
    <div class="g-head between"><div><h2>${period} cash plan</h2><div class="small muted">${when(p,r.date)} · ${phase(r)}${r===y?partial(r):''}</div></div>
    <div class="g-focus"><span class="small muted">Gross withdrawals</span><strong>${money(r.withdrawals)}</strong></div></div>
    <div class="g-two">
      <section><h3>Cash to collect</h3>
        <dl>${inflows}${paid}${item('Brokerage payouts',r.paidDividends)}
        ${proceeds||'<div class="g-empty">No account withdrawals this period.</div>'}
        ${total('Available cash',moneyIn)}</dl>
      </section>
      <section><h3>Spending and reserves</h3>
        <dl>${line('Base spending',money(r.base))}${item('Healthcare',r.health)}${p.expenses.map((a,i)=>item(esc(a.name),r.expenses[i])).join('')}
        ${line('Set aside for taxes',money(r.taxes))}${item('Save as surplus cash',r.saved)}
        ${total('Total needed',r.spending+r.taxes+r.saved)}${item('Funding gap',r.gap,'bad')}</dl>
      </section>
    </div>
    <div class="g-foot small muted">Withdrawals include required payments. Tax reserves are estimates. Displayed amounts round to whole dollars.</div>
  </section>`
}

function schedule(y,rows,m){
  return `<section class="panel">${heading(y.year+' monthly schedule','Select a month for exact sources.')}
  ${scroll('Monthly cash schedule',
    ['Month','Income','Paid yield','Withdrawals','Spending','Tax reserve','Saved','Gap','End balance'],
    rows.map(r=>`<tr class="${m===r?'g-active':''}"><th scope="row"><button class="g-link" data-open-period="${r.date}">${shortMonth(r.date)}</button></th>
      <td>${amt(income(r))}</td><td>${amt(yieldPaid(r))}</td><td><strong>${money(r.withdrawals)}</strong></td>
      <td>${amt(r.spending)}</td><td>${amt(r.taxes)}</td><td>${amt(r.saved)}</td><td class="bad">${amt(r.gap)}</td><td>${money(r.balance)}</td></tr>`),
     '<tfoot><tr><th scope="row">'+y.year+'</th>'+[income(y),yieldPaid(y),y.withdrawals,y.spending,y.taxes,y.saved,y.gap,y.balance].map(n=>'<td>'+money(n)+'</td>').join('')+'</tr></tfoot>')}
  <div class="g-foot muted small">Income combines pensions, Social Security and other payments. Paid yield includes spendable interest and brokerage payouts. Salary stays outside this schedule.</div></section>`
}
function accounts(p,r){
  if(!r.accounts.length&&!r.buffer&&!r.bufferDraw&&!r.saved)return ''
  const openingBuffer=Math.max(0,r.opening-sum(r.accounts,a=>a.opening))
  const body=r.accounts.map((a,i)=>`<tr><th scope="row">${accountLabel(p,i)}<small>${accountTypes[p.accounts[i].type]}</small></th>
    <td>${money(a.opening)}</td><td>${amt(a.contribution)}</td><td>${amt(a.interest+a.dividends)}</td><td>${amt(a.rmd+a.sepp)}</td>
    <td><strong>${amt(a.draw)}</strong></td><td>${money(a.balance)}</td><td>${money(a.accessible)}</td></tr>`)
  if(present(openingBuffer+r.buffer+r.bufferDraw+r.saved))body.push(`<tr><th scope="row">Surplus cash<small>0% interest</small></th><td>${money(openingBuffer)}</td><td>${amt(r.saved)}</td><td colspan="2"></td><td>${amt(r.bufferDraw)}</td><td>${money(r.buffer)}</td><td>${money(r.buffer)}</td></tr>`)
  return `<section class="panel">${heading('Account movements','Nominal dollars · '+(r.count>1?r.year:dateLabel(r.date)))}
  ${scroll('Account movements',['Account','Start','Added','Yield earned','Required','Total draw','End','Accessible'],body)}
  <div class="g-foot small muted">Required payments are included in total draws. Balances reflect growth and reinvestment. Cash interest is taxable even when retained. Accessible balances apply withdrawal restrictions and cash floors.</div>
  </section>`
}

function bindYears(root,y,change){
  root.querySelector('[data-year-select]').onchange=e=>change(Number(e.target.value),'[data-year-select]')
  for(const btn of root.querySelectorAll('[data-delta]'))btn.onclick=()=>change(y.year+Number(btn.dataset.delta),'[data-delta="'+btn.dataset.delta+'"]')
}
function refocus(root,sel){
  const el=root.querySelector(sel)
  const target=el&&!el.disabled?el:root.querySelector('[data-year-select]')
  target?.focus({preventScroll:true})
}
export function renderGuide(root,p,result,year){
  const defaultMonth=atDate(result,p.retire)
  function draw(y,m,focus){
    const rows=inYear(result,y.year)
    const r=m||y
    root.innerHTML=`<div class="guide stack">
      ${periodControls(p,result,y,m,rows)}${actionNotes(p,y,r,rows)}${cashLedger(p,y,r,rows)}
      ${seppSchedules(p,result,{year:y,selected:m})}${accounts(p,r)}${schedule(y,rows,m)}
      <div class="g-nav"><span class="muted small">Review account restrictions and tax rules before moving money.</span>
      ${nav('balances','Account balances')}${nav('rules','Withdrawal rules')}${nav('taxes','Tax analysis')}</div></div>`
    bindYears(root,y,(next,sel)=>{
      const yr=byYear(result,next),list=inYear(result,next)
      const key=m?String(next)+m.date.slice(4):null
      const match=m?(atDate(result,key)||list[next>y.year?0:list.length-1]):null
      draw(yr,match,sel)
    })
    const go=(d,jump=false)=>{
      if(d)draw(byYear(result,yearsOf(d)),atDate(result,d),'[data-period="'+d+'"]')
      else draw(y,null,'[data-period=""]')
      if(jump)root.querySelector('.g-period').scrollIntoView({block:'start'})
    }
    for(const btn of root.querySelectorAll('[data-period]'))btn.onclick=()=>go(btn.dataset.period)
    for(const btn of root.querySelectorAll('[data-open-period]'))btn.onclick=()=>go(btn.dataset.openPeriod,true)
    root.querySelector('[data-jump]').onchange=e=>{if(e.target.value)go(e.target.value)}
    if(focus)refocus(root,focus)
  }
  const start=byYear(result,year)
  const requestedMonth=atDate(result,year)
  const initial=requestedMonth||defaultMonth
  draw(start||byYear(result,initial.year),start?null:initial)
}

function taxDetail(p,result,y){
  const t=y.tax
  const covered=p.magi>0&&inYear(result,y.year).some(r=>r.retired&&r.age<65)
  const margin=p.magi-t.magi
  const actualDed=Math.min(t.deduction,t.agi)
  const pretax=sum(y.accounts.filter((a,i)=>['ira','work','sepp'].includes(p.accounts[i].type)),a=>a.draw)
  const taxableIncome=y.ordinary-y.salary-y.interest-y.ordinaryYield-pretax
  const summary=covered?`<div class="${y.magiExceeded?'warn':'note'} g-notes">${icon(y.magiExceeded?'alert':'info')}<div><b>ACA MAGI is ${Math.abs(margin)<.005?'at':money(Math.abs(margin))+(margin<0?' above':' below')} your ${money(p.magi)} target.</b> This compares full modeled tax-year income with your target. It does not estimate subsidies.</div></div>`:''
  return `<section class="panel">
    <div class="g-head between">${yearControls(result,y)}<div class="small muted">${p.filing==='joint'?'Married filing jointly':'Single'} · ${phase(y)}${partial(y)}</div></div>
    <div class="g-two">
      <section><h3>Income and deductions</h3><dl>
        ${line('Ordinary income before Social Security',money(y.ordinary))}
        ${item('Including cash interest',y.interest,'g-sub')}
        ${item('Including ordinary brokerage income',y.ordinaryYield,'g-sub')}
        ${item('Including salary',y.salary,'g-sub')}
        ${item('Including pretax withdrawals',pretax,'g-sub')}
        ${present(y.sepp)?line('SEPP portion of pretax withdrawals',cash(y.sepp),'g-sub'):''}
        ${item('Including taxable pension and other payments',taxableIncome,'g-sub')}
        ${line('Long-term gains and qualified dividends',money(y.gains))}
        ${item('Including qualified dividends',y.qualifiedYield,'g-sub')}
        ${item('Including distributions above basis',y.excessROC,'g-sub')}
        ${item('Return of capital excluded from income',y.returnedBasis,'g-sub')}
        ${line('Taxable Social Security',money(t.taxableSS))}
        ${total('Adjusted gross income',t.agi)}
        ${line('Deductions used',money(-actualDed))}
        ${total('Taxable income',t.taxable)}
      </dl></section>
      <section><h3>Tax estimate</h3><dl>
        ${line('Ordinary income tax',money(t.ordinaryTax))}
        ${line('Gains and qualified dividends tax',money(t.gainsTax))}
        ${line('Net investment income tax',money(t.niit))}
        ${total('Federal tax',t.federal)}
        ${line('State tax · '+pct(p.state)+' of AGI',money(t.stateTax))}
        ${total('Combined tax',t.total)}
        ${line('Paid outside plan on wages',money(-y.wageTax))}
        ${total('Reserve from plan',y.taxes)}
      </dl></section>
    </div>
    ${y.interest>.005?`<div class="g-foot small"><b>Cash reserve interest</b> · ${money(y.interest)} earned, ${money(y.paidInterest)} paid out, ${money(y.interest-y.paidInterest)} routed to reserves. Estimated extra tax of <b>${money(y.interestTax)}</b> leaves ${money(y.interest-y.interestTax)} after tax. This isolates the change in combined tax with all other income and withdrawals held constant. The tax is already included above.</div>`:''}
    <div class="g-foot small">ACA modified adjusted gross income (MAGI) of <b>${money(t.magi)}</b> includes ${money(y.ss-t.taxableSS)} of untaxed Social Security. ${y.count<12?'This partial year excludes income outside the projection.':''}</div>
    ${present(y.seppGap)?`<div class="g-foot small bad">A SEPP shortfall of ${cash(y.seppGap)} is excluded from income. Only modeled payments received count toward pretax withdrawals.</div>`:''}
  </section>${summary}`
}

export function renderTaxes(root,p,result){
  const years=result.years
  const federal=sum(years,r=>r.tax.federal),state=sum(years,r=>r.tax.stateTax)
  const wage=sum(years,r=>r.wageTax)
  const flags=years.filter(r=>r.magiExceeded)
  const summary=`<section class="panel">
    ${heading('Lifetime tax estimate',p.start.slice(0,4)+'–'+years.at(-1).year+' · Nominal dollars')}
    <div class="g-metrics">${metric('Federal tax',money(federal))}${metric('State tax',money(state))}
    ${metric('Paid on wages',money(wage))}${metric('Plan tax reserve',money(result.taxes))}</div>
    <div class="g-foot muted small">Federal and state tax less wage-only tax, including any unmet reserve. ${p.magi?flags.length+' retired tax year'+(flags.length===1?'':'s')+' above target in years with pre-65 coverage.':''}</div></section>`
  function draw(y,focus){
    root.innerHTML=`<div class="guide stack">${summary}
      <div class="stack g-detail">${taxDetail(p,result,y)}</div>
      <section class="panel">${heading('Yearly tax breakdown','Select a year to inspect the calculation.')}
      ${scroll('Annual taxes',['Year','AGI','ACA MAGI','Taxable SS','Taxable income','Federal','State','Tax / AGI','Reserve'],
        years.map(r=>`<tr class="${r===y?'g-active':''}">
        <th scope="row"><button type="button" class="g-link" data-tax-row="${r.year}">${r.year}</button>${r.count<12?'<span class="muted small"> · '+r.count+' mo</span>':''}</th>
        <td>${money(r.tax.agi)}</td><td class="${r.magiExceeded?'bad':''}">${r.magiExceeded?'<span class="g-over">Over</span> ':''}${money(r.tax.magi)}</td>
        <td>${amt(r.tax.taxableSS)}</td><td>${money(r.tax.taxable)}</td><td>${money(r.tax.federal)}</td><td>${amt(r.tax.stateTax)}</td>
        <td>${r.tax.agi?pct(100*r.tax.total/r.tax.agi):'—'}</td><td><b>${money(r.taxes)}</b></td></tr>`))}
        </section>
      <div class="note small">Federal estimates use ordinary brackets, preferential gain rates and age-based deductions. Joint filers have equal modeled ages. Tax tables after 2027 increase with plan inflation. Credits, payroll tax and itemized deductions are excluded. The state estimate uses a flat rate.</div>
      <div class="g-nav">${nav('timeline','Tax settings')}${nav('rules','MAGI target')}${nav('methods','Calculation details')}</div></div>`
    bindYears(root,y,(next,sel)=>draw(byYear(result,next),sel))
    root.querySelectorAll('[data-tax-row]').forEach(btn=>btn.onclick=()=>{
      draw(byYear(result,btn.dataset.taxRow),'[data-year-select]')
      root.querySelector('.g-detail').scrollIntoView({block:'start'})
    })
    if(focus)refocus(root,focus)
  }
  draw(byYear(result,yearsOf(p.retire)))
}

// The print copy is a plain set of tables with repeated headers. Avoid chart
// canvas or hidden monthly UI state so year/account instructions print in full.
const paperTable=(keys,rows,wide=[])=>`<table><thead><tr>${keys.map((k,i)=>'<th class="'+(wide.includes(i)?'g-wide':'')+'">'+k+'</th>').join('')}</tr></thead>
  <tbody>${rows.map(row=>'<tr>'+row.map((v,i)=>'<td class="'+(wide.includes(i)?'g-wide':'')+'">'+v+'</td>').join('')+'</tr>').join('')}</tbody></table>`
function planPrint(p,result){
  const retirement=atDate(result,p.retire)
  const targets=spendingPeriods(p).filter(s=>s.active).map(s=>{
    const later=s.key==='later'
    const amount=p.mode==='percent'?pct(later?p.laterPercent:p.percent)+' of opening assets annually':money(later?p.laterSpend:p.spend)+' per month in retirement-start dollars'
    return stageLabel(s.key)+' · '+dateLabel(s.from)+' – '+dateLabel(s.to)+' · '+amount+'.'
  }).join(' ')
  const guard=p.mode==='guardrails'?`Review at ${pct(p.lower)} and ${pct(p.upper)} once a year. Adjust by ${pct(p.step)} within ${pct(p.min)}–${pct(p.max)} of inflation-adjusted spending.`:''
  return `<h1>${esc(p.name)}</h1>
    <p>Retirement withdrawal guide · ${dateLabel(p.start)} – ${dateLabel(result.months.at(-1).date)} · Nominal US dollars</p>
    <h2>Plan settings</h2>
    <p>Retirement starts ${dateLabel(p.retire)} (${when(p,p.retire).toLowerCase()}). Assets at retirement are ${money(result.atRetirement)}. Projected final balance is ${money(result.ending)}.
    ${result.firstGap?'<b>First funding gap in '+dateLabel(result.firstGap.date)+'. Total unfunded amount is '+money(result.gap)+'.</b>':'No modeled funding gap.'}
    ${result.firstSeppShortfall?'<b>SEPP distributions fall below schedule in '+dateLabel(result.firstSeppShortfall.date)+'. Review this separately from spending gaps.</b>':''}</p>
    <p>${modes[p.mode]}. ${p.split?targets+(p.mode==='fixed'?'':' Each phase restarts the annual review cycle.'):(p.mode==='percent'?pct(p.percent)+' of assets each year':money(p.spend)+' a month at retirement')+'.'} Healthcare adds ${money(p.health)} before age 65 and ${money(p.medicare)} from 65 in retirement dollars. Inflation is ${pct(p.inflation)}. ${guard}</p>
    <p>Withdrawal order · ${strategies[p.strategy]}. Use surplus cash first. ${p.filing==='joint'?'Joint':'Single'} filing, ${pct(p.state)} flat state tax, ${money(p.salary)} gross annual salary while working. ${p.jan1?'January 1 birthday for owner deductions. ':''}${p.spouseJan1?'January 1 birthday for spouse deductions. ':''}${p.magi?'Annual ACA MAGI target for years with pre-65 retirement of '+money(p.magi)+'.':''}</p>
    <h2>Opening accounts</h2>
    ${p.accounts.length?paperTable(['Account','Type','Balance','Monthly adds','Growth','Yield','Access and basis'],p.accounts.map(a=>[
      esc(a.name),accountTypes[a.type],money(a.balance),money(a.contribution),a.type==='cash'?'—':pct(a.growth),pct(a.yield),
      ({cash:money(a.floor)+' floor, interest '+(a.payout?'paid out':'held'),brokerage:money(a.basis)+' basis · '+pct(a.ordinaryPct)+' ordinary, '+pct(a.rocPct)+' return of capital, '+pct(100-(a.ordinaryPct+a.rocPct))+' qualified',ira:'Age 59½',
      work:a.rule55&&+p.retire.slice(0,4)>=+p.birth.slice(0,4)+55?'Rule of 55 assumed':'Retirement and 59½',roth:money(a.basis)+' basis, first year '+a.firstYear,
      sepp:a.type==='sepp'?seppTerms(p,a):''})[a.type]
    ]),[0,1,6]):'<p>No accounts.</p>'}
    ${p.incomes.length?'<h2>Income schedule</h2>'+paperTable(['Source','Type','Monthly','Start','End','COLA','Taxable'],p.incomes.map(a=>[esc(a.name),incomeTypes[a.type],money(a.amount),dateLabel(a.start),dateLabel(a.end),pct(a.cola),a.type==='ss'?'Calculated':pct(a.taxable)]),[0,1]):''}
    ${p.expenses.length?'<h2>Additional spending</h2>'+paperTable(['Expense','Monthly','Start','End','Annual increase'],p.expenses.map(a=>[esc(a.name),money(a.amount),dateLabel(a.start),dateLabel(a.end),pct(a.cola)]),[0]):''}
    <h2>First retirement month · ${dateLabel(p.retire)}</h2>
    <p>Plan for ${money(retirement.spending)} in spending and ${money(retirement.taxes)} in taxes. Collect ${money(income(retirement))} in income and ${money(yieldPaid(retirement))} in paid interest and brokerage payouts. Gross withdrawals total ${money(retirement.withdrawals)}. ${present(retirement.gap)?'<b>Funding gap of '+money(retirement.gap)+'.</b>':''}</p>
    <p>These are deterministic estimates, not guaranteed outcomes or personalized tax instructions. Check actual dates, prior balances, plan permissions and tax treatment before moving money. Keep this copy private.</p>`
}
function printedMoves(p,r){
  const chunks=[]
  if(present(r.bufferDraw))chunks.push('Surplus cash '+money(r.bufferDraw))
  r.accounts.forEach((a,i)=>{
    if(!present(a.draw))return
    const details=[]
    if(present(a.rmd))details.push(money(a.rmd)+' RMD')
    if(present(a.sepp))details.push(money(a.sepp)+' SEPP')
    chunks.push(accountLabel(p,i)+' '+money(a.draw)+(details.length?' (includes '+details.join(', ')+')':''))
  })
  return chunks.join(' · ')||'No draws'
}
function printedAlerts(y){
  const flags=[]
  if(present(y.gap))flags.push('Gap '+money(y.gap))
  if(present(y.rmdGap))flags.push('Missed RMD '+money(y.rmdGap))
  if(present(y.seppGap))flags.push('SEPP shortfall '+money(y.seppGap))
  if(y.magiExceeded)flags.push('MAGI over target')
  return flags.join(' · ')
}
export function printGuide(p,result){
  const start=result.months.findIndex(r=>r.date===p.retire)
  const firstYear=result.months.slice(start,start+12)
  const annual=result.years
  const changeover=switchDate(p,result)
  const history=accountHistory(p,result).accounts
  return `<article class="guide-print">${planPrint(p,result)}
    <h2 class="g-page">Opening retirement withdrawals</h2>
    <p>Use income and paid yield first. Move the gross amounts below, then reserve taxes and fund spending. Save any surplus separately. A gap requires another funding source or a spending change.</p>
    ${paperTable(['Month','Income + yield','Gross withdrawals by source','Spending','Tax','Saved','Gap'],
    firstYear.map(r=>[dateLabel(r.date),money(income(r)+yieldPaid(r)),printedMoves(p,r),money(r.spending),money(r.taxes),amt(r.saved),amt(r.gap)]),[2])}
    <h2>Key dates</h2>
    <p>${milestones(p,result).map(([d,label])=>'<b>'+dateLabel(d)+'</b> · '+esc(label)).join(' &nbsp; / &nbsp; ')}</p>
    ${history.length?'<h2>Account low points</h2><p>Includes opening and month-end balances after funding. Drawdowns include withdrawals.</p>'+paperTable(['Account','Lowest balance','When','Largest decline','Final balance'],history.map(a=>[
      esc(a.name),a.low===null?'—':money(a.data[a.low].balance),a.low===null?'Unfunded':a.low===0?'Opening':dateLabel(result.months[a.low-1].date),a.decline===null?'—':pct(a.decline),money(a.data.at(-1).balance)
    ]),[0]):''}
    <h2>Reading the annual schedules</h2>
    <p>Use the monthly schedule in the app for timing. Gross withdrawals include RMDs, 72(t) payments and surplus cash draws. Never add those again. Interest is taxed as earned, including amounts held in cash. Tax reserves exclude taxes covered by wages.</p>
    <p>Before age 59½, verify employer exceptions and Roth basis. Changing a 72(t) schedule can cause retroactive additional tax and interest. Values round to whole dollars. Do not use rounded figures for 72(t) payments. Verify exact annual amounts and timing with the custodian, and review valuations with a qualified professional.</p>
    ${seppSchedules(p,result,{paper:true})}
    <h2 class="g-page">Annual cash flow</h2>
    <p>Income includes pension, Social Security and other payments. Yield includes only cash interest and brokerage payouts paid out. Working expenses and salary are outside the cash flow. Asterisks identify partial years.</p>
    ${paperTable(['Year','Income','Yield','Draws','Spending','Tax reserve','Saved','Gap','End balance'],
      annual.map(r=>[r.year+(r.count<12?'*':''),amt(income(r)),amt(yieldPaid(r)),amt(r.withdrawals),amt(r.spending),amt(r.taxes),amt(r.saved),amt(r.gap),money(r.balance)]))}
    <h2 class="g-page">Annual withdrawal instructions</h2>
    <p>Amounts are gross. Verify required payments and current balances first. Monthly values can change within a year. “Accessible” is the amount available at the end of the period after modeled restrictions.</p>
    ${paperTable(['Year','Age','Withdraw by account','Gross draws','Accessible','Review'],
      annual.map(r=>[r.year,Math.floor(r.age),printedMoves(p,r),money(r.withdrawals),money(r.accessible),
      [changeover&&r.year===yearsOf(changeover)?'Later target from '+dateLabel(changeover):'',printedAlerts(r),r.guard&&r.guard.before!==r.guard.after?guardText(r.guard):''].filter(Boolean).join(' · ')||'—']),[2,5])}
    <h2 class="g-page">Annual tax estimates</h2>
    <p>AGI includes taxable Social Security. ACA MAGI adds back untaxed benefits. The state estimate is a percentage of AGI. Annual estimates exclude unmodeled months, credits, itemized deductions and payroll taxes. Future brackets after 2027 follow assumed inflation.</p>
    ${paperTable(['Year','Cash interest','Taxable SS','AGI','ACA MAGI','Taxable','Federal','State','Plan reserve'],
      annual.map(r=>[r.year,amt(r.interest),amt(r.tax.taxableSS),money(r.tax.agi),money(r.tax.magi),money(r.tax.taxable),money(r.tax.federal),amt(r.tax.stateTax),money(r.taxes)]))}
    </article>`
}
