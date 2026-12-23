# DailyPlate

## Workflow

Workflow: for each item, branch from an up-to-date main, open a PR, and when npm test and npm run build pass, merge it right away with a regular merge commit (no squash). Confirm production is serving the merge commit, then switch to main and pull. Report the PR link and the final main commit. If tests or the build fail, fix them or stop and report; never merge a failing build. Exception: if a change touches accounts, sync, or data that syncs between devices, open the PR and wait for Tanner's OK. A new device-only setting that isn't synced and loads safely from old saves can be merged normally.

## Planning rules

docs/planning-rules.md is the source of truth for how plans, logging and the grocery list behave. Follow it. When code and rules disagree, tell me instead of guessing. Don't edit docs/planning-rules.md on your own; only apply the word-for-word edits an item gives you. The Claude Doc is the source of truth.

Tests for the rules' Scenario log are grouped by scenario ID in `src/utils/__tests__/scenarioLog.test.ts`. The account and sync scenarios (S-009, S-010) are in `src/sync/__tests__/syncEngine.test.ts`.
