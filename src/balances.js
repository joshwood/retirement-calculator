import {month,iso,accountTypes} from './model.js'
import {esc,money,pct,dateLabel,icon} from './ui.js'
import {colors,dot} from './chart.js'

const palette=[...colors.slice(0,6),'#477a35','#a0527c','#a56421','#155294','#639a86','#875730','#ba6f85','#48469c','#31818c','#c54b7d','#5885ac','#826928','#60567a','#438f42']
const EPS=.005
const cash=v=>Math.abs(v)>=EPS&&Math.abs(v)<.5?new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(v):money(v)
const percent=v=>v==null?'—':v>99.995&&v<100?'&gt;99.99%':v>0&&v<.005?'&lt;0.01%':pct(v)
const labels={balance:'Balance',relative:'% of peak',accessible:'Available'}
const axis=v=>v>=1e9?'$'+ +(v/1e9).toFixed(2)+'B':v>=1e6?'$'+ +(v/1e6).toFixed(2)+'M':v>=1000?'$'+ +(v/1000).toFixed(2)+'k':cash(v)
const monthText=(rows,i)=>i===0?'Opening':dateLabel(rows[i-1].date)
const boundary=p=>iso(month(p.birth)+(p.split?p.transition:714))

// Include the opening balance at index 0. Once an account has been funded,
// its first near-zero or depleted month remains visible even if it refills.
export function accountHistory(p,x,scope='all'){
  const change=boundary(p)
  const rows=x.months.filter(m=>scope==='all'||m.retired&&(
    scope==='retired'||(scope==='early'?m.date<change:m.date>=change)))
  if(!rows.length)return {rows,accounts:[]}
  const list=p.accounts.slice()
  if(x.months.some(m=>m.buffer>=EPS||m.bufferDraw>=EPS))list.push({type:'buffer',name:'Surplus cash'})
  const accounts=list.map((a,id)=>{
    const buffer=a.type==='buffer'
    const data=rows.map(r=>{
      if(buffer){
        const opening=Math.max(0,r.buffer+r.bufferDraw-r.saved)
        return {balance:r.buffer,accessible:r.buffer,opening,openingAccess:opening,draw:r.bufferDraw,contribution:r.saved,earnings:0,paid:0}
      }
      const d=r.accounts[id]
      return {...d,earnings:d.growth+d.interest+d.dividends,paid:(a.payout?d.interest:0)+(r.retired?d.dividends:0)}
    })
    data.unshift({balance:data[0].opening,accessible:data[0].openingAccess,draw:0,contribution:0,earnings:0,paid:0})
    const floor=a.type==='cash'?a.floor:0
    let peak=null,low=null,fall=null,empty=null,near=null,protectedAt=null,spent=0
    for(const [i,d] of data.entries()){
      spent+=d.draw
      if(floor>=EPS&&protectedAt===null&&d.balance<floor+EPS)protectedAt=i
      if(d.balance<EPS)d.balance=0
      if(d.balance===0&&peak===null){d.relative=null;continue}
      if(peak===null||d.balance>data[peak].balance)peak=i
      if(low===null||d.balance<data[low].balance)low=i
      d.relative=100*(d.balance/data[peak].balance)
      if(fall===null||d.relative<data[fall].relative)fall=i
      if(empty===null&&d.balance===0)empty=i
      if(near===null&&d.relative<=10)near=i
    }
    const decline=fall===null?null:100-data[fall].relative
    const before=rows[0].date!==p.start&&peak===null&&x.months.some(m=>m.date<rows[0].date&&
      (buffer?m.buffer>=EPS:m.accounts[id].balance>=EPS||m.accounts[id].opening>=EPS))
    const event=empty!==null?['Depleted',empty,'empty']:protectedAt!==null?['At floor',protectedAt,'floor']:
      near!==null?['Near zero',near,'near']:peak===null?[before?'Already empty':'Unfunded',null,'idle']:['Above 10%',null,'ok']
    return {id,name:a.name,color:buffer?'#708398':palette[id],type:buffer?'Saved income':accountTypes[a.type],floor,data,peak,low,fall,decline,event,spent}
  })
  return {rows,accounts}
}

function scale(max){
  const unit=10**Math.floor(Math.log10(Math.max(1,max)))
  return unit*[1,1.2,1.5,2,2.5,3,4,5,6,7,8,9,10].find(k=>unit*k>=max)
}

