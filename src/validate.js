// Validation is shared by the editor and file import. Check the whole schema
// before the plan is merged, projected or rendered. Never coerce file values.
import { plan, account, expense, income, accountTypes, incomeTypes, modes, strategies, month } from './model.js'

function requireValue(ok, message) {
  if (!ok) throw new Error(message)
}

function record(obj, template, label) {
  requireValue(obj !== null && typeof obj === 'object' && Object.getPrototypeOf(obj) === Object.prototype &&
    Object.keys(obj).length === Object.keys(template).length &&
    Object.keys(template).every(key => Object.hasOwn(obj, key)),
    `${label} has missing or unrecognized fields. Use a file from this version of the planner.`)
}

function label(value, subject) {
  requireValue(typeof value === 'string' && value.length <= 60 && value.trim().length &&
    !/[\u0000-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069]/u.test(value),
    `Give ${subject} a readable name of 1–60 characters.`)
  requireValue(!/^[=+@\-]/.test(value.trim()), `Start the name of ${subject} with a word or number for spreadsheet safety.`)
}

function range(n, subject, min = 0, max = 1_000_000_000, integer = false) {
  requireValue(Number.isFinite(n) && n >= min && n <= max && (!integer || Number.isInteger(n)),
    `${subject} must be ${integer ? 'a whole number ' : ''}between ${min.toLocaleString('en-US')} and ${max.toLocaleString('en-US')}.`)
}

function choice(value, options, subject) {
  requireValue(typeof value === 'string' && Object.hasOwn(options, value), `Select a valid ${subject}.`)
}

function date(value, subject, low = 1900, high = 2250) {
  requireValue(typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value) &&
    value.length === 7 && +value.slice(0, 4) >= low && +value.slice(0, 4) <= high,
    `Choose a valid ${subject} from ${low} through ${high} (YYYY-MM).`)
}

function list(array, max, subject) {
  requireValue(Array.isArray(array) && array.length <= max, `Use a list of up to ${max} ${subject}.`)
}

function uniqueNames(items, group) {
  const names = new Set(items.map(item => item.name.trim().toLowerCase()))
  requireValue(names.size === items.length, `Use a different name for each ${group} so the guide can distinguish them.`)
}

function validateAccount(a, subject, p) {
  record(a, account, subject)
  label(a.name, subject)
  choice(a.type, accountTypes, `type for ${subject}`)
  range(a.balance, `${subject} balance`)
  range(a.contribution, `${subject} monthly contribution`)
  range(a.basis, `${subject} basis`)
  range(a.growth, `${subject} growth (%)`, -50, 30)
  range(a.yield, `${subject} yield (%)`, 0, 30)
  range(a.sepp, `${subject} SEPP payment`)
  range(a.ordinaryPct, `${subject} ordinary income share`,0,100)
  range(a.rocPct, `${subject} return of capital share`,0,100)
  requireValue(a.ordinaryPct+a.rocPct<=100 && (a.type==='brokerage'||(!a.ordinaryPct&&!a.rocPct)),
    `Only brokerage accounts can split distributions. Shares for ${subject} cannot exceed 100% combined.`)
  range(a.floor, `${subject} reserve floor`)
  range(a.firstYear, `${subject} first Roth tax year`, a.type === 'roth' ? 1998 : 1900,
    a.type === 'roth' ? +p.start.slice(0, 4) : 2250, true)
  requireValue(typeof a.rule55 === 'boolean' && typeof a.payout === 'boolean', `Check the options for ${subject}.`)
  requireValue(!a.rule55 || a.type === 'work', `Use Rule of 55 only with a qualifying employer plan (${subject}).`)
  if (a.type === 'cash') {
    requireValue(a.floor <= a.balance, `The reserve floor for ${subject} exceeds its starting balance.`)
  }
  if (a.type === 'sepp') {
    requireValue(a.sepp > 0 && a.contribution === 0,
      `Set a positive annual payment and zero contributions for ${subject}, a dedicated SEPP IRA.`)
    requireValue(month(p.retire) - month(p.birth) < 714,
      'This planner starts SEPP payments only before age 59½. Change the SEPP account to a traditional IRA before selecting a later retirement.')
  }
}

