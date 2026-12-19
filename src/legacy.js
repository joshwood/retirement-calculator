// Version 1 imports are one-way, in-memory conversions of parsed JSON.
// The caller checks file size and asks the user to review the notes first.
// Every output field comes from a known primitive or the current template.
import {account, income, plan, month, iso} from './model.js'
import {validate} from './validate.js'
import {rmdAge} from './tax.js'

function check(condition, message) {
  if (!condition) throw new Error(message)
}
const record = value => value !== null && typeof value === 'object' &&
  Object.getPrototypeOf(value) === Object.prototype
const valid = {
  text: v => typeof v === 'string',
  amount: Number.isFinite,
  optional: v => v === null || Number.isFinite(v),
  flag: v => typeof v === 'boolean',
  object: record,
  list: Array.isArray,
}
function shape(value, label, schema) {
  const fields = Object.entries(schema)
  check(record(value) && Object.keys(value).length === fields.length &&
    fields.every(([k,type]) => Object.hasOwn(value,k) && valid[type](value[k])),
    `The version 1 ${label} contains missing, extra or invalid fields. Use an unmodified scenario export.`)
}
const inRange = (n, low, high) => n >= low && n <= high
const integer = (n, low, high) => Number.isInteger(n) && inRange(n, low, high)

// Review can inspect the broader v1 tax schema. Applying a reviewed file
// must still go through migrate(), which calls read() in strict mode.
export function read(input, forReview=false) {
  shape(input, 'scenario', {format:'text', version:'amount', accounts:'list', access:'object',
    plan:'object', household:'amount', savingsYears:'amount'})
  check(input.format === 'retirement-calculator' && input.version === 1,
    'Choose a version 1 Retirement Calculator scenario.')
  check(integer(input.household, 1, 20) && integer(input.savingsYears, 0, 80),
    'The original household size or savings horizon is invalid.')
  const p = input.plan
  shape(p, 'plan', {startYear:'amount', birthDate:'text', retirementAgeMonths:'amount',
    years:'amount', salary:'amount', spending:'amount', inflation:'amount', mode:'text',
    withdrawalPercent:'amount', filing:'text', strategy:'text', magiTarget:'amount',
    magiAddbacks:'amount', income:'object'})
  const i = p.income
  shape(i, 'income', {socialSecurityMonthly:'amount', socialSecurityStart:'text',
    socialSecurityCola:'amount', taxExemptInterest:'amount', separateLivedTogether:'flag',
    rmdEnabled:'flag', rmd1959Age:'amount', sepp:'object'})
  shape(i.sepp, 'SEPP configuration', {enabled:'flag', accountId:'text', firstPayment:'text',
    method:'text', annualPayment:'amount', rate:'amount', acknowledged:'flag'})
  check(integer(p.startYear, 2026, 2100) && integer(p.years, 1, 80) &&
    integer(p.retirementAgeMonths, 216, 1200), 'Check the original start year, retirement age and projection length.')
  check((forReview?['single','joint','head','separate','survivor']:['single','joint']).includes(p.filing),
    'This planner currently supports only single and married filing jointly. It cannot convert this filing status.')
  check(['spending','percent'].includes(p.mode) && ['spending','magi'].includes(p.strategy),
    'The original spending method or withdrawal order is unsupported.')
  check(forReview ? inRange(p.magiAddbacks,0,1e8) && inRange(i.taxExemptInterest,0,1e8)
    : !p.magiAddbacks && !i.taxExemptInterest,
    'Version 1 MAGI addbacks and tax-exempt interest cannot be represented safely in this planner.')
  check([p.salary,p.spending,p.magiTarget,i.socialSecurityMonthly].every(n => inRange(n,0,1e8)) &&
    inRange(p.inflation,0,20) && inRange(i.socialSecurityCola,0,20) &&
    inRange(p.withdrawalPercent,0,100), 'Check the original income, spending and rate assumptions.')
  check([73,75].includes(i.rmd1959Age), 'The original RMD age is unsupported.')
  check(inRange(input.accounts.length, 1, 20) && Object.keys(input.access).length === input.accounts.length,
    'A version 1 scenario needs 1–20 accounts, each with its own access settings.')
  const ids = new Set()
  for (const a of input.accounts) {
    shape(a, 'account', {id:'text', name:'text', type:'text', balance:'amount',
      monthlyContribution:'amount', priceGrowth:'amount', incomeYield:'amount'})
    check(/^[-a-zA-Z0-9_]{1,100}$/.test(a.id) && !['__proto__','prototype','constructor'].includes(a.id) &&
      !ids.has(a.id) && Object.hasOwn(input.access,a.id),
      'Version 1 account identifiers must be valid, unique and match the access settings.')
    ids.add(a.id)
    check(inRange(a.monthlyContribution,0,1e7) && a.priceGrowth+a.incomeYield<=30,
      'An original account has an unsupported contribution or combined return.')
    const o = input.access[a.id]
    shape(o, 'access entry', {taxableBasis:'optional', rothBasis:'amount', rothFirstYear:'optional',
      separationDate:'text', rule55:'flag', planAllows:'flag', priorYearBalance:'optional'})
    check([o.taxableBasis,o.rothBasis,o.priorYearBalance].every(n => n === null || inRange(n,0,1e9)) &&
      (o.rothFirstYear === null || integer(o.rothFirstYear,1998,p.startYear)),
      'Check the original basis, prior balance and Roth contribution year.')
  }
  return input
}

