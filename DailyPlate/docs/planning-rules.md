# DailyPlate Planning Rules

> Source of truth: the "DailyPlate Planning Rules" Claude Doc. This copy was taken Dec 14, 2026. Don't edit it here; changes are made in the doc and copied over.

## How to use this doc

These rules decide how DailyPlate builds a plan, logs food and builds the grocery list, so each new scenario is judged against them instead of reasoned out from scratch. Each rule has an ID (D4, F3) that scenarios, prompts and tests can point to. Principles win over everything else; between other rules, the more specific one wins.

Status tags: **Live** = in the live app. **PR #n** = built, waiting in that pull request. **Proposed** = agreed but not built.

1. You describe a scenario: the user's setup, what the app did, and what you expected.
2. I check it against the rules. If a rule covers it, I give the expected result and the rule ID. If it exposes a gap or a conflict, I propose a new or changed rule.
3. You approve or adjust the rule.
4. I update the rule here and add the scenario to the log.
5. Claude Code builds it and turns the scenario into an automated test, and keeps a copy of these rules in the DailyPlate repo (docs/planning-rules.md), so every user's app plans by them.

When two rules conflict, the more specific one wins (B3's sandwich portions over L10's general sizes), and the user's stated preference beats any default (P3). If a new scenario shows a rule is wrong, the rule is reworded, not patched with an exception, and the change is noted in that scenario's row.

## Principles

Eight rules sit above everything else; any new rule must fit inside them.

- **P1. Numbers come from data, not guesses.** Calories and macros come from the user's profile, ingredient data (USDA) and labels. AI can identify a food but never supplies its calories. *Live*
- **P2. Keep recipes recognizable.** Adjust amounts within limits rather than distorting a recipe to hit a number. *Live*
- **P3. Stated preferences beat defaults.** If the user says light breakfast or no lunch, the plan honors it, even when other meals must get larger. *Live*
- **P4. The core works with no questions answered.** Plans, groceries and tracking work fully in Basic mode. *Live*
- **P5. Settings change only with a Yes.** Settings and preferences change only after the user says yes, and every change can be undone. Day-to-day meal sizing may adjust on its own when it shows a note and can be declined. *Live*
- **P6. Best available, never good or bad.** When a meal is bought, skipped or off-plan, treat it as the best option the user had. State how it fits the targets ("about 80 kcal under and 18 g short on protein for lunch") and offer at most one simple improvement ("add a milk or Greek yogurt"). Never label foods or habits as good, bad, clean or cheat, and never count slips; the next suggestion builds on what the user actually does. *Live*
- **P7. Consistent beats perfect.** An estimate applied the same way every time still guides intake: steady errors cancel out in trends, and check-ins recalibrate targets from real progress. Improve accuracy where it's cheap, but never block logging for it. *Live*
- **P8. Plain confirmations:** whenever the app asks the user to confirm, it says what will change in one short line of everyday words, and the buttons name the action (Save / Cancel, Remove / Keep). *Live*

## Daily targets

The day's calories and protein are set first; carbs and fat fill what's left.

- **T1. Calories** come from the profile (TDEE adjusted for the goal). A check-in only recommends a new target; targets change only through Apply or a profile edit. *Live*
- **T2. Protein first:** 1.4–1.8 g/kg depending on goal, ±0.3 g/kg for Less or More, kept within 1.0–2.2 g/kg. The reference weight is BMI 25, and only 40% of weight above that counts. *Live*
- **T3. Carbs and fat** split the calories left after protein: Balanced 52/48, Higher carb 60/40, Lower carb 40/60. The split is a target for the day, not for each recipe, so a recipe may run off it to stay recognizable. Fat may reach about 39% of calories; there is no fat cap. *Live*
- **T4. Calorie changes re-split** carbs and fat at the new level, so fat never stays stuck at the old amount. *Live*
- **T5. Hand-set values stay put.** A value the user typed (e.g., a custom protein minimum) is never recalculated automatically. If targets keep being missed, the T6 follow-up can ask the user to reconfirm it. *Live (reconfirming a hand-set calorie target: Proposed)*
- **T6. Consistent misses get a follow-up.** If tracking shows targets missed on most days over a week, the app proposes an adjustment to the targets, the recipes or a hand-set value, aiming for a plan the user is satisfied with that still moves toward the goal. *Live*
- **T7. Conflicts are flagged.** If a request (e.g., a recipe change) would clash with a hand-set value or the user's stated tastes, the app points out the trade-off and lets them choose. *Live*
- **T8. Calorie floor:** plans don't go below 1,200 kcal a day for women or 1,500 for men; when the floor applies, the app says so once. If the user asks for a target below the floor, the app explains and asks them to confirm instead of blocking it. *Live*
- **T9. Goal and weight can change any time.** Both are changed from the top of Settings. The app recalculates targets, shows the current and new calories and protein side by side, and applies them only with a Yes (P5). Hand-set values stay (T5), and the floor still applies (T8). Today and future days re-size; past days and logs don't change. *Live*

