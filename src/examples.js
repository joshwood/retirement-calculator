// Fictional worked examples. Dollar amounts are nominal at each event's start.
// Shared building blocks keep comparisons honest and copies keep edits isolated.
import { account, plan, expense, income } from './model.js'

const cash = (balance, rate, floor = 0, payout = true, name = 'Cash reserve') =>
  ({...account, type:'cash', name, balance, growth:0, yield:rate, basis:0, floor, payout})
const stocks = (balance, basis, growth = 4.2, yieldRate = 1.8, contribution = 0, name = 'Brokerage') =>
  ({...account, name, balance, basis, growth, yield:yieldRate, contribution})
const ira = (balance, growth = 5.5, name = 'Traditional IRA') =>
  ({...account, name, type:'ira', balance, basis:0, growth, yield:0})
const work = (balance, contribution = 0, rule55 = false) =>
  ({...ira(balance, 5.5, 'Employer 401(k)'), type:'work', contribution, rule55})
const roth = (balance, basis, contribution = 0, firstYear = 2010) =>
  ({...ira(balance, 6.25, 'Roth IRA'), type:'roth', basis, contribution, firstYear})
const sepp = (balance, payment) =>
  ({...ira(balance, 4, 'Dedicated SEPP IRA'), type:'sepp', sepp:payment})
const pension = (amount, start, cola = 0, name = 'Pension', taxable = 100, end = '') =>
  ({...income, name, amount, start, cola, taxable, end})
const ss = (amount, start, cola = 2.3, name = 'Social Security') =>
  ({...income, type:'ss', name, amount, start, cola})
const other = (name, amount, start, end = '', cola = 0, taxable = 100) =>
  ({...income, type:'other', name, amount, start, end, cola, taxable})
const cost = (name, amount, start, end = '', cola = 0) =>
  ({...expense, name, amount, start, end, cola})

export const blank = {...plan, name:'New plan', salary:0, spend:0, laterSpend:0, health:0, medicare:0,
  accounts:[], incomes:[], expenses:[]}

const base = {
  ...plan, spend:6950,
  accounts:[cash(115000, 4, 25000), stocks(405000, 310000, 4.2, 1.8, 1000),
    ira(725000), roth(205000, 90000, 500)],
  incomes:[pension(1850, '2037-01', 1.5), ss(3200, '2042-01')],
}
const retired = {
  ...base, birth:'1962-01', retire:'2027-01', salary:0, spend:5200,
  accounts:[cash(75000, 3.5, 15000), stocks(175000, 120000), ira(565000), roth(85000, 45000)],
  incomes:[pension(1400, '2027-01'), ss(2700, '2029-01')],
}
const examplesList = []
function add(category, title, description, settings, template = base) {
  const scenario = structuredClone({...template, ...settings, name:title})
  if(!scenario.split){scenario.laterSpend=scenario.spend;scenario.laterPercent=scenario.percent}
  examplesList.push({category, title, description, plan:scenario})
}

const start = 'Start here'
add(start, 'Early retirement',
  'Retire at 55 with four accounts. Bridge seven years to a pension and five more to Social Security.', {})
add(start, 'Everything plan',
  'Explore two budgets, six account types, both interest options, Rule of 55, SEPP, pensions, Social Security, expenses, taxes and guardrails.', {
    birth:'1972-09', retire:'2027-08', endAge:100, salary:144000, state:3,
    spend:6900, split:true, transition:714, laterSpend:6250, health:1050, medicare:550, mode:'guardrails', lower:3, upper:4.8,
    strategy:'magi', magi:68000,
    accounts:[
      cash(120000, 4.25, 30000, true, 'Spending reserve'),
      cash(60000, 3.2, 60000, false, 'Emergency fund'),
      stocks(240000, 175000, 3.8, 2.2, 800), work(350000, 1500, true),
      sepp(475000, 26000), ira(340000), roth(175000, 73000, 400),
    ],
    incomes:[
      other('Consulting', 1400, '2027-08', '2029-07'),
      pension(1550, '2033-09', 1, 'Union pension'),
      pension(850, '2037-01', 0, 'Second pension', 80),
      ss(1550, '2039-09', 2.3, 'First Social Security'),
      ss(2600, '2042-09', 2.3, 'Second Social Security'),
    ],
    expenses:[
      cost('Mortgage', 1300, '2027-08', '2031-12'),
      cost('Annual trips', 450, '2028-01', '2040-12', 2.5),
      cost('Roof replacement', 23000, '2035-05', '2035-05'),
      cost('Home care', 4100, '2060-09', '2063-08', 4),
    ],
  })
