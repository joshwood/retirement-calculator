// Source: IRS monthly revenue rulings, Table 1, Mid-term, 120% AFR, Annual.
// https://www.irs.gov/pub/irs-drop/rr-YY-NN.pdf for each YYYY-NN ruling.
// Use the effective month printed in the table and the published 120% figure.
// Multiplying the rounded base AFR by 1.2 can give a different result.
// Reviewed 2026-12-20. Values are in percentage points.
const published = {
  '2022-11': [4.78, '2022-20'],
  '2022-12': [5.14, '2022-22'],
  '2023-01': [4.62, '2023-01'],
  '2023-02': [4.59, '2023-03'],
  '2023-03': [4.45, '2023-05'],
  '2023-04': [4.99, '2023-06'],
  '2023-05': [4.30, '2023-09'],
  '2023-06': [4.28, '2023-10'],
  '2023-07': [4.62, '2023-12'],
  '2023-08': [4.92, '2023-13'],
  '2023-09': [5.04, '2023-16'],
  '2023-10': [5.33, '2023-18'],
  '2023-11': [5.65, '2023-20'],
  '2023-12': [5.79, '2023-21'],
  '2024-01': [5.25, '2024-02'],
  '2024-02': [4.79, '2024-03'],
  '2024-03': [4.97, '2024-04'],
  '2024-04': [5.17, '2024-07'],
  '2024-05': [5.31, '2024-09'],
  '2024-06': [5.61, '2024-12'],
  '2024-07': [5.40, '2024-13'],
  '2024-08': [5.22, '2024-15'],
  '2024-09': [4.84, '2024-17'],
  '2024-10': [4.45, '2024-21'],
  '2024-11': [4.45, '2024-24'],
  '2024-12': [5.03, '2024-26'],
  '2025-01': [5.10, '2025-01'],
  '2025-02': [5.43, '2025-05'],
  '2025-03': [5.36, '2025-06'],
  '2025-04': [5.06, '2025-08'],
  '2025-05': [4.93, '2025-10'],
  '2025-06': [4.90, '2025-12'],
  '2025-07': [5.04, '2025-13'],
  '2025-08': [4.88, '2025-14'],
  '2025-09': [4.86, '2025-17'],
  '2025-10': [4.65, '2025-19'],
  '2025-11': [4.60, '2025-21'],
  '2025-12': [4.55, '2025-24'],
  '2026-01': [4.57, '2026-02'],
  '2026-02': [4.63, '2026-03'],
  '2026-03': [4.72, '2026-06'],
  '2026-04': [4.59, '2026-07'],
  '2026-05': [4.91, '2026-09'],
  '2026-06': [4.97, '2026-11'],
  '2026-07': [5.23, '2026-12'],
  '2026-08': [5.23, '2026-13'],
  '2026-09': [5.40, '2026-17'],
  '2026-10': [5.54, '2026-19'],
  '2026-11': [6.11, '2026-21'],
  '2026-12': [5.91, '2026-24'],
  '2027-01': [5.90, '2027-02'],
}

// IRS Notice 2022-6 §3.02(c), applicable to new series starting in 2023+.
// Either preceding month can justify a higher rate. When complete is false,
// maximum is the highest rate supported by the available data, and the
// actual ceiling could be higher. Never extrapolate or reuse a stale rate.
export function rateLimit(firstPaymentMonth) {
  if (typeof firstPaymentMonth !== 'string' ||
      !/^\d{4}-(0[1-9]|1[0-2])$/.test(firstPaymentMonth) ||
      firstPaymentMonth < '2023-01') {
    throw new RangeError('Use a first payment month in YYYY-MM format from 2023 onward.')
  }
  const [year, number] = firstPaymentMonth.split('-').map(Number)
  const start = year * 12 + number - 1
  const months = [start - 2, start - 1].map(index => {
    const month = Math.floor(index / 12) + '-' + String(index % 12 + 1).padStart(2, '0')
    const [rate, ruling] = published[month] ?? [null, null]
    return {month, rate, ruling}
  })
  return {
    maximum: Math.max(5, ...months.map(entry => entry.rate ?? 0)),
    complete: months.every(entry => entry.rate !== null),
    months
  }
}
