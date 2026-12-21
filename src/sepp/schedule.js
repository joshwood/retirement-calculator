import {amortizationFactor} from './calculator.js'
import {lifeExpectancy} from './data/life.js'
import {annuityFactor} from './data/mortality.js'

const month = value => Number(value.slice(0,4)) * 12 + Number(value.slice(5,7)) - 1
const pad = value => String(value).padStart(2,'0')

function seriesMonths(p, s) {
  const start = month(s?.firstPaymentMonth ?? p.retire)
  const ageLimit = month(s?.birthMonth ?? p.birth) + 714
  const anniversary = start + 60
  return {start, ageLimit, anniversary, release:Math.max(ageLimit, anniversary)}
}

// The projection runs on calendar months. The release month is excluded from
// installments. Keep discretionary access locked until the next month when
// the later threshold is known to fall after the first day.
export function seriesDates(p, a) {
  const s = a.series
  const {start, ageLimit, anniversary, release} = seriesMonths(p,s)
  const year = Math.floor(release / 12), m = release % 12 + 1
  const birthDay = s?.birthDay || 0, firstDay = s?.firstDay || 0
  const day = Math.max(ageLimit === release ? birthDay : 0, anniversary === release ? firstDay : 0)
  const unlock = release + Number(day > 1)
  // In a tie one missing date prevents claiming an exact release day.
  const exact = day && (ageLimit !== anniversary || (birthDay && firstDay))
  const last = new Date(Date.UTC(year,m,0)).getUTCDate()
  const releaseDate = year + '-' + pad(m) + (exact ? '-' + pad(Math.min(day,last)) : '')
  return {start, release, unlock, releaseDate}
}

// Installments start in the first active month and reset each January.
// First- and last-year proration are cash-flow assumptions, not a ruling on
// required distributions. Always verify stub years and actual payment dates.
function installments(due, s, annual, from, until) {
  const step = {monthly:1, quarterly:3, annual:12}[s.frequency]
  const count = Math.ceil((until - from) / step)
  const months = from > 0 && s.firstYear === 'full' ? 12 : until - from
  const cents = Math.round(Math.round(annual * 100) * months / 12)
  const each = Math.floor(cents / count), extra = cents % count
  // True up the last installments by at most a penny. For sub-cent average
  // payments, put the available pennies first so the first payment isn't zero.
  for (let i = 0; i < count; i++) {
    const plusOne = each ? i >= count - extra : i < extra
    due[from + i * step] = (each + Number(plusOne)) / 100
  }
}

// Process a validated account for one calendar year. 'annual' is the full
// annual amount. The sum of due may be lower in partial distribution years.
export function seriesYear(p, a, year, opening) {
  const s = a.series
  const {start, release} = seriesMonths(p,s)
  const from = Math.max(0,start - year * 12), until = Math.min(12,release - year * 12)
  const method = s?.switchYear && year >= s.switchYear ? 'rmd' : s?.method ?? 'manual'
  const due = Array(12).fill(0)
  if (from >= until) return {method, annual:0, factor:null, due, valuation:null}
  if (!s) {
    // Preserve existing plans' unrounded monthly cash flows.
    due.fill(a.sepp / 12, from, until)
    return {method, annual:a.sepp, factor:null, due, valuation:null}
  }

  // Notice 2022-6 §§3.01–3.03. Fixed methods retain their original ages,
  // rate, valuation and annual amount until any one-time switch to RMD.
  const startYear = Math.floor(start / 12)
  const ageYear = method === 'rmd' ? year : startYear
  const age = ageYear - Number(s.birthMonth.slice(0,4))
  const beneficiary = s.table === 'joint'
    ? Math.min(120, ageYear - Number(s.beneficiaryBirthMonth.slice(0,4))) : undefined
  let factor, annual = a.sepp, valuation = s.valuation
  if (method === 'annuitization') {
    factor = annuityFactor(age,s.rate,beneficiary)
  } else {
    const years = lifeExpectancy(s.table,age,beneficiary)
    if (method === 'rmd') {
      factor = years
      // January opening models the prior December 31 balance. Fall back to
      // the recorded valuation only if the projection missed that January.
      if (year !== startYear || month(p.start) <= year * 12) valuation = Math.max(0,opening)
      annual = Math.round(valuation / factor * 100) / 100
    } else {
      factor = amortizationFactor(years,s.rate)
    }
  }
  installments(due,s,annual,from,until)
  return {method, annual, factor, due, valuation}
}
