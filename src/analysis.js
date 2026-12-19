import {project} from './engine.js'
import {money,esc,icon,pct,dateLabel} from './ui.js'
import {graph,colors,legend} from './chart.js'
import {risk,metric} from './overview.js'
import {modes,strategies} from './model.js'
const scenarios=[
 ['Early market loss',{shock:-30},'A 30% drop in noncash assets in the retirement month. Normal returns resume immediately.'],
 ['Lost decade',{sequence:Array(10).fill(-5)},'Annual growth falls by 5 percentage points for the first ten retirement years.'],
 ['Persistent inflation',{inflationShift:2},'Inflation rises by 2 points from the projection start. Independent income adjustments remain unchanged.'],
 ['Lower returns',{returnShift:-2},'Annual growth falls by 2 points for all noncash accounts from the projection start.'],
 ['Losses first',{sequence:[-25,-12,4,12,21]},'Annual growth shifts by −25, −12, +4, +12 and +21 points over the first five retirement years.'],
 ['Gains first',{sequence:[21,12,4,-12,-25]},'The same shifts in reverse order. Compare with Losses first to isolate sequence risk.'],
 ['Combined shock',{shock:-20,inflationShift:1,returnShift:-1},'A 20% loss at retirement, inflation 1 point higher and annual growth 1 point lower from the start.']
]
const gap=x=>risk(x)?'<b class="bad">'+dateLabel(risk(x).date)+'</b>':'<span class="good">None</span>'
const floor=x=>Math.min(...x.months.filter(m=>m.retired).map(m=>m.balance))
const panel=(title,body)=>`<section class="panel pad stack"><h2>${title}</h2>${body}</section>`
const comparison=(root,a,b,label)=>{
  const series=[['Current plan',a.years.map(y=>y.balance),colors[0]],[label,b.years.map(y=>y.balance),colors[1],true]]
  graph(root.querySelector('.plot'),a.years,series)
  root.querySelector('.legend').innerHTML=legend(series)
}
export function solveSpending(p,options,goal){
  const clears=spend=>{
    const trial=project({...p,mode:'fixed',spend},options)
    return !risk(trial)&&trial.ending>=goal
  }
  if(!clears(0))return null
  let lo=0,hi=10000
  while(hi<1e9&&clears(hi)){lo=hi;hi=Math.min(1e9,hi*2)}
  if(hi===1e9&&clears(hi))return hi
  while(hi-lo>1){
    const mid=Math.floor((lo+hi)/2)
    if(clears(mid))lo=mid
    else hi=mid
  }
  return lo
}
export function renderStress(root,p,x,apply){
  const editable=[['shock','Loss at retirement (%)',-25,-100,0],['returnShift','Growth change (pts)',-1,-15,15],['inflationShift','Inflation change (pts)',1,-p.inflation,10]]
  root.innerHTML=`<div class="stack">
    <section class="panel pad stack"><div class="between"><h2>Portfolio under stress</h2><select class="mini" aria-label="Stress scenario" id="shock">${scenarios.map(([s],i)=>`<option value="${i}">${s}</option>`).join('')}<option value="custom">Custom stress</option></select></div>
    <form class="inlinefields" id="custom" hidden autocomplete="off">${editable.map(([id,label,val,min,max])=>`<label>${label}<input name="${id}" type="number" min="${min}" max="${max}" step="any" value="${val}" required></label>`).join('')}<button class="btn primary">Run test</button></form>
    <p id="stressnote" class="muted small"></p>
    <div class="plot" style="height:260px"></div><div class="legend"></div></section>
    ${panel('Test results',`<div class="scroll"><table><thead><tr><th>Scenario</th><th>First gap</th><th>Total gap</th><th>Lowest balance</th><th>Spending cuts</th><th>End balance</th></tr></thead><tbody></tbody></table></div><p class="small muted">Select a scenario to plot it. Lowest balance uses retirement month ends. Cuts count guardrail reductions. These are deterministic tests with no probability assigned.</p>`)}
    ${panel('Find a monthly spending limit',`<p class="small muted">Estimate the highest inflation-adjusted monthly base that funds every month and preserves a chosen ending balance. Healthcare, scheduled expenses and taxes are separate. This test uses fixed spending, even for a guardrail or percentage plan.</p>
    <form id="solve" class="inlinefields" autocomplete="off"><label>Return path<select name="path"><option value="base">Current plan</option><option value="stress">Selected stress</option></select></label><label>Minimum ending balance ($)<input name="goal" type="number" min="0" max="1000000000" value="0" required></label><button class="btn primary">Calculate limit</button></form><div id="limit" role="status"></div>`)}
    </div>`
  const select=root.querySelector('#shock'),custom=root.querySelector('#custom'),limit=root.querySelector('#limit')
  const runs=scenarios.map(([s,o])=>[s,project(p,o)])
  let opts,stressName
  function show(){
    const id=select.value
    custom.hidden=id!=='custom'
    const settings=Object.fromEntries(editable.map(([key])=>[key,+custom.elements[key].value]))
    const [name,o,note]=scenarios[id]||['Custom stress',settings,'Signed point changes apply from the plan start. The one-time loss applies only to noncash assets at retirement.']
    opts=o;stressName=name
    root.querySelector('#stressnote').textContent=note
    if(id==='custom')runs[scenarios.length]=[name,project(p,o)]
    comparison(root,x,runs[id==='custom'?scenarios.length:id][1],name)
    root.querySelector('tbody').innerHTML=[['Current plan',x],...runs].map(([s,r],i)=>`<tr style="${s===name?'background:#eaf8f5':''}"><td>${i?`<button class="textbtn" data-case="${i>scenarios.length?'custom':i-1}">${s}</button>`:s}</td><td>${gap(r)}</td><td>${money(r.gap)}</td><td>${money(floor(r))}</td><td>${r.cuts}</td><td>${money(r.ending)}</td></tr>`).join('')
    root.querySelectorAll('[data-case]').forEach(b=>b.onclick=()=>{select.value=b.dataset.case;select.onchange()})
    limit.innerHTML=''
  }
  select.onchange=()=>{custom.hidden=select.value!=='custom';if(custom.hidden||custom.reportValidity())show()}
  custom.onsubmit=e=>{e.preventDefault();show()}
  custom.oninput=()=>{limit.innerHTML='';root.querySelector('#stressnote').textContent='Run the test to update the chart and results.'}
  const solve=root.querySelector('#solve')
  solve.oninput=()=>limit.innerHTML=''
  solve.onsubmit=e=>{
    e.preventDefault()
    if(!custom.hidden){if(!custom.reportValidity())return;show()}
    const stressed=solve.elements.path.value==='stress'
    limit.innerHTML='<span class="muted">Checking monthly cash flow…</span>'
    requestAnimationFrame(()=>{
      const n=solveSpending(p,stressed?opts:{},+solve.elements.goal.value)
      limit.innerHTML=n===null?'<p class="warn">Even a zero base budget does not satisfy this target. Check the bridge, required costs and ending balance.</p>':`<div class="note stack"><b>${money(n)} per month · ${stressed?stressName:'Current plan'}</b><p>This estimate uses a whole-dollar search and assumes higher spending is harder to fund. It leaves no margin beyond the target. Applying it changes only the spending policy and base amount.</p><div><button id="adopt" class="btn">Use this fixed budget</button></div></div>`
      if(n!==null)limit.querySelector('button').onclick=()=>apply({...p,mode:'fixed',spend:n})
    })
  }
  show()
}
export function renderCompare(root,p,x,pin){
  const ref=pin||{...p,mode:p.mode==='fixed'?'guardrails':'fixed'}
  const y=project(ref)
  const leftLabel=pin?'Snapshot':'Alternative'
  const rows=[
    ['Plan',esc(p.name),esc(ref.name)],['Retirement',dateLabel(p.retire),dateLabel(ref.retire)],['Horizon',dateLabel(x.months.at(-1).date),dateLabel(y.months.at(-1).date)],
    ['Spending policy',modes[p.mode],modes[ref.mode]],['Withdrawal order',strategies[p.strategy],strategies[ref.strategy]],
    ['At retirement',money(x.atRetirement),money(y.atRetirement)],['First month spending',...([x,y].map(r=>money(r.months.find(m=>m.retired).spending)))],
    ['Initial draw rate',x.atRetirement?pct(x.firstRate):'—',y.atRetirement?pct(y.firstRate):'—'],['First gap',gap(x),gap(y)],
    ['Total gap',money(x.gap),money(y.gap)],['Guardrail cuts / raises',...[x,y].map(r=>r.cuts+' / '+r.raises)],
    ['Total planned spending',...[x,y].map(r=>money(r.years.reduce((n,m)=>n+m.spending,0)))],
    ['Plan taxes',money(x.taxes),money(y.taxes)],['Lowest retirement balance',money(floor(x)),money(floor(y))],
    ['Ending balance',money(x.ending),money(y.ending)]]
  const sameDates=p.start===ref.start&&x.months.at(-1).date===y.months.at(-1).date
  root.innerHTML=`<div class="stack"><div class="panel pad stack">
    <div class="between wrap"><h2>${pin?'Session snapshot':'Compare spending policies'}</h2><div class="row wrap"><button class="btn primary" data-do="pin">${icon('copy')} ${pin?'Replace snapshot':'Pin current plan'}</button>${pin?'<button class="btn" data-do="swap">Swap plans</button><button class="btn" data-do="unpin">Clear snapshot</button>':''}</div></div>
    <p class="small muted">${pin?'Edit the active plan or open an example. Your snapshot stays unchanged until replaced, cleared or the page closes.':'Here is the same plan with '+modes[ref.mode].toLowerCase()+' spending. Pin your current plan to compare any edits or another example side by side.'}</p>
    ${sameDates?'<div class="plot" style="height:260px"></div><div class="legend"></div>':'<p class="warn">The dates differ. Compare totals with the different plan lengths in mind.</p>'}
    </div><div class="panel scroll"><table><thead><tr><th>Plan details</th><th>Current plan</th><th>${leftLabel}</th></tr></thead><tbody>${rows.map(items=>'<tr>'+items.map(v=>'<td>'+v+'</td>').join('')+'</tr>').join('')}</tbody></table></div></div>`
  if(sameDates)comparison(root,x,y,leftLabel)
}
