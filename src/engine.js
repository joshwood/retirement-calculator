import {tax, rmdAge, divisor} from './tax.js'
import {month, iso} from './model.js'
const sum=(arr,fn)=>arr.reduce((n,item,i)=>n+fn(item,i),0)
const deferred=t=>['work','ira','sepp'].includes(t)
const total=a=>a.principal+a.held
const clamp=(n,l,h)=>Math.max(l,Math.min(n,h))
const yearOf=m=>Math.floor(m/12)
const flowKeys='salary contributions growth pension ss other interest dividends paidInterest paidDividends withdrawals rmd sepp bufferDraw saved base health extras spending taxes gap seppGap rmdGap'.split(' ')
const accountKeys='draw rmd sepp interest dividends contribution growth'.split(' ')
const zeros=keys=>Object.fromEntries(keys.map(k=>[k,0]))
const blankFlow=zeros(flowKeys), blankAccount=zeros(accountKeys)
const stream=s=>({...s,from:month(s.start),to:s.end?month(s.end):Infinity})
const payment=(s,m)=>m<s.from||m>s.to?0:s.amount*(1+s.cola/100)**Math.floor((m-s.from)/12)
const orders={standard:['cash','brokerage','ira','roth'],deferred:['ira','cash','brokerage','roth'],roth:['roth','cash','brokerage','ira'],magi:['cash','brokerage','roth','ira']}
function accessible(a,m,birth,retire,release){
  const normal=m>=birth+714
  switch(a.type){
    case 'cash':return Math.max(0,total(a)-a.floor)
    case 'brokerage':return total(a)
    case 'work':return m>=retire&&(normal||(a.rule55&&yearOf(retire)>=yearOf(birth)+55))?total(a):0
    case 'sepp':return m>=release?total(a):0
    case 'roth':return normal&&yearOf(m)>=a.firstYear+5?total(a):Math.min(total(a),a.basis)
    default:return normal?total(a):0
  }
}
function annualize(rows,ytd){
  const last=rows.at(-1)
  const r={...last,opening:rows[0].opening,count:rows.length,retired:sum(rows,m=>m.retired),
    guard:rows.find(m=>m.guard)?.guard||null,magiExceeded:rows.some(m=>m.magiExceeded),
    expenses:last.expenses.map((_,i)=>sum(rows,m=>m.expenses[i])),
    incomes:last.incomes.map((_,i)=>sum(rows,m=>m.incomes[i])),
    accounts:last.accounts.map((a,i)=>{
      const detail={...a,opening:rows[0].accounts[i].opening,openingAccess:rows[0].accounts[i].openingAccess}
      for(const k of accountKeys)detail[k]=sum(rows,m=>m.accounts[i][k])
      return detail
    }),tax:ytd.tax,wageTax:ytd.wageTax,ordinary:ytd.ordinary,gains:ytd.gains}
  for(const k of flowKeys)r[k]=sum(rows,m=>m[k])
  r.interestTax=r.interest>0?r.tax.total-tax({...ytd,ordinary:Math.max(0,ytd.ordinary-r.interest),investmentOrdinary:0}).total:0
  return r
}
// Feasibility uses exactly the same cash-flow path as the ledger. A spending
// search can stop at the first missed payment without keeping monthly history.
export function project(p,{shock=0,returnShift=0,inflationShift=0,spendingShift=0,sequence=[],feasibility=false,goal=0,phaseTrial=null}={}){
  const start=month(p.start), birth=month(p.birth), retire=month(p.retire), end=birth+p.endAge*12
  const release=Math.max(retire+60,birth+714),rmdStart=rmdAge(yearOf(birth))
  const laterStart=p.split?Math.max(retire,birth+p.transition):Infinity
  const assets=p.accounts.map(a=>({...a,principal:a.balance,held:0}))
  const incomes=p.incomes.map(stream), expenses=p.expenses.map(stream)
  const orderFor=strategy=>{
    const rank=a=>orders[strategy]?.indexOf(deferred(a.type)?'ira':a.type)??0
    return assets.map((_,i)=>i).sort((i,j)=>rank(assets[i])-rank(assets[j]))
  }
  const order=orderFor(p.strategy)
  const uncapped=orderFor(p.strategy==='magi'?'standard':p.strategy).map(i=>[i,false])
  const limited=[...order.filter(i=>deferred(assets[i].type)).map(i=>[i,true]),
    ...order.filter(i=>!deferred(assets[i].type)).map(i=>[i,true]),
    ...order.filter(i=>assets[i].type==='brokerage'||deferred(assets[i].type)).map(i=>[i,false])]
  const years=[],months=[],inflation=p.inflation+inflationShift
  let buffer=0,factor=1,base=0,atRetirement=0,ytd,group,prevTax,scheduled
  const value=()=>sum(assets,total)+buffer
  // For a phase-only budget trial, simulate earlier months exactly as planned.
  // Keep the original calendar horizon for taxes and MAGI projections even
  // when the search can stop at a midyear spending transition.
  const stop=phaseTrial&&feasibility?phaseTrial.until:end
  for(let m=start;m<stop;m++){
    const year=yearOf(m), age=(m-birth)/12, retired=Number(m>=retire)
    const newYear=m===start||m%12===0
    if(newYear){
      group=[]
      const wages=clamp(Math.min(retire,year*12+12,end)-m,0,12)*p.salary/12
      ytd={year,age:year-yearOf(birth),filing:p.filing,state:p.state,inflation,ordinary:wages,investmentOrdinary:0,gains:0,ss:0}
      prevTax=ytd.wageTax=tax(ytd).total
      // Reserve annual headroom for known later taxable payments and gross SS.
      scheduled=0
      for(let j=m;j<Math.min(end,year*12+12);j++){
        scheduled+=sum(incomes,s=>payment(s,j)*(s.type==='ss'?1:s.taxable/100))
        if(j>=retire&&j<release)scheduled+=sum(assets,a=>a.type==='sepp'?a.sepp/12:0)
      }
    }
    const stage=!retired?'working':!p.split?'single':m<laterStart?'early':'later'
    const r={year,age,date:feasibility?null:iso(m),count:1,retired,stage,opening:value(),guard:null,...blankFlow,
      accounts:assets.map(a=>({opening:total(a),openingAccess:feasibility?0:accessible(a,m,birth,retire,release),...blankAccount})),
      expenses:expenses.map(s=>retired?payment(s,m):0),
      incomes:incomes.map(s=>payment(s,m))}
    r.salary=retired?0:p.salary/12
    r.incomes.forEach((v,i)=>{
      const s=incomes[i]
      r[s.type]+=v
      scheduled-=v*(s.type==='ss'?1:s.taxable/100)
      if(s.type==='ss') ytd.ss+=v
      else ytd.ordinary+=v*s.taxable/100
    })
    const t=m-retire,ry=Math.floor(t/12)
    if(t===0)atRetirement=r.opening
    if(retired){
      const cpi=(1+inflation/100)**ry
      r.health=(age<65?p.health:p.medicare)*cpi
      r.extras=sum(r.expenses,v=>v)
      // Use one inflation clock for all dollar amounts. Switching stages
      // resets the guardrail factor and the annual review schedule only.
      const later=stage==='later', phaseMonth=later?m-laterStart:t
      if(phaseMonth===0)factor=1
      if(phaseTrial&&m>=phaseTrial.from&&m<phaseTrial.until){
        base=phaseTrial.amount*cpi
      }else if(p.mode==='percent'){
        if(phaseMonth%12===0)base=r.opening*(later?p.laterPercent:p.percent)/1200
      }else{
        const target=(later?p.laterSpend:p.spend)*(1+spendingShift/100)*cpi
        base=target*factor
        if(p.mode==='guardrails'&&phaseMonth>0&&phaseMonth%12===0&&base>0){
          const need=12*Math.max(0,base+r.health-r.pension-r.ss-r.other)
          const rate=r.opening>0?100*need/r.opening:need?Infinity:0
          const direction=rate>p.upper?-1:rate<p.lower&&r.opening>0?1:0
          const before=base
          factor=clamp(factor*(1+direction*p.step/100),p.min/100,p.max/100)
          base=target*factor
          r.guard={rate:Number.isFinite(rate)?rate:null,before,after:base,change:base-before}
        }
      }
      r.base=base
      r.spending=base+r.health+r.extras
    }
    function draw(i,amount){
      const a=assets[i],d=r.accounts[i],v=Math.min(total(a),Math.max(0,amount))
      if(!v)return 0
      if(deferred(a.type))ytd.ordinary+=v
      if(a.type==='brokerage'){
        const sold=a.basis*(v/total(a))
        ytd.gains+=Math.max(0,v-sold)
        a.basis=Math.max(0,a.basis-sold)
      }
      if(a.type==='roth')a.basis=Math.max(0,a.basis-v)
      const retained=Math.min(v,a.held)
      a.held-=retained
      a.principal=Math.max(0,a.principal-(v-retained))
      d.draw+=v
      r.withdrawals+=v
      return v
    }
    assets.forEach((a,i)=>{
      const d=r.accounts[i]
      if(newYear&&deferred(a.type)&&ytd.age>=rmdStart){
        const due=d.opening/divisor(ytd.age)
        d.rmd=draw(i,due)
        r.rmd+=d.rmd
        r.rmdGap+=due-d.rmd
      }
      if(a.type==='sepp'&&retired&&m<release){
        const due=a.sepp/12
        scheduled-=due
        d.sepp=draw(i,due)
        r.sepp+=d.sepp
        r.seppGap+=due-d.sepp
      }
      if(a.type==='cash'){
        d.interest=a.principal*a.yield/1200
        r.interest+=d.interest
        ytd.ordinary+=d.interest
        ytd.investmentOrdinary+=d.interest
        if(a.payout) r.paidInterest+=d.interest
        else a.held+=d.interest
      }else{
        const initial=a.principal
        if(t===0)a.principal*=Math.max(0,1+shock/100)
        const rate=a.growth+returnShift+(sequence[ry]||0)+(a.type==='brokerage'?0:a.yield)
        const dividend=a.type==='brokerage'?a.principal*a.yield/1200:0
        a.principal*=Math.max(0,1+rate/100)**(1/12)
        d.growth=a.principal-initial
        r.growth+=d.growth
        if(dividend){
          d.dividends=dividend
          r.dividends+=dividend
          ytd.gains+=dividend
          if(retired)r.paidDividends+=dividend
          else{a.principal+=dividend;a.basis+=dividend}
        }
      }
    })
    const external=r.pension+r.ss+r.other+r.paidInterest+r.paidDividends
    // Solve the incremental tax on distributions together with the required
    // gross draw. Avoid selling inaccessible assets or silently funding gaps.
    const need=()=>{
      ytd.tax=tax(ytd)
      r.taxes=ytd.tax.total-prevTax
      return r.spending+r.taxes-external-r.withdrawals
    }
    let left=need()
    if(left>0&&buffer>0){
      r.bufferDraw=Math.min(buffer,left)
      buffer-=r.bufferDraw
      r.withdrawals+=r.bufferDraw
      left-=r.bufferDraw
    }
    const magiActive=p.strategy==='magi'&&p.magi>0&&age<65&&retired
    // Allow for estimated future taxable yield. Sales and market changes
    // can change actual MAGI, so keep the end-of-year breach indicator.
    const projectedIncome=Math.max(0,scheduled)+(Math.min(end,(year+1)*12)-m-1)*
      sum(assets,a=>['cash','brokerage'].includes(a.type)?a.principal*a.yield/1200:0)
    const passes=magiActive?limited:uncapped
    for(const [i,capped] of passes){
      if(left<1e-6)break
      const a=assets[i]
      for(let k=0;k<100&&left>1e-6;k++){
        const available=accessible(a,m,birth,retire,release)
        const taxableShare=deferred(a.type)?1:a.type==='brokerage'&&total(a)>0?Math.max(0,1-a.basis/total(a)):0
        const cap=capped&&taxableShare>0?Math.max(0,p.magi-ytd.tax.magi-projectedIncome)/taxableShare:Infinity
        const take=Math.min(available,left,cap)
        if(take<1e-8)break
        draw(i,take)
        left=need()
      }
    }
    prevTax=ytd.tax.total
    r.gap=left>1e-5?left:0
    if(feasibility&&(!phaseTrial||m>=phaseTrial.from)&&(r.gap>.005||r.seppGap>.005||r.rmdGap>.005))return false
    r.saved=Math.max(0,-left)
    r.buffer=buffer+=r.saved
    r.magiExceeded=Boolean(p.magi&&age<65&&retired&&ytd.tax.magi>p.magi+.005)
    assets.forEach((a,i)=>{
      const d=r.accounts[i]
      if(!retired&&a.contribution){
        a.principal+=a.contribution
        a.basis+=a.contribution
        d.contribution=a.contribution
        r.contributions+=a.contribution
      }
      if(feasibility)return
      d.balance=total(a)
      d.accessible=accessible(a,m,birth,retire,release)
    })
    if(feasibility)continue
    r.balance=value()
    r.accessible=buffer+sum(r.accounts,a=>a.accessible)
    group.push(r)
    months.push(r)
    if(m%12===11||m===end-1){
      // Report the full calendar year's MAGI if coverage ended during the year.
      if(group.some(row=>row.retired&&row.age<65)&&p.magi&&ytd.tax.magi>p.magi+.005)r.magiExceeded=true
      years.push(annualize(group,ytd))
    }
  }
  if(feasibility)return value()>=goal
  const first=months.slice(retire-start,retire-start+12)
  return {months,years,atRetirement,ending:value(),firstGap:months.find(r=>r.gap>.005)||null,
    gap:sum(months,r=>r.gap),taxes:sum(months,r=>r.taxes),
    firstRate:atRetirement>0?Math.max(0,sum(first,r=>r.withdrawals-r.saved+r.paidInterest+r.paidDividends))*100/atRetirement:0,
    cuts:months.filter(r=>r.guard?.change<-.005).length,raises:months.filter(r=>r.guard?.change>.005).length}
}
