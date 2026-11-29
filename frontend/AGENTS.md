# AGENTS.md — frontend

React SPA (Vite + TypeScript). Mobile-first, reference device iPhone SE.

## Rules
- State: Redux Toolkit + RTK Query (no TanStack). `redux-persist` with a whitelist; never persist card number, expiry, CVC or the card token.
- Styling: CSS Modules + flex/grid. No overflow on small screens, 44 px touch targets.
- Tests: Jest + Testing Library + jsdom (not Vitest). Coverage > 80%; `src/lib/card.ts` (Luhn, brand, expiry, CVC) at 100%, enforced in `jest.config.cjs`.
- Card number and CVC go only to the payment gateway, to get a card token with the PUBLIC key; our backend only ever receives the token.
- Never write the payment provider's name in code, comments, commits or branches. Use `PaymentGateway` / `PAYMENT_*` / `VITE_PAYMENT_*`.
- Only public values in `VITE_*`: they ship to the browser.
- Flow: 1 Product -> 2 Card + delivery modal -> 3 Summary in a backdrop sheet -> 4 Final status (polling) -> 5 Product. The step must survive a refresh.
- One PR per feature, progressive commits, no Co-Authored-By trailers.
- `import.meta.env` is read only in `src/appConfig.ts` (Jest cannot parse it; tests map it to `src/test/config.ts`).