// The old engine starts regular spending and benefit checks on the first
// day of a month on or after the effective date. SEPP uses the actual month.
function calendar(s, label) {
  const d = new Date(s+'T00:00:00Z')
  check(/^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(+d) && d.toISOString().slice(0,10) === s,
    `The version 1 ${label} is not a valid calendar date.`)
  return d.getUTCDate()
}
const firstFull = s => month(s) + (s.slice(-2) === '01' ? 0 : 1)
const typeMap = {'Savings / cash':'cash','Taxable brokerage':'brokerage',
  'Traditional IRA':'ira','Roth IRA':'roth','401(k) / 403(b)':'work'}
const rank = {cash:0,brokerage:1,roth:2,ira:3,work:3,sepp:3}

export function migrate(input) {
  read(input)
  const {plan:p,accounts,access} = input
  const i = p.income, sp = i.sepp
  const birthDay = calendar(p.birthDate,'birth date')
  const birth = p.birthDate.slice(0,7), birthYear = +birth.slice(0,4)
  const start = 12*p.startYear, end = start+12*p.years
  check(start-firstFull(p.birthDate) >= 216 && start-firstFull(p.birthDate) <= 1200 &&
    end-firstFull(p.birthDate) <= 1440, 'Check the original starting age and end year.')
  const retire = Math.max(start,firstFull(p.birthDate)+p.retirementAgeMonths)
  check(retire < end, 'The original projection ends before retirement. Use a longer projection to import it.')
  const offset = Math.floor(retire/12)-p.startYear
  const next = {...plan, name:'Imported plan', start:iso(start), birth, jan1:p.birthDate.endsWith('-01-01'), retire:iso(retire),
    endAge:p.startYear+p.years-birthYear, salary:p.salary, filing:p.filing, state:0,
    inflation:p.inflation, health:0, medicare:0, magi:p.magiTarget,
    strategy:p.strategy==='magi'?'magi':'custom',
    mode:p.mode==='percent'?'percent':'fixed',
    percent:p.withdrawalPercent, spend:p.spending*(1+p.inflation/100)**offset/12,
    accounts:[], incomes:[], expenses:[]}
  next.laterSpend=next.spend
  next.laterPercent=next.percent
  const notes = [
    'Taxes now use updated tables and monthly funding. The old savings horizon and household reference are omitted.',
    p.mode==='percent'
      ? 'Portfolio spending resets on retirement anniversaries. Separate healthcare amounts start at zero.'
      : 'Annual spending is converted to monthly retirement dollars. Healthcare stays inside that budget unless you separate it.',
    p.strategy==='magi'
      ? 'MAGI is now a flexible annual target in years with retired months before 65. Withdrawals can exceed it to fund spending.'
      : 'Custom account order preserves the original cash, taxable, Roth and pretax priority.',
  ]
  if (birthDay!==1 || retire%12!==0)
    notes.push('Dates now use months. Review age-based access dates and annual increases on retirement anniversaries.')
  if (month(birth)%12!==0)
    notes.push('The projection extends through the month before the next birthday after the original year-end.')
  if (i.socialSecurityMonthly>0) {
    calendar(i.socialSecurityStart,'Social Security start')
    check(i.socialSecurityStart>=p.birthDate,'The first Social Security payment predates birth.')
    const first = firstFull(i.socialSecurityStart)
    // Preserve the old initial payment even for December dates rolled to January.
    const rolled = Math.floor(first/12) - +i.socialSecurityStart.slice(0,4)
    next.incomes.push({...income,type:'ss',name:'Social Security',start:iso(first),
      amount:i.socialSecurityMonthly*(1+i.socialSecurityCola/100)**rolled, cola:i.socialSecurityCola})
    if (first%12!==0 && i.socialSecurityCola)
      notes.push('Social Security increases on payment anniversaries instead of each January.')
  }
  const firstRmdYear = Math.ceil(birthYear+rmdAge(birthYear))
  if (sp.enabled) {
    const firstDay = calendar(sp.firstPayment,'SEPP start')
    check(sp.acknowledged && sp.method==='verified' && inRange(sp.annualPayment,0.01,1e8) &&
      accounts.some(a => a.id===sp.accountId && a.type==='Traditional IRA'),
      'Import requires a dedicated traditional IRA and a verified fixed annual SEPP amount. Recalculated SEPP methods are unsupported.')
    check(month(sp.firstPayment)===retire && retire<month(birth)+714 &&
      (birthDay<=firstDay || month(birth)+714<retire+60),
      'The original SEPP dates do not match this monthly model. Only schedules beginning at retirement with the same payment count can be imported.')
    notes.push('SEPP uses the entered annual amount in monthly installments. Verify actual dates and amounts before taking any distributions.')
  }
  const names = new Set()
  let renamed=false
  const beforeRmd=month(birth)+12*next.endAge<=firstRmdYear*12
  for (const a of accounts) {
    const o = access[a.id]
    check(Object.hasOwn(typeMap,a.type),
      'An account has no supported tax classification. Assign a known account type before importing.')
    const type = sp.enabled && a.id===sp.accountId?'sepp':typeMap[a.type]
    const mapped = {...account,name:a.name,type,balance:a.balance,contribution:a.monthlyContribution,
      growth:a.priceGrowth,yield:a.incomeYield,basis:0}
    // Names were not unique in version 1. Preserve every separate account.
    if(a.name.length<=60){
      for(let n=2;names.has(mapped.name.trim().toLowerCase());n++){
        const suffix=' ('+n+')'
        mapped.name=a.name.slice(0,60-suffix.length).trimEnd()+suffix
        renamed=true
      }
      names.add(mapped.name.trim().toLowerCase())
    }
    if (type==='cash') {
      check(a.priceGrowth===0, 'A cash account has separate price growth. Only a simple interest rate can be imported for cash.')
      mapped.payout=false
    }
    if (type==='brokerage') {
      check(o.taxableBasis!==null, 'A brokerage has no cost basis. Verify its basis before importing so a locked account is not made spendable.')
      mapped.basis=o.taxableBasis
    }
    if (type==='roth') {
      check(o.rothFirstYear!==null, 'A Roth IRA needs its earliest contribution year before import.')
      mapped.basis=o.rothBasis
      mapped.firstYear=o.rothFirstYear
    }
    if (type==='work') {
      check(o.planAllows && o.separationDate,
        'An employer account lacks confirmed withdrawal permission or separation. Import would unlock it. Verify access before rebuilding the plan.')
      calendar(o.separationDate,'separation date')
      check(month(o.separationDate)<=retire && (!o.rule55 || +o.separationDate.slice(0,4)>=birthYear+55),
        'The employer separation date conflicts with the retirement month or Rule of 55. Review access before importing.')
      check(month(o.separationDate)<=Math.max(start,firstRmdYear*12),
        'The employer plan is locked when this model pays its first RMD. Check the distribution schedule separately.')
      mapped.rule55=o.rule55
    }
    if (type==='sepp') mapped.sepp=sp.annualPayment
    if (rank[type]===3&&!beforeRmd) {
      check(i.rmdEnabled && (birthYear!==1959 || i.rmd1959Age===73),
        'Required distributions are automatic here. The original RMD settings cannot be preserved.')
      check(p.startYear<firstRmdYear || o.priorYearBalance===null || o.priorYearBalance===a.balance,
        'The original first RMD uses a different prior-year balance. This planner uses the starting balance.')
    }
    next.accounts.push(mapped)
  }
  if (renamed) notes.push('Repeated account names have numbered labels so the guide can distinguish each balance.')
  if (beforeRmd && !i.rmdEnabled && next.accounts.some(a=>rank[a.type]===3))
    notes.push('This plan ends before required distributions begin. Extending it will enable automatic required payments.')
  if (next.strategy==='custom') next.accounts.sort((a,b) => rank[a.type]-rank[b.type])
  if (next.accounts.some(a=>a.type==='cash' && a.yield))
    notes.push('Cash earns taxable simple interest. Interest is held separately and remains available for withdrawals.')
  if (next.accounts.some(a=>a.type==='brokerage' && a.yield))
    notes.push('Brokerage yield now counts as qualified dividends and pays out during retirement. Review the tax treatment.')
  if (next.accounts.some(a=>a.type==='work'))
    notes.push('Employer plans now assume separation at retirement. Verify plan access and the Rule of 55 separately.')
  return {plan:validate(next),notes}
}
