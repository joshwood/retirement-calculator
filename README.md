# Retirement Planner

A static U.S. retirement cash-flow planner for one account owner with optional joint filing. The opening example and all 51 scenarios are fictional. The app uses no external packages, services, analytics, AI or online data feeds. Calculations run in memory.

## Using the planner

1. Open an example or create a new plan. Enter a projection start, retirement month and end age. Apply changes on each page.
2. Provide your account balances, cost or contribution basis, nominal rates and early access assumptions. For a cash reserve, set the annual simple interest rate, protected principal and interest payout option.
3. Schedule pensions, Social Security, other income, healthcare and extra spending. Specify an inflation-linked budget, custom guardrails or a percentage policy. Enable separate early and later targets in Spending.
4. Check Early access for gaps before age 59½ and compare retirement dates. Review taxes and the Withdrawal guide for specific years and months. Stress tests include seven market and inflation paths, custom inputs and a fixed-budget search.
5. Inspect month-end balances, depletion, peak drawdowns and protected reserves in Account balances. Try the Cash bridge, later shortfall example in Stress tests to see how a market loss affects the first funding gap.
6. Use Compare plans to pin a temporary reference, then edit the active plan or load an example.
7. Export a JSON snapshot to resume later, a monthly or annual CSV ledger, or a printable guide. Treat saved financial documents as private. The offline HTML export contains only the program and examples.

## Privacy boundary

There is no application server or database. The deployed HTML has a single hashed script, inline CSS, embedded icons and a restrictive content policy. The app contains no request or telemetry code and puts nothing in URLs or browser storage. The hosting platform handles ordinary requests and authentication. Browser extensions, devices, printers and saved exports are external to the planner. Clearing the session resets the plan, comparison and undo history. File import parses and validates the user's selected file locally.

## Development

Use Node 24. Run npm test and npm run build. No dependencies are needed. The build packages the named ES modules found from src/main.js, checks the inline script and content policy, then creates dist/index.html. It embeds the separately assembled, clean offline application for direct download without any live plan inputs. Only dist is served.

- src/model.js defines amounts, month keys and account types. src/validate.js and src/legacy.js validate snapshots. Plans with calculated SEPP accounts use version 5. All other snapshots stay at version 4. Version 4 adds individual January 1 tax flags and brokerage income shares. Version 3 files retain their two spending targets. Older files preserve the original qualified yield assumption. The January 1 tax option defaults off for month-only files. Version 2 files retain their single target. Version 1 migration presents assumptions and src/review.js requests explicit decisions for incompatible settings before replacement.
- src/engine.js handles monthly account values, access, tax funding, spending and annual aggregation. src/tax.js provides U.S. tax and RMD tables. src/sepp.js renders the interactive 72(t) planner.
- src/guide.js renders the cash-flow guide, annual tax detail and print document. src/bridge.js and src/analysis.js use the same engine for comparisons. src/files.js emits JSON and CSV.
- See How it works in the application for timing, equations, assumptions and source names. See ROADMAP.md for scope and reference URLs. The CSV dividends and paidDividends fields retain their historical names for total brokerage distributions. Ordinary and qualified amounts, basis returned, capital gain above basis, and end basis have separate columns.

Keep deployment settings in the separate publishing environment. When publishing, copy the approved application files from GitHub, preserve the deployment settings there and serve only the built `dist/` directory.

### SEPP calculation library

