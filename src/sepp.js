import {compareSepp,initialSeppInputs,projectedValuation} from './sepp/compare.js'
import {mountStrategy} from './seppPlan.js'
import {rateWindow} from './sepp/rules.js'
import {iso,month} from './model.js'
import {dateLabel,esc,icon} from './ui.js'
import {lifeExpectancy} from './sepp/data/life.js'
import {amortizationFactor} from './sepp/calculator.js'

// Retain the fixed amortization helper for existing callers.
export function amortized(age,balance,rate,goal){
  if(!Number.isInteger(age)||age<18||age>60||!Number.isFinite(rate)||rate<0||rate>5||!Number.isFinite(balance)||balance<0||!Number.isFinite(goal)||goal<0)throw Error('Check age, balance and assumed rate.')
  const years=lifeExpectancy('single',age)
  const factor=amortizationFactor(years,rate)
  return {years,payment:balance/factor,principal:goal*factor}
}

const names = {amortization:'Fixed amortization', annuitization:'Fixed annuitization', rmd:'RMD method'}
const helpText = {
  basis:'<strong>Single life</strong> uses your age. <strong>Uniform lifetime</strong> assumes a beneficiary ten years younger and uses only your age. <strong>Joint and last survivor</strong> uses your age and your designated beneficiary’s age. A longer life expectancy generally lowers the payment for the same balance.',
  rate:'This rate sets the fixed payment. A higher rate means a smaller IRA can fund the same income goal. Your investment return is separate. See Rate limits &amp; sources for the ceiling that applies to your start month.',
  amortization:'This method spreads the IRA balance over the IRS life expectancy period using your chosen interest rate. The annual payment stays fixed. The life expectancy period is separate from how long you must take payments.',
  annuitization:'This method uses IRS survival probabilities and your chosen interest rate to calculate a fixed annual payment. It uses annuity math without requiring you to buy an annuity.',
  rmd:'The required minimum distribution (RMD) method divides the IRA balance, generally from the previous December 31, by that year’s life expectancy factor. Payments can rise or fall, so the income goal applies only to year one.'
}

function help(key, label = names[key]) {
  return `<span class="sp-help">
    <button type="button" aria-label="About ${label}" aria-describedby="sp-tip-${key}">${icon('info',17)}</button>
    <span role="tooltip" id="sp-tip-${key}" hidden>${helpText[key]}</span>
  </span>`
}

// Delegate to the layout because the method rows are replaced on each estimate.
function bindHelp(layout) {
  let active, pinned, listeners
  function close() {
    if (!active) return
    active.querySelector('[role=tooltip]').hidden = true
    listeners.abort()
    active = null
    pinned = false
  }
  function show(item) {
    if (item === active) return
    close()
    active = item
    const tip = item.querySelector('[role=tooltip]')
    tip.hidden = false
    function position() {
      const rect = item.getBoundingClientRect()
      const top = document.getElementById('bar').offsetHeight
      if (!item.isConnected || rect.bottom<=top || rect.top>=window.innerHeight) return close()
      const centered = rect.left + (rect.width-tip.offsetWidth)/2
      const roomAbove = rect.top-top-8, roomBelow = window.innerHeight-rect.bottom-12
      tip.style.maxHeight = Math.max(roomAbove,roomBelow)+'px'
      const above = roomAbove >= tip.offsetHeight
      tip.style.left = Math.max(12,Math.min(centered,document.documentElement.clientWidth-tip.offsetWidth-12))+'px'
      tip.style.top = (above ? rect.top-tip.offsetHeight : rect.bottom)+'px'
    }
    listeners = new AbortController()
    const {signal} = listeners
    document.addEventListener('keydown',e=>{if(e.key==='Escape')close()},{signal})
    document.addEventListener('pointerdown',e=>{if(!item.contains(e.target))close()},{signal})
    window.addEventListener('resize',position,{signal})
    window.addEventListener('scroll',position,{signal})
    position()
  }
  layout.addEventListener('pointerover',e=>{
    const item = e.target.closest('.sp-help')
    if (item && e.pointerType!=='touch' && !item.contains(e.relatedTarget)) show(item)
  })
  layout.addEventListener('pointerout',e=>{
    if (active && !pinned && active.contains(e.target) && !active.contains(e.relatedTarget) &&
        !active.contains(document.activeElement)) close()
  })
  layout.addEventListener('focusin',e=>{
    const item = e.target.closest('.sp-help')
    if (item) show(item)
  })
  layout.addEventListener('focusout',e=>{if(active?.contains(e.target))close()})
  layout.addEventListener('click',e=>{
    const item = e.target.closest('.sp-help button')?.parentElement
    if (!item) return
    if (active===item && pinned) return close()
    show(item)
    pinned = true
  })
  return close
}

