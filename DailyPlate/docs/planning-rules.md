# DailyPlate Planning Rules

> Source of truth: the "DailyPlate Planning Rules" Claude Doc. This copy was taken Nov 28, 2026. Don't edit it here; changes are made in the doc and copied over.

## How to use this doc

These rules decide how DailyPlate builds a plan, logs food and builds the grocery list, so each new scenario is judged against them instead of reasoned out from scratch. Each rule has an ID (D4, F3) that scenarios, prompts and tests can point to. When two rules conflict, the one in the earlier section wins, and Principles win over everything.

Status tags: **Live** = in the live app. **PR #n** = built, waiting in that pull request. **Proposed** = agreed but not built.

1. You describe a scenario: the user's setup, what the app did, and what you expected.
2. I check it against the rules. If a rule covers it, I give the expected result and the rule ID. If it exposes a gap or a conflict, I propose a new or changed rule.
3. You approve or adjust the rule.
4. I update the rule here and add the scenario to the log.
5. Claude Code builds it and turns the scenario into an automated test, and keeps a copy of these rules in the DailyPlate repo (docs/planning-rules.md), so every user's app plans by them.

## Principles

Six rules sit above everything else; any new rule must fit inside them.

- **P1. Numbers come from data, not guesses.** Calories and macros come from the user's profile, ingredient data (USDA) and labels. AI can identify a food but never supplies its calories. *Live*
- **P2. Keep recipes recognizable.** Adjust amounts within limits rather than distorting a recipe to hit a number. *Live*
- **P3. Stated preferences beat defaults.** If the user says light breakfast or no lunch, the plan honors it, even when other meals must get larger. *PR #7*
- **P4. The core works with no questions answered.** Plans, groceries and tracking work fully in Basic mode. *PR #5*
- **P5. Settings change only with a Yes.** Settings and preferences change only after the user says yes, and every change can be undone. Day-to-day meal sizing may adjust on its own when it shows a note and can be declined. *Live*
- **P6. Best available, never good or bad.** When a meal is bought, skipped or off-plan, treat it as the best option the user had. State how it fits the targets ("about 80 kcal under and 18 g short on protein for lunch") and offer at most one simple improvement ("add a milk or Greek yogurt"). Never label foods or habits as good, bad, clean or cheat, and never count slips; the next suggestion builds on what the user actually does. *Live*

## Daily targets

The day's calories and protein are set first; carbs and fat fill what's left.

- **T1. Calories** come from the profile (TDEE adjusted for the goal). A check-in only recommends a new target; targets change only through Apply or a profile edit. *Live*
- **T2. Protein first:** 1.4–1.8 g/kg depending on goal, ±0.3 g/kg for Less or More, kept within 1.0–2.2 g/kg. The reference weight is BMI 25, and only 40% of weight above that counts. *Live*
- **T3. Carbs and fat** split the calories left after protein: Balanced 52/48, Higher carb 60/40, Lower carb 40/60. The split is a target for the day, not for each recipe, so a recipe may run off it to stay recognizable. Fat may reach about 39% of calories; there is no fat cap. *Live*
- **T4. Calorie changes re-split** carbs and fat at the new level, so fat never stays stuck at the old amount. *Live*
- **T5. Hand-set values stay put.** A value the user typed (e.g., a custom protein minimum) is never recalculated automatically. *Live*
- **T6. Consistent misses get a follow-up.** If tracking shows targets missed on most days over about 2 weeks, the next check-in asks whether to adjust the targets or the recipes, aiming for a plan the user is satisfied with that still moves toward the goal. *Proposed*
- **T7. Conflicts are flagged.** If a request (e.g., a recipe change) would clash with a hand-set value or the user's stated tastes, the app points out the trade-off and lets them choose. *Proposed*

## Splitting the day across meals

Fixed items come off the top, the rest is shared by meal, and any freed share moves to where the user actually eats.

| Meal | Base share | Light (×0.6) | Large (×1.4) |
| --- | --- | --- | --- |
| Breakfast | 25% | 15% | 35% |
| Lunch | 32.5% | 19.5% | 45.5% |
| Dinner | 32.5% | 19.5% | 45.5% |
| Each snack | 10% | — | — |