## Splitting the day across meals

Fixed items come off the top, the rest is shared by meal, and any freed share moves to where the user actually eats.

| Meal | Base share | Light (×0.6) | Large (×1.4) |
| --- | --- | --- | --- |
| Breakfast | 25% | 15% | 35% |
| Lunch | 32.5% | 19.5% | 45.5% |
| Dinner | 32.5% | 19.5% | 45.5% |
| Each snack | 10% | — | — |

- **D1. Fixed items first.** Drinks, packaged snacks, and meals that are locked, kept or eaten count first; the rest of the day is split across open meals. *Live*
- **D2. Base shares** are in the table, scaled so the meals add up exactly to the daily target. A user can change the shares through feedback or Settings if they prefer a different split. A share the user set this way counts as kept for the meal ceiling (D9). The user chooses the split in plain words: a day pattern (Standard, Even, Bigger breakfast, Bigger lunch or Bigger dinner), then Light, Regular or Large for any meal, and each meal shows about how many kcal it gets. Exact percentages stay under Fine-tune. *Live*
- **D3. Meal size preference:** Light is 0.6× the base share, Large is 1.4×. A Large meal's extra comes from the other main meals first, not snacks; this can be personalized later through questions. *Live*
- **D4. Freed share** (a skipped meal, or a Light reduction): if a main meal is skipped, snacks are filled first, up to 400 kcal each, and keep that fill when drinks or logged meals count first. The rest goes to the main meals still eaten, weighted by share, with Light meals at half weight. The app notes where the calories moved, and the user can decline; the day then ends lower. *Live*
- **D5. Protein floor:** each main meal gets at least 20 g protein when the day's total allows, taken from the meal with the most. Snacks have no protein floor. *Live*
- **D6. Size today (½ or ¾):** the removed calories move to that day's open meals (not eaten, kept or locked); with none left, the day ends lower. Only the user's portion shrinks; other household members stay at normal portions. *Live*
- **D7. Added snacks or meals** (or a logged meal that differs from its plan) bring an offer to re-balance the rest of the day to stay on target. What's left is the target minus what's eaten and what's still planned (D11), so open meals are never counted as missing. The offer comes only when that gap is more than about 100 kcal either way; it spreads the change over the open meals by their shares (D2) and names each one in one plain line ("Dinner and snack left. Make them bigger? Dinner 650 → 760, snack 200 → 240 kcal"). Without a Yes, nothing else changes and the progress card shows what's left. *Live*
- **D8. Past days never change.** Automatic re-sizing applies to today and future days only, and skips kept, eaten and locked meals. *Live*
- **D9. Meal ceiling:** when one meal goes above 60% of the daily target, the app shows a note with Keep or Spread out (Spread out moves some into a snack, adding one if the snack is at its cap). Keep is remembered for that meal setup (which meals, their sizes, number of snacks) and shows in Settings with Reset. The note returns only if the setup changes or the meal rises more than 10 percentage points above the share that was kept. Missing a day's target is acceptable. *Live*
- **D10. One-day skip:** a Skip button on each meal card marks it skipped for today, with an undo, and offers to move its calories to that day's remaining open meals; nothing moves without a Yes. *Live*
- **D11. No assumptions:** meals the user hasn't marked stay as planned until the user marks them or the day ends at 2 am (D14). The app never counts a meal as eaten on its own, and nothing is greyed out. *Live*
- **D12. Today is always planned:** if the app opens on a day with no plan, today is generated automatically, using the user's likes, dislikes and variety (Q3, Q4) and leaving locked or kept meals alone. The calendar is only needed for planning ahead and the grocery list. *Live*
- **D13. Changing which meals are eaten:** turning a meal on or off in Settings saves right away and the meal split updates at once. From today on (meals not yet eaten), that meal is added or removed and the other meals re-size to fit. *Live*
- **D14. The day starts at 2 am:** between midnight and 2 am the app still shows the previous day, and anything logged then counts toward it. The new day, and its automatic plan (D12), begins at 2 am local time. *Live*
- **D15. Switching days on Today:** arrows beside the date step back up to 7 days and forward up to 7 days, and a Today button comes back. Past days show what was logged and don't change (D8), though a made meal there can still be saved (B6). Future days show the plan with the same changes the Plan screen allows; nothing is logged ahead of time. *Live*

## Sizing a meal

A meal's target is reached by scaling ingredients by role, within limits, then rounding to amounts people can actually measure.

