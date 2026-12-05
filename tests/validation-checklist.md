# Collective Wellness validation checklist

Use this checklist to update the attached feature spreadsheet. Checked items have been verified in this workspace; deployment items are checked only after the live smoke test.

## Requested release validation

- [x] `npm run test`: 75 Vitest and 45 Playwright tests passed (120 total).
- [x] Standalone browser pass (`npx playwright test`): 45 tests passed.
- [x] `npm run build`: production build and TypeScript completed successfully.
- [x] `.env.local` is ignored by Git.
- [ ] Commit verified changes to `main`.
- [ ] Push to `origin/main` and confirm the Vercel deployment completes.
- [ ] Smoke test the production site after deployment.

## Spreadsheet rows with direct validation evidence

- [x] **CW-006** Responsive top navigation: desktop routes and mobile menu routing passed.
- [x] **CW-007** Notifications & Settings header action: opens notification preferences.
- [x] **CW-008** Account profile: authenticated name/email, password-management link, and sign-out behavior passed.
- [x] **CW-009** Local date alignment helper: weekday and local-midnight cases passed.
- [x] **CW-016** Mindfulness practice view: daily picks and reminder-time picker rendered in mobile tests.
- [x] **CW-018** Daily meditation rotation: date-seeded, deterministic three-video selections passed.
- [x] **CW-024** Persona regression suite: all six suites passed with at least 120 tests.

Rows for Android APK/offline fallback, alarm delivery/bridge scheduling, end-to-end cycle-date editing, and the five-step onboarding flow were not marked verified by this web test pass.