const headings = {balance:'Required IRA balance', payment:'Annual gross income', rate:'Required interest rate'}
const basis = {single:'Single life', uniform:'Uniform lifetime', joint:'Joint and last survivor'}
const usd = new Intl.NumberFormat('en-US', {style:'currency', currency:'USD'})
const cash = n => usd.format(n)
const rateLabel = r => Number(r.toFixed(6)) + '%'
const decimal = n => n.toLocaleString('en-US', {maximumFractionDigits:2})
const safeMonth = value => /^\d{4}-(0[1-9]|1[0-2])$/.test(value) ? value : ''
const amountText = (field, quote) => field === 'rate' ? rateLabel(quote.rate) : cash(quote[field])
const timeLabel = n => [Math.floor(n / 12) ? Math.floor(n / 12) + (Math.floor(n / 12) === 1 ? ' year' : ' years') : '',
  n % 12 ? n % 12 + (n % 12 === 1 ? ' month' : ' months') : ''].filter(Boolean).join(' ')

function choice(field, entries, current) {
  return entries.map(([value, label]) => `<button type="button" data-field="${field}" value="${value}" aria-pressed="${current === value}">${label}</button>`).join('')
}

export function seppMarkup(state, accounts) {
  return `<div class="sepp-layout">
    <form class="panel sepp-inputs" autocomplete="off" novalidate>
      <h2>What do you want to find?</h2>
      <div class="sepp-mode" role="group" aria-label="Solve for">
        ${choice('solveFor', [['balance','IRA balance'],['payment','Income'],['rate','Rate']], state.solveFor)}
      </div>
      <div class="sepp-goal">
        <div class="between"><label for="sp-payment">Gross income goal</label>
          <div class="seg" role="group" aria-label="Income goal frequency">${choice('frequency',[['annual','Annual'],['monthly','Monthly']],state.frequency)}</div>
        </div>
        <div class="sp-currency"><span>$</span><input id="sp-payment" name="payment" inputmode="decimal" value="${decimal(state.payment)}"></div>
        <span class="sp-hint" data-equivalent></span>
      </div>
      <div class="sepp-balance">
        <label for="sp-balance">IRA valuation</label>
        <div class="sp-currency"><span>$</span><input id="sp-balance" name="balance" inputmode="decimal" value="${Number.isFinite(state.balance)?decimal(state.balance):''}"></div>
        ${accounts.length ? `<label class="sp-source">Use a projected balance
          <select name="source" class="mini"><option value="">Enter manually</option>${accounts.map(a=>`<option value="${a.index}">${esc(a.name)}</option>`).join('')}</select></label>` : ''}
        <span class="sp-hint" data-valuation></span>
      </div>
      <div class="sp-divider"></div>
      <div class="sp-dates">
        <label>Birth month<input type="month" placeholder="YYYY-MM" name="birthMonth" value="${safeMonth(state.birthMonth)}"></label>
        <label>First payment<input type="month" placeholder="YYYY-MM" name="firstPaymentMonth" value="${safeMonth(state.firstPaymentMonth)}"></label>
      </div>
      <div class="sp-basis">
        <div class="sp-caption"><label for="sp-basis">Life expectancy basis</label>${help('basis','life expectancy basis')}</div>
        <select id="sp-basis" name="table">${Object.entries(basis).map(([value,label])=>`<option value="${value}" ${state.table===value?'selected':''}>${label}</option>`).join('')}</select>
      </div>
      <label data-beneficiary>Designated beneficiary’s birth month
        <input type="month" name="beneficiaryBirthMonth" placeholder="YYYY-MM" value="${safeMonth(state.beneficiaryBirthMonth)}">
      </label>
      <div data-fixed-rate>
        <div class="sp-caption"><label for="sp-rate">Interest rate for fixed methods</label>${help('rate','interest rate for fixed methods')}</div>
        <div class="sp-rate-row"><div class="sp-percent"><input id="sp-rate" type="number" name="rate" step="any" min="0" max="100" value="${state.rate}"><span>%</span></div>
          <button class="btn" type="button" data-max>Use max</button>
        </div>
      </div>
      <div class="sp-rate-info">
        <span class="sp-hint" data-rate-hint></span>
        <details class="sp-rate-details">
          <summary>Rate limits &amp; sources ${icon('down',15)}</summary>
          <div data-rate-months></div>
          <label class="sp-guess"><input name="allowAssumption" type="checkbox"> Allow a hypothetical rate above the known limit</label>
        </details>
      </div>
      <button type="button" class="btn primary sp-jump" data-results>View comparison ${icon('down',16)}</button>
      <footer>${icon('shield',17)}<span>Your plan stays unchanged until you apply a schedule.</span></footer>
    </form>
    <section class="sepp-results" aria-label="SEPP results">
      <div data-summary tabindex="-1" aria-live="polite" aria-atomic="true"></div>
      <div class="panel sepp-methods">
        <header><h2>Compare methods</h2><span class="muted small">Select a method to inspect it</span></header>
        <div data-methods role="group" aria-label="Comparison by method"></div>
        <details class="sp-math">
          <summary>${icon('calculator',18)} How this is calculated ${icon('down',17)}</summary>
          <div data-math></div>
        </details>
      </div>
      <div class="between wrap"><button type="button" class="btn" data-print-quote>${icon('print',16)} Print estimate</button>
        <button type="button" class="btn primary" data-schedule>Preview payment schedule ${icon('down',16)}</button></div>
      <div class="sp-guidance">${icon('info',17)}<p>Review the valuation, exact dates and distribution schedule with a tax professional before starting. Changes during the restricted period can trigger additional tax and interest.</p></div>
    </section>
  </div><section class="panel pad stack sp-plan" data-strategy hidden aria-label="Payment schedule"></section>`
}