- **S1. Roles:** each ingredient is protein, carb, fat, vegetable or flavor. Protein is sized first to the meal's protein target, then carbs and fat to its calories in the user's split. *Live*
- **S2. Limits:** protein, carb and fat roles stay within 0.5–1.75× their base amount; vegetables within 0.85–1.15×; flavor (spices, sauces) changes only with batch size. *Live*
- **S3. Practical rounding:** whole eggs, ¼ cup, 1 tsp, nearest 5 g, whole tortillas; nutrition is then recalculated from the rounded amounts. *Live*
- **S4. State matches:** each amount (raw, dry, cooked or as packaged) uses nutrition values and cup weights for that same state. *Live*
- **S5. Servings:** a recipe's ingredient list divided by its servings count equals one serving. *Live*
- **S6. Batches:** the batch is the sum of each person's portion, rounded to practical amounts. The prep area shows "Making N servings" and how to split the batch. When the household includes children, the split lists each person by role (You, Adult 2, Child) with smaller child portions and a one-line note on how they were sized. *Live (note on how child portions were sized: Proposed)*
- **S7. Serving weight** is the plated weight. For bone-in recipes (e.g., drumsticks) it includes the bones; nutrition counts only the edible part. Weight is estimated from yield factors, and "Weigh your batch" replaces the estimate for every day of that batch. *Live*
- **S8. Separately cooked parts** get their own amounts, never one combined weight. *Live*
- **S9. Free additions:** extra vegetables, fruit, herbs, spices and low-calorie sauces the user adds, up to about 100 kcal per meal, don't trigger re-sizing or a fit note; they're still counted in totals. Oils, butter, creamy dressings and sugary sauces aren't free. *Live*
- **S10. Batches are cooked once.** Cooking a batch fills its leftover days on the plan; those days show "Leftovers, no cooking," add nothing to groceries and never ask to cook again. Leftovers take the same meal on the days right after cooking, up to 4 days after (a 3-serving Monday lunch also covers Tuesday and Wednesday lunch), and the user can move them. If the cook day is skipped, the meals the leftovers replaced go back on the plan and the grocery list, with an undo. When the user picks later days themselves (manual meal prep), those portions are allowed and show "Freeze this portion; thaw it in the fridge the night before." Batch suggestions stop at 5 portions per person eating the meal (the cook day plus 4 days); more people eating it raise the limit. *Live*

## Your version of a recipe

Users can tailor a recipe when that keeps them cooking it instead of avoiding it.

- **R1. User versions:** the user can add or remove ingredients or shift a recipe's carb/fat balance for taste. The change is saved as their version; the original stays in the library. *Proposed (with accounts)*
- **R2. Ask in plain words:** a short request ("less rice, more chicken", "no onions", "creamier") lets the AI propose a changed ingredient list. The user confirms it, and nutrition is recalculated from ingredient data (P1). *Proposed (saves through R1)*
- **R3. Recipes screen:** the top row starts with All, before Breakfast, and All is picked when the screen opens. Search looks only within the highlighted one; All searches every recipe. *Live*
- **R4. Short steps:** every recipe's prep has at most 6 steps, each one sentence of about 15 words or fewer. Amounts stay in the ingredient list; steps keep times, temperatures and doneness cues ("cook until the eggs are just set", "chicken to 165°F"). *Live*

## Fit and fallbacks

A meal fits when it lands close to its target; when scaling can't get it there, the user chooses the fix.

