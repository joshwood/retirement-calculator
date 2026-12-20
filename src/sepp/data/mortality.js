// Annual death probabilities by attained age, 26 CFR §1.401(a)(9)-9(e), Table 4.
// Effective 2022. Cross-checked with TD 9930, §1.401(a)(9)-9(e).
// https://www.irs.gov/irb/2020-49_IRB
export const mortalityRates = Object.freeze([
  /*   0 */ 0.001762, 0.000441, 0.000292, 0.000232, 0.000177, 0.000161, 0.000153, 0.000145, 0.000132, 0.000127,
  /*  10 */ 0.000128, 0.000135, 0.000146, 0.000164, 0.000192, 0.000223, 0.000253, 0.000276, 0.000293, 0.000304,
  /*  20 */ 0.000313, 0.000343, 0.000377, 0.000421, 0.000466, 0.000520, 0.000581, 0.000630, 0.000677, 0.000720,
  /*  30 */ 0.000763, 0.000799, 0.000824, 0.000833, 0.000830, 0.000823, 0.000819, 0.000824, 0.000836, 0.000853,
  /*  40 */ 0.000879, 0.000909, 0.000945, 0.000980, 0.001019, 0.001065, 0.001132, 0.001225, 0.001345, 0.001485,
  /*  50 */ 0.001656, 0.001874, 0.002121, 0.002397, 0.002701, 0.003032, 0.003390, 0.003774, 0.004181, 0.004613,
  /*  60 */ 0.005071, 0.005554, 0.006071, 0.006624, 0.007225, 0.007884, 0.008238, 0.008659, 0.009163, 0.009767,
  /*  70 */ 0.010491, 0.011358, 0.012385, 0.013598, 0.015014, 0.016670, 0.018587, 0.020815, 0.023391, 0.026387,
  /*  80 */ 0.029850, 0.033883, 0.038544, 0.043880, 0.049956, 0.056799, 0.064436, 0.072882, 0.082137, 0.092172,
  /*  90 */ 0.102919, 0.114344, 0.126605, 0.139936, 0.154844, 0.171902, 0.187210, 0.204659, 0.222921, 0.241884,
  /* 100 */ 0.261476, 0.281536, 0.301847, 0.322371, 0.342940, 0.361261, 0.372886, 0.381098, 0.383358, 0.385709,
  /* 110 */ 0.388092, 0.390353, 0.392822, 0.395188, 0.397567, 0.400000, 0.400000, 0.400000, 0.400000, 0.400000,
  /* 120 */ 0.400000
])

function checkAge(age) {
  if (!Number.isInteger(age) || age < 0 || age >= mortalityRates.length) {
    throw new RangeError('Mortality table ages must be whole years from 0 through 120.')
  }
}

// IRS Notice 2022-6 §3.01(c) and SoSEPP FAQ 7, example 3.
// https://www.irs.gov/retirement-plans/substantially-equal-periodic-payments
// Present value of $1 at each surviving year-end, never a payment at time zero.
// The caller checks the date-specific interest limit. Enter 4 for 4%.
// Joint estimates assume independent lives and payment to the last survivor.
// Use each published one-year probability through q[120], then stop that
// life’s series. Do not extrapolate unlisted ages or truncate a younger life.
export function annuityFactor(age, rate, beneficiaryAge) {
  checkAge(age)
  const joint = beneficiaryAge !== undefined
  if (joint) checkAge(beneficiaryAge)
  if (!Number.isFinite(rate) || rate < 0) {
    throw new RangeError('The annuitization rate must be a nonnegative percentage.')
  }

  const discount = 1 / (1 + rate / 100)
  const years = mortalityRates.length - (joint ? Math.min(age, beneficiaryAge) : age)
  let owner = 1, beneficiary = joint ? 1 : 0, presentValue = 1, factor = 0
  for (let t = 0; t < years; t++) {
    owner *= 1 - (mortalityRates[age + t] ?? 1)
    if (joint) beneficiary *= 1 - (mortalityRates[beneficiaryAge + t] ?? 1)
    presentValue *= discount
    factor += presentValue * (owner + beneficiary - owner * beneficiary)
  }
  return factor
}