function timeline(state, quote) {
  const start = month(state.firstPaymentMonth), born = month(state.birthMonth)
  const end = Math.max(start + 60, born + 714)
  const age = Math.floor((start-born)/12), extra = (start-born)%12
  const startAge = age + (extra===6 ? '½' : extra ? ` yr ${extra} mo` : '')
  return `<div class="sp-timing">
    <div><span>First payment</span><strong>${dateLabel(quote.firstPaymentMonth)}</strong><small>Age ${startAge}</small></div>
    <div class="sp-span"><span>${timeLabel(end-start)}</span><div></div></div>
    <div><span>Est. release</span><strong>${dateLabel(iso(end))}</strong><small>${end===born+714?'Age 59½':'5th anniversary'}</small></div>
  </div>`
}

function summary(state, quote) {
  const rmd = quote.annualRecalculation
  const goal = `${cash(quote.payment)} a year · ${cash(quote.payment/12)} a month`
  const caption = state.solveFor==='balance' ? `For ${goal}` : state.solveFor==='payment'
    ? `${cash(quote.payment/12)} a month from ${cash(quote.balance)}` : `${cash(quote.payment)} a year from ${cash(quote.balance)}`
  return `<div class="sp-hero">
    <div class="sp-hero-heading"><span>${headings[state.solveFor]}${rmd?' · Year 1':''}</span><b>${names[quote.method]}</b></div>
    <strong class="sp-number">${amountText(state.solveFor,quote)}</strong>
    <div class="sp-sub">${caption}</div>
    ${timeline(state,quote)}
    </div>`
}

