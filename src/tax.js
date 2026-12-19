// US individual tax estimator in nominal dollars. These source references are
// documentation only. All tables are bundled and the code has no I/O.
// IRS Revenue Procedure 2025-32, §4 (2026) and 2026-35, §3 (2027)
// https://www.irs.gov/pub/irs-drop/rp-25-32.pdf
// https://www.irs.gov/pub/irs-drop/rp-26-35.pdf
const schedules = {
  2026: {
    single: { standard: 16100, ageExtra: 2050, zero: 49450, fifteen: 545500,
      bands: [12400, 50400, 105700, 201775, 256225, 640600] },
    joint: { standard: 32200, ageExtra: 1650, zero: 98900, fifteen: 613700,
      bands: [24800, 100800, 211400, 403550, 512450, 768700] },
  },
  2027: {
    single: { standard: 16600, ageExtra: 2100, zero: 51050, fifteen: 563200,
      bands: [12800, 52025, 109125, 208325, 264550, 661375] },
    joint: { standard: 33200, ageExtra: 1700, zero: 102100, fifteen: 633600,
      bands: [25600, 104050, 218250, 416650, 529100, 793650] },
  },
};
const rates = [.10, .12, .22, .24, .32, .35, .37];

function bracketTax(income, bands, factor) {
  let tax = 0;
  let lower = 0;
  for (let i = 0; i < bands.length; i++) {
    const upper = bands[i] * factor;
    if (income <= upper) return tax + (income - lower) * rates[i];
    tax += (upper - lower) * rates[i];
    lower = upper;
  }
  return tax + (income - lower) * rates[bands.length];
}

// Ordinary income includes interest, nonqualified dividends, taxable pensions,
// taxable distributions and wages after modeled pretax deductions.
// investmentOrdinary is the investment subset already included in ordinary.
// gains includes net positive LTCG and qualified dividends. Use gross Social
// Security (ss) and year-end ages. Joint filers default to equal ages.
// Planning assumptions: standard deduction, no credits, AMT, tax-exempt or
// foreign income, loss carryovers, special gain rates or payroll taxes.
// No rounding to IRS table increments. State is a flat % of federal AGI.
export function tax({
  year = 2027, filing = 'single', ordinary = 0, investmentOrdinary = 0,
  gains = 0, ss = 0, age = 0, spouseAge = age, inflation = 0, state = 0,
}) {
  const joint = filing === 'joint';
  const schedule = schedules[year <= 2026 ? 2026 : 2027][filing];
  const factor = (1 + inflation / 100) ** Math.max(0, year - 2027);
  const other = ordinary + gains;

  // IRS Publication 915, Worksheet 1. The thresholds stay fixed in dollars.
  // https://www.irs.gov/publications/p915
  const aboveBase = Math.max(0, other + ss / 2 - (joint ? 32000 : 25000));
  const band = joint ? 12000 : 9000;
  const taxableSS = Math.min(.85 * ss,
    .5 * Math.min(ss, aboveBase, band) + .85 * Math.max(0, aboveBase - band));
  const agi = other + taxableSS;
  // Marketplace income adds back the nontaxable portion of Social Security.
  // https://www.healthcare.gov/glossary/modified-adjusted-gross-income-magi/
  const magi = other + ss;

  // Schedule 1-A, Part V, 2025–28. The phaseout applies per eligible person.
  // Its income measure and NIIT's both simplify to AGI here, unlike ACA MAGI.
  // https://www.irs.gov/pub/irs-pdf/f1040s1a.pdf
  // https://www.irs.gov/taxtopics/tc551
  const seniors = Number(age >= 65) + Number(joint && spouseAge >= 65);
  const enhanced = year >= 2025 && year <= 2028
    ? Math.max(0, 6000 - .06 * Math.max(0, agi - (joint ? 150000 : 75000))) : 0;
  const deduction = (schedule.standard + seniors * schedule.ageExtra) * factor
    + seniors * enhanced;

  // Stack preferential income above ordinary taxable income, applying any
  // unused deduction first. IRS Publication 505, Worksheet 2-7, caps regular
  // income tax at the all-ordinary calculation. https://www.irs.gov/publications/p505
  const taxable = Math.max(0, agi - deduction);
  const regular = Math.max(0, taxable - gains);
  const ordinaryTax = bracketTax(regular, schedule.bands, factor);
  const aboveZero = Math.max(0, taxable - Math.max(regular, schedule.zero * factor));
  const aboveFifteen = Math.max(0, taxable - Math.max(regular, schedule.fifteen * factor));
  const gainsTax = gains > 0 ? Math.min(.15 * aboveZero + .05 * aboveFifteen,
    bracketTax(taxable, schedule.bands, factor) - ordinaryTax) : 0;

  // IRS Topic 559. Thresholds are fixed and retirement distributions are
  // excluded from net investment income. https://www.irs.gov/taxtopics/tc559
  const niit = .038 * Math.min(gains + investmentOrdinary,
    Math.max(0, agi - (joint ? 250000 : 200000)));
  const federal = ordinaryTax + gainsTax + niit;
  const stateTax = Math.max(0, agi) * state / 100;
  return { federal, stateTax, agi, magi, taxableSS, deduction, taxable,
    ordinaryTax, gainsTax, niit, total: federal + stateTax };
}

// §1.401(a)(9)-2. Includes the IRS proposed clarification for the 1959 cohort.
// https://www.irs.gov/irb/2024-33_IRB
// For legacy 1949 dates a fractional birth year can distinguish July or later.
// All legacy cohorts have already reached their starting age in 2026.
export function rmdAge(birthYear) {
  if (birthYear < 1949.5) return 70.5;
  if (birthYear < 1951) return 72;
  if (birthYear < 1960) return 73;
  return 75;
}

// IRS Publication 590-B, Appendix B, Table III, beginning at age 72.
// https://www.irs.gov/publications/p590b
// Owner's accounts only. A sole beneficiary spouse more than ten years
// younger requires Table II instead. Callers check rmdAge before using this.
const uniform = [
  27.4, 26.5, 25.5, 24.6, 23.7, 22.9, 22.0, 21.1, // 72–79
  20.2, 19.4, 18.5, 17.7, 16.8, 16.0, 15.2, 14.4, 13.7, 12.9,
  12.2, 11.5, 10.8, 10.1, 9.5, 8.9, 8.4, 7.8, 7.3, 6.8,
  6.4, 6.0, 5.6, 5.2, 4.9, 4.6, 4.3, 4.1, 3.9, 3.7,
  3.5, 3.4, 3.3, 3.1, 3.0, 2.9, 2.8, 2.7, 2.5, 2.3,
  2.0, // 120 and older
];
export function divisor(age) {
  return age < 72 ? Infinity : uniform[Math.min(120, Math.floor(age)) - 72];
}
