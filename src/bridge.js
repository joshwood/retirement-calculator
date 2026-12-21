import {esc,money,dateLabel,icon} from './ui.js'
import {month,iso} from './model.js'
import {ageAt,metric,risk} from './overview.js'
import {project} from './engine.js'
import {validate} from './validate.js'
import {graph,colors,legend} from './chart.js'
import {seppSchedules,seppTerms} from './guide.js'
const sum=(a,f)=>a.reduce((n,x)=>n+f(x),0)
const table=(labels,rows)=>`<div class="scroll"><table><thead><tr>${labels.map(l=>'<th>'+l+'</th>').join('')}</tr></thead><tbody>${rows.map(row=>'<tr>'+row.map(v=>'<td>'+v+'</td>').join('')+'</tr>').join('')}</tbody></table></div>`
const firstGap=x=>risk(x)?'<span class="bad">'+dateLabel(risk(x).date)+'</span>':'<span class="good">None</span>'
function bridge(p,x){
  const first=x.months.find(m=>m.retired)
  const born=month(p.birth),normal=born+714,start=month(p.retire)
  const early=x.months.filter(m=>m.retired&&m.age<59.5)
  const gap=early.find(m=>m.gap>.005)
  const surplus=Math.max(0,first.opening-sum(first.accounts,a=>a.opening))
  const open=surplus+sum(first.accounts,a=>a.openingAccess)
  const rows=p.accounts.map((a,i)=>{
    const d=first.accounts[i],rule=a.rule55&&+p.retire.slice(0,4)>=+p.birth.slice(0,4)+55
    const when=m=>m<=start?'At retirement':dateLabel(iso(m))
    const terms={
      cash:a.floor?money(a.floor)+' protected':'All cash available',
      brokerage:'Sales may realize gains',
      work:rule&&start<normal?'Rule of 55 at separation':when(normal),
      roth:'Regular basis, then full access · '+when(Math.max(normal,(a.firstYear+5)*12)),
      ira:when(normal),
      sepp:a.type==='sepp'?seppTerms(p,a):''}
    return [esc(a.name),money(d.opening),money(d.openingAccess),money(sum(early,m=>m.accounts[i].draw)),terms[a.type]]
  })
  if(surplus>.005||early.some(m=>m.bufferDraw>.005))rows.push(['Surplus cash',money(surplus),money(surplus),money(sum(early,m=>m.bufferDraw)),'Includes saved income'])
  return `<div class="panel stats">
    ${metric('Before 59½',early.length+' mo',dateLabel(p.retire)+' · Age '+ageAt(p,p.retire),'clock')}
    ${metric('Available initially',money(open),'Before tax and distributions','wallet')}
    ${metric('Locked or protected',money(Math.max(0,first.opening-open)),'At retirement','lock')}
    ${metric('Bridge gap',money(sum(early,m=>m.gap)),gap?'Check '+dateLabel(gap.date):early.length?'No early shortfall':'No early months','shield')}
  </div>
  <div class="${gap?'warn':'note'} between"><div>${early.length?`<b>${dateLabel(p.retire)} through ${dateLabel(early.at(-1).date)}</b> · ${money(sum(early,m=>m.spending))} of spending and ${money(sum(early,m=>m.taxes))} in tax reserves.${gap?' Review the first gap before relying on this plan.':''}`:'Your retirement starts at or after 59½. Employer plans and Roth earnings can still have restrictions.'}</div>
  <button class="btn" data-guide="${gap?.date||p.retire}">${icon('list',16)} ${gap?'Inspect gap':'First month'}</button></div>
  ${x.firstSeppShortfall?`<div class="warn">SEPP distributions fall below schedule in ${dateLabel(x.firstSeppShortfall.date)}. Only uncovered spending and taxes count toward the bridge gap. <button class="textbtn" data-guide="${x.firstSeppShortfall.date}">Review payment</button></div>`:''}
  ${x.firstSeppDepletion?`<div class="warn">A dedicated SEPP IRA runs out in ${dateLabel(x.firstSeppDepletion.date)}. Review the projected income from that account. <button class="textbtn" data-guide="${x.firstSeppDepletion.date}">Review depletion</button></div>`:''}
  <section class="panel pad between">
    <div><h2>Plan 72(t) withdrawals</h2>
    <p class="small muted">Compare income, required IRA balances and interest rates before applying a schedule.</p></div>
    <button class="btn primary" data-nav="sepp">${icon('calculator',16)} Open SEPP planner</button>
  </section>
  <section class="panel pad stack"><div class="between"><h2>Access at retirement</h2><button class="btn" data-nav="accounts">${icon('wallet',16)} Edit accounts</button></div>
  ${table(['Account','Opening balance','Available','Draws before 59½','Access terms'],rows)}
  <p class="small muted">Available means discretionary access at the start of ${dateLabel(p.retire)}. Draws include 72(t) distributions. Interest and brokerage distributions paid directly to spending are separate. Check exact dates before using funds. The modeled 59½ month is ${dateLabel(iso(normal))}.${p.split&&p.transition!==714?' Your spending transition does not change these access dates.':''}</p></section>
  ${seppSchedules(p,x)}
  <section class="panel pad stack"><h2>Accessible assets over time</h2><div class="plot" style="height:230px"></div><div class="legend"></div></section>`
}
export function renderBridge(root,p,x,apply){
  const early=x.months.filter(m=>m.retired&&m.age<59.5)
  const groups=x.years.map(y=>early.filter(m=>m.year===y.year)).filter(g=>g.length)
  root.innerHTML=`<div class="stack">${bridge(p,x)}
    ${early.length?`<section class="panel pad stack"><h2>Bridge spending by year</h2>${table(['Year','Months','Income & yield','Gross draws','Spending','Taxes','Saved','Gap','Available at end'],groups.map(g=>[`<button class="textbtn" data-guide="${g[0].date}">${g[0].year}</button>`,g.length,money(sum(g,m=>m.pension+m.ss+m.other+m.paidInterest+m.paidDividends)),...['withdrawals','spending','taxes','saved','gap'].map(k=>money(sum(g,m=>m[k]))),money(g.at(-1).accessible)]))}
    <p class="muted small">Only retired months before 59½ appear here. Select a year to open its first bridge month.</p></section>`:''}
    <section class="panel pad stack"><h2>Test a different retirement date</h2>
    <p class="small muted">Compare the whole plan with earlier or later retirement. The monthly starting budget stays in retirement dollars. Contributions, wages, manual SEPP starts and assumed separation follow retirement. Calculated SEPP schedules, pensions, benefits and extra expenses keep their calendar dates.</p>
    <form id="dates" class="inlinefields" autocomplete="off"><label>Test month<input name="trial" type="month" placeholder="YYYY-MM" required min="${p.start}" max="${x.months.at(-1).date}" value="${p.retire}"></label><button class="btn primary">Test date</button></form>
    <div id="alternatives"></div><p class="small muted">Use Timeline to check eligibility and calendar dates before committing to an actual retirement. A SEPP amount must be reverified if the start date changes.</p>
    </section></div>`
  const rows=x.years.filter(y=>y.retired)
  const series=[['Total balance',rows.map(r=>r.balance),colors[0]],['Accessible',rows.map(r=>r.accessible),colors[1],true]]
  graph(root.querySelector('.plot'),rows,series)
  root.querySelector('.legend').innerHTML=legend(series)
  const form=root.querySelector('#dates'),box=root.querySelector('#alternatives')
  function run(){
    const trial=form.elements.trial.value
    try{validate({...p,retire:trial})}catch(e){box.innerHTML='<div class="warn">'+esc(e.message)+'</div>';return}
    const dates=[...new Set([month(p.start),month(p.retire),month(p.birth)+714,...[-24,-12,-6,0,6,12,24].map(s=>month(trial)+s)])].sort((a,b)=>a-b)
    const entries=[]
    for(const m of dates){
      const d=iso(m),next={...p,retire:d}
      try{validate(next)}catch{continue}
      const r=d===p.retire?x:project(next)
      entries.push([dateLabel(d)+(d===trial&&d!==p.retire?' · Test':''),ageAt(p,d),money(r.atRetirement),firstGap(r),money(r.gap),r.firstSeppShortfall?dateLabel(r.firstSeppShortfall.date):'—',...(p.accounts.some(a=>a.series)?[r.firstSeppDepletion?dateLabel(r.firstSeppDepletion.date):'—']:[]),money(r.ending),d===p.retire?'<b>Current</b>':`<button class="textbtn" data-retire="${d}">Use date</button>`])
    }
    box.innerHTML=table(['Retirement','Age','At retirement','First gap','Total gap','SEPP shortfall',...(p.accounts.some(a=>a.series)?['SEPP depletion']:[]),'Ending balance',''],entries)
    box.querySelectorAll('button').forEach(b=>b.onclick=()=>apply({...p,retire:b.dataset.retire}))
  }
  form.onsubmit=e=>{e.preventDefault();run()};run()
}
