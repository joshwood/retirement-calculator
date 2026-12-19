import {esc,icon,money,dateLabel} from './ui.js'
import {paths,stageLabel,spendingPeriods,ageLabel,runAssessment,lowestLimit} from './budgets.js'

const cache=new WeakMap()
const amount=v=>v>0&&v<.5?'<span aria-label="under one dollar">&lt;$1</span>':money(v)
const display=r=>!r?'…':r.amount===null?'—':(r.capped?'≥ ':'')+money(r.amount)
const periodText=s=>dateLabel(s.from)+' – '+dateLabel(s.to)
const label=k=>k==='early'?'Early':k==='later'?'Later':'Level'
const gapLabel=issue=>issue.sepp>.005?'SEPP shortfall':issue.rmd>.005?'RMD shortfall':issue.phase==='working'?'Pre-retirement gap':label(issue.phase)+' gap'
const collect=(rows,group,k)=>lowestLimit(rows.map(r=>r[group][k]))
const figure=(name,value,cls='')=>`<div><span>${name}</span><strong${cls?' class="'+cls+'"':''}>${value}</strong></div>`
const firstIssue=(rows,key)=>rows.filter(r=>r.issues[key]).sort((a,b)=>a.issues[key].date.localeCompare(b.issues[key].date))[0]
function why(d){
  const reasons=[]
  if(d.sepp>.005)reasons.push('The dedicated IRA falls '+amount(d.sepp)+' short of its 72(t) payment.')
  if(d.rmd>.005)reasons.push('The required minimum distribution falls short by '+amount(d.rmd)+'.')
  if(d.gap>.005){
    reasons.push('Short by '+amount(d.gap)+' on '+amount(d.need)+' of spending and taxes that month.')
    if(d.locked>.005)reasons.push(money(d.locked)+' remains locked or protected.')
    else if(d.accessible<=.005)reasons.push('Available funds run out.')
    else reasons.push('The withdrawal rules leave '+money(d.accessible)+' undrawn.')
  }
  return reasons.join(' ')
}
function actualGap(row,key,all){
  const d=row.issues[key]
  return `<div class="fund-issue"><b>First gap · ${dateLabel(d.date)} · Age ${ageLabel(d.age)}</b>${all?' · '+esc(row.name):''}<div>${why(d)}</div></div>`
}
// Compare actual scheduled spending only against the phase being tested.
// A later payment can never turn an otherwise funded early phase red.
function phaseCard(s,rows,mode){
  const key=s.key,all=rows.length>1
  const failures=rows.filter(r=>r.issues[key]),first=firstIssue(failures,key)
  const capped=collect(rows,'phase',key)
  const delta=capped?.amount!=null&&!capped.capped?capped.amount-s.amount:null
  const title=mode==='fixed'?'Planned base':mode==='percent'?'Starting base':'Target base'
  const spread=delta==null?'—':Math.abs(delta)<.005?'$0':(delta<0?(mode==='fixed'?'':'−'):'+')+amount(Math.abs(delta))
  const earlier=rows.some(r=>r.issues.working||key==='later'&&r.issues.early)
  const status=first?(all?'Gap in '+failures.length+' of '+rows.length:'Underfunded'):(all?'Funded '+rows.length+' of '+rows.length:'Fully funded')
  const detail=!capped?'Checking ceilings…':capped.issue?
    'At $0 base · '+gapLabel(capped.issue)+' in '+dateLabel(capped.failed):
    (all?'Lowest ceiling · '+esc(capped.name):'Ceiling for this phase alone')
  return `<section class="panel phase-card">
    <div class="between wrap"><div><h3>${stageLabel(key)}</h3><div class="small muted">${periodText(s)}</div></div>
    <span class="tag ${first?'badtag':''}">${icon(first?'alert':'check',15)} ${status}</span></div>
    <div class="phase-numbers">
      ${figure(title,money(s.amount))}
      ${figure('Phase ceiling',display(capped))}
      ${figure(mode!=='fixed'?'Difference':delta<0?'Above ceiling':'Headroom',spread,delta<0?'bad':'')}
    </div>
    <div class="phase-source">${detail}${all&&capped?.issue?' · '+esc(capped.name):''}</div>
    ${first?actualGap(first,key,all):'<div class="fund-clear">'+(all?'All '+s.months+' months covered in every scenario.':'All '+s.months+' months covered in this scenario.')+'</div>'}
    ${earlier?'<p class="small muted">Earlier shortfalls are excluded. This result uses the remaining balances and assumes no borrowing to cover those gaps.</p>':''}
  </section>`
}
function blocked(r,k){
  const d=r.issue
  const source=d.phase==='working'?'before retirement':'during '+d.phase+' retirement'
  const test=k==='level'?'a $0 monthly base throughout retirement':'a $0 '+k+' monthly base'
  if(d.sepp>.005||d.rmd>.005)return gapLabel(d)+' '+source+' in '+dateLabel(d.date)+' even with '+test+'.'
  if(d.phase==='later'&&k==='early')return 'Even with $0 of early base spending, the fixed later budget runs short in '+dateLabel(d.date)+'.'
  if(d.phase==='early'&&k==='later')return 'The fixed early budget runs short in '+dateLabel(d.date)+', before later spending begins.'
  if(d.phase==='working')return 'The first gap occurs before retirement in '+dateLabel(d.date)+'.'
  return 'Even with '+test+', other costs leave a gap '+source+' in '+dateLabel(d.date)+'.'
}
function lifetimeCard(k,periods,rows,baseRow){
  const level=k==='level',all=rows.length>1
  const s=periods.find(s=>s.key===k)
  if(!level&&!s.active)return `<section class="panel limit-card"><h3>${stageLabel(k)}</h3><p class="small muted">No months in this phase.</p></section>`
  const peer=periods.find(v=>v.key!==k&&v.active)
  const base=baseRow.lifetime[k],low=collect(rows,'lifetime',k)
  const showBase=all||rows[0]!==baseRow
  const value=r=>r?.issue?'<em>'+gapLabel(r.issue)+'</em>':display(r)
  return `<section class="panel limit-card ${level?'uniform':''}">
    <h3>${stageLabel(k)}</h3>
    <div class="limit-row">
    ${showBase?figure('Base ceiling',value(base)):''}
    ${figure(all?'Worst case ceiling':showBase?'Scenario ceiling':'Base ceiling',value(low))}
    </div>
    <div class="limit-driver">${low?((all?'Scenario · '+esc(low.name):'')+(low.issue?'<div class="limit-block">'+blocked(low,k)+'</div>':'')):'Checking scenarios…'}</div>
    ${!level&&peer?`<div class="limit-held"><span>Holds ${peer.key} spending at</span><strong>${money(peer.amount)}<small>/mo</small></strong></div>`:
      `<p class="small muted">${level?'One inflation-adjusted base for both phases.':'Only this phase occurs in the plan.'}</p>`}
    </section>`
}
function matrix(rows,active,keys,focus){
  const cell=r=>r?.issue?'<td class="limit-reason">'+gapLabel(r.issue)+'</td>':'<td>'+display(r)+'</td>'
  return rows.map((row,i)=>`<tr class="${i===focus?'current-test':''}">
    <td><button class="textbtn" data-path="${i}" aria-pressed="${i===focus}">${esc(row.name)}</button></td>
    ${active.map(s=>{
      const d=row.issues[s.key]
      return `<td class="${d?'bad':'good'}">${d?'Gap · '+dateLabel(d.date):'Funded'}</td>`
    }).join('')}
    ${active.map(s=>cell(row.phase[s.key])).join('')}
    ${keys.map(k=>cell(row.lifetime[k])).join('')}
    </tr>`).join('')
}
export function renderLimits(root,p,x){
  const periods=spendingPeriods(p,x)
  const active=periods.filter(s=>s.active)
  const keys=active.map(s=>s.key)
  const both=keys.length===2
  if(both)keys.push('level')
  const note=p.mode==='fixed'?'':p.mode==='percent'?'Funding follows your percentage rule. Ceilings use fixed monthly bases. The comparison amounts are each phase’s first projected base in the original plan.':'Funding includes guardrail changes. Ceiling tests use fixed amounts for the phase being tested. Lifetime tests freeze both original targets.'
  const phaseNote=both?'Early capacity uses accessible money through '+dateLabel(active[0].to)+' without reserving funds for later. Later capacity starts with what remains after your planned early withdrawals.':'Only '+active[0].key+' retirement falls within your dates.'
  const phaseHeaders=active.map(s=>'<th>'+label(s.key)+'</th>').join('')
  root.innerHTML=`<div class="stack limits">
    <section class="panel pad limit-intro">
      <div class="between wrap">
        <h2>Will your plan cover each phase?</h2>
        <label class="scope-label">Scenario <select class="mini" aria-label="Funding scenario"><option value="-1">All 8 scenarios</option>${paths.map(([name],i)=>'<option value="'+i+'">'+esc(name)+'</option>').join('')}</select></label>
      </div>
      <p>Funding checks whether your plan covers spending and required payments each month. Each <b>phase ceiling</b> estimates how much you could spend in that phase alone. ${phaseNote}</p>
      <p class="small muted">Monthly base amounts in ${dateLabel(p.retire)} dollars. Taxes, healthcare and extra costs are covered separately. ${!p.split&&both?'One budget is split at age 59½ for analysis. ':''}${note}</p>
      <div class="scope-description small"></div>
    </section>
    <div class="phase-grid"></div>
    <section class="life-section">
      <div class="between wrap"><h2>Lifetime spending limits</h2><span role="status"></span></div>
      <p class="small">${both?'Each phase test covers the whole plan until age '+p.endAge+' while keeping the other phase’s base fixed. <b>Use one ceiling at a time.</b>':'This test includes the full plan, starting before withdrawals begin.'} If a ceiling shows a gap, even cutting that base to $0 leaves a shortfall in the phase named.</p>
      <div class="limit-grid"></div>
    </section>
    <section class="panel limit-table"><div class="between wrap"><h2>All scenarios</h2><button class="btn" data-nav="stress">${icon('stress',16)} Stress tests</button></div>
      <div class="scroll" tabindex="0" role="region" aria-label="Scenario comparison"><table>
      <thead><tr><th rowspan="2">Select a scenario</th><th colspan="${active.length}">Your plan · first gap</th><th colspan="${active.length}">Phase only / mo</th><th colspan="${keys.length}">Lifetime / mo</th></tr>
      <tr>${phaseHeaders}${phaseHeaders}${keys.map(k=>'<th>'+label(k)+'</th>').join('')}</tr></thead>
      <tbody></tbody></table></div>
      <p class="small muted">Select a scenario to see its first shortfall and the amounts behind it. Funding dates use your plan’s spending rules. Lifetime tests may show different dates because they change the budget. Estimates preserve protected cash but assume no extra ending reserve. Stress scenarios do not bound future losses.</p>
    </section></div>`
  const q=s=>root.querySelector(s)
  const cards=q('.limit-grid'),body=q('tbody'),status=q('[role=status]'),phases=q('.phase-grid'),selector=q('select')
  let results=cache.get(x),focus=-1
  function update(){
    const rows=focus<0?results:[results[focus]]
    const prior=firstIssue(rows,'working')
    const text=focus<0?'All scenarios · The worst case ceiling is the lowest across eight tests. The earliest gap and the lowest ceiling can come from different scenarios.':paths[focus][2]
    q('.scope-description').innerHTML=text+(prior?'<div class="warn"><b>Before retirement</b>'+actualGap(prior,'working',focus<0)+'</div>':'')
    phases.innerHTML=active.map(s=>phaseCard(s,rows,p.mode)).join('')
    cards.innerHTML=['early','later',...(both?['level']:[])].map(k=>lifetimeCard(k,periods,rows,results[0])).join('')
    body.innerHTML=matrix(results,active,keys,focus)
    const n=results.filter(r=>r.phase[active.at(-1).key]).length
    status.textContent=n===paths.length?'8 paths checked':'Checking path '+(n+1)+' of 8…'
  }
  selector.onchange=()=>{focus=Number(selector.value);if(results)update()}
  body.onclick=e=>{
    const b=e.target.closest('[data-path]')
    if(!b)return
    selector.value=String(focus===+b.dataset.path?-1:+b.dataset.path)
    selector.onchange()
    selector.focus({preventScroll:true})
    window.scrollTo(0,0)
  }
  if(results){update();return}
  status.textContent='Checking your plan…'
  const assessment=runAssessment(p,x,periods)
  function work(){
    if(!cards.isConnected)return
    const t=performance.now()
    while(performance.now()-t<20){
      const step=assessment.next()
      if(step.done){cache.set(x,step.value);return}
      if(step.value?.step==='planned'||step.value?.step==='ceiling'){
        results=step.value.rows
        update()
      }
    }
    setTimeout(work,0)
  }
  setTimeout(work,0)
}
