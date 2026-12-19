import {esc,icon,money,dateLabel} from './ui.js'
import {paths,referencePlan,stageLabel,spendingPeriods,ageLabel,runLimit,lowestLimit} from './budgets.js'
const cache=new WeakMap()
const display=r=>!r?'…':r.inactive?'Outside plan':r.amount===null?'No fit':(r.capped?'≥ ':'')+money(r.amount)
const explain=r=>!r?'Calculating…':r.failed==='reserve'?'Ending target missed at $0':r.failed?'Gap in '+dateLabel(r.failed)+' at $0':r.capped?'Search cap reached':r.name
const valueClass=r=>!r?'muted':r.failed?'bad':'good'
const labelFor=k=>k==='early'?'Early':k==='later'?'Later':'Level'
function card(k,period,ref,records,complete){
  const level=k==='level',base=records[0],low=complete?lowestLimit(records):null
  const fixed=k==='early'?ref.laterSpend:ref.spend
  const peer=k==='early'?'later':'early'
  const both=period.every(s=>s.active)
  const info=level?'Whole retirement':period.find(s=>s.key===k)
  const range=level?'Whole retirement':info.active?dateLabel(info.from)+' – '+dateLabel(info.to):'Outside retirement dates'
  return `<section class="panel limit-card ${level?'uniform':''}">
    <h2>${stageLabel(k)}</h2><span class="small muted">${range}</span>
    ${!level&&!info.active?'<p class="muted small">No months in this phase.</p>':`<div class="limit-row">
    <div><span>Base ceiling</span><strong>${display(base)}</strong></div>
    <div><span>Worst case tested</span><strong class="${valueClass(low)}">${display(low)}</strong></div></div>
    <div class="limit-driver">${low?'Scenario · '+esc(low.name)+(low.failed?' · '+explain(low):''):'Checking scenarios…'}</div>
    <p class="small muted">${level?'Same monthly base in both phases.':both?`Holds ${peer} spending at <b>${money(fixed)}</b>/mo.`:'Only this phase occurs in the plan.'}</p>`}
    </section>`
}
function matrix(keys,records){
  return paths.map(([name,,note],i)=>`<tr><td><details><summary>${name}</summary><p class="small muted">${note}</p></details></td>${keys.map(k=>{
    const r=records[k][i]
    const lowest=r&&records[k].every(Boolean)&&lowestLimit(records[k])===r
    return `<td class="${r?.failed?'bad':lowest?'limit-low':''}">${display(r)}${r?.failed?'<small>'+explain(r)+'</small>':''}</td>`
  }).join('')}</tr>`).join('')
}
export function renderLimits(root,p,x){
  const periods=spendingPeriods(p,x)
  const defaults=referencePlan(p,x)
  const keys=periods.filter(s=>s.active).map(s=>s.key)
  if(keys.length===2)keys.push('level')
  const threshold=ageLabel(defaults.transition)
  const label=p.mode==='percent'?'The percentage plan uses the first projected base of each phase, converted to retirement-start dollars.':p.mode==='guardrails'?'This test keeps the original targets without guardrail cuts or raises.':''
  root.innerHTML=`<div class="stack limits">
    <section class="panel pad stack">
    <div class="between wrap"><h2>Monthly spending ceilings</h2><span class="tag">${icon('lock',14)} Analysis only</span></div>
    <p class="small">Each ceiling estimates the most you can spend on your <b>monthly base</b> in ${dateLabel(p.retire)} dollars after covering taxes, healthcare and extra expenses. ${keys.length===3?label+' Each base input sets the amount held fixed when testing the other phase.':'The test uses a fixed monthly base adjusted for inflation.'}</p>
    <form class="inlinefields" autocomplete="off">${periods.filter(v=>keys.length===3&&v.active).map(s=>`<label>${labelFor(s.key)} base ($/mo)<input name="${s.key}" type="number" min="0" max="${Math.max(1e9,s.amount)}" step="any" value="${s.amount}" required></label>`).join('')}
    <label>Ending reserve ($)<input name="goal" type="number" min="0" max="1000000000" value="0" required></label>
    <button class="btn primary">Recalculate</button><button class="btn" type="reset">Reset</button></form>
    <div class="between wrap small muted"><span>${p.split?'Selected transition age · '+threshold+'.':'One plan target. Analysis boundary · age 59½.'} The ending reserve counts all assets, including protected and pretax balances, in final-year dollars.</span><span role="status"></span></div>
    </section>
    <div class="limit-readout"><b>Worst case tested</b> is the lowest monthly ceiling across the base case and seven stress scenarios. The scenario below each amount produced that limit. Actual results could be worse.</div>
    <div class="limit-grid"></div>
    <div class="note">${keys.length===3?'<b>Use one limit at a time.</b> Raising either target leaves less for the other phase. The level column tests a single budget across both. ':''}“No fit” means even $0 in that column leaves an uncovered month, a missed required payment or an unmet ending reserve.</div>
    <section class="panel limit-table"><div class="between wrap"><h2>Monthly ceilings by scenario</h2><button class="btn" data-nav="stress">${icon('stress',16)} Stress tests</button></div>
      <div class="scroll"><table><thead><tr><th>Scenario</th>${keys.map(k=>'<th>'+labelFor(k)+' / mo</th>').join('')}</tr></thead><tbody></tbody></table></div>
      <p class="small muted">Open a row for the assumptions. The whole-dollar search assumes higher spending is harder to fund. The estimates leave no safety margin beyond protected cash and the ending reserve.</p>
    </section></div>`
  const form=root.querySelector('form'),cards=root.querySelector('.limit-grid'),body=root.querySelector('tbody'),status=root.querySelector('[role=status]')
  let generation=0
  function start(){
    const token=++generation
    const ref={...defaults,spend:form.elements.early?.valueAsNumber??0,laterSpend:form.elements.later?.valueAsNumber??0}
    const goal=form.elements.goal.valueAsNumber
    const id=JSON.stringify([ref.spend,ref.laterSpend,goal])
    const saved=cache.get(x)
    const records=saved?.id===id?saved.records:Object.fromEntries(keys.map(k=>[k,Array(paths.length).fill(null)]))
    function update(n){
      const done=n===paths.length
      const expanded=Array.from(body.querySelectorAll('details'),d=>d.open)
      body.innerHTML=matrix(keys,records)
      body.querySelectorAll('details').forEach((d,i)=>{if(expanded[i])d.open=true})
      cards.innerHTML=['early','later',...(keys.length===3?['level']:[])].map(k=>card(k,periods,ref,records[k]||[],done)).join('')
      status.textContent=done?'8 paths checked':'Checking path '+(n+1)+' of 8…'
      if(done)cache.set(x,{id,records})
    }
    if(saved?.id===id){update(paths.length);return}
    update(0)
    let i=0,j=0,task
    function work(){
      if(generation!==token||!cards.isConnected)return
      const t=performance.now()
      while(i<paths.length&&performance.now()-t<22){
        const [name,options]=paths[i],kind=keys[j]
        task??=runLimit(ref,options,goal,kind)
        const result=task.next()
        if(result.done){
          records[kind][i]={...result.value,name};task=null
          if(++j===keys.length){j=0;update(++i)}
        }
      }
      if(i<paths.length)setTimeout(work,0)
    }
    setTimeout(work,0)
  }
  form.oninput=()=>{
    generation++
    status.textContent='Recalculate to test your changes'
    cards.innerHTML=''
    body.innerHTML=`<tr><td colspan="${keys.length+1}">Inputs changed. Choose Recalculate.</td></tr>`
  }
  form.onsubmit=e=>{e.preventDefault();start()}
  form.onreset=()=>queueMicrotask(start)
  start()
}