- **D1. Fixed items first.** Drinks, packaged snacks, and meals that are locked, kept or eaten count first; the rest of the day is split across open meals. *Live*
- **D2. Base shares** are in the table, scaled so the meals add up exactly to the daily target. *Live*
- **D3. Meal size preference:** Light is 0.6× the base share, Large is 1.4×. A Large meal's extra comes from the other main meals first, not snacks; this can be personalized later through questions. *PR #7 (Large drawing from main meals first: Proposed)*
- **D4. Freed share** (a skipped meal, or a Light reduction): if a main meal is skipped, snacks are filled first, up to 400 kcal each. The rest goes to the main meals still eaten, weighted by share, with Light meals at half weight. The app notes where the calories moved, and the user can decline; the day then ends lower. *PR #7 (note and decline: Proposed)*
- **D5. Protein floor:** each main meal gets at least 20 g protein when the day's total allows, taken from the meal with the most. Snacks have no protein floor. *PR #7*
- **D6. Size today (½ or ¾):** the removed calories move to that day's open meals (not eaten, kept or locked); with none left, the day ends lower. Only the user's portion shrinks; other household members stay at normal portions. *PR #7*
- **D7. Added snacks or meals** bring an offer to re-balance the rest of the day to stay on target. Without a Yes, nothing else changes and the progress card shows what's left. *Proposed*
- **D8. Past days never change.** Automatic re-sizing applies to today and future days only, and skips kept, eaten and locked meals. *Live*
- **D9. Meal ceiling:** when one meal's recommendation goes above a set share of the daily target (starting at 50%), the app tells them, and their answer decides whether it stays or is spread out (e.g., into a snack). Missing a day's target is acceptable. *Proposed*

## Sizing a meal

A meal's target is reached by scaling ingredients by role, within limits, then rounding to amounts people can actually measure.

- **S1. Roles:** each ingredient is protein, carb, fat, vegetable or flavor. Protein is sized first to the meal's protein target, then carbs and fat to its calories in the user's split. *Live*
- **S2. Limits:** protein, carb and fat roles stay within 0.5–1.75× their base amount; vegetables within 0.85–1.15×; flavor (spices, sauces) changes only with batch size. *Live*
- **S3. Practical rounding:** whole eggs, ¼ cup, 1 tsp, nearest 5 g, whole tortillas; nutrition is then recalculated from the rounded amounts. *Live*
- **S4. State matches:** each amount (raw, dry, cooked or as packaged) uses nutrition values and cup weights for that same state. *Live*
- **S5. Servings:** a recipe's ingredient list divided by its servings count equals one serving. *Live*
- **S6. Batches:** the batch is the sum of each person's portion, rounded to practical amounts. The prep area shows "Making N servings" and how to split the batch. When the household includes children, the split lists each person by role (You, Adult 2, Child) with smaller child portions and a one-line note on how they were sized. *PR #5 (household labels: Proposed)*
- **S7. Serving weight** is the plated weight: everything normally kept on the plate, bones included. Nutrition counts only the edible part. Weight is estimated from yield factors, and "Weigh your batch" replaces the estimate for every day of that batch. *Live (bones in plated weight: Proposed)*
- **S8. Separately cooked parts** get their own amounts, never one combined weight. *Live*
- **S9. Free additions:** extra vegetables, fruit, herbs, spices and low-calorie sauces the user adds, up to about 100 kcal per meal, don't trigger re-sizing or a fit note; they're still counted in totals. Oils, butter, creamy dressings and sugary sauces aren't free. *Proposed*

## Your version of a recipe

Users can tailor a recipe when that keeps them cooking it instead of avoiding it.

- **R1. User versions:** the user can add or remove ingredients or shift a recipe's carb/fat balance for taste. The change is saved as their version; the original stays in the library. *Proposed*
- **R2. Ask in plain words:** a short request ("less rice, more chicken", "no onions", "creamier") lets the AI propose a changed ingredient list. The user confirms it, and nutrition is recalculated from ingredient data (P1). *Proposed*

## Fit and fallbacks

A meal fits when it lands close to its target; when scaling can't get it there, the user chooses the fix.

