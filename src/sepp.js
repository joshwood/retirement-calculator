import {iso,month} from './model.js'
import {dateLabel,money} from './ui.js'
// IRS Pub. 590-B, Appendix B, Table I. Age attained in initial calendar year.
// https://www.irs.gov/retirement-plans/substantially-equal-periodic-payments
const singleLife=[67,66,65,64.1,63.1,62.1,61.1,60.2,59.2,58.2,57.3,56.3,55.3,54.4,53.4,52.5,51.5,50.5,49.6,48.6,47.7,46.7,45.7,44.8,43.8,42.9,41.9,41,40,39,38.1,37.1,36.2,35.3,34.3,33.4,32.5,31.6,30.6,29.8,28.9,28,27.1]
export function amortized(age,balance,rate,goal){
  const years=singleLife[age-18],r=rate/100
  if(!years||!Number.isFinite(r)||r<0||r>.05||!Number.isFinite(balance)||balance<0||!Number.isFinite(goal)||goal<0)throw Error('Check age, balance and assumed rate.')
  const factor=r?-Math.expm1(-years*Math.log1p(r))/r:years
  return {years,payment:balance/factor,principal:goal*factor}
}
export function illustration(root,p,x){
  if(month(p.retire)-month(p.birth)>=714)return
  const i=p.accounts.findIndex(a=>a.type==='sepp'),j=i<0?p.accounts.findIndex(a=>a.type==='ira'):i
  const initial=j<0?400000:x.months.find(m=>m.retired).accounts[j].opening
  const age=+p.retire.slice(0,4)- +p.birth.slice(0,4)
  const release=iso(Math.max(month(p.retire)+60,month(p.birth)+714))
  root.innerHTML=`<section class="panel pad stack">
    <h2>72(t) payment illustration</h2>
    <p class="small muted">Estimate a fixed annual payment for a single dedicated IRA using the fixed amortization method. See what starting balance would support a chosen gross payment. This worksheet leaves your plan unchanged.</p>
    <form class="inlinefields" autocomplete="off">
    <label>IRA valuation ($)<input name="valuation" type="number" step="any" min="0" max="1000000000000" required value="${Math.round(initial)}"></label>
    <label>Assumed rate (%)<input name="rate" type="number" step="any" min="0" max="5" required value="5"></label>
    <label>Annual payment goal ($)<input name="goal" type="number" step="any" min="0" max="1000000000" required value="${i<0?40000:p.accounts[i].sepp}"></label>
    <button class="btn primary">Estimate</button></form><div role="status"></div>
    <p class="muted small">The starting illustration uses ${j<0?'a fictional valuation':'the rounded opening value of the first '+(i<0?'traditional':'SEPP')+' IRA at retirement'}. IRS Single Life Table I uses the age reached in the starting year. The calculator limits rates to 0–5% and does not look up federal midterm rates.</p>
    <p class="warn">Use a verified amount in Accounts. Confirm the valuation, method, rate, exact payment schedule and lock period before starting. An improper modification can trigger retroactive additional tax and interest.</p></section>`
  const form=root.querySelector('form'),output=root.querySelector('[role=status]')
  const run=()=>{
    const {years,payment,principal}=amortized(age,+form.elements.valuation.value,+form.elements.rate.value,+form.elements.goal.value)
    output.innerHTML=`<div class="note stack"><div class="between"><b>${money(payment)} per year</b><span>${money(payment/12)} per month on average</span></div><div>For the payment goal, the estimated starting balance is <b>${money(principal)}</b>.</div><div>Age ${age} in ${p.retire.slice(0,4)} · Life expectancy ${years} years · Modeled release ${dateLabel(release)}</div></div>`
  }
  form.onsubmit=e=>{e.preventDefault();run()}
  form.oninput=()=>output.textContent='Choose Estimate to update these amounts.'
  if(form.checkValidity())run()
}