- **F1. Fit test:** within 100 kcal of the target, with protein at or above target (4 g allowance). A slightly wider margin keeps more meals usable without changing the outcome of the goal. Snacks are judged on calories only. *Live*
- **F2. Fallbacks, lightly:** a miss shows a small, dismissible note rather than a warning. Under target → Add side, Swap meal or Keep; over target → Swap meal or Keep. Nothing blocks planning or logging. *Live (lighter tone: on hold until Tanner tries the current notes)*
- **F3. Sides are optional:** generation prefers fitting recipes. Because a side adds groceries and prep time, it's added automatically only if the user allows it, through a setting in Settings (also asked in the questionnaire); otherwise it's offered. *Live*
- **F4. Keep is final** for that meal: the notice stops, and the meal is never re-sized automatically. *Live*
- **F5. Snack sizing:** a packaged snack can use up to 2 units. If that's still under 75% of the target, pair it with a whole-food side (e.g., 2 string cheese + an apple). Generation prefers protein-first snacks, a preference the user can turn off; snacks have no protein minimum. *Live (protein-first preference: Proposed)*
- **F6. Bought meals** set in How I eat (Q5) show a target and guided picks instead of a recipe, and what was eaten is logged with Describe it (L10); there's no one-day buy option or quick estimate. Restaurant meals include an added-fat allowance, starting at about 1 tbsp of oil (about 120 kcal), and the app explains why. The added oil applies only to cooked items estimated from generic, home-style entries; entries already listed as restaurant or fast-food food include it. Salads, wraps and sushi get their dressing or sauce instead of oil. When a described food mentions a restaurant ("restaurant", "airport", "takeout" or a chain name), restaurant entries come first, and home-style ones get the added-fat allowance. "Large" scales the portion by 1.4 and "small" by 0.6; "greasy", "buttery" or "fried" add about 1 tbsp of fat unless the entry already includes it. A fat the user names ("buttered", "with oil") replaces the allowance for the dish it's named with, instead of adding to it. When it's unclear which dish a fat goes with, it goes with the nearest one. Buttered bread or toast outside a sandwich is listed as the bread plus 1 tbsp butter, with 2 offered. "Cook this instead" turns a bought meal into that day's recipe, with an undo. *Live*
- **F7. Chosen snack foods:** in Settings the user can set snacks to come only from foods they pick ("kiwi, apples, berries"). Planned snacks then use only those foods, rotating through them, each in its usual unit (pieces or cups) up to 2 units, with up to two foods together, sized to the snack's share within F1. What a snack can't reach moves to the main meals, and protein-first snacks (F5) are set aside. Today's open snacks and later days change at once; eaten, kept and locked snacks and past days don't (D8). *Live*

## Personalization

Plans get more personal only as fast as the user's own answers and actions take them.

- **Q1. Basic or Personalized** is chosen at the end of onboarding and can be switched in Settings. Foods to avoid is asked of everyone. The questionnaire starts simple and adds questions based on earlier answers; check-ins work the same way. The amount of detail shown in Settings follows the questionnaire answers, and Goal and Current weight always sit at the top of Settings. *Live (branching and Settings detail: Proposed, to be designed together and tested)*
- **Q2. Question pacing:** one at a time, at most every 3 days (up to two at the end of a check-in). After 3 skips in a row, every 7 days. Yes / Not now / No, where No waits 30 days. Questions can be paused anytime and never appear in Basic. *Live*
- **Q3. Likes and dislikes** act on that recipe only. A conclusion about an ingredient or cuisine needs a pattern (3 recipes sharing it) and a Yes to a question. Applied conclusions are listed at the next check-in, where the user can undo or adjust them. A dislike also takes that recipe off today (if not yet eaten) and every future planned day, replacing each with another recipe that fits the same meal, with an undo; past and eaten meals keep it. *Live*
- **Q4. Variety:** a swapped-away recipe is weighted down for 30 days. A recipe appears on at most 2 days in any 7 (favorites 3); one batch counts as one cook event; the limit loosens only when no other recipe fits. *Live*
- **Q5. "How I eat" filters:** equipment limits are hard filters; budget ranks recipes by estimated cost per serving; bought meals add nothing to the grocery list. Budget is optional for the user, and its details will get their own rule set later. *Live*
- **Q6. Next best step:** only after 7 logged days, at most one a week, picking the biggest benefit for the least effort. For an often-skipped meal, offer an easier version before dropping it. *Live*
- **Q7. Display** changes only through a Yes or Settings. Each change saves a checkpoint, and Simplest view is always available. Messages at the top of Today can be closed with ✕; a closed message comes back only after about a week, and may be replaced by a different one. Every message is short and plain (P8). *Live*
- **Q8. Settings in sections:** Goal and Current weight stay open at the top (Q1, T9); every other section starts closed, showing its name and a one-line summary of its current values ("Snacks · kiwi, apple, strawberries"), and opens with a tap. Changes still save at once. Lists of foods (snack foods, foods to avoid) have a Describe it box: a plain list, typed or spoken, is split into foods and matched with the food search (L3) for the user to confirm, with no AI call. *Live*

## Logging and scanning

Logging stays one tap by default; scanning only identifies, and databases or labels supply the numbers.