// The chart and month inspector use the same index, including partial years.
function timeline(el,p,rows,selected,key,position){
  const width=Math.max(230,el.clientWidth),height=el.clientHeight||248
  const isRatio=key==='relative',max=isRatio?100:scale(Math.max(1,...selected.map(a=>Math.max(...a.data.map(d=>d[key])))))
  const tick=v=>isRatio?pct(v):axis(v)
  const left=Math.max(38,...[1,2,3,4].map(i=>tick(max*i/4).length*7+11)),right=width-15
  const top=34,bottom=height-28,n=rows.length
  const X=i=>left+(right-left)*(i/n),Y=v=>bottom-(bottom-top)*(v/max)
  const point=(x,y)=>x.toFixed(2)+' '+y.toFixed(2)
  let svg='<svg width="100%" height="100%" aria-hidden="true">'
  for(let i=0;i<=4;i++){
    const value=max*i/4,y=Y(value)
    svg+=`<path d="M${left} ${y} H${right}" stroke="#dfe6ed" stroke-dasharray="${i?'3 3':'none'}"/><text x="${left-10}" y="${y+4}" text-anchor="end">${tick(value)}</text>`
  }
  const short=n<37
  const ticks=Math.min(n,Math.max(1,Math.floor((right-left)/(short?85:68))))
  for(let j=0;j<=ticks;j++){
    const i=Math.round(n*j/ticks),m=rows[i-1]
    const title=i?(short?dateLabel(m.date):m.year):'Start'
    svg+=`<text text-anchor="${j===ticks?'end':'middle'}" x="${X(i)}" y="${height-5}">${title}</text>`
  }
  let prior=-100
  for(const [date,title] of [[p.retire,'Retire'],[boundary(p),p.split?'Later spending':'Age 59½']]){
    const index=rows.findIndex(m=>m.date===date)
    if(index<=0||p.split&&date<p.retire)continue
    const x=X(index),w=title.length*6+14,l=Math.min(Math.max(left-8,x-w/2),width-w)
    svg+=`<path d="M${x} 27V${bottom}" stroke="#94a8ba" stroke-dasharray="4 4"/>`
    if(l>prior+3){
      svg+=`<rect x="${l}" y="2" width="${w}" height="22" rx="4" fill="#edf2f6"/><text text-anchor="middle" x="${l+w/2}" y="17">${title}</text>`
      prior=l+w
    }
  }
  for(const a of selected){
    const start=a.data.findIndex(d=>d[key]!==null)
    if(start===-1)continue
    const path=a.data.slice(start).map((d,i)=>(i?'L':'M')+point(X(i+start),Y(d[key]))).join('')
    if(selected.length===1){
      svg+=`<path d="${path} V${bottom} H${X(start)}Z" fill="${a.color}" opacity=".09"/>`
      if(a.floor>0&&key==='balance')svg+=`<path d="M${left} ${Y(a.floor)} H${right}" stroke="#b97313" stroke-width="1.5" stroke-dasharray="6 4"/>`
    }
    svg+=`<path d="${path}" stroke="${a.color}" stroke-width="2.35" stroke-linejoin="round" stroke-linecap="round" fill="none"/>`
    const i=a.event[1]
    if(i!==null||start===n){
      const j=i??n
      svg+=`<circle cx="${X(j)}" cy="${Y(a.data[j][key])}" r="4.5" fill="white" stroke="${a.color}" stroke-width="2.2"/>`
    }
  }
  el.innerHTML=svg+'<g class="ab-cursor"></g></svg>'
  const cursor=el.querySelector('.ab-cursor')
  el.onpointermove=el.onpointerdown=e=>{
    const k=Math.round(n*(e.clientX-el.getBoundingClientRect().left-left)/(right-left))
    position(Math.max(0,Math.min(n,k)),e.type==='pointerdown'||e.buttons===1)
  }
  return i=>{
    const x=X(i),l=Math.max(0,Math.min(width-81,x-40))
    cursor.innerHTML=`<path d="M${x} 24 V${bottom}" stroke="#526c82" stroke-width="1.15"/>
      <rect x="${l}" y="1" width="81" height="23" rx="4" fill="#172f45"/>
      <text x="${l+40.5}" y="17" style="fill:#fff" text-anchor="middle">${monthText(rows,i)}</text>`+
      selected.map(a=>a.data[i][key]===null?'':`<circle cx="${x}" cy="${Y(a.data[i][key])}" r="4" fill="${a.color}" stroke="white" stroke-width="1.5"/>`).join('')
  }
}

