# Retirement Planner

A static U.S. retirement cash-flow planner for one account owner with optional joint filing. The opening example and all 50 scenarios are fictional. The app uses no external packages, services, analytics, AI or online data feeds. Calculations run in memory.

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

- src/model.js defines amounts, month keys and account types. src/validate.js and src/legacy.js validate snapshots. Version 4 adds individual January 1 tax flags and brokerage income shares. Version 3 files retain their two spending targets. Older files preserve the original qualified yield assumption. The January 1 tax option defaults off for month-only files. Version 2 files retain their single target. Version 1 migration presents assumptions and src/review.js requests explicit decisions for incompatible settings before replacement.
- src/engine.js handles monthly account values, access, tax funding, spending and annual aggregation. src/tax.js provides U.S. tax and RMD tables. src/sepp.js illustrates single-life fixed amortization.
- src/guide.js renders the cash-flow guide, annual tax detail and print document. src/bridge.js and src/analysis.js use the same engine for comparisons. src/files.js emits JSON and CSV.
- See How it works in the application for timing, equations, assumptions and source names. See ROADMAP.md for scope and reference URLs. The CSV dividends and paidDividends fields retain their historical names for total brokerage distributions. Ordinary and qualified amounts, basis returned, capital gain above basis, and end basis have separate columns.

Keep deployment settings in the separate publishing environment. When publishing, copy the approved application files from GitHub, preserve the deployment settings there and serve only the built `dist/` directory.