function validateFlow(item, subject, isIncome) {
  record(item, isIncome ? income : expense, subject)
  label(item.name, subject)
  date(item.start, `start month for ${subject}`)
  if (item.end !== '') {
    date(item.end, `end month for ${subject}`)
    requireValue(item.end >= item.start, `The end of ${subject} cannot come before its start.`)
  }
  range(item.amount, `Monthly amount for ${subject}`)
  range(item.cola, `Annual change for ${subject} (%)`, -10, 20)
  if (isIncome) {
    choice(item.type, incomeTypes, `type for ${subject}`)
    range(item.taxable, `Taxable share of ${subject} (%)`, 0, 100)
  }
}

// Reject extra or partial fields before upgrading an older export.
const {jan1,spouseJan1,...versionThree}=plan
const {ordinaryPct,rocPct,...oldAccount}=account
const {split,transition,laterSpend,laterPercent,...versionTwo}=versionThree
export function upgradePrevious(p,version){
  record(p,version===2?versionTwo:versionThree,'The version '+version+' plan')
  list(p.accounts,20,'accounts')
  const accounts=p.accounts.map((a,i)=>{
    record(a,oldAccount,'account '+(i+1))
    return {...a,ordinaryPct:0,rocPct:0}
  })
  const phases=version===2?{split:false,transition:714,laterSpend:p.spend,laterPercent:p.percent}:{}
  return validate({...p,...phases,accounts,jan1:false,spouseJan1:false})
}

export function validate(p) {
  record(p, plan, 'The plan')
  label(p.name, 'the plan')
  date(p.start, 'projection start', 2026, 2100)
  date(p.birth, 'birth month')
  requireValue(typeof p.jan1==='boolean'&&typeof p.spouseJan1==='boolean'&&
    (!p.jan1||p.birth.endsWith('-01'))&&(!p.spouseJan1||p.filing==='joint'),'Check January 1 birthday settings on Timeline.')
  date(p.retire, 'retirement month')
  range(p.endAge, 'End age', 19, 120, true)
  requireValue(month(p.start) - month(p.birth) >= 18 * 12, 'Use a starting age of at least 18.')
  requireValue(p.retire >= p.start, 'Choose retirement on or after the projection start. For an existing retirement, use the start month.')
  requireValue(month(p.retire) < month(p.birth) + p.endAge * 12, 'End age must be after retirement.')
  choice(p.filing, {single:1, joint:1}, 'filing status')
  choice(p.mode, modes, 'spending method')
  choice(p.strategy, strategies, 'withdrawal strategy')
  range(p.salary, 'Annual salary')
  range(p.state, 'State tax rate (%)', 0, 20)
  range(p.inflation, 'Inflation (%)', 0, 20)
  range(p.spend, 'Base monthly spending')
  requireValue(typeof p.split === 'boolean', 'Check the separate spending targets setting.')
  range(p.transition, 'Spending transition age in months', 216, 1440, true)
  range(p.laterSpend, 'Later monthly spending')
  range(p.laterPercent, 'Later portfolio spending rate (%)', 0, 30)
  range(p.health, 'Monthly healthcare before 65')
  range(p.medicare, 'Monthly healthcare at 65 and later')
  range(p.magi, 'MAGI target')
  requireValue(p.strategy !== 'magi' || p.magi > 0, 'Enter a positive annual MAGI target for the MAGI strategy.')
  range(p.percent, 'Portfolio spending rate (%)', 0, 30)
  range(p.lower, 'Lower guardrail (%)', 0, 100)
  range(p.upper, 'Upper guardrail (%)', 0, 100)
  requireValue(p.upper > p.lower, 'Set the upper guardrail above the lower one.')
  range(p.step, 'Guardrail adjustment (%)', 0.01, 100)
  range(p.min, 'Spending floor (%)', 0, 100)
  range(p.max, 'Spending ceiling (%)', 100, 500)
  list(p.accounts, 20, 'accounts')
  list(p.incomes, 20, 'income sources')
  list(p.expenses, 40, 'expenses')
  for (const [i, a] of p.accounts.entries()) validateAccount(a, `account ${i + 1}`, p)
  requireValue(p.accounts.filter(a => a.type === 'roth').length <= 1,
    'Combine all Roth IRAs in one account using their total regular contribution basis and earliest first year.')
  for (const [i, item] of p.incomes.entries()) validateFlow(item, `income source ${i + 1}`, true)
  for (const [i, item] of p.expenses.entries()) validateFlow(item, `expense ${i + 1}`, false)
  uniqueNames(p.accounts, 'account')
  uniqueNames(p.incomes, 'income source')
  uniqueNames(p.expenses, 'expense')
  return p
}
