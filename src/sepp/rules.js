import {rateLimit} from './data/federal-rates.js'

// Current-rule estimates for new series only. Notice 2022-6 §§3.02 and 4.
// The monthly projection clock is not an exact distribution-date check.
function monthIndex(value) {
  if (typeof value !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) {
    throw new RangeError('Use a calendar month in YYYY-MM format.')
  }
  return Number(value.slice(0, 4)) * 12 + Number(value.slice(5)) - 1
}

export function startingAges({birthMonth, firstPaymentMonth, table, beneficiaryBirthMonth}) {
  const start = monthIndex(firstPaymentMonth)
  const birth = monthIndex(birthMonth)
  if (start < 2023 * 12) throw new RangeError('New series must start in 2023 or later.')
  if (start - birth < 216 || start - birth >= 714) {
    throw new RangeError('Choose a start from age 18 until before the month of age 59½.')
  }
  // The IRS table uses birthdays in the distribution year, independent of the start month.
  const year = Math.floor(start / 12)
  const age = year - Math.floor(birth / 12)
  if (table !== 'joint') {
    if (beneficiaryBirthMonth !== undefined) throw new RangeError('Only joint calculations use a beneficiary.')
    return {age}
  }
  const beneficiary = monthIndex(beneficiaryBirthMonth)
  if (beneficiary > start) throw new RangeError('Check the designated beneficiary birth month.')
  return {age, beneficiaryAge: year - Math.floor(beneficiary / 12)}
}

// Manual values represent already published 120% rates, not the underlying AFR.
// Never let an assumption overwrite an available IRS rate or become a verified rate.
export function rateWindow(firstPaymentMonth, supplied = []) {
  const published = rateLimit(firstPaymentMonth)
  if (!Array.isArray(supplied)) throw new TypeError('Expected an array of monthly rates.')
  for (const {month, rate} of supplied) {
    const record = published.months.find(entry => entry.month === month)
    if (!record || record.rate !== null || !Number.isFinite(rate) || rate < 0 || rate > 100) {
      throw new RangeError('Supply a valid 120% rate only for a missing eligible month.')
    }
    record.rate = rate
    record.manual = true
  }
  return {
    months: published.months,
    publishedMaximum: published.maximum,
    maximum: Math.max(published.maximum, ...supplied.map(entry => entry.rate)),
    complete: published.complete,
    missing: published.months.some(entry => entry.rate === null)
  }
}

export function rateSource(rate, window, allowAssumption) {
  if (!Number.isFinite(rate) || rate < 0 || rate > 100) throw new RangeError('Check the interest rate in percent.')
  if (rate <= 5) return 'standard'
  if (rate <= window.publishedMaximum) return 'published'
  if (rate <= window.maximum) return 'manual'
  if (window.missing && allowAssumption === true) return 'hypothetical'
  throw new RangeError(window.missing
    ? 'The selected rate is unsupported without more monthly data or an explicit assumption.'
    : 'Rate exceeds the supported maximum for this start month.')
}
