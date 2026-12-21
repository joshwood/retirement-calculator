import {month,iso} from './model.js'
import {dateLabel,esc,icon} from './ui.js'
import {project} from './engine.js'
import {seriesDates} from './sepp/schedule.js'
import {allocateSeries} from './seppAllocation.js'
import {illustrateSeries} from './seppIllustration.js'

const usd = new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'})
const cash = n => usd.format(Math.abs(n)<.005?0:n)
const delta = n => (n>=.005?'+':'') + cash(n)
const labels = {rmd:'RMD',amortization:'Fixed amortization',annuitization:'Fixed annuitization'}
const cents = n => Math.round(n*100)/100
const prior = first => (Number(first.slice(0,4))-1)+'-12-31'
const value = (s,day) => day ? s+'-'+String(day).padStart(2,'0') : s
const sum = (rows,key) => rows.reduce((total,row)=>total+row[key],0)

// Store only applicable inputs. The rate solver's unrounded result is used
// again when the plan is opened. Dollar amounts are quoted to cents.
export function makeSeries(state,q,settings) {
  const fixed = q.method !== 'rmd'
  return {
    method:q.method, table:q.table, birthMonth:state.birthMonth,
    beneficiaryBirthMonth:q.table==='joint'?state.beneficiaryBirthMonth:'',
    firstPaymentMonth:q.firstPaymentMonth, rate:q.rate,
    suppliedRates:fixed?structuredClone(state.suppliedRates):[],
    allowAssumption:q.rateSource==='hypothetical', valuation:cents(q.balance),
    frequency:settings.frequency, switchYear:fixed?settings.switchYear:0,
    firstYear:settings.firstYear, birthDay:settings.birthDay, firstDay:settings.firstDay,
    valuationDate:fixed?settings.valuationDate:prior(q.firstPaymentMonth)
  }
}

function summarize(result,index) {
  const months = result.months.filter(m=>m.accounts[index].seppMethod)
    .map(m=>({date:m.date,...m.accounts[index]}))
  if (!months.length || months[0].seppDue<.005) throw Error('The first installment rounds to zero. Increase the payment or adjust the first year.')
  const years = result.years.filter(y=>y.accounts[index].seppMethod).map(y=>{
    const rows = months.filter(m=>m.date.startsWith(String(y.year)))
    return {...y.accounts[index],year:y.year,last:rows.at(-1).balance}
  })
  return {months,years,last:months.at(-1),paid:sum(months,'sepp'),gap:sum(months,'seppGap'),
    depleted:months.find(m=>m.seppDepleted),missed:months.find(m=>m.seppGap>.005)}
}

export function previewSeries(plan,index,s,growth) {
  const dates = seriesDates(plan,{series:s})
  let allocation, error
  if (index!==null) {
    try {
      allocation = allocateSeries(plan,index,s)
    } catch (e) {
      error = e.message
    }
  }
  const run = series => allocation
    ? project(series===s ? allocation.plan : allocateSeries(plan,index,series).plan)
    : illustrateSeries(series,growth)
  const result = run(s)
  const accountIndex = allocation?.index ?? 0
  const flow = summarize(result,accountIndex)
  const fixed = s.switchYear ? summarize(run({...s,switchYear:0}),accountIndex) : null
  return {s,dates,allocation,error,result,flow,fixed,growth,source:index===null?null:plan.accounts[index]}
}

function grid(rows) {
  return `<div class="sp-stats">${rows.map(([label,amount,detail])=>
    `<div><span>${label}</span><strong>${amount}</strong><small>${detail}</small></div>`).join('')}</div>`
}