function detailsFor(state, q) {
  if (!q) return ''
  const isRmd = q.method === 'rmd', annuity = q.method === 'annuitization'
  const age = `${q.age} in ${q.firstPaymentMonth.slice(0,4)}${q.beneficiaryAge!==undefined?` · beneficiary age ${q.beneficiaryAge}`:''}`
  const f = Number(q.factor.toFixed(8))
  const formula = state.solveFor==='payment' ? `${cash(q.balance)} ÷ ${f} ≈ ${cash(q.payment)}` :
    state.solveFor==='balance' ? `${cash(q.payment)} × ${f} ≈ ${cash(q.balance)}` :
    `${cash(q.balance)} ÷ ${cash(q.payment)} ≈ ${f}`
  const step = isRmd ? 'The first payment year uses the selected life expectancy divisor. Future amounts depend on a new divisor and account valuation each year.' :
    annuity ? 'The annuity factor discounts $1 for each year-end the owner survives. Joint estimates use the probability of either person surviving, assuming independent lives. The calculation ends after each life’s age-120 interval.' :
      'The amortization factor is the present value of $1 paid at each year-end over the life expectancy term. At 0% the factor equals the term.'
  const source = {standard:'within the 5% allowance',published:'supported by published rates',manual:'based on manual data',hypothetical:'hypothetical, unverified'}
  const items = [['Age reached in start year',age],['Life basis',basis[q.table]],
    ...(annuity?[]:[['Life expectancy',q.years+' years']]),
    ...(isRmd?[]:[['Calculation rate',`${rateLabel(q.rate)} · ${source[q.rateSource]}`]]),
    [annuity?'Annuity factor':isRmd?'Divisor':'Amortization factor',f],
    ['First-year payout rate',rateLabel(q.payment / q.balance * 100)]]
  return `<p>${step}</p>
    <dl>${items.map(([key,value])=>`<div><dt>${key}</dt><dd>${value}</dd></div>`).join('')}</dl>
    <div class="sp-equation">${formula}</div>
    ${state.solveFor==='rate'?'<p>We solve for the rate that produces this factor. A payment rounded to cents can match an exact rate limit.</p>':''}
    <p>${isRmd?'Generally use the preceding December 31 balance.':'A valuation from the preceding December 31 through the first payment is within the IRS reasonable valuation window.'} Monthly amounts are averages. The estimated release month uses the later of age 59½ and the fifth anniversary of the first payment.</p>
    <p class="muted">IRS Notice 2022-6, section 3 · ${annuity?'26 CFR §1.401(a)(9)-9(e), Table 4':q.table==='uniform'?'Notice Appendix A':q.table==='joint'?'26 CFR §1.401(a)(9)-9(d), Table 3':'26 CFR §1.401(a)(9)-9(b), Table 1'}</p>`
}

export function methodResults(state, rows, current) {
  const key = state.solveFor
  const max = Math.max(0, ...rows.map(row=>row.quote?.[key] ?? 0))
  return rows.map(({method, quote, error, range}) => {
    const checked = current === method
    const hint = range ? `Available annual income ranges from ${cash(range[0])} to ${cash(range[1])}.` : error
    if (!quote) return `<div class="sp-unavailable"><div class="sp-caption"><strong>${names[method]}</strong>${help(method)}</div><span>${esc(hint)}</span></div>`
    const source = {manual:' · Manual rate',hypothetical:' · Hypothetical rate'}[quote.rateSource] ?? ''
    const description = quote.annualRecalculation ? 'First year only · recalculated annually'
      : key === 'rate' ? 'Fixed annual payment' : `Fixed payment · ${rateLabel(quote.rate)} interest`
    const bar = max > 0 ? 100 * quote[key] / max : 0
    return `<div class="sp-method">
        <span class="sp-radio">${checked?icon('check',13):''}</span>
        <div class="sp-method-label">
          <div class="sp-caption">
            <button class="sp-select" data-method="${method}" type="button" aria-pressed="${checked}" aria-describedby="sp-desc-${method} sp-value-${method}">${names[method]}</button>
            ${help(method)}
          </div>
          <span id="sp-desc-${method}">${description}${source}</span>
        </div>
        <b id="sp-value-${method}">${amountText(key,quote)}</b>
        <span class="sp-track" aria-hidden="true"><span style="width:${bar}%"></span></span>
      </div>`
  }).join('')
}