`src/sepp/calculator.js` provides a first-year estimate for a single dedicated IRA under [IRS Notice 2022-6](https://www.irs.gov/irb/2022-05_IRB). Use the valuation applicable to the method. RMD generally uses the preceding December 31 balance. Fixed methods can use a reasonable valuation from the previous December 31 through the first distribution. Open **72(t) SEPP planner** to compare the three methods and solve for an IRA balance, gross payment or fixed-method interest rate. The worksheet can use the projected January opening balance as a proxy for the prior December 31. Reset inputs restores the current plan defaults. Only applying a reviewed schedule changes the active projection.

```js
import {estimateSepp} from './src/sepp/calculator.js'

const quote = estimateSepp({
  birthMonth: '1980-07', firstPaymentMonth: '2033-01',
  method: 'amortization', table: 'single', rate: 5,
  solveFor: 'balance', payment: 20000
})
// quote.balance ≈ 321596.15 at attained age 53
```

- Omit the field named by `solveFor`. Enter gross annual payments in dollars and rates in percentage points. Use `payment` or `balance` with any method. Use `rate` with either fixed method. Rate searches use nonnegative rates supported by available data. A cent-rounded target may match a rate boundary.
- `rmd` and `amortization` use `single`, `uniform` or `joint`. The RMD quote applies only to the first year. Recalculate from each new valuation and attained age for later years. `annuitization` uses `single` or `joint` mortality. Joint estimates require the actual designated beneficiary's `beneficiaryBirthMonth` and assume independent lives for last-survivor annuitization. The calculation ends each survival series after the last published age-120 interval.
- The estimator uses the planner's whole-month clock for new starts from 2023 onward. It does not certify exact dates, designation eligibility, the account valuation or distribution timing. Check these before establishing a series.
- The life and mortality tables in `src/sepp/data` come from [Treasury Decision 9930](https://www.irs.gov/irb/2020-49_IRB) and Notice 2022-6 Appendix A. Preserve historical tables if guidance changes. The [IRS worked example](https://www.irs.gov/retirement-plans/substantially-equal-periodic-payments) and independent factor tests cover all three methods.
- Update `federal-rates.js` from [monthly IRS rulings](https://www.irs.gov/applicable-federal-rates), Table 1, annual column of the mid-term 120% row. Record the effective month and ruling ID. Extend the coverage and boundary tests with each update. The selected rate may be up to the greater of 5% and either eligible month's published value. With incomplete data the known maximum can be lower than the eventual limit.
- A missing rate may be entered as `suppliedRates: [{month, rate}]`. It remains unverified. A higher hypothetical rate requires missing data and explicit `allowAssumption: true`. Inspect `rateSource` and `window` before displaying any result. No rate lookup requires network access.

### Schedule review and account integration

Open **SEPP bridge at 52½**. Select **IRA balance** and set the gross annual goal to $20,000. Fixed amortization at 5% with single life gives an estimated $321,596.15 valuation. **Preview payment schedule** shows the dedicated portion, funds left in a regular IRA, payment history, changes to MAGI and taxes, any missed installments, and a comparison with the current projection. A standalone illustration also works without an eligible account. The separate print controls produce an estimate or a full schedule.

- `src/seppAllocation.js` discounts the requested valuation to projection start using the source IRA’s growth and yield. Opening funds alone must finance the split. A prior December 31 valuation uses January opening, or the plan opening when the first January is unavailable. Other dates use month opening. Replacing a series models a new scenario from the beginning. It does not represent altering an actual series.
- `src/sepp/schedule.js` supports monthly, quarterly and annual installments. Each calendar year restarts in January. Partial first years use a full or prorated amount. The last year is prorated through the month before release. Amounts reconcile to cents. These are planning assumptions to verify with a tax professional. Month-only dates approximate day one. If the controlling day falls later, the model postpones other withdrawals to the following month.
- The RMD method recalculates from each scenario’s January opening and attained ages. Fixed series may switch once to RMD in a later distribution year. Try **SEPP with a one-time RMD switch**. Manual schedules retain the original retirement start and monthly amount.
- **Apply to plan** or **Replace in plan** updates the in-memory projection as one undoable action. Review the result in Accounts, Early access, Withdrawal guide, Tax analysis, Stress tests and Compare plans. The model assumes fully taxable pretax distributions. Scheduled amounts, actual payments, depletion and spending gaps are separate measures.
- The version 5 file stores the assumptions with each calculated IRA. Imports validate the initial quote and schedule. Annual and monthly CSV ledgers include the method, valuation, factor, annual payment, scheduled amount, missed amount and depletion flag for each SEPP account. No version change is required for purely manual plans.