function table(head,rows) {
  return `<div class="scroll" tabindex="0"><table><thead><tr>${head.map(h=>`<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${
    rows.map(row=>`<tr>${row.map(cell=>`<td>${cell}</td>`).join('')}</tr>`).join('')
  }</tbody></table></div>`
}

function impact(p,base,preview) {
  const {result,flow} = preview
  const rows = flow.years.map(({year})=>{
    const old = base.years.find(y=>y.year===year)
    const next = result.years.find(y=>y.year===year)
    const check = p.magi && next.magiExceeded ? ' <b class="bad">Over target</b>' : ''
    return [year,cash(old.tax.magi),cash(next.tax.magi)+check,delta(next.tax.magi-old.tax.magi),
      cash(next.tax.total),delta(next.tax.total-old.tax.total)]
  })
  const first = flow.years[0].year
  const change = (key,label) => [label,cash(base[key]),cash(result[key]),delta(result[key]-base[key])]
  return `<section class="stack"><h3>Household impact</h3>
    <p class="small muted">Compared with your current plan, including any payments being replaced. Each row covers the full modeled calendar year. The MAGI target is a planning guide for coverage years. Premiums and subsidies are not calculated.</p>
    ${table(['Year','Current MAGI','New MAGI','Change','New total tax','Tax change'],rows)}
    <h3>Across the whole projection</h3>
    ${table(['Measure','Current plan','With this series','Change'],[change('taxes','Taxes beyond wage tax'),change('gap','Unfunded spending & tax'),change('ending','Final assets')])}
    <p class="small muted">The ${first} row includes taxes on wages. Projection totals count only the additional taxes funded by the plan. A change in other withdrawals can offset the gross payment.</p></section>`
}

export function scheduleMarkup(p,base,preview,printing=false) {
  const {s,dates,flow,fixed,allocation,error,growth,source} = preview
  const {last,years,months,depleted,gap,missed,paid} = flow
  const partial = month(last.date)+1 < dates.release
  const warnings = [
    error && `Cannot apply this split. ${error} The schedule below is a separate illustration.`,
    partial && 'The plan ends before release. Totals only cover the projected months.',
    depleted && `Dedicated IRA depleted in ${dateLabel(depleted.date)}.`,
    missed && `First missed amount in ${dateLabel(missed.date)}. Total unpaid ${cash(gap)}.`,
    (s.allowAssumption || s.suppliedRates.length>0) && 'This illustration includes unverified interest rate inputs.',
    allocation && preview.result.firstGap && `Household funding gap begins ${dateLabel(preview.result.firstGap.date)}.`
  ].filter(Boolean)
  const funding = allocation ? `<p class="note">Of the <b>${cash(source.balance)}</b> in ${esc(source.name)} at ${dateLabel(p.start)}, the plan dedicates <b>${cash(allocation.allocated)}</b> to this series${allocation.remainder?' and leaves <b>'+cash(allocation.remainder)+'</b> in a regular IRA':''}. Future contributions stay outside the dedicated IRA.</p>`
    : `<p class="note">Standalone illustration at ${growth}% annual return. No plan accounts or household taxes included.</p>`
  const annual = table(['Year','Method','Valuation','Factor','Scheduled','Paid','IRA balance'],years.map(y=>[
    y.year,labels[y.seppMethod],cash(y.seppValuation),Number(y.seppFactor.toFixed(6)),cash(y.seppDue),cash(y.sepp),cash(y.last)]))
  const installments = table(['Month','Opening IRA','Scheduled','Paid','Unpaid','Closing IRA'],months.map(m=>[
    dateLabel(m.date),cash(m.opening),cash(m.seppDue),cash(m.sepp),cash(m.seppGap),cash(m.balance)]))
  const fold = (title,html) => printing ? `<h3>${title}</h3>${html}` : `<details><summary>${title}</summary>${html}</details>`
  return `<div class="stack">
    ${warnings.map(text=>`<p class="warn">${esc(text)}</p>`).join('')}
    ${funding}
    ${grid([['Total gross paid',cash(paid),`${months.filter(m=>m.seppDue>0).length} installments scheduled`],
      [`IRA after ${dateLabel(last.date)}`,cash(last.balance),`${Number((100*last.balance/s.valuation).toFixed(1))}% of valuation`],
      ['Estimated release',dates.releaseDate.length===7?dateLabel(dates.releaseDate):dates.releaseDate,`Other draws from ${dateLabel(iso(dates.unlock))}`]])}
    ${fixed?`<p class="note">Switching to RMD in ${s.switchYear} changes gross payments by <b>${delta(paid-fixed.paid)}</b> and the closing IRA by <b>${delta(last.balance-fixed.last.balance)}</b> compared with staying fixed for the same period.</p>`:''}
    <h3>Annual payment schedule</h3>${annual}
    <p class="muted small">The last row stops at the last modeled restricted month. The RMD method uses each year’s January opening balance when available. An annual payment happens in the first active month of the year. Other installments restart each January.</p>
    ${allocation?fold('Compare taxes, MAGI and final assets',impact(p,base,preview)):''}
    ${fold('Monthly payment detail',installments)}
  </div>`
}

function formMarkup(accounts) {
  return `<div class="between wrap"><div><h2 tabindex="-1">Payment schedule</h2><p class="muted small" data-caption></p></div>
    <button class="btn" type="button" data-edit>Adjust estimate</button></div>
    <form class="stack" autocomplete="off" novalidate>
      <div class="sp-options">
        <label>Funding account<select name="funding"><option value="">Standalone illustration</option>
          ${accounts.map(a=>`<option value="${a.index}">${esc(a.name)}</option>`).join('')}</select></label>
        <label>Payment frequency<select name="payout">
          <option value="monthly">Monthly</option><option value="quarterly">Quarterly</option><option value="annual">Annually</option></select></label>
        <label>First calendar year<select name="partial">
          <option value="prorated">Prorate by active months</option><option value="full">Full annual amount</option></select></label>
        <label data-switch>One-time switch to RMD<select name="switchYear"></select></label>
        <label data-growth>Annual investment return (%)<input name="growth" type="number" min="-50" max="50" step="any" value="4"></label>
      </div>
      <p class="small muted" data-source-note></p>
      <details data-dates>
        <summary>Valuation and exact dates <span class="muted small" data-date-note></span></summary>
        <div class="sp-options">
          <label>Valuation date<input type="date" name="valuationDate" placeholder="YYYY-MM-DD"></label>
          <label>Day of birth (optional)<input type="number" name="birthDay" min="1" max="31" placeholder="1–31"></label>
          <label>First payment day (optional)<input type="number" name="firstDay" min="1" max="31" placeholder="1–31"></label>
        </div>
        <p class="small muted">Use the day within the birth and payment months above. Valuation defaults to the previous December 31. For a different date, use a manual valuation or solve for the balance. Monthly projections approximate a statement date with the opening of that month.</p>
      </details>
    </form>
    <div data-flow></div>
    <div class="stack sp-confirm">
      <p class="muted small">This estimate assumes payments stop before the release month, with a prorated final calendar year. Missing days use month-level timing. Verify the actual valuation, beneficiary, payment dates, partial years and any switch with a qualified tax professional.</p>
      <label class="row" data-consent><input type="checkbox"> I understand this changes my projection only. No funds move and no tax election is made.</label>
      <div class="between wrap"><button class="btn" type="button" data-print-flow>${icon('print',16)} Print schedule</button>
        <button class="btn primary" type="button" data-apply-series disabled>Apply to plan</button></div>
    </div>`
}

export function mountStrategy(root,plan,projection,accounts,initial,apply,print) {
  const panel = root.querySelector('[data-strategy]')
  panel.innerHTML = formMarkup(accounts)
  const find = sel=>panel.querySelector(sel)
  const form = find('form'), f = form.elements
  const consent = find('[data-consent] input')
  const submit = find('[data-apply-series]'), output = find('[data-flow]')
  const review = root.querySelector('[data-schedule]')
  const printButton = root.querySelector('[data-print-quote]')
  const saved = initial?.series
  f.funding.value = initial?.index ?? ''
  f.payout.value = saved?.frequency ?? 'monthly'
  f.partial.value = saved?.firstYear ?? 'prorated'
  f.birthDay.value = saved?.birthDay || (plan.jan1?1:'')
  f.firstDay.value = saved?.firstDay || ''
  let q, state, report, preview, lastStart, lastBirth, lastSource
  let projected = false
  function draw() {
    preview = null
    consent.checked = false
    submit.disabled = true
    find('[data-consent]').hidden = submit.hidden = true
    find('[data-print-flow]').disabled = true
    const index = f.funding.value==='' ? null : +f.funding.value
    const source = plan.accounts[index]
    const before = source?.type==='sepp'
    const standalone = !source
    const returnRate = source ? source.growth+source.yield : f.growth.valueAsNumber
    find('[data-growth]').hidden = !standalone
    find('[data-source-note]').textContent = source
      ? `${before?'Replaces this schedule in your projection. ':''}The split assumes ${Number(returnRate.toFixed(4))}% annual growth including yield and reserves funds at projection start. ${source.contribution?'Future contributions cannot fund the split. ':''}${source.balance<cents(q.balance)?'Opening balance is '+cash(source.balance)+' in '+dateLabel(plan.start)+'.':''}`
      : 'Use an independent return assumption to model a single IRA. Select a funding account for household taxes and a plan preview.'
    find('[data-date-note]').textContent = f.valuationDate.value
    const s = makeSeries(state,q,{
      frequency:f.payout.value, switchYear:+f.switchYear.value, firstYear:f.partial.value,
      valuationDate:f.valuationDate.value, birthDay:f.birthDay.value===''?0:f.birthDay.valueAsNumber,
      firstDay:f.firstDay.value===''?0:f.firstDay.valueAsNumber
    })
    find('[data-caption]').textContent = `${labels[q.method]} · ${cash(s.valuation)} valuation · ${cash(q.payment)} annualized from ${dateLabel(s.firstPaymentMonth)}`
    try {
      if (![f.birthDay,f.firstDay].every(el=>el.validity.valid)) throw Error('Check the optional days under Valuation and exact dates.')
      if (standalone && !Number.isFinite(returnRate)) throw Error('Enter an annual investment return for this illustration.')
      preview = previewSeries(plan,index,s,returnRate)
      output.innerHTML = scheduleMarkup(plan,projection,preview)
      find('[data-print-flow]').disabled = false
      if (preview.allocation) {
        find('[data-consent]').hidden = submit.hidden = false
        submit.textContent = before?'Replace in plan':'Apply to plan'
      } else if (!accounts.length) {
        output.insertAdjacentHTML('beforeend','<button class="textbtn" data-nav="accounts">Add a traditional IRA in Accounts</button>')
      }
    } catch (error) {
      preview = null
      output.innerHTML = `<p class="warn" role="alert">${esc(error.message)}</p>`
    }
  }
  form.onsubmit = event=>event.preventDefault()
  form.oninput = draw
  consent.onchange = ()=>{ submit.disabled = !consent.checked || !preview?.allocation }
  submit.onclick = ()=>{
    if (consent.checked && preview?.allocation) apply(preview.allocation.plan)
  }
  find('[data-edit]').onclick = ()=>{
    const target = root.querySelector('.sepp-inputs')
    target.scrollIntoView({block:'start'})
    target.querySelector('[aria-pressed=true]').focus({preventScroll:true})
  }
  printButton.onclick = ()=>{if(q)print(report)}
  find('[data-print-flow]').onclick = ()=>{
    if (!preview) return
    const {s} = preview
    const timing = `Born ${value(s.birthMonth,s.birthDay)} · First payment ${value(s.firstPaymentMonth,s.firstDay)} · Valuation ${s.valuationDate} · ${s.frequency} · ${s.firstYear} first year`
    const assumptions = `Investment return ${Number(preview.growth.toFixed(4))}% · ${s.switchYear?'Switch to RMD in '+s.switchYear:'No method switch'}`
    print(report+`<h2>Modeled payment schedule</h2><p>${timing}</p><p>${assumptions}</p>${scheduleMarkup(plan,projection,preview,true)}<p>${esc(find('.sp-confirm p').textContent)}</p>`)
  }
  review.onclick = ()=>{
    if (!q) return
    panel.hidden = false
    draw()
    find('h2').focus({preventScroll:true})
    panel.scrollIntoView({block:'start'})
  }
  return (inputs,quote,estimate,projectionSource)=>{
    state = inputs
    q = quote
    report = estimate
    review.disabled = printButton.disabled = !q
    if (!q) {
      panel.hidden = true
      preview = null
      output.replaceChildren()
      return
    }
    if (lastSource!==projectionSource && projectionSource) f.funding.value = projectionSource
    lastSource = projectionSource
    projected = state.solveFor!=='balance' && Boolean(projectionSource)
    const first = q.firstPaymentMonth, rmd = q.method==='rmd'
    if (lastBirth && lastBirth!==state.birthMonth) f.birthDay.value = ''
    if (lastStart!==first) {
      f.valuationDate.value = !lastStart && saved ? saved.valuationDate : prior(first)
      if (lastStart) f.firstDay.value = ''
    }
    if (rmd || projected) f.valuationDate.value = prior(first)
    f.valuationDate.disabled = rmd || projected
    f.valuationDate.min = prior(first)
    f.partial.disabled = first.endsWith('-01')
    if (f.partial.disabled) f.partial.value = 'full'
    else if (lastStart?.endsWith('-01')) f.partial.value = 'prorated'
    find('[data-switch]').hidden = rmd
    const year = +first.slice(0,4)
    const end = Math.max(month(first)+60,month(state.birthMonth)+714)
    const selected = lastStart===first ? +f.switchYear.value : !lastStart && saved ? saved.switchYear : 0
    f.switchYear.innerHTML = '<option value="0">No switch</option>'
    for(let y=year+1;y*12<end;y++) f.switchYear.add(new Option('January '+y,y,false,selected===y))
    lastStart = first
    lastBirth = state.birthMonth
    if (!panel.hidden) draw()
  }
}
