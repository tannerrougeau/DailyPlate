# DailyPlate

## Workflow

Workflow: for each item, branch from an up-to-date main, open a PR, and when npm test and npm run build pass, merge it right away with a regular merge commit (no squash). Confirm production is serving the merge commit, then switch to main and pull. Report the PR link and the final main commit. If tests or the build fail, fix them or stop and report; never merge a failing build. Exception: if a change touches accounts, sync, or data that syncs between devices, open the PR and wait for Tanner's OK. A new device-only setting that isn't synced and loads safely from old saves can be merged normally.

## Planning rules

docs/planning-rules.md is the source of truth for how plans, logging and the grocery list behave. Follow it. When code and rules disagree, tell me instead of guessing. Don't edit the rules file yourself; I update it from the Claude Doc.

Tests for the rules' Scenario log live in `src/utils/__tests__/scenarioLog.test.ts`, one group per scenario ID.