add(start, 'Two spending targets',
  'Retire at 55, spend more while traveling, then lower the monthly base at 59½. Compare the two budgets in the withdrawal guide.', {
    split:true, transition:714, spend:7200, laterSpend:4700,
  })
add(start, 'Cash bridge, later shortfall',
  'A zero-interest reserve covers five years. In Stress tests, select Market drop + inflation + lower growth to see where the later budget falls short.', {
    birth:'1972-07',retire:'2027-01',endAge:90,salary:0,split:true,transition:714,
    spend:4000,laterSpend:5000,inflation:0,health:0,medicare:0,
    accounts:[cash(300000,0),{...roth(1000000,0,0),growth:5}],incomes:[],
  })
add(start, 'Higher spending after 65',
  'Increase the base from $4,800 to $6,400 at 65, when the healthcare budget also changes.', {
    split:true, transition:780, spend:4800, laterSpend:6400,
  })
add(start, 'Watch a reserve run low',
  'Follow cash down to a protected $8,000 floor, then watch the brokerage account take over. Review monthly lows in Account balances.', {
    spend:6200, split:true, laterSpend:5500,
    accounts:[cash(100000,3.5,8000),stocks(340000,240000),ira(860000),roth(180000,80000)],
  })
add(start, 'Already retired',
  'Start at 65 with pension checks arriving now and Social Security starting two years later.', {}, retired)
add(start, 'First retirement account',
  'Follow a single saver from age 30 to 65. Contributions stop when retirement spending starts.', {
    birth:'1997-01', retire:'2062-01', filing:'single', salary:78000, spend:7400, medicare:850,
    accounts:[work(55000, 1250)], incomes:[ss(4100, '2064-01')],
  })
add(start, 'Catch-up years',
  'See the effect of ten years of workplace savings and a monthly brokerage deposit before retiring at 62.', {
    retire:'2037-01', spend:5300, accounts:[cash(60000, 3.5), work(290000, 1800), stocks(70000, 52000, 4, 2, 600)],
    incomes:[ss(3500, '2042-01')],
  })

const early = 'Early access'
add(early, 'SEPP with a one-time RMD switch',
  'Start quarterly fixed annuitization at 52½. Switch in 2030 and compare payments with staying fixed in the SEPP planner.', {
    birth:'1974-07', retire:'2027-01', salary:0, spend:4600, health:750,
    accounts:[{...sepp(350000,22865.88),series:{
      method:'annuitization',table:'single',birthMonth:'1974-07',beneficiaryBirthMonth:'',
      firstPaymentMonth:'2027-01',rate:5,suppliedRates:[],allowAssumption:false,valuation:350000,
      frequency:'quarterly',switchYear:2030,firstYear:'full',birthDay:1,firstDay:10,valuationDate:'2026-12-31'
    }},cash(80000,3.5,10000),stocks(345000,245000),ira(475000)],
    incomes:[ss(3000,'2041-07')],
  })
add(early, 'SEPP bridge at 52½',
  'Model $36,000 a year from a dedicated IRA for seven years. The payment amount is an input to verify separately.', {
    birth:'1980-07', start:'2033-01', retire:'2033-01', salary:0, spend:4700, health:750,
    accounts:[sepp(700000, 36000), cash(80000, 3.5, 10000), stocks(230000, 185000), ira(350000)],
    incomes:[ss(3000, '2047-07')],
  })
