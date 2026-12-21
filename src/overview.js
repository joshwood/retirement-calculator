import {budgetText,spendingPeriods} from './budgets.js'
import {esc,money,compact,pct,dateLabel,icon} from './ui.js'
import {month,iso,modes} from './model.js'
import {graph,legend,colors,dot,donut,events} from './chart.js'
export const ageAt=(p,d)=>{const n=month(d)-month(p.birth);return Math.floor(n/12)+(n%12===6?'½':n%12?'y '+n%12+'m':'')}
export const risk=x=>x.firstGap
export function status(p,x){
  const f=risk(x)
  const empty=!x.months.some(m=>m.spending>.005)
  const alert=x.firstSeppShortfall||x.firstSeppDepletion
  const sepp=alert?`<button class="tag badtag" data-guide="${alert.date}">SEPP ${x.firstSeppShortfall?'shortfall':'depletion'} · ${dateLabel(alert.date)}</button>`:''
  return sepp+(empty&&!f?'<button class="tag" data-nav="spending">Set spending</button>':f?`<button class="tag badtag" data-guide="${f.year}">${icon('alert',15)} Gap in ${dateLabel(f.date)}</button>`:`<span class="tag">${icon('check',16)} Funded to age ${p.endAge}</span>`)
}
export const metric=(label,value,detail,symbol)=>`<div class="stat"><div>${symbol?icon(symbol,17):''}${label}</div><strong>${value}</strong><span>${detail}</span></div>`
const sum=(rows,f)=>rows.reduce((n,r)=>n+f(r),0)
export function spendingHighlights(p,x){
  return spendingPeriods(p).filter(s=>s.active).map(s=>{
    const r=x.months[month(s.from)-month(p.start)]
    const label=s.key==='early'?'Early spending':'Later spending'
    const detail=dateLabel(r.date)+' · Age '+ageAt(p,r.date)
    const breakdown=money(r.base)+' base + '+money(r.health)+' healthcare + '+money(r.extras)+' extra expenses'
    const amount=`<button class="spending-month" data-guide="${r.date}" title="${breakdown}. Open monthly guide." aria-label="${label}, ${money(r.spending)} per month in ${dateLabel(r.date)}. ${breakdown}. Open monthly guide.">${money(r.spending)}<small>/mo</small></button>`
    return metric(label,amount,detail,'coins')
  })
}
export function renderOverview(root,p,x){
  const first=x.months.find(r=>r.retired),last=x.months.at(-1)
  const retired=x.months.filter(r=>r.retired)
  const highlights=spendingHighlights(p,x)
  const notices=[]
  if(risk(x)){
    const f=risk(x)
    notices.push(`<div class="warn between"><span><b>${dateLabel(f.date)}</b> · ${f.gap>.005?money(f.gap)+' unfunded'+(f.balance>0?' with '+money(f.balance)+' remaining in restricted or protected balances.':'.'):'Required payments fall short.'} Review available accounts and spending.</span><button class="btn" data-guide="${f.year}">Review year</button></div>`)
  }
  if(x.firstSeppShortfall||x.firstSeppDepletion){
    const m=x.firstSeppShortfall,d=x.firstSeppDepletion
    const missed=m?`<b>SEPP schedule shortfall · ${dateLabel(m.date)}</b> · Payments fall ${money(m.seppGap)} below schedule that month. ${x.firstGap?'Any unfunded spending is shown separately.':'Other funds cover all spending and taxes.'}`:''
    const depleted=d?`<b>Projected SEPP depletion · ${dateLabel(d.date)}</b> · A dedicated IRA runs out during its series. Review future payments.`:''
    notices.push(`<div class="warn between"><span>${[missed,depleted].filter(Boolean).join('<br>')}</span><button class="btn" data-guide="${(m||d).date}">Check payment</button></div>`)
  }
  if(!p.accounts.length&&!p.incomes.length)notices.push('<div class="note between">Start with your timeline, then add the accounts that will fund retirement.<button class="btn" data-nav="timeline">Edit timeline</button></div>')
  const magi=x.years.filter(y=>y.magiExceeded)
  if(magi.length)notices.push(`<div class="warn between">ACA income exceeds the target in ${magi.length} year${magi.length===1?'':'s'}, starting in ${magi[0].year}.<button class="btn" data-nav="taxes">Review taxes</button></div>`)
  root.innerHTML=`<div class="stack">
    ${notices.join('')}
    <section class="panel stats overview-stats${highlights.length===2?' two-phases':''}">
    ${metric('At retirement',money(x.atRetirement),dateLabel(p.retire)+' · Age '+ageAt(p,p.retire),'wallet')}
    ${highlights.join('')}
    ${metric('Initial draw rate',x.atRetirement?pct(x.firstRate):'—','First '+Math.min(12,retired.length)+' months · Net draws','percent')}
    ${metric('Ending balance',money(x.ending),dateLabel(last.date)+' · Nominal','trend')}
    <p class="spending-key">Select a spending amount for its breakdown. Each shows the first month of that phase in that month’s dollars, including healthcare and extra expenses.</p>
    </section>
    <div class="charts">
      <section class="panel pad stack plot-panel">
        <div class="between"><h2>Portfolio projection</h2>
        <div class="seg" role="group" aria-label="Projection view">${['Balance','Cash flow','Spending'].map((s,i)=>`<button data-plot="${i}" aria-pressed="${!i}">${s}</button>`).join('')}</div></div>
        <div class="plot"></div>
        <div class="between"><div class="legend"></div><button class="textbtn" data-nav="balances">By account ${icon('chevron',14)}</button></div>
      </section>
      <section class="panel pad mix">
        <div class="between"><h2>Income sources</h2>
        <select class="mini" id="mixyear" aria-label="Retirement income period"><option value="">All years</option>${x.years.filter(y=>y.retired).map(y=>`<option>${y.year}</option>`).join('')}</select></div>
        <div class="mixbody"></div>
      </section>
    </div>
    ${p.split?`<section class="panel pad between"><div class="small"><b>${p.mode==='percent'?'Annual portfolio share':'Monthly base'}</b> · ${budgetText(p)} · ${spendingPeriods(p).every(s=>s.active)?'Switch in '+dateLabel(iso(month(p.birth)+p.transition)):'Only '+first.stage+' target applies'}</div><button class="textbtn" data-nav="stress">Stress tests</button></section>`:''}
    <section class="panel annual">
      <div class="between"><h2>Annual cash flow</h2><div class="row">
      <select id="range" class="mini" aria-label="Years to display"><option value="all">All years</option><option value="ret">Retirement</option><option value="early">Before 59½</option><option value="guard">Guardrail changes</option><option value="gap">Funding gaps</option></select>
      <button data-do="annual" class="btn ghost">${icon('download',16)} CSV</button></div></div>
      <div class="scroll" tabindex="0"><table><thead><tr><th>Year</th><th>Age</th><th>Income</th><th>Gross draws</th><th>Spending</th><th>Taxes</th><th>Saved</th><th>Gap</th><th>End balance</th><th></th></tr></thead><tbody></tbody></table></div>
      <p class="small muted">Select a year for monthly instructions. Income includes pensions, benefits, other payments and investment payouts. Gross draws include reused surplus. Saved is new surplus. Taxes exclude wage tax. Age is shown at the last modeled month.</p>
    </section>
    <section class="panel pad stack">
    <div class="between"><h2>Spending policy</h2><button class="btn" data-nav="spending">${icon('pencil',15)} Edit spending</button></div>
    <div>${modes[p.mode]} · ${p.mode==='guardrails'?pct(p.lower)+' to '+pct(p.upper)+' draw band · '+x.cuts+' cuts and '+x.raises+' raises':p.mode==='percent'?budgetText(p)+' of opening assets':pct(p.inflation)+' annual increase'}</div>
    ${p.mode==='guardrails'?`<div class="scroll"><table><thead><tr><th>Annual review</th><th>Need rate</th><th>Monthly base</th><th>Adjustment</th><th>New base</th></tr></thead><tbody>${retired.filter(m=>m.guard).map(({date,guard:g})=>`<tr><td>${dateLabel(date)}</td><td>${g.rate===null?'—':pct(g.rate)}</td><td>${money(g.before)}</td><td class="${g.change<0?'bad':'good'}">${Math.abs(g.change)<.005?'Hold':money(g.change)}</td><td>${money(g.after)}</td></tr>`).join('')}</tbody></table></div>`:''}
    </section>
  </div>`
  const years=x.years
  const views=[
    [['Nominal balance',years.map(y=>y.balance),colors[0]],['In '+p.start.slice(0,4)+' dollars',years.map(y=>y.balance/(1+p.inflation/100)**((month(y.date)-month(p.start)+1)/12)),colors[1],true]],
    [['Income',years.map(y=>y.pension+y.ss+y.other+y.paidInterest+y.paidDividends),colors[0]],['Withdrawals',years.map(y=>y.withdrawals),colors[1]],['Taxes',years.map(y=>y.taxes),colors[3]]],
    [['Spending',years.map(y=>y.spending),colors[0]],['Healthcare',years.map(y=>y.health),colors[1]],['Extras',years.map(y=>y.extras),colors[2]],['Gap',years.map(y=>y.gap),colors[5]]]
  ]
  const show=v=>{
    root.querySelectorAll('[data-plot]').forEach(b=>b.setAttribute('aria-pressed',+b.dataset.plot===v))
    graph(root.querySelector('.plot'),years,views[v],events(p,x))
    root.querySelector('.legend').innerHTML=legend(views[v])
  }
  root.querySelectorAll('[data-plot]').forEach(b=>b.onclick=()=>show(+b.dataset.plot))
  show(0)
  const select=root.querySelector('#mixyear')
  function mix(){
    const rows=retired.filter(r=>!select.value||r.year===+select.value)
    // Count a required distribution saved and later drawn only once. Exclude
    // the re-use of surplus created within the selected period.
    let reused=0,pool=0
    for(const r of rows){const used=Math.min(pool,r.bufferDraw);pool+=r.saved-used;reused+=used}
    const parts=[['Withdrawals',sum(rows,r=>r.withdrawals)-reused],['Social Security',sum(rows,r=>r.ss)],['Pensions',sum(rows,r=>r.pension)],['Brokerage payouts',sum(rows,r=>r.paidDividends)],['Cash interest',sum(rows,r=>r.paidInterest)],['Other income',sum(rows,r=>r.other)]].map(([label,v],i)=>[label,v,colors[i]]).filter(a=>a[1]>.005)
    const total=sum(parts,a=>a[1])
    root.querySelector('.mixbody').innerHTML=donut(parts,'Avg / month',total/rows.length<100000?money(total/rows.length):compact(total/rows.length))+
    '<div class="mixlist">'+(parts.map(([label,v,c])=>`<div>${dot(c)}<span>${label}</span><b>${(v/total*100).toFixed(1)}%</b></div>`).join('')||'<p class="muted small">No retirement income in this period.</p>')+'</div>'
  }
  select.onchange=mix;mix()
  const range=root.querySelector('#range')
  function table(){
    const rows=years.filter(y=>({all:true,ret:y.retired,early:y.retired&&y.age-(y.retired-1)/12<59.5,guard:Math.abs(y.guard?.change)>.005,gap:y.gap>.005})[range.value])
    const amt=v=>v>.005?money(v):'<span class="muted">—</span>'
    root.querySelector('tbody').innerHTML=rows.map(y=>`<tr data-guide="${y.year}"><td><button class="textbtn">${y.year}</button></td><td>${Math.floor(y.age)}</td><td>${amt(y.pension+y.ss+y.other+y.paidInterest+y.paidDividends)}</td><td>${amt(y.withdrawals)}</td><td>${amt(y.spending)}</td><td>${amt(y.taxes)}</td><td>${amt(y.saved)}</td><td class="bad">${amt(y.gap)}</td><td><b>${money(y.balance)}</b></td><td>${icon('chevron',15)}</td></tr>`).join('')||'<tr><td colspan="10">No years match this filter.</td></tr>'
    root.querySelector('.annual .scroll').scrollTop=0
  }
  range.onchange=table;table()
}