function spark(a){
  if(a.peak===null)return ''
  const path=a.data.map((d,i)=>(i?'L':'M')+(90*i/(a.data.length-1)).toFixed(2)+' '+(25-22*d.balance/a.data[a.peak].balance).toFixed(2)).join('')
  return `<svg class="ab-spark" aria-hidden="true" width="92" height="28" viewBox="-1 0 92 28">
    <path d="${path}V27H0Z" fill="${a.color}" opacity=".1"/>
    <path d="${path}" stroke-width="1.8" stroke-linejoin="round" stroke="${a.color}" fill="none"/></svg>`
}
const name=a=>dot(a.color)+'<span>'+esc(a.name)+'</span>'
function summary(rows,accounts){
  const jump=(i,value,id)=>i===null?'<span class="muted">—</span>':`<button type="button" class="ab-jump" data-at="${i}" data-id="${id}">${value}<small>${monthText(rows,i)}</small></button>`
  return `<div class="ab-subhead between wrap"><h2>Account low points</h2><span class="muted small">Choose a name to isolate its line or a date to inspect the month.</span></div>
    <div class="scroll" tabindex="0" role="region" aria-label="Low points in selected period">
    <table><thead><tr><th>Account</th><th>Opening</th><th>Peak</th><th>Lowest</th><th>Largest fall</th><th>Draws</th><th>Ending</th><th>Low status</th></tr></thead><tbody>
    ${accounts.map(a=>{
      const [status,i,cls]=a.event
      const value=index=>jump(index,index===null?'':cash(a.data[index].balance),a.id)
      return `<tr>
        <td><button class="ab-name" data-solo="${a.id}">${name(a)}</button>${spark(a)}</td>
        <td>${cash(a.data[0].balance)}</td>
        <td>${value(a.peak)}</td><td>${value(a.low)}</td>
        <td>${a.decline>0?jump(a.fall,percent(a.decline),a.id):a.decline===0?'0%':'—'}</td>
        <td>${cash(a.spent)}</td><td><strong>${cash(a.data.at(-1).balance)}</strong></td>
        <td class="ab-${cls}">${i===null?status:jump(i,status,a.id)}</td>
      </tr>`
    }).join('')}
    </tbody></table></div>
    <div class="ab-caption muted small">Each row covers the selected period. Lows start when the account first has funds. Largest fall measures the percentage drop from a prior peak, including withdrawals. An account can refill after depletion. The mini charts each use their own scale.</div>`
}

function movement(rows,selected,i){
  if(!i)return '<p class="small muted">Opening values precede the first month’s transactions. Select a month to see activity.</p>'
  const row=rows[i-1]
  return `<div class="scroll"><table><thead><tr><th>Account</th><th>Opening</th><th>Added</th><th>Earnings</th><th>Yield paid</th><th>Draws</th><th>Closing</th><th>Available</th></tr></thead><tbody>
    ${selected.map(a=>{
      const d=a.data[i]
      return `<tr><td><span class="ab-name">${name(a)}</span></td>${[d.opening,d.contribution,d.earnings,d.paid,d.draw,d.balance,d.accessible].map(v=>'<td>'+cash(v)+'</td>').join('')}</tr>`
    }).join('')}
    </tbody></table></div><div class="ab-caption muted small">${dateLabel(row.date)} · Earnings include growth and yield. Subtract paid yield and gross draws to reconcile balances. Surplus cash includes any unspent income saved that month.</div>`
}