add(early, 'SEPP past 59½',
  'Begin a SEPP at 57 and follow the five-year commitment through the month before 62.', {
    birth:'1970-01', retire:'2027-01', salary:0, spend:4500,
    accounts:[sepp(580000, 30000), stocks(275000, 185000), ira(315000)],
    incomes:[pension(1300, '2032-01'), ss(2600, '2037-01')],
  })
add(early, 'Rule of 55',
  'Compare an eligible employer plan with an IRA that stays locked. Separation occurs in May of the year the owner turns 55.', {
    birth:'1975-11', retire:'2030-05', spend:5200, strategy:'deferred',
    accounts:[work(470000, 1400, true), ira(680000), cash(60000, 3.5)],
    incomes:[pension(1100, '2037-11'), ss(2850, '2042-11')],
  })
add(early, 'Roth basis bridge',
  'Use the $160,000 regular contribution basis before age 59½. Look for the point when Roth earnings become accessible.', {
    birth:'1970-01', retire:'2027-01', salary:0, spend:4050, strategy:'roth',
    accounts:[roth(255000, 160000), ira(650000), cash(35000, 3)],
    incomes:[pension(1200, '2032-01'), ss(2000, '2037-01')],
  })
add(early, 'Half-year transition',
  'Retire in April at 59 years and three months. Cash covers three months until ordinary IRA access in July.', {
    birth:'1968-01', retire:'2027-04', salary:96000, spend:4600, strategy:'deferred',
    accounts:[cash(40000, 3.4), ira(995000)], incomes:[ss(3200, '2035-01')],
  })
add(early, 'Financial independence at 43',
  'A long taxable bridge supports 57 years of retirement. Test how changing the guardrails affects the later years.', {
    birth:'1984-01', retire:'2027-01', endAge:100, salary:0, mode:'guardrails', spend:5950,
    accounts:[cash(130000, 3), stocks(1120000, 810000), work(575000), roth(215000, 85000)],
    incomes:[ss(2200, '2051-01')],
  })

const reserves = 'Cash & investments'
add(reserves, 'Spend the interest',
  'A protected $100,000 reserve at 4% releases $4,000 a year. See the interest alongside pension income in the tax breakdown.', {
    spend:3500, inflation:0, strategy:'deferred', accounts:[cash(100000, 4, 100000), ira(165000, 3)],
    incomes:[pension(3800, '2027-01')],
  }, retired)
add(reserves, 'Hold the interest',
  'Compare with Spend the interest. Set interest aside without compounding and review the taxes still due each year.', {
    spend:3500, inflation:0, strategy:'deferred', accounts:[cash(100000, 4, 100000, false), ira(165000, 3)],
    incomes:[pension(3800, '2027-01')],
  }, retired)
add(reserves, 'Two cash reserves',
  'Use one reserve for regular spending and preserve $75,000 of emergency principal in a second account.', {
    spend:5900,
    accounts:[cash(125000, 3.5, 0, true, 'Living expenses'), cash(75000, 4, 75000, true, 'Emergency savings'),
      stocks(320000, 254000), ira(785000)],
  })
add(reserves, 'Dividend income',
  'Separate a 4% brokerage yield from 2% price growth and see which months still need share sales.', {
    accounts:[stocks(720000, 450000, 2, 4, 0, 'Dividend portfolio'), cash(30000, 3), ira(150000)],
    strategy:'custom',
  }, retired)
add(reserves, 'Spend brokerage first',
  'Follow a custom withdrawal order that draws on brokerage before a cash reserve, then uses retirement accounts.', {
    strategy:'custom', accounts:[stocks(450000, 360000), cash(115000, 4), ira(710000), roth(175000, 90000)],
  })
