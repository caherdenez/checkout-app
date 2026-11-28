# AGENTS.md — frontend

React SPA (Vite + TypeScript). Mobile-first, reference device iPhone SE.

## Rules
- State: Redux Toolkit + RTK Query (no TanStack). `redux-persist` with a whitelist; never persist card number or CVC.
- Styling: CSS Modules + flex/grid. No overflow on small screens.
- Tests: Jest + Testing Library + jsdom (not Vitest). Coverage > 80%; card validation (Luhn, brand, expiry, CVC) at 100%.
- Card number and CVC are tokenized client-side with the gateway public key and never sent to our backend.
- Never write the payment provider's name in code, comments, commits or branches. Use `PaymentGateway` / `PAYMENT_*`.
- Flow: 1 Product -> 2 Card + delivery modal -> 3 Summary in backdrop -> 4 Final status (polling) -> 5 Product. The step must survive a refresh.
- One PR per feature, progressive commits, no Co-Authored-By trailers.