- **L1. Marking a meal eaten** is one tap and logs 1 serving. Adjust offers ½, 1, 1½ or 2 servings, or grams (grams ÷ serving weight); separately cooked meals offer servings only. *Live*
- **L2. Snacks** are logged from "+ Add snack": recent, saved, common packaged items, snack recipes, or a custom entry, saved for reuse. Describe it (L10) and Scan come first; recent, saved and common items open with a tap. *Live*
- **L3. Food search order:** saved and recent foods → USDA (Branded for packaged, generic otherwise) → Open Food Facts only when USDA has fewer than 5 results → manual entry from a label. Generic foods use household portions (e.g., "1 sandwich") when USDA has them; this will be expanded later as its own rule set. *Live*
- **L4. Scan order:** a barcode is read on the phone first, with no AI. Otherwise the photo goes to the AI, which reports the type (food, label, barcode or unknown), names, portions and brand, never calories for foods. *Live*
- **L5. Scan confidence:** a planned-meal match needs 0.7; food items need 0.6. Unsure items show as "Not sure: keep or remove?"; unanswered ones are left out, with the count next to Log. If the main item is unsure, show suggestions instead of guessing. The planned-meal match is offered only when the scan is for a planned meal that hasn't been logged (Add meal), never when describing something other than the plan. *Live*
- **L6. Shared dishes** (pizza, cake, casserole) ask how many slices or servings, starting at 2, instead of logging the whole item. *Live*
- **L7. Labels:** read the per-serving column. With more than one label in the photo, ask for a photo of one. Warn when calories differ from 4/4/9 math by more than 20% and more than 20 kcal. *Live*
- **L8. Scan limits and privacy:** 30 scans per device and 300 in total per day. Photos aren't kept unless the user allows it. With permission, scanned photos and personalization choices may be used to improve DailyPlate, and the app says so plainly when asking. *Live (use to improve the tool: Proposed, optional, with accounts and the user's consent)*
- **L9. Add a meal:** Today has "Add meal" for a meal the user cooks on their own. They log it with Describe it or Scan (L2), and the app offers to save it as a recipe. A meal saved as a restaurant item (for tracking only) comes up first when logging or describing, but it's never put into a plan. When a described home-cooked meal names no fat, one row asks what it was cooked with (none, 1 tsp or 1 tbsp of oil or butter), set to none. Swap on a planned meal offers other recipes or Describe it (L10); describing logs what was eaten in that meal's place, with an undo, and brings D7's re-balance offer. *Live*
- **L10. Describe it:** the user types what they ate (e.g., "2 scrambled eggs, 4 oz salmon, 1 tbsp olive oil"). The AI only splits it into foods and amounts, never calories (L4). Each food is matched with the food search (L3): a named brand brings branded entries first, otherwise generic entries come first, and the user checks the list before it logs; unsure matches ask the user to pick (L5). Cooking fat is counted once: cooked foods match entries without added fat, and the fat comes from what the user lists or from the oil-or-butter question (L9). Missing or vague amounts get a typical amount the user can change (a handful of nuts ≈ 1 oz, a splash of milk ≈ 2 tbsp). Describing again adds to the same list. A unit that names a whole item counts the whole item (a sushi roll ≈ 8 pieces unless USDA lists a roll). Dry mixes and raw forms are used only when the user says so. A plain fat ("oil", "butter") matches the fat itself, and "oil" means olive oil unless the user names another. Plain cooked grains (rice, pasta, oatmeal) use entries without added salt unless the user says salted. Parts listed for a named dish are sized as parts of one serving (protein about 4 oz, base about 1 cup, chopped vegetables and toppings about ¼ cup each, onion and garnishes about 2 tbsp, sauces about 1 tbsp), marked to check. A number of grams before "protein" describes the product, not the amount ("42 g protein shake" means one shake with about 42 g of protein). Matches that can't be right are dropped: fewer calories than 4 per gram of protein, or a named dish far below its usual size. Sandwich-style names (a bagel, sandwich, wrap, toast or panini with fillings) use a combined entry when USDA has one; otherwise they are built from the bread, filling and spread at B3's amounts, marked to check. Typed search offers the same "Build it" row when no single entry matches all the words. In Swap, the Describe it box is also the food search: typing a food shows matches to tap, and a longer description is split into foods. Describe it can also be spoken: a mic button fills the box, and the user checks the text before adding. Limits match scans: 30 a day per device and 300 in total. *Live*
- **L11. Eaten meals stay open:** tapping a meal marked eaten opens it like any other: the recipe for a planned meal, with the amount eaten changeable, or the parts for a described meal, which can be edited. Changes update what was logged for that meal, with an undo, and a described meal can still be saved as a recipe or a restaurant item (B6). *Live*

## Building a meal from a description

When the user describes a meal (L10), the app proposes its foods and amounts with grounded, typical portions that the user checks before logging. These rules grow from real cases in the scenario log.