- **F1. Fit test:** within 100 kcal of the target, with protein at or above target (2 g allowance). A slightly wider margin keeps more meals usable without changing the outcome of the goal. Snacks are judged on calories only. *Live at 10% or 50 kcal (100 kcal margin: Proposed)*
- **F2. Fallbacks, lightly:** a miss shows a small, dismissible note rather than a warning. Under target → Add side, Swap meal or Keep; over target → Swap meal or Keep. Nothing blocks planning or logging. *Live (lighter tone: Proposed)*
- **F3. Sides are optional:** generation prefers fitting recipes. Because a side adds groceries and prep time, it's added automatically only if the user allows it (a setting asked in the questionnaire); otherwise it's offered. *Live (setting: Proposed)*
- **F4. Keep is final** for that meal: the notice stops, and the meal is never re-sized automatically. *Live*
- **F5. Snack sizing:** a packaged snack can use up to 2 units. If that's still under 75% of the target, pair it with a whole-food side (e.g., 2 string cheese + an apple). Generation prefers protein-first snacks, a preference the user can turn off; snacks have no protein minimum. *PR #7 (protein-first preference: Proposed)*
- **F6. Bought meals** show a target and guided picks instead of a recipe. A quick estimate (a few taps: type of place, main item, size, sides and sauces) adds estimated calories and macros to today's tracking. Restaurant meals include an added-fat allowance, starting at about 1 tbsp of oil (about 120 kcal), and the app explains why. *PR #5 (quick estimate: Proposed)*

## Personalization

Plans get more personal only as fast as the user's own answers and actions take them.

- **Q1. Basic or Personalized** is chosen at the end of onboarding and can be switched in Settings. Foods to avoid is asked of everyone. The questionnaire starts simple and adds questions based on earlier answers; check-ins work the same way. *PR #7 (branching: Proposed)*
- **Q2. Question pacing:** one at a time, at most every 3 days (up to two at the end of a check-in). After 3 skips in a row, every 7 days. Yes / Not now / No, where No waits 30 days. Questions can be paused anytime and never appear in Basic. *Queue live; pacing and pause PR #5*
- **Q3. Likes and dislikes** act on that recipe only. A conclusion about an ingredient or cuisine needs a pattern (3 recipes sharing it) and a Yes to a question. Applied conclusions are listed at the next check-in, where the user can undo or adjust them. *Live (check-in review: Proposed)*
- **Q4. Variety:** a swapped-away recipe is weighted down for 30 days. A recipe appears on at most 2 days a week, except that one batch counts as one cook event. *Live*
- **Q5. "How I eat" filters:** equipment limits are hard filters; budget ranks recipes by estimated cost per serving; bought meals add nothing to the grocery list. Budget will get its own rule set later. *PR #5*
- **Q6. Next best step:** only after 7 logged days, at most one a week, picking the biggest benefit for the least effort. For an often-skipped meal, offer an easier version before dropping it. *PR #5*
- **Q7. Display** changes only through a Yes or Settings. Each change saves a checkpoint, and Simplest view is always available. *Live*

## Logging and scanning

Logging stays one tap by default; scanning only identifies, and databases or labels supply the numbers.

- **L1. Marking a meal eaten** is one tap and logs 1 serving. Adjust offers ½, 1, 1½ or 2 servings, or grams (grams ÷ serving weight); separately cooked meals offer servings only. *Live*
- **L2. Snacks** are logged from "+ Add snack": recent, saved, common packaged items, snack recipes, or a custom entry, saved for reuse. *Live*
- **L3. Food search order:** saved and recent foods → USDA (Branded for packaged, generic otherwise) → Open Food Facts only when USDA has fewer than 5 results → manual entry from a label. Generic foods use household portions (e.g., "1 sandwich") when USDA has them; this will be expanded later as its own rule set. *Live*
- **L4. Scan order:** a barcode is read on the phone first, with no AI. Otherwise the photo goes to the AI, which reports the type (food, label, barcode or unknown), names, portions and brand, never calories for foods. *PR #6*
- **L5. Scan confidence:** a planned-meal match needs 0.7; food items need 0.6. Unsure items show as "Not sure: keep or remove?"; unanswered ones are left out, with the count next to Log. If the main item is unsure, show suggestions instead of guessing. *PR #6*
- **L6. Shared dishes** (pizza, cake, casserole) ask how many slices or servings, starting at 2, instead of logging the whole item. *PR #6*
- **L7. Labels:** read the per-serving column. With more than one label in the photo, ask for a photo of one. Warn when calories differ from 4/4/9 math by more than 20% and more than 20 kcal. *PR #6*
- **L8. Scan limits and privacy:** 30 scans per device and 300 in total per day. Photos aren't kept unless the user allows it. With permission, scanned photos and personalization choices may be used to improve DailyPlate, and the app says so plainly when asking. *PR #6 (use to improve the tool: Proposed, built with accounts)*