export function renderBalances(root,p,x){
  const change=boundary(p),first=x.months.find(r=>r.retired),last=x.months.at(-1)
  const options=[['all','Whole plan',true],['retired','Retirement',true],
    ['early','Early · before '+dateLabel(change),first.date<change],
    ['later','Later · from '+dateLabel(change),last.date>=change]]
  let scope='all',key='balance',i=x.months.length
  let {rows,accounts}=accountHistory(p,x)
  if(!accounts.length){
    root.innerHTML=`<div class="panel pad stack"><h2>No accounts to chart</h2><p>Add an account to see its projected balance, withdrawals and low points.</p><div><button class="btn primary" data-nav="accounts">${icon('wallet')} Edit accounts</button></div></div>`
    return
  }
  const visible=new Set(accounts.map(a=>a.id))
  root.innerHTML=`<div class="ab stack">
    <section class="panel pad stack">
      <div class="between wrap">
        <div class="row wrap"><h2>Monthly projection</h2><select class="mini" aria-label="Period to inspect" data-scope>
          ${options.map(([s,label,active])=>`<option value="${s}" ${active?'':'disabled'}>${label}</option>`).join('')}
        </select></div>
        <div class="seg" role="group" aria-label="Chart measure">${Object.entries(labels).map(([k,label])=>`<button data-measure="${k}">${label}</button>`).join('')}</div>
      </div>
      <div class="ab-keys" role="group" aria-label="Accounts to display">
      <button data-all>Show all</button>${accounts.map(a=>`<button data-line="${a.id}" aria-label="Show ${esc(a.name)} on chart">${name(a)}<strong></strong></button>`).join('')}</div>
      <div class="plot ab-plot"></div>
      <div class="ab-control">
        <label for="ab-month"></label>
        <input type="range" id="ab-month" min="0" step="1" aria-label="Inspect month" autocomplete="off">
        <button class="btn" data-open>${icon('list',16)} Monthly guide</button>
      </div>
      <div class="muted small" data-note></div>
    </section>
    <section class="panel ab-table" data-lows></section>
    <section class="panel ab-table"><div class="ab-subhead between wrap"><h2>Monthly activity</h2><button class="textbtn" data-detail></button></div>
      <div data-activity></div>
    </section>
  </div>`
  const q=s=>root.querySelector(s)
  const plot=q('.plot'),slider=q('#ab-month'),detail=q('[data-detail]'),open=q('[data-open]'),activity=q('[data-activity]')
  const lines=[...root.querySelectorAll('[data-line]')],measures=[...root.querySelectorAll('[data-measure]')]
  let selected,cursor,preview
  function position(index,commit=true){
    if(!commit&&preview===index)return
    preview=index
    if(commit)i=index
    cursor(index)
    const row=rows[Math.max(0,index-1)]
    const label=index?dateLabel(row.date)+' · Age '+Math.floor(row.age):'Start · '+dateLabel(row.date)
    slider.value=index
    q('label[for="ab-month"]').textContent=label
    for(const a of accounts){
      const v=a.data[index][key]
      lines[a.id].querySelector('strong').innerHTML=visible.has(a.id)?key==='relative'?percent(v):cash(v):''
    }
    if(!commit)return
    slider.setAttribute('aria-valuetext',label+' · '+selected.map(a=>a.name+' '+lines[a.id].querySelector('strong').textContent).join(', '))
    detail.textContent='Open '+dateLabel(row.date)+' guide'
    detail.dataset.guide=open.dataset.guide=row.date
    activity.innerHTML=movement(rows,selected,i)
  }
  plot.onpointerleave=()=>{if(preview!==i)position(i)}
  function plotLines(){
    cursor=timeline(plot,p,rows,selected,key,position)
    position(i)
  }
  function update(){
    selected=accounts.filter(a=>visible.has(a.id))
    const scopeNote=scope==='early'||scope==='later'?(p.split?'Periods follow your spending transition. ':'Periods split at age 59½. '):''
    const measureNote=key==='relative'?'Each month shows the share of that account’s highest balance so far in this period.':key==='accessible'?'Available funds exclude locked assets and protected principal.':'Values use nominal dollars.'
    q('[data-note]').textContent=scopeNote+measureNote+(selected.length===1&&selected[0].floor&&key==='balance'?' Dashed line shows protected principal of '+money(selected[0].floor)+'.':'')+' Select a month on the chart or slider. Rings flag depletion, a protected floor or a balance at or below 10% of its peak.'
    lines.forEach((b,j)=>{
      b.setAttribute('aria-pressed',visible.has(j))
      b.disabled=visible.size===1&&visible.has(j)
    })
    measures.forEach(b=>b.setAttribute('aria-pressed',b.dataset.measure===key))
    q('[data-all]').disabled=visible.size===accounts.length
    slider.max=rows.length
    plotLines()
  }
  function summarize(){
    const lows=q('[data-lows]')
    lows.innerHTML=summary(rows,accounts)
    lows.querySelectorAll('[data-solo],[data-at]').forEach(b=>b.onclick=()=>{
      if(b.dataset.solo!==undefined){visible.clear();visible.add(+b.dataset.solo)}
      else {i=+b.dataset.at;visible.add(+b.dataset.id)}
      update()
      slider.focus({preventScroll:true})
      root.querySelector('.ab').scrollIntoView({block:'start'})
    })
  }
  slider.oninput=()=>position(+slider.value)
  for(const b of measures)b.onclick=()=>{key=b.dataset.measure;update()}
  lines.forEach((b,j)=>b.onclick=()=>{
    if(visible.has(j)){if(visible.size>1)visible.delete(j)}
    else visible.add(j)
    update()
  })
  q('[data-all]').onclick=()=>{accounts.forEach(a=>visible.add(a.id));update()}
  q('[data-scope]').onchange=e=>{
    const keep=rows[i-1]?.date
    scope=e.target.value
    ;({rows,accounts}=accountHistory(p,x,scope))
    i=rows.findIndex(m=>m.date===keep)+1||rows.length
    summarize();update()
  }
  summarize();update()
  plot._observer=new ResizeObserver(plotLines)
  plot._observer.observe(plot)
}