- **B1. Distinct choices:** each described food shows its best match plus 3 to 4 distinct alternatives in different forms or preparations ("BBQ chicken": BBQ chicken breast, pulled chicken with BBQ sauce, grilled chicken breast, rotisserie chicken), each at the typical amount for the dish. When the user names the form ("sourdough", "ciabatta"), the choices are only that form, listed from smallest to largest (small, medium or large slices), with the middle size picked, also when the form is picked from the choices instead of named. Meat, poultry and fish come in Small, Medium and Large: Medium is the dish's usual amount (B3, or L10 for other dishes), Small about 0.6× and Large about 1.4× (as in F6), rounded to the nearest ½ oz. Changing a choice or size updates the meal's parts, name and totals at once (B6). "More" opens 5 at a time, and the list can be collapsed. *Live*
- **B2. The dish sets the portions:** a food that's part of a named dish (sandwich, bowl, salad, plate) gets that dish's portion, not a whole item or a single piece. *Live*
- **B3. Sandwich portions:** bread 2 slices (or 1 roll, bun or wrap); cooked protein about 4 oz at a restaurant, about 3 oz at home; deli meat about 3 oz at a restaurant, about 2 oz at home; smoked salmon about 2 oz; bacon 3 slices (about 24 g); cheese 1 slice; avocado 3 slices (about 45 g); leafy greens about ½ cup; tomato 2 slices; onion 2 rings; thin spreads and sauces (mayo, mustard) 1 tbsp each, thick spreads (peanut butter, hummus, cream cheese) 2 tbsp, BBQ or other sauce on the protein 2 tbsp. "Buttered" or "toasted with butter" bread adds 1 tbsp butter, with 2 tbsp offered. These replace L10's general part sizes for sandwiches. *Live*
- **B4. Everyday forms first:** a general word means its everyday form in that dish: "bread" in a sandwich is sandwich bread (white or wheat), "cheese" is a cheddar or American slice. Less common forms (rye, naan, puri) come up only when named. *Live*
- **B5. Sauced proteins include their sauce:** "BBQ chicken", "teriyaki chicken" or "buffalo chicken" include about 2 tbsp of that sauce when the matched entry doesn't already. *Live*
- **B6. The meal as a recipe:** when a description builds a dish from two or more parts, the app shows them as one meal named from its main parts and the dish ("Deli Turkey + Bacon + Avocado Sandwich"), with calories and macros added up from the parts (P1), and logs it under that name with its parts listed. Tapping the meal opens it with two buttons at the top: Save as recipe (joins the recipes for the meal it was logged in and can be planned like any other) and Save as restaurant item (for tracking only, L9; never planned), which has a restaurant name box. A logged meal that isn't saved yet also has a Save button on its card that opens the same two choices, and then reads Saved. The same two buttons appear when a meal is first logged, and on today's meals they also save any edits to the log. If the meal is changed after saving, the button reads Update saved, and the saved copy changes only with a Yes. The restaurant name is optional, the last one used is filled in, and it's added to the meal's name in brackets ("Deli Turkey + Bacon + Avocado Sandwich (The Worx)"). Foods already logged in one meal as separate entries that make a sandwich, wrap or bagel show the same way (a bowl or plate stays as logged, since its dish isn't clear), built from those foods and named from their main parts; the logs don't change, and nothing is saved until the user taps Save. Left-out items ("no cheese") stay out of the name and the recipe, and the name can be edited. Only the dish's parts go into its name and saved recipe; other foods described with it (a coffee, a side of chips) are logged as their own lines in the same meal. A food added later joins the dish when it's a usual part of it (B3's list for sandwiches), each part of the dish has Remove (with an undo), and each separate line has Add to meal. *Live*
- **B7. Pictures only when sure:** a made meal shows a picture only when one clearly shows the same kind of dish with the same main part (a turkey sandwich for a turkey sandwich). Otherwise it shows none. *Live*

## Day analysis

A tap-to-open view shows how the day's food compares with the user's personal nutrient targets.

- **N1. Day analysis:** Today offers "Day details", opened with a tap. It shows calories, macros, fiber and key micronutrients against personal targets: DRIs (RDA, or AI where there is no RDA) for the user's age and sex, and Dietary Guidelines limits for sodium, saturated fat and added sugar. Each nutrient shows what's logged so far and what the rest of today's plan adds. It also lists each meal, planned and eaten, with its nutrients, then the day's totals; meal cards don't repeat micronutrients. Salt a recipe uses without an amount counts as about ⅛ tsp per serving (about 290 mg). Numbers come from ingredient and food data (P1); a nutrient a food doesn't report shows as partial data, not zero. Wording stays neutral (P6): below, near or above the target, never good or bad. *Live*

## Grocery list

The list covers only what still needs buying for the days selected.

- **G1. Selected days only,** and never past days. *Live*
- **G2. Today** includes only meals with nothing logged yet; eaten, skipped or "ate something else" all mean nothing to buy. *Live*
- **G3. A meal-prep batch** is bought once, for its cook day, and not at all once it's cooked; a skipped cook day doesn't count as cooked, and the meals its leftovers replaced come back (S10). *Live*
- **G4. Bought meals** add nothing to the list. *Live*
- **G5. Amounts** match the scaled batch amounts, sides included, shown in common package sizes (e.g., 1 lb ground turkey, a dozen eggs) next to the exact amount needed. Package sizes vary by store and region, so this will be refined later. A recipe with variations uses its default variation until the user picks one. *Live (package sizes: Proposed)*
- **G6. Pantry items** stay visible, shown pre-checked, never hidden. *Live*
- **G7. Pantry amounts:** each pantry item can carry an amount (e.g., about 500 g of rice left), and the grocery list subtracts it so only the shortfall is bought. Rice, pasta and other grains in the pantry mean dry, as bought, unless the user says cooked (leftovers). The grocery list turns recipes' cooked amounts into dry ones using the yield from USDA's dry and cooked entries (about 2.8× for white rice, 2.35× for pasta) and lists these foods as dry amounts to buy. Recipe pages use the same yield when they show a dry amount. Foods sold ready-cooked (microwave rice, canned beans) stay as sold on both. *Live*
- **G8. Pantry screen:** reached from the Grocery screen and from a Pantry section in Settings, it lists the foods on hand. Add foods takes a Describe it list, typed or spoken ("rice, about 500 g; a dozen eggs; olive oil"), split and matched with the food search (L3) with no AI call, shown as chips to confirm; amounts are optional (G7). Each item can be changed or removed, and the grocery list updates at once. *Live*

## Accounts and sync

Signing in links a device to the user's account so their data follows them between devices. Sync never loses data the user entered.

- **A1. Account data is never silently replaced.** A device with nothing to sync doesn't change the account. A device that hasn't been set up takes the account's data instead of starting over. When a device and the account both have data, the user chooses which to keep, and the replaced copy is downloaded first. A device that's out of date catches up before its changes are saved. *Live*

## Scenario log

Each scenario that shaped a rule, newest first; each becomes an automated test.

| ID | Date | Setup | What the app did | What it should do | Rules | Status |
| --- | --- | --- | --- | --- | --- | --- |
| S-001 | Nov 26 | About 2,263 kcal, losing weight, light breakfast, no lunch, one snack | Breakfast 650 kcal and 50 g protein; snack 71 kcal (one string cheese) | Breakfast about 22% of the day (about 490–510 kcal); snack 300–400 kcal, paired if needed; dinner the rest (about 1,370–1,450) | D3, D4, F5 | Live |
| S-002 | Nov 23 | 4-day meal-prep batch | Repeat limit could cut the batch short | The batch counts as one cook event | Q4 | Live |
| S-003 | Nov 23 | Breakfast skipped most days | Next best step offered dropping breakfast | Offer quicker, no-cook breakfasts first | Q6 | Live |
| S-004 | Nov 23 | 60 kg woman losing weight, about 1,558 kcal, one snack (about 156 kcal) | 11 of 23 snacks missed, since 10% is only 16 kcal | A snack fits within 100 kcal (F1) | F1 | Live |
| S-005 | Nov 23 | Frittata as a 600–800 kcal breakfast or lunch | Couldn't scale past 1.75×, so it fell short | Offer a whole-food side (e.g., berries + oats) | F2, F3 | Live |
| S-006 | Nov 23 | Seared chicken thighs at a small calorie target | Over target even at 0.5× (fatty cut) | Leave it to Swap or Keep; generation picks other meals | F2, F3 | Live |
| S-007 | Dec 15 | Lunch prep, 3 servings, cooked Monday | Weekly prep spread the portions across the week (e.g., Mon, Thu, Sun) | Monday lunch, then Tuesday and Wednesday lunch; the user can move them | S10 | Live |
| S-008 | Dec 15 | Manual meal prep, 7 portions, one person | Suggested 5 days; the other 2 portions had no day | Suggest at most 5 portions per person (cook day plus 4); more people eating it raise the limit | S10 | Live |
| S-009 | Dec 16 | Account created from an empty PC browser; real data on the phone | The PC saved blank sections that could later replace the phone's profile and settings | The empty PC doesn't link or upload; the phone uploads; the PC then downloads the phone's data | A1 | Live |
| S-010 | Dec 16 | PC tab left open and out of date while the phone saves changes | The PC's next edit saved its whole older section over the phone's newer changes | The PC catches up first and keeps both devices' changes | A1 | Live |
| S-011 | Dec 19 | Searching "eggs" to log breakfast | Candy eggs (Milky Way, Snickers) were listed first | Generic eggs first, with scrambled, fried and hard-boiled at the top; a brand search still shows the brand first | L3 | Live |
| S-012 | Dec 22 | Disliked Cottage Cheese Pudding on a planned breakfast | It stayed on breakfast on later days | Taken off today (if not eaten) and every future day, each replaced with another breakfast that fits, with an undo | Q3 | Live |
| S-013 | Dec 22 | User never generates meals from the calendar | Days without a plan stay empty | Opening the app on a day with no plan generates today automatically | D12 | Live |
| S-014 | Dec 22 | Turned lunch on in Settings (had breakfast and dinner only) | The change didn't stay, and the meal split didn't show lunch | Saved right away; the split shows lunch at once; lunch is added from today on and the other meals re-size | D13 | Live |
| S-015 | Dec 22 | 5:40 pm, nothing logged today | Breakfast and lunch still showed as normal, unmarked meals | Leave them as planned until the user marks them; nothing is assumed or greyed out (decided Dec 22) | D11 | Live |
| S-016 | Dec 23 | Described "2 kodiak protein waffles" | Only generic waffles were offered | Kodiak Cakes waffles matched first, at their serving size; generic only if no brand match | L3, L10 | Live |
| S-017 | Dec 23 | Described 2 kodiak waffles, then wanted to add a glass of milk and a kodiak muffin | Describe it couldn't be used again on the same page | Each description adds to the same list; describing all three at once gives the same list | L10 | Live |
| S-018 | Dec 23 | Described "2 sushi rolls" | Choices came to about 100 kcal, about 2 pieces | 2 whole rolls (about 8 pieces each, about 500 kcal for a California roll), marked to check | L10 | Live |
| S-019 | Dec 24 | Breakfast logged as eaten (Blueberry Oat Soft…) | The card showed 0 kcal and 0 g protein, and a light-breakfast note moved 20 kcal to the eaten breakfast | The card shows the kcal and protein logged; nothing moves to a meal already eaten | L1, D4 | Live |
| S-020 | Dec 27 | Logged pizza slices and milk | Day details showed no sodium or saturated fat | Each logged food carries its full nutrients from its source; a nutrient the source lacks shows as partial data, never 0 | N1, P1 | Live |
| S-021 | Dec 30 | Described a poke bowl with some of its chopped vegetables | It logged a whole onion | Each listed part is sized as its share of one bowl, marked to check | L10 | Live |
| S-022 | Dec 31 | Searched "42 gram protein shake" | Options were about 50 kcal (42 g of shake) | Shakes with about 42 g of protein, one bottle; nothing under about 170 kcal | L10 | Live |
| S-023 | Dec 31 | Described a large, greasy grilled chicken panini from an airport restaurant | Options were home-style paninis from 3 to 350 kcal | Restaurant entries first, scaled up for large, fat added for greasy; impossible matches dropped | F6, L10 | Live |
| S-024 | Dec 31 | Only dinner left, 926 kcal left for the day | "Re-balance the rest of today? Your open meals get about 510 kcal smaller" | Names the meal and the change in one plain line, e.g. "Only dinner left. Make it bigger? Dinner: 650 → 926 kcal" | P8 | Live |
| S-025 | Jan 1 | Searched "smoked salmon bagel" | Only plain bagels were offered | A combined entry if USDA has one; otherwise "Build it: Bagel + Smoked salmon + Cream cheese" at typical amounts, marked to check | L10 | Live |
| S-026 | Jan 1 | Wanted to save a smoked salmon bagel with cream cheese for quick logging | Saving it as a recipe would let it be planned | Saved as "For tracking only": offered first when logging, never planned | L9 | Live |
| S-027 | Jan 1 | Described "bbq chicken restaurant sandwich with avocado, veggies, and bread that was buttered" | Only rotisserie chicken offered; 1 avocado slice; rye, naan or puri for the bread; a long list with no way to collapse | Distinct chicken choices with BBQ sauce; 3 avocado slices; 2 slices sandwich bread plus 1 tbsp butter; veggies at sandwich amounts; short list with More and collapse | B1–B5, F6 | Live |

## Open questions


Decided Nov 28: meal ceiling is 60% of the daily target, remembered per meal setup, with a recheck if the meal rises more than 10 percentage points; calorie floor of 1,200 kcal (women) or 1,500 (men); a one-day skip offers to move calories rather than moving them; P5 narrowed to settings and preferences; fit margin 100 kcal for now; using data to improve the tool is built with accounts; no snack protein minimum, with protein-first snacks preferred; a Large meal's extra comes from the other main meals first; free additions capped at about 100 kcal per meal.

## Later rule sets

These topics will get their own rules; until then, the rule named in the table stays as it is.

| Topic | Covered for now by | What comes later |
| --- | --- | --- |
| Questionnaire and check-in design | Q1, Q2 | Built together: simple first, more depth based on answers |
| Budget | Q5 | Better cost estimates and budget preferences |
| Generic foods and household portions | L3 | More portion layers for convenience |
| Grocery package sizes | G5 | Sizes by region and shopping habits |
| Workout Planner coordination | — | Its questionnaire asks whether the user uses both apps; tracking (e.g., training days) is then coordinated |
