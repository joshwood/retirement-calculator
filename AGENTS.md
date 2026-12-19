# Retirement Calculator

## Privacy requirements for every change

The calculator must work entirely in the user's browser once loaded. These rules apply to both the hosted app and the downloadable offline HTML.

- Never use an LLM or other AI model in the calculator, even on the device, behind a feature flag, or with user consent. Use deterministic calculations and bundle all reference data with the app.
- The calculator must never initiate network requests or communicate with outside services, including its own host. Bundle all code, styles, fonts and images. Do not add APIs, live feeds, analytics, telemetry, crash reporting, remote assets or background sync.
- Keep plan inputs and results in memory. Never put them in URLs, browser storage, logs or messages to other windows. Allow user-initiated local file import, export and printing. Keep plan data out of the downloadable application itself.

ChatGPT Sites handles initial delivery and any platform authentication. The calculator must never pass plan data to the platform. AI-assisted development is permitted. Use fictional examples for development, testing and review.

## Development and review

- Use the live [GitHub repository](https://github.com/joshwood/retirement-calculator) as the source of truth. Work in cloud environments and submit changes through pull requests for review.
- Preserve ChatGPT Sites compatibility. Publish only approved GitHub changes. Publishing a Site and merging a pull request are separate actions.
- For application or build changes, run `npm test` and `npm run build` with Node 24. Preserve the content security policy, including `connect-src 'none'` and `form-action 'none'`, and the build checks for both versions.
- When changing data handling or adding features, exercise the affected workflow offline with fictional data. Check the browser's network panel for attempted requests, including blocked ones. Flag any conflict with these requirements before implementing the change.
