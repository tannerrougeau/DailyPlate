import { useEffect, useId, useImperativeHandle, useMemo, useRef, useState, type ReactNode, type Ref, type RefObject } from "react";
import { Mic, Square, X } from "lucide-react";
import { BuildRow, FoodResults, FoodSearchPanel, LabelEntry } from "@/components/FoodSearchPanel";
import { DESCRIBE_MAX_CHARS, type DescribedFood } from "@/server/describe/types";
import { useAppStore } from "@/store/useAppStore";
import type { DailyTargets, LogMeal, MealSlotId, Recipe } from "@/types";
import { addedMealEntry, eatenFoods, eatenFromPot, linesTotal, ownLineEntries, recipeFromAddedMeal, type AddedLine } from "@/utils/addedMeal";
import { BOX_SEARCH_DELAY_MS, boxMatches, boxQuery } from "@/utils/boxSearch";
import { DESCRIBE_MESSAGES, describeMeal } from "@/utils/describeClient";
import type { KeptFood, ReopenedMeal } from "@/utils/eatenMeal";
import { meatSizes, usualOunces } from "@/utils/meatSizes";
import { dishMealName, isSandwichDish, isUsualPart, isWholeDish, nameAfterPick, splitMeal, type Dish, type NamedFood } from "@/utils/describedDish";
import { addedSauce, distinctChoices, isNamedBread, knownPortions, type FoodChoice } from "@/utils/everydayForms";
import { sizeParts } from "@/utils/dishParts";
import { shortName } from "@/utils/foodName";
import { describedOutcome, describedQueries, describedQuery, mergeResults, readyFirst, refineDescribed, type CheckedFood } from "@/utils/describeMatch";
import { fetchDetails, fetchPortions, fitLine, needsNutrients, searchFoods, withNutrients, type FoodSearchOutcome } from "@/utils/foodSearch";
import type { FoodItem } from "@/utils/foodTypes";
import { foodLogFromRecipe } from "@/utils/mealTracking";
import { addedFat, DISH_SIZES, saysRestaurant } from "@/utils/restaurant";
import { HOME_OIL_CHOICES, OIL_NOTE, type HomeOil } from "@/utils/cookingOil";
import {
  addedFatLine,
  addPortions,
  asksCookingFat,
  changeUnit,
  chooseSize,
  cookingFatLine,
  editedLine,
  isAddedFat,
  isFarTooSmall,
  mealName,
  newLine,
  recentFoods,
  savedFood,
  scannedLine,
  sizedLine,
  sliceSizes,
  withPortions,
  type BuilderLine,
  type WantedAmount,
} from "@/utils/mealBuilder";
import { itemQuery, portionLabel, unsureNotIncluded } from "@/utils/scan/scanFlow";
import { asSandwichPart, BREAD_FOOD, buildFoods, offeredBuild, type Build } from "@/utils/sandwich";
import { isBoughtMeal } from "@/utils/boughtMeals";
import { PlaceField, UpdateQuestion } from "@/components/SaveQuestions";
import { SaveChoices } from "@/components/SaveChoices";
import { namedFrom, recentPlaces, splitPlace, withPlace } from "@/utils/mealPlace";
import { findSavedCopy, updateSavedCopy } from "@/utils/savedCopy";
import { matchingSavedMeals, sameName, savedMealEntry, savedMeals, takeSavedMeal, tracksByDefault, type SavedMeal } from "@/utils/savedMeals";
import { keepInPlace } from "@/utils/scrollAnchor";
import { recentSnacks, SNACK_FOOD } from "@/utils/snackItems";
import { KEYBOARD_MIC_HINT, listen, speechRecognizer, withSpoken, type Listening } from "@/utils/speech";

export type Row =
  /** from: what was described, and the other foods it could be (B1). */
  | { kind: "food"; key: string; line: BuilderLine; from?: Described; kept?: Omit<KeptFood, "line"> }
  /** A described food without a sure match: results null while searching. */
  | { kind: "unsure"; key: string; item: CheckedFood; dishKey: string; results: FoodItem[] | null; searching: boolean; build?: Build | null; dish?: Dish };

/** dish: the one it's a part of (B6). picked: from the choices. called: its name since then. */
type Described = { item: CheckedFood; dishKey: string; results: FoodItem[]; dish?: Dish; picked?: boolean; called?: string };

/** Lets the sheet's scan add its foods to the list. */
export type FoodListHandle = { addScanned: (foods: AddedLine[]) => void; hasFoods: () => boolean };

/**
 * L9: one list of foods with amounts, logged together as one meal and optionally saved as a recipe.
 * Describe it comes first. Once there are foods, the list takes its place and a compact "Anything else?" stays
 * above the total, so more can always be added (L10). Smaller options follow: `scan`, label entry, recent foods,
 * `otherWays`, and search last. `snack` ("Add snack") has its own recent items and custom entry in `otherWays`.
 * `oneBox` (Swap): Describe it is the food search too, so there is no separate one.
 * recipe mode ("Create a new recipe") asks for a name and servings and saves first.
 */