function rateFields(firstPaymentMonth) {
  if (!safeMonth(firstPaymentMonth) || firstPaymentMonth < '2023-01') return ''
  const {months} = rateWindow(firstPaymentMonth)
  return `<p>For fixed methods, use up to 5% or either of the two preceding months’ 120% federal mid-term rates, whichever is highest.</p>
    ${months.map(m=>`<div class="sp-afr"><span>${dateLabel(m.month)}</span>${m.rate === null
      ? `<label><input type="number" aria-label="Manual ${dateLabel(m.month)} 120% rate" name="${m.month}" min="0" max="100" step="any" data-manual placeholder="Optional"> %</label>`
      : `<span>Rev. Rul. ${m.ruling}</span><strong>${rateLabel(m.rate)}</strong>`}</div>`).join('')}
    ${months.some(m=>m.rate===null)?'<p>Missing rates can be entered manually. Use the annual 120% mid-term row in Table 1. Manual rates are unverified.</p>':''}
    <p>Bundled IRS rulings cover Nov 2022 through Jan 2027. The calculation rate is independent of investment growth.</p>`
}

function dollars(text) {
  const clean = text.trim().replace(/^\$\s*/, '')
  return /^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{0,2})?$/.test(clean) ? Number(clean.replaceAll(',','')) : NaN
}