## Grocery list

The list covers only what still needs buying for the days selected.

- **G1. Selected days only,** and never past days. *PR #7*
- **G2. Today** includes only meals with nothing logged yet; eaten, skipped or "ate something else" all mean nothing to buy. *PR #7*
- **G3. A meal-prep batch** is bought once, for its cook day, and not at all once it's cooked. *PR #7*
- **G4. Bought meals** add nothing to the list. *PR #5*
- **G5. Amounts** match the scaled batch amounts, sides included, shown in common package sizes (e.g., 1 lb ground turkey, a dozen eggs) next to the exact amount needed. Package sizes vary by store and region, so this will be refined later. A recipe with variations uses its default variation until the user picks one. *Live (package sizes: Proposed)*
- **G6. Pantry items** stay visible, shown pre-checked, never hidden. *Live*

## Scenario log

Each scenario that shaped a rule, newest first; each becomes an automated test.

| ID | Date | Setup | What the app did | What it should do | Rules | Status |
| --- | --- | --- | --- | --- | --- | --- |
| S-001 | Nov 26 | About 2,263 kcal, losing weight, light breakfast, no lunch, one snack | Breakfast 650 kcal and 50 g protein; snack 71 kcal (one string cheese) | Breakfast about 490 kcal (22%); snack 400 kcal, paired if needed; dinner the rest (about 1,370) | D3, D4, F5 | PR #7 |
| S-002 | Nov 23 | 4-day meal-prep batch | Repeat limit could cut the batch short | The batch counts as one cook event | Q4 | Live |
| S-003 | Nov 23 | Breakfast skipped most days | Next best step offered dropping breakfast | Offer quicker, no-cook breakfasts first | Q6 | PR #5 |
| S-004 | Nov 23 | 60 kg woman losing weight, about 1,558 kcal, one snack (about 156 kcal) | 11 of 23 snacks missed, since 10% is only 16 kcal | A snack fits within 50 kcal | F1 | Live |
| S-005 | Nov 23 | Frittata as a 600–800 kcal breakfast or lunch | Couldn't scale past 1.75×, so it fell short | Offer a whole-food side (e.g., berries + oats) | F2, F3 | Live |
| S-006 | Nov 23 | Seared chicken thighs at a small calorie target | Over target even at 0.5× (fatty cut) | Leave it to Swap or Keep; generation picks other meals | F2, F3 | Live |

## Open questions

- [ ] **Free additions cap (S9).** Confirm about 100 kcal per meal.

Decided Nov 28: meal ceiling is a share of the daily target (starting at 50%); P5 narrowed to settings and preferences; fit margin 100 kcal for now; using data to improve the tool is built with accounts; no snack protein minimum, with protein-first snacks preferred; a Large meal's extra comes from the other main meals first.

## Later rule sets

These topics will get their own rules; until then, the rule named in the table stays as it is.

| Topic | Covered for now by | What comes later |
| --- | --- | --- |
| Questionnaire and check-in design | Q1, Q2 | Built together: simple first, more depth based on answers |
| Budget | Q5 | Better cost estimates and budget preferences |
| Generic foods and household portions | L3 | More portion layers for convenience |
| Grocery package sizes | G5 | Sizes by region and shopping habits |
| Workout Planner coordination | — | Its questionnaire asks whether the user uses both apps; tracking (e.g., training days) is then coordinated |