export function MealBuilder({
  mode = "log",
  dateKey,
  slot,
  target,
  forLabel,
  onLog,
  onRecipeSaved,
  readyToType,
  scan,
  otherWays,
  below,
  snack,
  oneBox,
  reopened,
  ref,
}: {
  mode?: "log" | "recipe";
  dateKey: string;
  /** undefined = an extra meal on the day. */
  slot: MealSlotId | undefined;
  target?: Pick<DailyTargets, "calories" | "protein"> | null;
  forLabel?: string;
  onLog: LogMeal;
  /** recipe mode, "Save only". */
  onRecipeSaved?: (recipe: Recipe) => void;
  /** Put the cursor in Describe it when the sheet opens. */
  readyToType?: boolean;
  /** The sheet's Scan button, first of the smaller options. */
  scan?: ReactNode;
  /** The sheet's own other options, above search. They can add to the list, and know if it has foods. */
  otherWays?: (list: { hasFoods: boolean; addFood: (food: FoodItem) => void }) => ReactNode;
  /** Shown under everything while the list is empty, so leaving for it never loses foods (Swap's recipes). */
  below?: ReactNode;
  /** "Add snack". */
  snack?: boolean;
  /** Typing a food in Describe it shows matches to tap, in place of the search at the end (Swap). */
  oneBox?: boolean;
  /** L11: an eaten meal, opened to change what was logged. */
  reopened?: ReopenedMeal;
  ref?: Ref<FoodListHandle>;
}) {
  const myFoods = useAppStore((s) => s.myFoods);
  const saveMyFood = useAppStore((s) => s.saveMyFood);
  const addUserRecipe = useAppStore((s) => s.addUserRecipe);
  const userRecipes = useAppStore((s) => s.userRecipes);
  const savedSnacks = useAppStore((s) => s.savedSnacks);
  const saveTrackingMeal = useAppStore((s) => s.saveTrackingMeal);
  const bought = useAppStore((s) => slot != null && isBoughtMeal(s.userProfile, s.slotSourceOverrides, dateKey, slot));
  /** L9: tracking-only meals, for logging only. */
  const meals = useMemo(() => (mode === "log" ? savedMeals(savedSnacks) : []), [mode, savedSnacks]);
  const [allRows, setRows] = useState<Row[]>(() => (reopened?.foods ?? []).map(({ line, ...kept }, i): Row => {
    const key = `row0.kept${i}`;
    return { kind: "food", key, line: toFill({ ...scannedLine(key, line), scanned: false }), kept };
  }));
  /** Removed foods by their row, each with its removal's number. They stay in allRows, so Undo puts them back in place. */
  const [gone, setGone] = useState<Record<string, number>>({});
  const [lastRemoved, setLastRemoved] = useState<{ id: number; name: string } | null>(null);
  const rows = useMemo(() => allRows.filter((r) => !(r.key in gone)), [allRows, gone]);
  const [name, setName] = useState(reopened?.name ?? "");
  const [nameTyped, setNameTyped] = useState(Boolean(reopened?.name));
  const [made, setMade] = useState(1);
  // L9 offers to save it; off until the user ticks it.
  const [saveRecipe, setSaveRecipe] = useState(false);
  /** "My recipe" or "Restaurant" (for tracking only); null until the user picks, then the default follows the foods. */
  const [trackChoice, setTrackChoice] = useState<boolean | null>(null);
  /** Where a restaurant's meal is from, for its name (B6). */
  const [from, setFrom] = useState<string | null>(null);
  /** The saved meal's name the user said Update for. */
  const [updateFor, setUpdateFor] = useState<string | null>(null);
  const [saidRestaurant, setSaidRestaurant] = useState(false);
  const [searchKey, setSearchKey] = useState(0);
  const [labelOpen, setLabelOpen] = useState(false);
  const [recentOpen, setRecentOpen] = useState(false);
  const [cookingFat, setCookingFat] = useState<HomeOil>("none");
  const describe = useDescribe(
    (foods, text) => void addDescribed(foods, text),
    (text) => {
      // L9: a saved meal named in full is used as saved; only the rest is looked up.
      const named = takeSavedMeal(text, meals);
      if (named) addMealFoods(named.meal);
      return named ? named.rest : text;
    },
  );
  const boxed = useBoxMatches(describe.text, Boolean(oneBox) && !describe.busy && !describe.listening);
  const nextKey = useRef(0);
  /** Foods that come in together share a batch, so the ones added later can be told apart (B6). */
  const nextBatch = useRef(reopened ? 1 : 0);
  const newBatch = () => nextBatch.current++;
  const newKey = (batch: number) => `row${batch}.${nextKey.current++}`;
  /** Separate lines the user added to the dish. */
  const [joined, setJoined] = useState<string[]>([]);
  const listRef = useRef<HTMLUListElement>(null);
  /** The first and last rows just added. */
  const [show, setShow] = useState<[string, string] | null>(null);
  /** The dish in the list, for foods described after it. */
  const dishNow = useRef<Dish | null>(null);
  /** The same as saidRestaurant, for foods sized before the next render. */
  const atRestaurant = useRef(false);
  useEffect(() => fillIn(rows.flatMap((r) => (r.kind === "food" && r.kept ? [r.line] : []))), []);

  // Added foods are there to be checked, so bring them into view, moving no further than needed so that
  // Describe it stays at hand for the next foods.
  useEffect(() => {
    if (!show) return;
    for (const key of [show[1], show[0]]) {
      listRef.current?.children[rows.findIndex((r) => r.key === key)]?.scrollIntoView({ block: "nearest" });
    }
    setShow(null);
  }, [show, rows]);

  const updateLine = (key: string, change: (line: BuilderLine) => BuilderLine) =>
    setRows((rs) => rs.map((r) => (r.key === key && r.kind === "food" ? { ...r, line: change(r.line) } : r)));
  /** Fat added for a food goes with it. */
  const fatKey = (key: string) => `${key}-fat`;
  /** So does the sauce of "BBQ chicken" (B5). */
  const sauceKey = (key: string) => `${key}-sauce`;
  const nextRemoval = useRef(1);
  function remove(key: string, name: string) {
    const id = nextRemoval.current++;
    setGone((g) => ({ ...Object.fromEntries([key, fatKey(key), sauceKey(key)].filter((k) => !(k in g)).map((k) => [k, id])), ...g }));
    setLastRemoved({ id, name });
  }
  function undoRemove(id: number) {
    setGone((g) => Object.fromEntries(Object.entries(g).filter(([, n]) => n !== id)));
    setLastRemoved(null);
  }

  /** A described food in its row, with the fat its restaurant or "greasy" adds as a row of its own (F6). */
  function placeDescribed(key: string, food: FoodItem, from: Described) {
    const { item, dishKey } = from;
    void place(key, food, wantedOf(item), from);
    // Another choice may have its own sauce, or none (B5).
    setRows((rs) => rs.filter((r) => r.key !== sauceKey(key)));
    const sauce = addedSauce(item, food);
    if (sauce) {
      const note = `Added because you said ${item.name.replace(/\b(bbq|barbecue)\b/i, "BBQ")}.`;
      void place(sauceKey(key), sauce.food, { amount: sauce.tbsp, unit: "tbsp", grams: sauce.grams, typical: true, size: item.size }, undefined, { after: key, note });
    }
    const extra = addedFat(item, food);
    if (!extra) return;
    // The parts of one dish share one allowance.
    const row = addedFatLine(fatKey(item.part ? dishKey : key), extra.tbsp, extra.why === "restaurant" ? OIL_NOTE : `Added because you said ${extra.why === "fried" ? "fried" : "greasy or buttery"}.`);
    setRows((rs) => {
      if (rs.some((r) => r.key === row.key)) return rs;
      const at = rs.findIndex((r) => r.key === key);
      return at < 0 ? rs : [...rs.slice(0, at + 1), { kind: "food", key: row.key, line: row }, ...rs.slice(at + 1)];
    });
  }

  /** Put a food in the row `key` (replacing an unsure one) and fetch its USDA portions, and its nutrients if it was saved without them. */
  async function place(key: string, food: FoodItem, described: WantedAmount | null, from?: Described, put?: { after: string; note: string }) {
    const added = { ...newLine(key, food, described), ...(put ? { note: put.note } : {}) };
    const line = needsNutrients(added.food) ? { ...added, filling: true } : added;
    const row: Row = { kind: "food", key, line, ...(from ? { from } : {}) };
    setRows((rs) => {
      if (rs.some((r) => r.key === key)) return rs.map((r) => (r.key === key ? row : r));
      return put ? rs.flatMap((r) => (r.key === put.after ? [r, row] : [r])) : [...rs, row];
    });
    if (!line.loading && !line.filling) return;
    const details = await fetchDetails(line.food);
    updateLine(key, (l) => {
      const filled = { ...l, filling: false, food: withNutrients(l.food, details) };
      return l.loading ? withPortions(filled, knownPortions(line.food) ?? details.portions) : filled;
    });
  }

  function addFood(food: FoodItem) {
    const key = newKey(newBatch());
    void place(key, food, null);
    // Search and Recent foods sit below the list, so bring the new row into view.
    setShow([key, key]);
    setSearchKey((k) => k + 1);
    setLabelOpen(false);
  }

  /** Foods checked in a scan join the list with the amounts confirmed there. */
  function addScanned(foods: AddedLine[]) {
    const batch = newBatch();
    addLines(foods.map((f) => scannedLine(newKey(batch), f)));
  }

  /** Rows that already have their amounts; their unit menus and any missing nutrients fill in after. */
  function addLines(ready: BuilderLine[]) {
    const lines = ready.map(toFill);
    if (lines.length === 0) return;
    setRows((rs) => [...rs, ...lines.map((line): Row => ({ kind: "food", key: line.key, line }))]);
    setShow([lines[0]!.key, lines.at(-1)!.key]);
    fillIn(lines);
  }
  function fillIn(lines: BuilderLine[]) {
    for (const { key, food, filling } of lines) {
      if (!food.generic && !filling) continue;
      void fetchDetails(food).then((details) =>
        updateLine(key, (l) => {
          const filled = { ...l, filling: false, food: withNutrients(l.food, details) };
          return food.generic ? addPortions(filled, details.portions) : filled;
        }),
      );
    }
  }
  /** A saved meal's foods join the list with their saved amounts. */
  function addMealFoods({ meal }: SavedMeal) {
    const batch = newBatch();
    addLines(meal.lines.map((l) => ({ ...scannedLine(newKey(batch), l), scanned: false })));
  }

  /** Tapping a saved meal logs it, unless there are other foods in the list or in the box to log with it. */
  function pickMeal(meal: SavedMeal, rest = "") {
    if (rows.length === 0 && rest === "") onLog(savedMealEntry(dateKey, slot, meal));
    else addMealFoods(meal);
  }
  useImperativeHandle(ref, () => ({ addScanned, hasFoods: () => rows.length > 0 }));

  async function addDescribed(split: DescribedFood[], text: string) {
    if (saysRestaurant(text)) {
      setSaidRestaurant(true);
      atRestaurant.current = true;
    }
    const items = refineDescribed(text, split);
    // B2: a tomato added to a sandwich is a sandwich's tomato, not a whole one.
    const to = dishNow.current;
    const sized = (item: CheckedFood): CheckedFood[] => {
      if (!to || item.dish || item.split || item.brand || isWholeDish(item.name) || !isUsualPart(item.name, to)) return [item];
      if (isSandwichDish(to)) return asSandwichPart(item, false);
      const share = item.amount == null ? sizeParts([item])[0] : null;
      return [share ? { ...item, ...share } : item];
    };
    await addItems(items.flatMap(sized));
  }

  /** Foods to look up, added to the list, or in place of the row `replace` (a sandwich's parts). */
  async function addItems(items: CheckedFood[], replace?: string) {
    const batch = replace ? batchOf(replace) : newBatch();
    const added = items.map((item) => ({ key: newKey(batch), item: { ...item, usual: usualOunces(item, atRestaurant.current) } }));
    const dishKey = added.find((a) => a.item.part)?.key ?? "";
    const dishOf = (item: CheckedFood, key: string): Dish | undefined =>
      item.dish ? { id: added[0]!.key, name: item.dish } : isWholeDish(item.name) ? { id: key, name: item.name, whole: true } : undefined;
    if (added.length > 0) setShow([added[0]!.key, added.at(-1)!.key]);
    const placed = added.map(({ key, item }): Row => ({ kind: "unsure", key, item, dishKey, results: null, searching: false, dish: dishOf(item, key) }));
    // Always added to the list, never replacing it. A row removed meanwhile stays removed.
    // The parts of a food removed meanwhile are removed with it, and come back with it.
    if (replace) setGone((g) => (replace in g ? { ...g, ...Object.fromEntries(placed.map((r) => [r.key, g[replace]!])) } : g));
    setRows((rs) => (replace ? rs.flatMap((r) => (r.key === replace ? placed : [r])) : [...rs, ...placed]));
    await Promise.all(
      added.map(async ({ key, item }) => {
        const out = mergeResults(await Promise.all(describedQueries(item).map((q) => searchFoods(q, { myFoods, brand: item.brand }))));
        const found = describedOutcome(item, out);
        if (found.kind === "match") placeDescribed(key, found.food, { item, dishKey, results: readyFirst(item, [...out.local, ...out.remote]), dish: dishOf(item, key) });
        else if (found.kind === "build") await addItems(found.foods, key);
        else {
          const { results, build } = found;
          setRows((rs) => rs.map((r) => (r.key === key && r.kind === "unsure" ? { ...r, results, build, searching: results.length === 0 } : r)));
        }
      }),
    );
  }

  /** "Build it" in the search: its parts join the list. */
  function addBuild(build: Build) {
    void addItems(buildFoods(build));
    setSearchKey((k) => k + 1);
  }

  const foodRows = rows.flatMap((r) => (r.kind === "food" ? [r.line] : []));
  const sized = foodRows.map((line) => ({ line, food: sizedLine(line) }));
  const foodLines: AddedLine[] = sized.flatMap((s) => (s.food ? [s.food] : []));
  // L9: what a home-cooked meal was cooked with, when no fat was named. A restaurant's is added as a row (F6).
  const asksFat = !saidRestaurant && asksCookingFat(fatFoods(rows));
  const fatLine = asksFat ? cookingFatLine(cookingFat) : null;
  const lines: AddedLine[] = fatLine ? [...foodLines, fatLine] : foodLines;
  const busy = foodRows.some((l) => l.loading || l.filling) || rows.some((r) => r.kind === "unsure" && r.results === null);
  const left = rows.length - foodLines.length;
  const total = eatenFromPot(lines, made, 1);
  // B6: a dish described with its parts is one meal with a name of its own. Other foods are lines of their own.
  const named = namedFoods(rows, joined);
  const split = mode === "log" ? splitRows(allRows, rows, joined) : null;
  const linesOf = (group: number[]) =>
    group.flatMap((i) => {
      const r = rows[i]!;
      return (r.kind === "food" && sizedLine(r.line)) || [];
    });
  const dish = split && (busy || linesOf(split.meal).length > 0) ? split : null;
  const isDish = dish != null;
  dishNow.current = split?.dish ?? null;
  const groups = dish ? [dish.meal, ...dish.others] : [];
  // The oil belongs to the food it cooked: the dish's, if it has one.
  const oiled = fatLine ? Math.max(0, groups.findIndex((g) => asksCookingFat(fatFoods(g.map((i) => rows[i]!))))) : -1;
  const [dishLines = [], ...otherLines] = groups.map((g, i) => (i === oiled ? [...linesOf(g), fatLine!] : linesOf(g)));
  const mealLines = isDish ? dishLines : lines;
  const mealTotal = isDish ? linesTotal(mealLines) : total;
  const others = otherLines.flatMap((lines, i) => {
    if (lines.length === 0) return [];
    const foods = dish!.others[i]!.map((n) => named[n]!);
    return [{ name: foods.some((f) => f.dish) ? dishMealName(foods, foods.find((f) => f.dish)!.dish!) : shortName(lines[0]!.food.name), lines }];
  });
  const ownName = dish ? dishMealName(dish.meal.map((i) => named[i]!), dish.dish) : mealName("", lines);
  const suggested = ownName && withPlace(ownName, reopened?.place ?? "");
  const loggedName = name.trim() || suggested;
  const canSave =
    foodLines.length > 0 && !busy && (mode === "log" || name.trim() !== "");

  /** The name, as typed or suggested. Cleared, it's the suggested one again. */
  const nameField = (
    <input
      value={nameTyped ? name : isDish ? suggested : name}
      onChange={(e) => {
        setNameTyped(true);
        setName(e.target.value);
      }}
      onBlur={() => {
        if (name.trim() === "") setNameTyped(false);
      }}
      placeholder={suggested || "Name"}
      aria-label={isDish ? "Meal name" : "Name (optional)"}
      className={`min-h-[44px] w-full rounded-xl border border-slate-200 px-3 text-base ${isDish ? "font-semibold text-slate-900" : ""}`}
    />
  );

  const trackOnly = trackChoice ?? tracksByDefault({ bought, restaurant: saidRestaurant, name, foods: isDish ? mealLines.map((l) => l.food) : foodRows.map((l) => l.food) });

  const restaurant = from ?? (splitPlace(loggedName).place || (recentPlaces(savedSnacks)[0] ?? ""));
  /** What it's saved and logged as. A saved meal with that name changes only when the user says Update. */
  const savedName = trackOnly ? namedFrom(loggedName, restaurant) : loggedName;
  const mealEaten = mealLines.length > 0 ? linesTotal(mealLines) : null;
  const alreadySaved = saveRecipe && !busy && mealEaten ? findSavedCopy(savedName, { ...mealEaten, foods: eatenFoods(mealLines, 1, 1) }, savedSnacks, userRecipes) : null;

  /** Whether this food can go: a dish, or an eaten meal, keeps its last one. */
  function canRemove(i: number): boolean {
    const own = (list: number[]) => list.filter((n) => !named[n]!.extra).length;
    if (named[i]!.extra) return true;
    return dish?.meal.includes(i) ? own(dish.meal) > 1 : dish != null || !reopened || own([...rows.keys()]) > 1;
  }
  /** B6: Remove on each part of the dish, Add to meal on each separate line. */
  function partButton(i: number): ReactNode {
    if (!dish) return null;
    const isIn = dish.meal.includes(i);
    if (isIn ? !canRemove(i) : named[i]!.extra) return null;
    const { key } = rows[i]!;
    return (
      <button
        type="button"
        onClick={(e) => keepInPlace(e.currentTarget, () => (isIn ? remove(key, rowName(rows[i]!)) : setJoined((j) => [...j, named[i]!.group])))}
        className="mt-1 block min-h-[40px] text-sm font-semibold text-[#2563EB]"
      >
        {isIn ? "Remove" : "Add to meal"}
      </button>
    );
  }

  function makeRecipe(): Recipe {
    const recipe = recipeFromAddedMeal({
      name: loggedName,
      slot: slot ?? "dinner",
      lines: mealLines,
      made,
      nextNumber: 10_000 + userRecipes.length + 1,
    });
    addUserRecipe(recipe);
    return recipe;
  }

  /** My foods is newest first, so save in reverse to keep the list's order in the chips. */
  function rememberFoods() {
    for (const { line } of [...sized].reverse()) {
      // What was logged before isn't new.
      if (reopened && batchOf(line.key) === 0) continue;
      const food = savedFood(line);
      // Snack items have their own lists.
      if (food && !food.id.startsWith(SNACK_FOOD) && !isAddedFat(food)) saveMyFood(food);
    }
  }

  function log() {
    if (!canSave) return;
    rememberFoods();
    if (alreadySaved) {
      if (!alreadySaved.same && updateFor === savedName) updateSavedCopy(alreadySaved.copy, mealLines, { saveTrackingMeal, addUserRecipe });
    } else if (saveRecipe && trackOnly) saveTrackingMeal({ name: savedName, slot: slot ?? "dinner", lines: mealLines });
    else if (saveRecipe) makeRecipe();
    // The oil or butter isn't kept in My foods; it's part of this meal only.
    const entry = addedMealEntry({ dateKey, slot, name: saveRecipe ? savedName : loggedName, lines: mealLines, made: 1, ate: 1, source: foodRows.some((l) => l.scanned) ? "scan" : "manual" });
    onLog(entry, ownLineEntries(dateKey, slot, others, entry.loggedAt));
  }

  function saveNewRecipe(andLog: boolean) {
    if (!canSave) return;
    rememberFoods();
    const recipe = makeRecipe();
    if (andLog) onLog(foodLogFromRecipe(dateKey, slot ?? "dinner", recipe));
    else onRecipeSaved?.(recipe);
  }

  const recent = recentFoods(myFoods);
  const mealRows = (typed: string, restOf: (meal: SavedMeal) => string, after?: (rest: string) => void) => (
    <SavedMealRows
      meals={matchingSavedMeals(typed, meals)}
      adds={(meal) => rows.length > 0 || restOf(meal) !== ""}
      onPick={(meal) => {
        const rest = restOf(meal);
        pickMeal(meal, rest);
        after?.(rest);
      }}
    />
  );
  /** What the description has besides the meal: "… and a coffee". */
  const restOfBox = (meal: SavedMeal) => takeSavedMeal(describe.text, [meal])?.rest ?? "";
  const matches = (
    <>
      {!describe.busy && mealRows(describe.text, restOfBox, describe.edit)}
      {boxed && (
        <BoxMatches
          {...boxed}
          onPick={(food) => {
            describe.edit("");
            addFood(food);
          }}
          onBuild={(build) => {
            describe.edit("");
            addBuild(build);
          }}
        />
      )}
    </>
  );
  const notIncluded = unsureNotIncluded(left);
  const removedNote = lastRemoved && (
    <p role="status" className="mb-2 flex items-center justify-between gap-3 rounded-xl bg-slate-100 pl-3 text-sm text-slate-700">
      <span className="min-w-0 break-words py-2">Removed {lastRemoved.name}</span>
      <button type="button" onClick={() => undoRemove(lastRemoved.id)} className="min-h-[40px] shrink-0 px-3 font-semibold text-[#2563EB]">
        Undo
      </button>
    </p>
  );

  return (
    <div className="space-y-3">
      {mode === "recipe" && (
        <label className="block text-sm font-medium text-slate-700">
          Recipe name
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Salmon and eggs"
            className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-200 px-3 text-base"
          />
        </label>
      )}

      {reopened && (mealEaten || busy) && (
        <SaveChoices log={{ ...mealEaten, foods: eatenFoods(mealLines, 1, 1), loggedAt: reopened.loggedAt }} name={loggedName} slot={slot} lines={() => mealLines} busy={busy || !mealEaten} />
      )}
      {rows.length === 0 && removedNote}
      {rows.length === 0 && <DescribeBox describe={describe} readyToType={readyToType && nextKey.current === 0} matches={matches} oneBox={oneBox} />}
      {isDish && (
        <section aria-label="Your meal" className="rounded-2xl border border-[#2563EB] bg-blue-50/40 p-3">
          <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Your meal</p>
          {nameField}
          <p className="mt-2 text-sm font-semibold tabular-nums text-slate-900">
            {busy ? "Adding up its parts…" : `${Math.round(mealTotal.calories)} kcal · ${Math.round(mealTotal.protein)} g protein`}
          </p>
          {!busy && (
            <p className="text-xs tabular-nums text-slate-600">
              {Math.round(mealTotal.carbs)} g carbs · {Math.round(mealTotal.fat)} g fat
              {mealLines.length > 1 && ` · ${mealLines.length} parts, listed below`}
            </p>
          )}
          {!busy && others.length > 0 && (
            <p className="mt-2 border-t border-blue-100 pt-2 text-xs text-slate-600">
              On {others.length > 1 ? "their own lines" : "its own line"} in the same meal:{" "}
              {others.map((o) => `${o.name} (${Math.round(linesTotal(o.lines).calories)} kcal)`).join(", ")}
            </p>
          )}
        </section>
      )}
      {rows.length > 0 && (
        <ul ref={listRef} className="space-y-2" aria-label="Foods in this meal">
          {rows.map((r, i) =>
            r.kind === "food" ? (
              <FoodRow
                key={r.key}
                line={r.line}
                onChange={(change) => updateLine(r.key, change)}
                // A part of the dish has Remove below it.
                onRemove={dish?.meal.includes(i) || !canRemove(i) ? undefined : () => remove(r.key, rowName(r))}
                choices={
                  <>
                    {r.from && hasSliceSizes(r.from, r.line) && <SliceSizes line={r.line} onChange={(change) => updateLine(r.key, change)} />}
                    {r.from && !(isNamedBread(r.from.item.name) && hasSliceSizes(r.from, r.line)) && (
                      <Choices item={r.from.item} results={r.from.results} chosen={r.line.food} onPick={(f, label) => placeDescribed(r.key, f, { ...asEdited(r.from!, r.line), picked: true, called: nameAfterPick(r.from!.item.name, f.name, label) })} />
                    )}
                    {partButton(i)}
                  </>
                }
              />
            ) : (
              <UnsureRow
                key={r.key}
                item={r.item}
                results={r.results}
                build={r.build ?? null}
                onBuild={(build) => void addItems(buildFoods(build, r.item), r.key)}
                searching={r.searching}
                onSearch={() => setRows((rs) => rs.map((x) => (x.key === r.key && x.kind === "unsure" ? { ...x, searching: !x.searching } : x)))}
                onPick={(f) => placeDescribed(r.key, f, { item: r.item, dishKey: r.dishKey, results: r.results ?? [], dish: r.dish })}
                onRemove={() => remove(r.key, rowName(r))}
              />
            ),
          )}
        </ul>
      )}

      {asksFat && <CookedWith value={cookingFat} onChange={setCookingFat} />}

      {scan}
      {!snack && <LabelEntry open={labelOpen} onToggle={() => setLabelOpen((o) => !o)} onPick={addFood} className="min-h-[40px] text-sm" />}
      {!snack && recent.length + meals.length > 0 && (
        <div>
          <button
            type="button"
            onClick={(e) => keepInPlace(e.currentTarget, () => setRecentOpen((o) => !o))}
            aria-expanded={recentOpen}
            className="min-h-[40px] text-sm font-semibold text-[#2563EB]"
          >
            {recentOpen ? "Hide recent foods" : "Recent foods"}
          </button>
          {recentOpen && (
            <div className="mt-1 flex flex-wrap gap-1.5">
              {meals.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => pickMeal(m)}
                  className="min-h-[40px] max-w-full rounded-2xl border border-[#2563EB] px-3 py-1.5 text-left text-sm font-medium text-[#2563EB] hover:bg-blue-50"
                >
                  {rows.length > 0 ? `+ ${m.name}` : `Log ${m.name}`} · {m.calories} kcal
                </button>
              ))}
              {recent.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => addFood(f)}
                  className="min-h-[40px] max-w-full rounded-2xl border border-slate-200 px-3 py-1.5 text-left text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  + {shortName(f.name)}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {otherWays?.({ hasFoods: rows.length > 0, addFood })}
      {!oneBox && <FoodSearchPanel key={searchKey} onPick={addFood} onBuild={addBuild} secondary noLabel={!snack} first={(q) => mealRows(q, () => "", () => setSearchKey((k) => k + 1))} />}
      {rows.length === 0 && below}

      {rows.length > 0 && (
        <>
          {mode === "recipe" && (
            <Stepper label="This made" value={made} onChange={setMade} min={1} suffix={made === 1 ? "serving" : "servings"} />
          )}
          {mode === "log" && (
            <>
              {/* A meal that's opened has its save buttons at the top. */}
              {!reopened && (
                <label className="flex min-h-[40px] items-center gap-2 text-sm text-slate-700">
                  <input type="checkbox" checked={saveRecipe} onChange={(e) => setSaveRecipe(e.target.checked)} />
                  Save this meal
                </label>
              )}
              {saveRecipe && <PlanOrTrack trackOnly={trackOnly} onChange={setTrackChoice} />}
              {saveRecipe && trackOnly && <PlaceField value={restaurant} onChange={setFrom} />}
              {alreadySaved && !alreadySaved.same && <UpdateQuestion update={updateFor === savedName} onChoose={(update) => setUpdateFor(update ? savedName : null)} />}
              {!isDish && nameField}
            </>
          )}

          <div className="sticky bottom-0 -mx-4 border-t border-slate-100 bg-white px-4 py-3">
            {removedNote}
            <MoreBox describe={describe} matches={matches} />
            <p className="mt-2 text-sm font-semibold tabular-nums text-slate-900">
              {Math.round(total.calories)} kcal · {Math.round(total.protein)} g protein
              {mode === "recipe" && <span className="font-normal text-slate-500"> per serving</span>}
            </p>
            {mode === "log" && target && lines.length > 0 && !busy && (
              <p className="mt-0.5 text-xs leading-relaxed text-slate-600">{fitLine(total, target, forLabel ?? "")}</p>
            )}
            {!busy && notIncluded && (
              <p role="status" className="mt-0.5 text-xs text-amber-800">
                {notIncluded}
              </p>
            )}
            <div className="mt-2 flex gap-2">
              {mode === "log" ? (
                <button
                  type="button"
                  disabled={!canSave}
                  onClick={log}
                  className="min-h-[48px] w-full rounded-xl bg-[#2563EB] text-sm font-semibold text-white disabled:opacity-40"
                >
                  {reopened ? "Save changes" : "Log"}
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={!canSave}
                    onClick={() => saveNewRecipe(true)}
                    className="min-h-[48px] flex-1 rounded-xl bg-[#2563EB] px-2 text-sm font-semibold text-white disabled:opacity-40"
                  >
                    Save and log 1 serving
                  </button>
                  <button
                    type="button"
                    disabled={!canSave}
                    onClick={() => saveNewRecipe(false)}
                    className="min-h-[48px] rounded-xl border border-slate-200 px-3 text-sm font-semibold text-slate-700 disabled:opacity-40"
                  >
                    Save only
                  </button>
                </>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

/** The foods the meal is named from (B6), as described. Sauces and fats the app added don't count. */
const namedFoods = (rows: Row[], joined: string[]): NamedFood[] =>
  rows.map((r) =>
    r.kind === "unsure"
      ? { name: r.item.name, group: r.key, batch: batchOf(r.key), dish: r.dish, joined: joined.includes(r.key) }
      : {
          name: r.from?.called ?? r.from?.item.name ?? r.kept?.called ?? r.line.food.name,
          group: r.kept?.group ?? ownerKey(r.key),
          batch: batchOf(r.key),
          joined: joined.includes(r.kept?.group ?? ownerKey(r.key)),
          dish: r.from?.dish ?? r.kept?.dish ?? dishOfRow(rows, ownerKey(r.key)),
          extra: isAddedFat(r.line.food) || r.line.note != null,
        },
  );
const rowName = (r: Row): string => (r.kind === "unsure" ? r.item.name : shortName(r.line.food.name));
/** The dish and the separate lines among `rows`. Foods removed still tell what the dish was, so it stays one to its last part. */
export function splitRows(allRows: Row[], rows: Row[], joined: string[]): ReturnType<typeof splitMeal> {
  const split = splitMeal(namedFoods(allRows, joined));
  if (!split) return null;
  const at = new Map(rows.map((r, i) => [r.key, i]));
  const left = (group: number[]) => group.flatMap((i) => at.get(allRows[i]!.key) ?? []);
  const meal = left(split.meal);
  return meal.length > 0 ? { dish: split.dish, meal, others: split.others.map(left).filter((g) => g.length > 0) } : null;
}
const batchOf = (key: string) => Number(/^row(\d+)\./.exec(key)?.[1] ?? 0);
/** B1: a bread named by its kind, or picked from the choices, comes in USDA's slice sizes. */
const hasSliceSizes = (from: Described, line: BuilderLine) =>
  (isNamedBread(from.item.name) || (from.picked && BREAD_FOOD.test(from.item.name))) && sliceSizes(line.units).length > 1;
/** The row a sauce or fat was added for. */
const ownerKey = (key: string) => key.replace(/-(fat|sauce)$/, "");
function dishOfRow(rows: Row[], key: string): Dish | undefined {
  const r = rows.find((x) => x.key === key);
  return r?.kind === "food" ? r.from?.dish : r?.dish;
}

/** The foods "Cooked with" looks at. One still being looked up counts by its name, so a butter on its way hides the row. */
const fatFoods = (rows: Row[]) =>
  rows.flatMap((r) => (r.kind === "unsure" ? [{ name: r.item.name }] : /\bbuttered\b/i.test(r.from?.item.name ?? "") ? [] : sizedLine(r.line) ? [r.line.food] : []));

/** L9: one row, set to None. */
export function CookedWith({ value, onChange }: { value: HomeOil; onChange: (v: HomeOil) => void }) {
  return (
    <div role="group" aria-label="Cooked with oil or butter" className="flex items-center gap-1.5 whitespace-nowrap text-[13px] text-slate-800">
      <span className="font-semibold">Cooked with:</span>
      {HOME_OIL_CHOICES.map((c) => (
        <button
          key={c.id}
          type="button"
          aria-pressed={value === c.id}
          onClick={() => onChange(c.id)}
          className={`min-h-[40px] rounded-xl border px-2 font-semibold ${
            value === c.id ? "border-[#2563EB] bg-blue-50 text-[#2563EB]" : "border-slate-200 text-slate-700"
          }`}
        >
          {c.label}
        </button>
      ))}
      <span>oil or butter</span>
    </div>
  );
}

const wantedOf = (item: CheckedFood): WantedAmount => ({ amount: item.amount, unit: item.unit, typical: item.typical, name: item.name, grams: item.grams, size: item.size, restaurant: item.restaurant, offers: item.offers, usual: item.usual });

/** A food saved without its nutrients waits for them. */
const toFill = (line: BuilderLine): BuilderLine => (needsNutrients(line.food) ? { ...line, filling: true } : line);

/** An amount the user changed stays when they pick another choice (P3). */
function asEdited(from: Described, line: BuilderLine): Described {
  const sized = sizedLine(line);
  const settled = !line.loading && !line.typical && sized && (line.edited || from.item.typical || from.item.amount == null);
  if (!settled) return from;
  const grams = line.units.find((o) => o.unit === line.unit)?.grams;
  return { ...from, item: { ...from.item, amount: Number(line.amount), unit: line.unit, typical: false, size: undefined, grams: grams ? Math.round(grams * Number(line.amount)) : undefined } };
}

/** What's typed in Describe it, shared by its full box and the compact one, so nothing typed is lost between them. */
function useDescribe(
  onFoods: (foods: DescribedFood[], text: string) => void,
  /** Takes what's already saved out of a description before it's sent; returns the rest. */
  takeSaved: (text: string) => string,
) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const [listening, setListening] = useState(false);
  const session = useRef<Listening | null>(null);
  const canTalk = speechRecognizer() != null;

  function stopListening() {
    session.current?.cancel();
    session.current = null;
    setListening(false);
  }
  useEffect(() => () => session.current?.cancel(), []);

  /** Speech-to-text into the box, after anything already typed. Nothing is added until the user taps the button. */
  function toggleMic(box: HTMLElement | null) {
    if (listening) {
      session.current?.stop();
      return;
    }
    const Recognition = speechRecognizer();
    if (!Recognition || busy) return;
    session.current?.cancel();
    // The keyboard isn't needed while talking.
    box?.blur();
    setMessage(null);
    setListening(true);
    session.current = listen(Recognition, {
      text: (spoken) => setText(withSpoken(text, spoken, DESCRIBE_MAX_CHARS)),
      end: (problem) => {
        setListening(false);
        setMessage(problem);
      },
    });
  }

  /** Typing wins over speech still arriving. */
  function edit(value: string) {
    stopListening();
    setText(value);
  }

  async function submit(box: HTMLElement | null) {
    if (busy || text.trim().length < 2) return;
    stopListening();
    setMessage(null);
    const rest = takeSaved(text);
    if (rest !== text) setText(rest);
    if (rest.trim().length < 2) {
      box?.blur();
      return;
    }
    await split(rest, box);
  }

  async function split(text: string, box: HTMLElement | null) {
    setBusy(true);
    const out = await describeMeal(text);
    setBusy(false);
    if (!out.ok) {
      setMessage(DESCRIBE_MESSAGES[out.reason]);
      return;
    }
    // Empty and ready for more, unless something else was typed meanwhile.
    setText((t) => (t === text ? "" : t));
    // Put the phone's keyboard away so the foods to check are visible.
    box?.blur();
    onFoods(out.foods, text);
  }

  return { text, edit, busy, message, submit, listening, canTalk, toggleMic, canSubmit: !busy && text.trim().length >= 2 };
}
type Describe = ReturnType<typeof useDescribe>;

type Boxed = { query: string; outcome: FoodSearchOutcome };
/** The food search for what's typed or spoken in the box, after a pause; null while it isn't a single food. */
function useBoxMatches(text: string, on: boolean): Boxed | null {
  const myFoods = useAppStore((s) => s.myFoods);
  const snackLogs = useAppStore((s) => s.snackLogs);
  const savedSnacks = useAppStore((s) => s.savedSnacks);
  const [found, setFound] = useState<Boxed | null>(null);
  const query = on ? boxQuery(text) : null;
  useEffect(() => {
    if (!query) return;
    let open = true;
    const timer = setTimeout(() => {
      // A saved meal that was logged as a snack is already at the top.
      const recent = recentSnacks(snackLogs, 20).filter((r) => !savedMeals(savedSnacks).some((m) => sameName(m.name, r.name)));
      void searchFoods(query, { myFoods, recent }).then((outcome) => open && setFound({ query, outcome }));
    }, BOX_SEARCH_DELAY_MS);
    return () => {
      open = false;
      clearTimeout(timer);
    };
  }, [query, myFoods, snackLogs, savedSnacks]);
  // Never results for other words than the ones in the box.
  return found && found.query === query ? found : null;
}

/** L9: the user's tracking-only meals that match what's typed, before any other food. A tap logs one. */
export function SavedMealRows({ meals, adds, onPick }: { meals: SavedMeal[]; adds: (meal: SavedMeal) => boolean; onPick: (meal: SavedMeal) => void }) {
  if (meals.length === 0) return null;
  return (
    <div className="mt-2 space-y-1.5" role="group" aria-label="My meals">
      <p className="px-1 text-xs font-semibold uppercase tracking-wide text-slate-500">My meals</p>
      {meals.slice(0, 5).map((m) => (
        <button
          key={m.id}
          type="button"
          onClick={() => onPick(m)}
          className="flex min-h-[52px] w-full flex-col justify-center rounded-xl border border-[#2563EB] px-3 py-1.5 text-left hover:bg-blue-50"
        >
          <span className="break-words text-sm font-semibold text-[#2563EB]">{m.name}</span>
          <span className="text-xs tabular-nums text-slate-500">
            {m.calories} kcal · {m.protein}g protein · {adds(m) ? "Tap to add its foods" : "Tap to log"}
          </span>
        </button>
      ))}
    </div>
  );
}

/** L9, B6: what a saved meal is, in one question. A restaurant's is only for tracking; plans can use the user's recipe. */
export function PlanOrTrack({ trackOnly, onChange }: { trackOnly: boolean | null; onChange: (trackOnly: boolean) => void }) {
  return (
    <div>
      <p className="mb-1 text-sm text-slate-700">Is this from a restaurant, or your own recipe?</p>
      <div className="flex flex-wrap gap-2" role="group" aria-label="What it's saved as">
        {[
          { label: "Restaurant (for tracking)", on: trackOnly === true, value: true },
          { label: "My recipe (can be planned)", on: trackOnly === false, value: false },
        ].map((c) => (
          <button
            key={c.label}
            type="button"
            aria-pressed={c.on}
            onClick={() => onChange(c.value)}
            className={`min-h-[40px] rounded-xl border px-3 text-sm font-semibold ${
              c.on ? "border-[#2563EB] bg-blue-50 text-[#2563EB]" : "border-slate-200 text-slate-700"
            }`}
          >
            {c.label}
          </button>
        ))}
      </div>
      {trackOnly != null && <p className="mt-1 text-xs text-slate-600">
        {trackOnly ? "Quick to log again, and never put into a plan." : "Plans and swaps can use it."}
      </p>}
    </div>
  );
}

/** Matches right under the box, in a short list of their own so the rest of the sheet stays in reach. */
export function BoxMatches({ query, outcome, onPick, onBuild }: Boxed & { onPick: (food: FoodItem) => void; onBuild: (build: Build) => void }) {
  return (
    <div aria-label="Matching foods" role="group" className="max-h-64 overflow-y-auto overscroll-contain">
      <FoodResults query={query} outcome={boxMatches(query, outcome)} build={offeredBuild(query, outcome)} onPick={onPick} onBuild={onBuild} whileTyping />
    </div>
  );
}

/** Talk instead of typing (L10). Not shown where the browser has no speech-to-text; MicHint is. */
function MicButton({ describe, box }: { describe: Describe; box: RefObject<HTMLElement | null> }) {
  if (!describe.canTalk) return null;
  const Icon = describe.listening ? Square : Mic;
  return (
    <button
      type="button"
      onClick={() => describe.toggleMic(box.current)}
      disabled={describe.busy}
      aria-label={describe.listening ? "Stop listening" : "Speak"}
      aria-pressed={describe.listening}
      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border disabled:opacity-40 ${
        describe.listening ? "border-[#2563EB] bg-blue-50 text-[#2563EB]" : "border-slate-200 text-slate-600"
      }`}
    >
      <Icon className="h-5 w-5" aria-hidden />
    </button>
  );
}

function MicHint({ describe }: { describe: Describe }) {
  if (describe.canTalk) return null;
  return <p className="mt-1 text-xs text-slate-500">{KEYBOARD_MIC_HINT}</p>;
}

/** "Anything else?": Describe it in one line, always on screen above the total once there are foods. */
function MoreBox({ describe, matches }: { describe: Describe; matches?: ReactNode }) {
  const boxRef = useRef<HTMLInputElement>(null);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void describe.submit(boxRef.current);
      }}
    >
      <div className="flex gap-2">
        <input
          ref={boxRef}
          value={describe.text}
          onChange={(e) => describe.edit(e.target.value)}
          maxLength={DESCRIBE_MAX_CHARS}
          placeholder={describe.listening ? "Listening…" : "Anything else?"}
          aria-label="Anything else? Describe more foods"
          className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-slate-200 px-3 text-base outline-none focus:border-[#2563EB]"
        />
        <MicButton describe={describe} box={boxRef} />
        <button
          type="submit"
          disabled={!describe.canSubmit}
          className="min-h-[44px] shrink-0 rounded-xl border border-[#2563EB] px-4 text-sm font-semibold text-[#2563EB] disabled:opacity-40"
        >
          {describe.busy ? "Finding…" : "Add"}
        </button>
      </div>
      {matches}
      <MicHint describe={describe} />
      {describe.message && (
        <p role="status" className="mt-1 text-xs text-amber-800">
          {describe.message}
        </p>
      )}
    </form>
  );
}

/** "2 scrambled eggs, 4 oz salmon": split into foods by the AI, then checked in the list before logging. */
function DescribeBox({ describe, readyToType, matches, oneBox }: { describe: Describe; readyToType?: boolean; matches?: ReactNode; oneBox?: boolean }) {
  const boxRef = useRef<HTMLTextAreaElement>(null);
  const boxId = useId();
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void describe.submit(boxRef.current);
      }}
      className="rounded-2xl border border-slate-200 p-3"
    >
      <label htmlFor={boxId} className="block text-sm font-semibold text-slate-900">
        Describe it
      </label>
      <div className="mt-1 flex items-start gap-2">
        <textarea
          id={boxId}
          ref={boxRef}
          value={describe.text}
          onChange={(e) => describe.edit(e.target.value)}
          maxLength={DESCRIBE_MAX_CHARS}
          rows={2}
          autoFocus={readyToType}
          placeholder={describe.listening ? "Listening…" : oneBox ? "Type a food to find it, or describe it all: 2 eggs and toast" : "2 scrambled eggs, 4 oz salmon, 1 tbsp olive oil"}
          className="min-w-0 flex-1 rounded-xl border border-slate-200 px-3 py-2 text-base font-normal outline-none focus:border-[#2563EB]"
        />
        <MicButton describe={describe} box={boxRef} />
      </div>
      {matches}
      <MicHint describe={describe} />
      {describe.message && (
        <p role="status" className="mt-1 text-xs text-amber-800">
          {describe.message}
        </p>
      )}
      <button
        type="submit"
        disabled={!describe.canSubmit}
        className="mt-2 min-h-[48px] w-full rounded-xl bg-[#2563EB] text-sm font-semibold text-white disabled:opacity-40"
      >
        {describe.busy ? "Finding the foods…" : "Add these foods"}
      </button>
      <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
        Your text is sent to our AI provider to split it into foods. DailyPlate doesn&apos;t keep it. Calories come from USDA. Speech is turned into text by your phone or browser. DailyPlate never receives the audio.
      </p>
    </form>
  );
}

function RemoveButton({ name, onClick }: { name: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Remove ${name}`}
      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100"
    >
      <X className="h-4 w-4" />
    </button>
  );
}

/** A food with its amount, also used to edit a saved meal. */
export function FoodRow({
  line,
  onChange,
  onRemove,
  choices,
}: {
  line: BuilderLine;
  onChange: (change: (line: BuilderLine) => BuilderLine) => void;
  /** Omitted when it has Remove of its own, or can't be removed. */
  onRemove?: () => void;
  /** The other foods a described one could be (B1). */
  choices?: ReactNode;
}) {
  const sized = sizedLine(line);
  const n = sized ? linesTotal([sized]) : null;
  const { food } = line;
  return (
    <li className="scroll-mb-56 rounded-2xl border border-slate-200 p-3">
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 text-sm font-semibold text-slate-900">
          {food.name}
          {food.brand ? <span className="font-normal text-slate-500"> · {food.brand}</span> : null}
          {food.credit ? <span className="block text-[11px] font-normal text-slate-400">Data: {food.credit}</span> : null}
        </p>
        {onRemove && <RemoveButton name={food.name} onClick={onRemove} />}
      </div>
      {line.loading ? (
        <p className="mt-1 text-xs text-slate-500">Loading portions…</p>
      ) : (
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <input
            type="number"
            min={0}
            step="any"
            inputMode="decimal"
            value={line.amount}
            onChange={(e) => {
              const amount = e.target.value;
              onChange((l) => editedLine({ ...l, amount }));
            }}
            aria-label={`Amount of ${food.name}`}
            className="min-h-[40px] w-20 rounded-lg border border-slate-200 px-2 text-base"
          />
          <select
            value={line.unit}
            onChange={(e) => {
              const unit = e.target.value;
              onChange((l) => editedLine(changeUnit(l, unit)));
            }}
            aria-label={`Unit for ${food.name}`}
            className="min-h-[40px] min-w-0 max-w-[11rem] flex-1 rounded-lg border border-slate-200 bg-white px-2 text-sm"
          >
            {line.units.map((o) => (
              <option key={o.unit} value={o.unit}>
                {o.unit === "serving" ? `serving (${food.servingLabel})` : o.unit === "g" || o.unit === "oz" ? o.unit : `${o.unit} (${Math.round(o.grams!)} g)`}
              </option>
            ))}
          </select>
          {n ? (
            <span className="text-xs tabular-nums text-slate-500">
              {Math.round(n.calories)} kcal · {Math.round(n.protein)} g protein
            </span>
          ) : (
            <span className="text-xs text-amber-800">Set the amount</span>
          )}
        </div>
      )}
      {!line.loading && line.meat != null && (
        <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label={`Size of ${food.name}`}>
          {meatSizes(line.meat).map(({ id, label, oz }) => {
            const on = line.unit === "oz" && Number(line.amount) === oz;
            const size = sizedLine({ ...line, amount: String(oz), unit: "oz" });
            return (
              <button
                key={id}
                type="button"
                aria-pressed={on}
                onClick={() => onChange((l) => (on ? l : editedLine({ ...l, amount: String(oz), unit: "oz" })))}
                className={`min-h-[40px] rounded-xl border px-3 text-sm ${on ? "border-[#2563EB] bg-blue-50 font-semibold text-[#2563EB]" : "border-slate-200 text-slate-700"}`}
              >
                {label} · {oz} oz
                {size && <span className="whitespace-nowrap text-xs font-normal tabular-nums text-slate-500"> · {Math.round(linesTotal([size]).calories)} kcal</span>}
              </button>
            );
          })}
        </div>
      )}
      {!line.loading && line.sizing && (
        <div className="mt-2 flex gap-1.5" role="group" aria-label={`Size of ${food.name}`}>
          {DISH_SIZES.map((s) => (
            <button
              key={s.id}
              type="button"
              aria-pressed={line.sizing!.size === s.id}
              onClick={() => onChange((l) => chooseSize(l, s.id))}
              className={`min-h-[40px] rounded-xl border px-3 text-sm font-semibold ${
                line.sizing!.size === s.id ? "border-[#2563EB] bg-blue-50 text-[#2563EB]" : "border-slate-200 text-slate-700"
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>
      )}
      {!line.loading && line.offers && (
        <div className="mt-2 flex gap-1.5" role="group" aria-label={`Amount choices for ${food.name}`}>
          {line.offers.amounts.map((a) => {
            const on = line.unit === line.offers!.unit && Number(line.amount) === a;
            return (
              <button
                key={a}
                type="button"
                aria-pressed={on}
                onClick={() => onChange((l) => editedLine({ ...l, amount: String(a), unit: l.offers!.unit }))}
                className={`min-h-[40px] rounded-xl border px-3 text-sm font-semibold ${
                  on ? "border-[#2563EB] bg-blue-50 text-[#2563EB]" : "border-slate-200 text-slate-700"
                }`}
              >
                {a} {line.offers!.unit}
              </button>
            );
          })}
        </div>
      )}
      {line.note && <p className="mt-1 text-xs text-slate-500">{line.note}</p>}
      {!line.loading && line.typical && <p className="mt-1 text-xs text-amber-800">Typical amount, check it</p>}
      {choices}
    </li>
  );
}

/** A described food without a sure match: its choices, the parts to build it from, or a search. */
export function UnsureRow({
  item,
  results,
  build,
  onBuild,
  searching,
  onSearch,
  onPick,
  onRemove,
}: {
  item: CheckedFood;
  results: FoodItem[] | null;
  /** The parts of a sandwich-style name, offered after its combined entries. */
  build: Build | null;
  onBuild: (build: Build) => void;
  searching: boolean;
  onSearch: () => void;
  onPick: (food: FoodItem) => void;
  onRemove: () => void;
}) {
  const [fromLabel, setFromLabel] = useState(false);
  const written = [item.amount != null ? portionLabel({ amount: item.amount, unit: item.unit ?? "", grams: 0 }) : "", itemQuery(item)]
    .filter(Boolean)
    .join(" ");
  return (
    <li className="scroll-mb-56 rounded-2xl border border-dashed border-slate-300 p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-slate-900">{written}</p>
          <p className="text-xs text-slate-600">{results === null ? "Finding it in USDA…" : "Not sure: pick one"}</p>
        </div>
        <RemoveButton name={item.name} onClick={onRemove} />
      </div>
      {results && results.length > 0 && (
        <div className="mt-2 space-y-1.5">
          <Choices item={item} results={results} onPick={(f) => onPick(f)} />
          {build && <BuildRow build={build} onBuild={() => onBuild(build)} />}
          <div className="flex flex-wrap gap-x-4">
            <button type="button" aria-expanded={searching} onClick={(e) => keepInPlace(e.currentTarget, onSearch)} className="min-h-[40px] text-sm font-semibold text-[#2563EB]">
              {searching ? "Hide search" : "Search for something else"}
            </button>
            {item.brand && !searching && (
              <button
                type="button"
                onClick={() => {
                  setFromLabel(true);
                  onSearch();
                }}
                className="min-h-[40px] text-sm font-semibold text-[#2563EB]"
              >
                Enter from a label
              </button>
            )}
          </div>
        </div>
      )}
      {searching && (
        <div className="mt-2">
          <FoodSearchPanel initialQuery={fromLabel || results?.length ? undefined : describedQuery(item)} startWithManual={fromLabel} paged onPick={onPick} onBuild={onBuild} />
        </div>
      )}
    </li>
  );
}

/** B1: how many choices a described food shows at first, and how many "More" adds. */
const FIRST_CHOICES = 4;
const MORE_CHOICES = 5;

/** The distinct foods a described one could be (B1): a few at first, "More" for 5 at a time, and a way to hide them. */
export function Choices({ item, results, chosen, onPick }: { item: CheckedFood; results: FoodItem[]; chosen?: FoodItem; onPick: (food: FoodItem, label?: string) => void }) {
  const [open, setOpen] = useState(true);
  const [more, setMore] = useState(0);
  const all = useMemo(() => distinctChoices(item, results).filter((c) => c.food.id !== chosen?.id), [item, results, chosen?.id]);
  if (all.length === 0) return null;
  // Three everyday forms are enough to start with (B1: 3 to 4).
  const usual = all.filter((c) => c.usual).length;
  const shown = (usual === FIRST_CHOICES - 1 ? usual : FIRST_CHOICES) + more;
  const button = "min-h-[40px] text-sm font-semibold text-[#2563EB]";
  return (
    <div className={chosen ? "mt-2 border-t border-slate-100 pt-1" : ""} role="group" aria-label={`Choices for ${item.name}`}>
      {chosen && open && <p className="py-1 text-xs text-slate-500">Or is it one of these?</p>}
      {open && (
        <div className={chosen ? "flex flex-wrap gap-1.5" : "space-y-1.5"}>
          {all.slice(0, shown).map((c) => (
            <Choice key={c.food.id} choice={c} item={item} small={Boolean(chosen)} onPick={() => onPick(c.food, c.usual ? c.label : undefined)} />
          ))}
        </div>
      )}
      <div className="flex flex-wrap gap-x-4">
        {open && all.length > shown && (
          <button type="button" onClick={() => setMore((n) => n + MORE_CHOICES)} className={button}>
            More
          </button>
        )}
        <button
          type="button"
          aria-expanded={open}
          onClick={(e) =>
            keepInPlace(e.currentTarget, () => {
              setOpen((o) => !o);
              setMore(0);
            })
          }
          className={button}
        >
          {open ? "Hide choices" : "Other choices"}
        </button>
      </div>
    </div>
  );
}

/** B1: a bread named by its kind comes in that kind only: its slices, smallest to largest. */
export function SliceSizes({ line, onChange }: { line: BuilderLine; onChange: (change: (line: BuilderLine) => BuilderLine) => void }) {
  return (
    <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label={`Slice size of ${line.food.name}`}>
      {sliceSizes(line.units).map(({ label, unit }) => {
        const on = line.unit === unit;
        const sized = sizedLine(on ? line : changeUnit(line, unit));
        return (
          <button
            key={unit}
            type="button"
            aria-pressed={on}
            onClick={() => onChange((l) => (l.unit === unit ? l : editedLine(changeUnit(l, unit))))}
            className={`min-h-[40px] rounded-xl border px-3 text-sm ${on ? "border-[#2563EB] bg-blue-50 font-semibold text-[#2563EB]" : "border-slate-200 text-slate-700"}`}
          >
            {label}
            {sized && <span className="whitespace-nowrap text-xs font-normal tabular-nums text-slate-500"> · {Math.round(linesTotal([sized]).calories)} kcal</span>}
          </button>
        );
      })}
    </div>
  );
}

/** A choice for a described food, with what its amount comes to ("2 × roll, 8 pieces · 451 kcal"), sauce included (B5). */
function Choice({ choice: { food, label }, item, small, onPick }: { choice: FoodChoice; item: CheckedFood; small: boolean; onPick: () => void }) {
  const [line, setLine] = useState(() => {
    const line = newLine("choice", food, wantedOf(item));
    const portions = line.loading ? knownPortions(food) : null;
    return portions ? withPortions(line, portions) : line;
  });
  useEffect(() => {
    if (!line.loading) return;
    let open = true;
    void fetchPortions(line.food).then((portions) => open && setLine((l) => (l.loading ? withPortions(l, portions) : l)));
    return () => {
      open = false;
    };
  }, []);
  const sized = sizedLine(line);
  if (!line.loading && isFarTooSmall(wantedOf(item), line)) return null;
  const sauce = addedSauce(item, food);
  const kcal = sized && Math.round(linesTotal([sized]).calories + (sauce ? (sauce.food.calories * sauce.grams) / 100 : 0));
  const withSauce = sauce ? ` with ${sauce.food.name.replace(/^Barbecue/, "BBQ")}` : "";
  if (small) {
    return (
      <button type="button" onClick={onPick} className="min-h-[40px] max-w-full rounded-xl border border-slate-200 px-3 py-1 text-left text-sm text-slate-700 hover:bg-slate-50">
        {label}
        {withSauce}
        {kcal != null && <span className="whitespace-nowrap text-xs tabular-nums text-slate-500"> · {kcal} kcal</span>}
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={onPick}
      className="flex min-h-[44px] w-full flex-col justify-center rounded-xl border border-slate-200 px-3 py-1.5 text-left hover:bg-slate-50"
    >
      <span className="text-sm font-medium text-slate-900">
        {food.name}
        {withSauce}
        {food.brand ? <span className="font-normal text-slate-500"> · {food.brand}</span> : null}
      </span>
      <span className="text-xs tabular-nums text-slate-500">
        {sized
          ? `${line.amount} × ${line.unit === "serving" ? food.servingLabel : line.unit} · ${kcal} kcal`
          : `${food.servingLabel} · ${food.calories} kcal`}
      </span>
    </button>
  );
}

function Stepper({
  label,
  value,
  onChange,
  min,
  max,
  step = 1,
  suffix,
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
  min: number;
  max?: number;
  step?: number;
  suffix: string;
}) {
  const text = value % 1 === 0.5 ? `${Math.floor(value) || ""}½` : String(value);
  const btn = "h-10 w-10 rounded-full border-2 border-slate-200 font-semibold";
  return (
    <div className="text-sm text-slate-700">
      <p className="font-medium">{label}</p>
      <div className="mt-1 flex items-center gap-2">
        <button type="button" aria-label={`Less: ${label}`} onClick={() => onChange(Math.max(min, value - step))} className={btn}>
          −
        </button>
        <span className="min-w-[3ch] text-center font-semibold tabular-nums">{text}</span>
        <button
          type="button"
          aria-label={`More: ${label}`}
          onClick={() => onChange(max != null ? Math.min(max, value + step) : value + step)}
          className={btn}
        >
          +
        </button>
        {suffix && <span>{suffix}</span>}
      </div>
    </div>
  );
}