export function renderSepp(root, plan, projection, apply, print, index) {
  const state = initialSeppInputs(plan, projection)
  const accounts = plan.accounts.map((a, index) => ({...a,index}))
    .filter(a=>['ira','sepp'].includes(a.type))
  const initial = accounts.find(a=>a.index===index) ?? accounts.find(a=>a.type==='sepp') ?? accounts[0]
  const saved = initial?.series
  if (initial) {
    state.balance = projectedValuation(projection,initial.index,plan.retire)
    if (initial.type==='sepp') state.payment = initial.sepp
    if (saved) Object.assign(state,{solveFor:'payment',balance:saved.valuation,rate:saved.rate??5,
      table:saved.table,beneficiaryBirthMonth:saved.beneficiaryBirthMonth,firstPaymentMonth:saved.firstPaymentMonth})
  }
  if (!initial) state.balance = NaN
  root.innerHTML = seppMarkup(state, accounts)
  const select = selector => root.querySelector(selector)
  const form = select('.sepp-inputs'), fields = form.elements
  const closeHelp = bindHelp(select('.sepp-layout'))
  const results = select('[data-methods]'), explanation = select('[data-math]')
  const strategy = mountStrategy(root,plan,projection,accounts,initial,apply,print)
  let selected = saved?.method ?? 'amortization'
  let lastMonth, annualGoal = state.payment
  if (initial && !saved) fields.source.value = String(initial.index)
  document.getElementById('sepp-reset').onclick = () => {
    renderSepp(root, plan, projection,apply,print,index)
    select('[aria-pressed=true]').focus()
  }

  function syncBalance() {
    if (!fields.source || fields.source.value === '') return
    const value = projectedValuation(projection,Number(fields.source.value),state.firstPaymentMonth)
    state.balance = value
    fields.balance.value = Number.isFinite(value) ? decimal(state.balance) : ''
  }

  function syncRates() {
    if (lastMonth !== state.firstPaymentMonth) {
      const restore = !lastMonth && saved?.firstPaymentMonth===state.firstPaymentMonth
      lastMonth = state.firstPaymentMonth
      select('[data-rate-months]').innerHTML = rateFields(lastMonth)
      fields.allowAssumption.checked = restore && saved.allowAssumption
      if (restore) for (const entry of saved.suppliedRates) fields.namedItem(entry.month).value = entry.rate
    }
    state.suppliedRates = Array.from(form.querySelectorAll('[data-manual]'))
      .filter(e=>e.value !== '' || e.validity.badInput)
      .map(e=>({month:e.name,rate:e.valueAsNumber}))
    let window
    try {
      window = rateWindow(state.firstPaymentMonth,state.suppliedRates)
    } catch (error) {
      if (!(error instanceof RangeError)) throw error
    }
    const canAssume = window?.missing && state.solveFor!=='rate'
    select('.sp-guess').hidden = !canAssume
    state.allowAssumption = canAssume && fields.allowAssumption.checked
    const maxButton = select('[data-max]')
    maxButton.disabled = !window
    maxButton.textContent = window?.complete ? 'Use maximum' : 'Use known max'
    const label = select('[data-rate-hint]')
    const manual = window && window.maximum > window.publishedMaximum
    label.classList.toggle('sp-caution',Boolean(manual || (state.solveFor!=='rate' && state.rate>window?.maximum)))
    if (!window) label.textContent = 'Check the first payment month and any manual rates.'
    else if (state.solveFor!=='rate' && state.rate>window.maximum && state.allowAssumption) {
      label.textContent = `Hypothetical rate. The known limit is ${rateLabel(window.maximum)}.`
    } else if (manual) {
      label.textContent = `Estimated limit ${rateLabel(window.maximum)} using unverified manual data.`
    } else {
      label.textContent = window.complete ? `Published maximum for this start is ${rateLabel(window.maximum)}.`
        : `${rateLabel(window.maximum)} supported under current rules. Some monthly rates are unavailable.`
    }
    return window
  }

  function update(focusMethod = false) {
    closeHelp()
    select('.sepp-goal').hidden = state.solveFor==='payment'
    select('.sepp-balance').hidden = state.solveFor==='balance'
    select('[data-fixed-rate]').hidden = state.solveFor==='rate'
    select('[data-beneficiary]').hidden = state.table!=='joint'
    form.querySelectorAll('button[data-field]').forEach(btn=>{
      btn.setAttribute('aria-pressed', String(state[btn.dataset.field]===btn.value))
    })
    const label = select('[data-equivalent]')
    label.textContent = Number.isFinite(annualGoal) && annualGoal>0
      ? state.frequency==='annual' ? `${cash(annualGoal/12)} per month on average` : `${cash(annualGoal)} per year`
      : 'Enter a positive dollar amount to the cent.'
    if (state.frequency==='monthly' && Number.isFinite(state.payment) && Math.abs(state.payment*100 - Math.round(state.payment*100))>1e-7) {
      label.textContent += ' · Monthly display rounded'
    }
    const isProjected = fields.source && fields.source.value!==''
    select('[data-valuation]').textContent = isProjected
      ? Number.isFinite(state.balance)
        ? `Estimated Dec 31, ${Number(state.firstPaymentMonth.slice(0,4))-1} value using the plan’s January opening balance.`
        : 'No January projection for this year. Enter a balance manually.'
      : 'For a consistent comparison, use the prior December 31 balance.'
    syncRates()
    const rows = compareSepp(state)
    const current = rows.find(row=>row.method===selected)
    const q = current.quote
    const hint = state.table==='joint' && !state.beneficiaryBirthMonth
      ? 'Enter the designated beneficiary’s birth month.' : current.error
    const unresolved = current.range
    const rateNotice = q && ['hypothetical','manual'].includes(q.rateSource)
      ? `<div class="warn">This estimate uses ${q.rateSource==='manual'?'manually supplied data':'a hypothetical rate'} and needs verification.</div>` : ''
    const empty = unresolved ? `<div class="sp-prompt">${icon('info',22)}<div><h2>Goal outside the range for ${names[selected].toLowerCase()}</h2><p>Adjust the income goal or IRA valuation. See the comparison below.</p></div></div>`
      : `<div class="sp-prompt">${icon('info',22)}<div><h2>Check inputs for ${names[selected]}</h2><p>${esc(hint)}</p></div></div>`
    select('[data-summary]').innerHTML = q ? summary(state,q) + rateNotice : empty
    results.innerHTML = methodResults(state,rows,selected)
    explanation.innerHTML = detailsFor(state,q)
    select('.sp-math').hidden = !q
    strategy(state,q,q?estimateReport(state,q,rows):'',fields.source?.value)
    if (focusMethod) results.querySelector('[aria-pressed=true]')?.focus({preventScroll:true})
  }

  form.onsubmit = event => event.preventDefault()
  form.oninput = event => {
    const input = event.target, name = input.name
    if (name==='payment') {
      state.payment = dollars(input.value)
      annualGoal = state.payment * (state.frequency==='monthly'?12:1)
    } else if (name==='balance') {
      if (fields.source) fields.source.value = ''
      state.balance = dollars(input.value)
    } else if (name==='rate') state.rate = input.valueAsNumber
    else if (name==='source') syncBalance()
    else if (['table','birthMonth','firstPaymentMonth','beneficiaryBirthMonth'].includes(name)) {
      state[name] = input.value
      if (name==='firstPaymentMonth') syncBalance()
      if (name==='table' && state.table==='uniform' && selected==='annuitization') selected='amortization'
    }
    update()
  }
  form.addEventListener('focusin', ({target}) => {
    if (['balance','payment'].includes(target.name) && Number.isFinite(state[target.name])) {
      target.value = target.value.replaceAll(',', '')
    }
  })
  form.addEventListener('focusout', ({target}) => {
    if (['balance','payment'].includes(target.name) && Number.isFinite(state[target.name])) {
      target.value = decimal(state[target.name])
    }
  })
  form.onclick = event => {
    const btn = event.target.closest('button')
    if (!btn || btn.closest('.sp-help')) return
    if (btn.hasAttribute('data-results')) {
      select('[data-summary]').focus({preventScroll:true})
      select('[data-summary]').scrollIntoView({block:'start'})
      return
    }
    if (btn.hasAttribute('data-max')) {
      const win = syncRates()
      if (!win) return
      state.rate = win.maximum
      fields.rate.value = String(win.maximum)
      fields.allowAssumption.checked = false
    } else if (btn.dataset.field==='frequency') {
      state.frequency = btn.value
      state.payment = annualGoal / (btn.value==='monthly'?12:1)
      fields.payment.value = Number.isFinite(state.payment) ? decimal(state.payment) : ''
    } else if (btn.dataset.field==='solveFor') {
      state.solveFor = btn.value
      if (state.solveFor==='rate') {
        fields.allowAssumption.checked = false
        if (selected==='rmd') selected='amortization'
      }
    }
    update()
  }
  results.onclick = event => {
    const btn = event.target.closest('[data-method]')
    if (!btn) return
    selected = btn.dataset.method
    update(true)
  }
  update()
}