add(reserves, 'Low-growth portfolio',
  'Compare a 3.5% IRA return with 2.5% inflation while a small pension stays fixed in dollars.', {
    spend:4100, accounts:[cash(120000, 2.8), ira(760000, 3.5)],
    incomes:[pension(900, '2027-01'), ss(2400, '2029-01')],
  }, retired)

const benefits = 'Pensions & income'
add(benefits, 'Two pension dates',
  'One pension starts in February. A second begins three years later with a different annual increase.', {
    incomes:[pension(1950, '2027-02', 0, 'Company pension'), pension(950, '2030-02', 2, 'Union pension'),
      ss(2200, '2029-01')],
  }, retired)
add(benefits, 'Temporary pension bridge',
  'A pension supplement runs through December at age 61. Social Security takes over the following January.', {
    spend:7400, incomes:[pension(1800, '2030-01', 1.5, 'Lifetime pension'),
      pension(1000, '2030-01', 0, 'Bridge supplement', 100, '2036-12'), ss(2050, '2037-01')],
  })
add(benefits, 'Fixed pension',
  'Compare a flat $2,500 pension with rising healthcare and day-to-day expenses over 30 years.', {
    incomes:[pension(2500, '2027-01'), ss(2200, '2029-01')],
  }, retired)
add(benefits, 'Pension with COLA',
  'Use the same budget as Fixed pension and add a 2% annual increase to the pension payment.', {
    incomes:[pension(2500, '2027-01', 2), ss(2200, '2029-01')],
  }, retired)
add(benefits, 'Social Security at 62',
  'Claim an illustrative $2,100 monthly benefit at 62. Compare with the later start in Social Security at 70.', {
    spend:5500, incomes:[ss(2100, '2037-01')],
  })
add(benefits, 'Social Security at 70',
  'Use a larger assumed monthly benefit of $4,300 at 70. Review withdrawals during the eight extra bridge years.', {
    spend:5500, incomes:[ss(4300, '2045-01')],
  })
add(benefits, 'Gradual retirement',
  'Replace full-time salary with four years of consulting, then switch to a pension and Social Security.', {
    spend:6600, incomes:[other('Consulting', 2500, '2030-01', '2033-12'),
      pension(1550, '2034-01', 1), ss(2900, '2042-01')],
  })
add(benefits, 'Rental income',
  'Include a monthly rent estimate after property expenses, a 2% annual increase and a fixed last payment.', {
    spend:6100, incomes:[other('Net rent', 1700, '2027-01', '2044-12', 2), ss(2900, '2029-01')],
  }, retired)

const spending = 'Spending rules'
add(spending, 'Guardrails in action',
  'Test a 10% spending adjustment outside the 3%–5% band as pension and Social Security income arrive.', {
    mode:'guardrails', spend:7600, min:75, max:130,
  })
add(spending, 'Protect essentials',
  'Set a floor at 95% of the base budget. Review whether the limited room for cuts leaves a funding gap.', {
    mode:'guardrails', spend:8600, min:95, max:110, step:5, upper:4.5,
  })
add(spending, 'Flexible travel budget',
  'Allow adjustments of 15% and a wider spending range. Keep a separate travel commitment through age 69.', {
    mode:'guardrails', spend:6150, min:70, max:150, step:15,
    expenses:[cost('Travel club', 700, '2030-01', '2044-12', 2)],
  })
add(spending, 'Portfolio percentage',
  'Link base spending to 4% of portfolio value each year, with medical costs accounted for separately.', {
    mode:'percent', percent:4,
  })
add(spending, 'Two withdrawal rates',
  'Reset the base from 5% to 3.5% of opening assets at 62. The pension starts in the same month.', {
    split:true, transition:744,mode:'percent',percent:5,laterPercent:3.5,
  })
add(spending, 'Inflation pressure',
  'See how a 4.5% annual increase in the retirement budget compares with an unchanged pension and slower benefit growth.', {
    inflation:4.5, spend:5800, incomes:[pension(1850, '2037-01'), ss(3200, '2042-01', 2)],
  })

