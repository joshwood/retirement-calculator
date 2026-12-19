import {esc,icon,money,dateLabel} from './ui.js'
import {paths,referencePlan,stageLabel,spendingPeriods,ageLabel,runLimit,lowestLimit} from './budgets.js'
const cache=new WeakMap()
const display=r=>!r?'…':r.inactive?'Outside plan':r.amount===null?'No fit':(r.capped?'≥ ':'')+money(r.amount)
const explain=r=>!r?'Calculating…':r.failed?'Gap in '+dateLabel(r.failed)+' at $0':r.capped?'Search cap reached':r.name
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
    <div><span>Worst case ceiling</span><strong class="${valueClass(low)}">${display(low)}</strong></div></div>
    <div class="limit-driver">${low?'Scenario · '+esc(low.name)+(low.failed?' · '+explain(low):''):'Checking scenarios…'}</div>
    ${!level&&both?`<div class="limit-held"><span>Holds ${peer} spending at</span><strong>${money(fixed)}<small>/mo</small></strong></div>`:
      `<p class="small muted">${level?'Tests the same inflation-adjusted monthly amount throughout retirement.':'Only this phase occurs in the plan.'}</p>`}`}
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
  const ref=referencePlan(p,x)
  const keys=periods.filter(s=>s.active).map(s=>s.key)
  const both=keys.length===2
  if(both)keys.push('level')
  const phaseNote=both?`The early ceiling keeps your later budget fixed. The later ceiling keeps your early budget fixed. ${p.split?'Your later phase starts at age '+ageLabel(ref.transition)+'.':'With one spending target, the analysis splits retirement at 59½.'}`:'Only one spending phase falls within your retirement dates.'
  const policy=p.mode==='percent'&&both?' For each fixed amount, the planner uses the first projected payment of that phase in retirement-start dollars.':p.mode==='guardrails'?' This calculation skips guardrail cuts and raises.':''
  root.innerHTML=`<div class="stack limits">
    <section class="panel pad limit-intro">
      <div class="between wrap"><h2>How much monthly spending can your plan support?</h2><span class="tag">${icon('lock',14)} Analysis only</span></div>
      <p>These estimates show how much you could spend each month until age ${p.endAge}. They use your current plan, cover taxes, healthcare and extra expenses separately, and show base spending in ${dateLabel(p.retire)} dollars.</p>
      <p class="small muted">${phaseNote}${policy}</p>
      <div class="limit-definitions">
        <div><b>Base ceiling</b> uses your plan’s growth and inflation assumptions.</div>
        <div><b>Worst case ceiling</b> is the lowest limit across the base case and seven stress scenarios. Actual results could be worse.</div>
      </div>
    </section>
    <div class="limit-grid"></div>
    <div class="note">${both?'<b>Use one ceiling at a time.</b> Using both maximums together could leave a funding gap. ':''}“No fit” means even $0 in that column leaves a funding gap or a missed required payment.</div>
    <section class="panel limit-table"><div class="between wrap"><h2>Monthly ceilings by scenario</h2><div class="row wrap"><span role="status"></span><button class="btn" data-nav="stress">${icon('stress',16)} Stress tests</button></div></div>
      <div class="scroll"><table><thead><tr><th>Scenario</th>${keys.map(k=>'<th>'+labelFor(k)+' / mo</th>').join('')}</tr></thead><tbody></tbody></table></div>
      <p class="small muted">Open a row for the assumptions. The whole-dollar search assumes higher spending is harder to fund. The estimates respect protected cash floors and assume no additional ending reserve.</p>
    </section></div>`
  const cards=root.querySelector('.limit-grid'),body=root.querySelector('tbody'),status=root.querySelector('[role=status]')
  const saved=cache.get(x)
  const records=saved??Object.fromEntries(keys.map(k=>[k,Array(paths.length).fill(null)]))
  function update(n){
    const done=n===paths.length
    const expanded=Array.from(body.querySelectorAll('details'),d=>d.open)
    body.innerHTML=matrix(keys,records)
    body.querySelectorAll('details').forEach((d,i)=>{if(expanded[i])d.open=true})
    cards.innerHTML=['early','later',...(keys.length===3?['level']:[])].map(k=>card(k,periods,ref,records[k]||[],done)).join('')
    status.textContent=done?'8 paths checked':'Checking path '+(n+1)+' of 8…'
    if(done)cache.set(x,records)
  }
  if(saved){update(paths.length);return}
  update(0)
  let i=0,j=0,task
  function work(){
    if(!cards.isConnected)return
    const t=performance.now()
    while(i<paths.length&&performance.now()-t<22){
      const [name,options]=paths[i],kind=keys[j]
      task??=runLimit(ref,options,0,kind)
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