function estimateReport(state,q,rows) {
  const timing = Math.max(month(q.firstPaymentMonth)+60,month(state.birthMonth)+714)
  return `<h1>72(t) payment estimate</h1>
    <p>${names[q.method]} · ${basis[q.table]} · Born ${state.birthMonth}${q.table==='joint'?' · Beneficiary born '+state.beneficiaryBirthMonth:''}</p>
    <p>First distribution ${dateLabel(q.firstPaymentMonth)} · Estimated release ${dateLabel(iso(timing))}</p>
    <h2>${headings[state.solveFor]} · ${amountText(state.solveFor,q)}</h2>
    <p>IRA valuation ${cash(q.balance)} · Annualized gross ${cash(q.payment)} · Monthly average ${cash(q.payment/12)}</p>
    <table><thead><tr><th>Method</th><th>${headings[state.solveFor]}</th></tr></thead><tbody>
      ${rows.map(row=>`<tr><td>${names[row.method]}${row.method==='rmd'?' (first year)':''}</td><td>${row.quote?amountText(state.solveFor,row.quote):esc(row.error)}</td></tr>`).join('')}
    </tbody></table>
    <h2>Calculation and assumptions</h2>${detailsFor(state,q)}
    ${q.window?`<p>Annual 120% mid-term rates · ${q.window.months.map(m=>`${m.month} ${m.rate===null?'unavailable':rateLabel(m.rate)}${m.manual?' (unverified manual entry)':m.ruling?' (Rev. Rul. '+m.ruling+')':''}`).join(' · ')}</p>`:''}
    <p>Illustration only. Verify the account balance, tax treatment, schedule and release date before taking any distribution. An improper modification may trigger retroactive tax and interest.</p>`
}