const taxes = 'Tax planning'
add(taxes, 'MAGI before Medicare',
  'Target $58,000 of annual MAGI while balancing taxable, pretax and Roth withdrawals before age 65.', {
    strategy:'magi', magi:58000, spend:6200,
  })
add(taxes, 'Required distributions',
  'Begin at 72. Follow the first required IRA withdrawal the next year and track cash left over after spending.', {
    birth:'1955-01', spend:4200, accounts:[cash(35000, 3.25), ira(1250000, 4.25)],
    incomes:[ss(2900, '2027-01'), pension(1100, '2027-01')],
  }, retired)
add(taxes, 'Single filer',
  'Model one Social Security benefit, an 80% taxable pension and an IRA with single-filer deductions.', {
    filing:'single', spend:3900, medicare:300,
    incomes:[ss(2300, '2027-01'), pension(1300, '2027-01', 0, 'Pension', 80)],
    accounts:[cash(30000, 3), ira(435000)],
  }, retired)
add(taxes, 'Flat state tax',
  'Compare with Already retired using a simplified 4% state tax on federal adjusted gross income.', {
    state:4,
  }, retired)
add(taxes, 'Large unrealized gains',
  'Sell from a $750,000 brokerage account with $150,000 of cost basis. Inspect how much of each sale enters income.', {
    filing:'single', spend:6800,
    accounts:[stocks(750000, 150000), ira(480000)],
  }, retired)
add(taxes, 'Pretax accounts first',
  'Compare with Already retired. Prioritize ordinary taxable IRA withdrawals and review later required payments.', {
    strategy:'deferred',
  }, retired)

const events = 'Life events'
add(events, 'Mortgage payoff',
  'Include 60 final monthly installments with no inflation adjustment. Check the withdrawal change in January 2035.', {
    spend:5950, expenses:[cost('Mortgage', 1850, '2030-01', '2034-12')],
  })
add(events, 'Healthcare transition',
  'Retire at 63 with $1,600 of monthly insurance costs. Test the drop to an assumed $550 monthly budget at age 65.', {
    birth:'1964-01', health:1600, medicare:550, spend:4600, incomes:[ss(2950, '2031-01')],
  }, retired)
add(events, 'One-time purchases',
  'Add a car in May 2032 and a roof replacement in August 2039. Look at the funding sources in each month.', {
    spend:6200, expenses:[cost('Replacement car', 38000, '2032-05', '2032-05'),
      cost('New roof', 27000, '2039-08', '2039-08')],
  })
add(events, 'Long-term care',
  'Test four years of extra care starting at age 83 with costs increasing 5% a year.', {
    expenses:[cost('In-home care', 7000, '2045-01', '2048-12', 5)],
  }, retired)
add(events, 'Family support',
  'Budget for two overlapping tuition commitments, each with its own dates and annual increase.', {
    spend:6100, expenses:[cost('First tuition plan', 1250, '2030-09', '2034-05', 3),
      cost('Second tuition plan', 1500, '2032-09', '2036-05', 4)],
  })

const risks = 'Funding risks'
add(risks, 'Locked account gap',
  'A large IRA and very little liquid cash leave a gap before 59½. Identify the first unfunded month.', {
    accounts:[cash(15000, 3), ira(1600000)],
  })
add(risks, 'Retirement without savings',
  'Compare pension and Social Security income alone with a fixed monthly spending target. No accounts are available.', {
    accounts:[], spend:3900, incomes:[pension(1100, '2027-01'), ss(2050, '2027-01')],
  }, retired)
add(risks, 'Living to 105',
  'Extend the Early retirement timeline by ten years while holding all other assumptions constant.', {
    endAge:105,
  })
add(risks, 'Falling asset prices',
  'Test a persistent 2% annual decline in IRA value and rising spending. Review how long the cash reserve lasts.', {
    accounts:[cash(95000, 3.25), ira(685000, -2)],
  }, retired)

export const examples = examplesList
