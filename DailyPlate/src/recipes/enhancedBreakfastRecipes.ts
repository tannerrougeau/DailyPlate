import type { RecipeSource, RecipeVariationDetail } from "@/types";

const overnightOatsVariations: RecipeVariationDetail[] = [
  {
    id: "blueberry-lemon",
    label: "Blueberry Lemon",
    ingredients: [
      { name: "Fresh blueberries", quantity: 0.33, unit: "cup", category: "Produce" },
      { name: "Lemon zest", quantity: 1, unit: "tsp", category: "Produce" },
      { name: "Fresh lemon juice", quantity: 1, unit: "tsp", category: "Produce" },
    ],
    instructions: [
      "Whisk the oats, yogurt, almond milk, protein powder, chia, and salt until combined.",
      "Fold in the blueberries and lemon zest.",
      "Spoon into jars and drizzle with the lemon juice.",
      "Refrigerate at least 6 hours or overnight.",
      "Stir before eating.",
    ],
    servingWeightGrams: 420,
  },
  {
    id: "chocolate-banana-nut",
    label: "Chocolate Banana Nut",
    ingredients: [
      { name: "Sliced banana", quantity: 0.5, unit: "medium", category: "Produce" },
      { name: "Dark chocolate chips", quantity: 1, unit: "tbsp", category: "Pantry" },
      { name: "Chopped walnuts or hazelnuts", quantity: 1, unit: "tbsp", category: "Pantry" },
      { name: "Chocolate protein powder (or vanilla)", quantity: 0.5, unit: "scoop", category: "Pantry" },
    ],
    // The chocolate half scoop replaces half the vanilla scoop: 1 scoop total.
    baseQuantities: { "Vanilla protein powder": 0.5 },
    instructions: [
      "Whisk the oats, yogurt, almond milk, both protein powders, chia, and salt until combined.",
      "Mash in half the banana, then fold in the chocolate chips and nuts.",
      "Spoon into jars and top with the rest of the banana.",
      "Refrigerate at least 6 hours or overnight.",
      "Stir before eating.",
    ],
    servingWeightGrams: 435,
  },
  {
    id: "cinnamon-maple",
    label: "Cinnamon Maple",
    ingredients: [
      { name: "Cinnamon", quantity: 0.5, unit: "tsp", category: "Spices" },
      { name: "Maple syrup", quantity: 1, unit: "tbsp", category: "Pantry" },
      { name: "Brown sugar or coconut sugar", quantity: 1, unit: "tsp", category: "Pantry" },
    ],
    instructions: [
      "Whisk the oats, yogurt, almond milk, protein powder, chia, and salt until combined.",
      "Whisk in the cinnamon and maple syrup.",
      "Spoon into jars and sprinkle with the brown sugar.",
      "Refrigerate at least 6 hours or overnight.",
      "Stir before eating.",
    ],
    servingWeightGrams: 415,
  },
  {
    id: "apple-pecan",
    label: "Apple Pecan",
    ingredients: [
      { name: "Diced apple", quantity: 0.5, unit: "medium", category: "Produce" },
      { name: "Chopped pecans", quantity: 2, unit: "tbsp", category: "Pantry" },
      { name: "Cinnamon", quantity: 0.25, unit: "tsp", category: "Spices" },
    ],
    instructions: [
      "Whisk the oats, yogurt, almond milk, protein powder, chia, and salt until combined.",
      "Fold in the apple and cinnamon.",
      "Spoon into jars and top with the pecans.",
      "Refrigerate at least 6 hours, or overnight for softer apples.",
      "Stir before eating.",
    ],
    servingWeightGrams: 425,
  },
  {
    id: "strawberry",
    label: "Strawberry",
    ingredients: [
      { name: "Diced strawberries", quantity: 0.33, unit: "cup", category: "Produce" },
      { name: "Strawberry jam (low sugar)", quantity: 1, unit: "tbsp", category: "Pantry" },
      { name: "Strawberry protein powder (or vanilla)", quantity: 0.5, unit: "scoop", category: "Pantry" },
    ],
    // The strawberry half scoop replaces half the vanilla scoop: 1 scoop total.
    baseQuantities: { "Vanilla protein powder": 0.5 },
    instructions: [
      "Whisk the oats, yogurt, almond milk, both protein powders, chia, and salt until combined.",
      "Swirl in the jam and fold in the strawberries.",
      "Spoon into jars and seal.",
      "Refrigerate at least 6 hours or overnight.",
      "Stir before eating.",
    ],
    servingWeightGrams: 415,
  },
  {
    id: "coconut-chocolate-banana",
    label: "Coconut Chocolate Banana",
    ingredients: [
      { name: "Sliced banana", quantity: 0.5, unit: "medium", category: "Produce" },
      { name: "Unsweetened shredded coconut", quantity: 2, unit: "tbsp", category: "Pantry" },
      { name: "Dark chocolate chips", quantity: 1, unit: "tbsp", category: "Pantry" },
    ],
    instructions: [
      "Whisk the oats, yogurt, almond milk, protein powder, chia, and salt until combined.",
      "Layer in jars with the banana and coconut.",
      "Top with the chocolate chips and seal.",
      "Refrigerate at least 6 hours or overnight.",
      "Stir before eating.",
    ],
    servingWeightGrams: 430,
  },
];

const smoothieBaseIngredients = [
  { name: "Whey protein powder", quantity: 1.5, unit: "scoop", category: "Pantry" as const },
  { name: "Unsweetened almond milk (or milk of choice)", quantity: 1, unit: "cup", category: "Pantry" as const },
  { name: "Frozen banana", quantity: 0.5, unit: "medium", category: "Produce" as const },
  { name: "Ice", quantity: 0.5, unit: "cup", category: "Pantry" as const },
];

const smoothieVariations: RecipeVariationDetail[] = [
  {
    id: "whey-shake",
    label: "Whey shake",
    replaceBase: true,
    ingredients: [
      { name: "Whey protein powder", quantity: 1, unit: "scoop", category: "Pantry" },
      { name: "Water", quantity: 1, unit: "cup", category: "Pantry" },
    ],
    instructions: [
      "Add the whey protein powder to a shaker or glass.",
      "Pour in the cold water and shake or stir until dissolved.",
    ],
    servingWeightGrams: 270,
    mealSlots: ["breakfast", "snack"],
    mealPrep: false,
  },
  {
    id: "rtd-packaged",
    label: "Ready-to-drink (packaged)",
    replaceBase: true,
    ingredients: [
      { name: "RTD protein shake (11.5 fl oz)", quantity: 1, unit: "bottle", category: "Dairy" },
    ],
    instructions: [
      "Shake the bottle and drink.",
    ],
    calories: 170,
    protein: 26,
    carbs: 8,
    fat: 5,
    fiber: 1,
    servingWeightGrams: 340,
    mealSlots: ["snack", "breakfast"],
    mealPrep: false,
  },
  {
    id: "classic-banana",
    label: "Classic banana",
    replaceBase: true,
    ingredients: [...smoothieBaseIngredients],
    instructions: [
      "Blend everything 60–90 seconds until completely smooth.",
      "Drink right away, or freeze the unblended ingredients as a pack.",
    ],
    servingWeightGrams: 350,
    mealSlots: ["breakfast", "snack"],
    mealPrep: true,
  },
  {
    id: "strawberry",
    label: "Strawberry",
    replaceBase: true,
    ingredients: [
      ...smoothieBaseIngredients,
      { name: "Frozen strawberries", quantity: 0.5, unit: "cup", category: "Produce" },
      { name: "Whey protein powder", quantity: 0.5, unit: "scoop", category: "Pantry" },
    ],
    instructions: [
      "Blend everything 60–90 seconds until smooth and pink.",
      "Serve right away.",
    ],
    servingWeightGrams: 355,
    mealSlots: ["breakfast", "snack"],
    mealPrep: true,
  },
  {
    id: "blueberry",
    label: "Blueberry",
    replaceBase: true,
    ingredients: [
      ...smoothieBaseIngredients,
      { name: "Frozen blueberries", quantity: 0.5, unit: "cup", category: "Produce" },
    ],
    instructions: [
      "Blend everything 60–90 seconds until smooth.",
      "Serve right away.",
    ],
    servingWeightGrams: 350,
    mealSlots: ["breakfast", "snack"],
    mealPrep: true,
  },
  {
    id: "chocolate-chip",
    label: "Chocolate peanut butter",
    replaceBase: true,
    ingredients: [
      ...smoothieBaseIngredients,
      { name: "Peanut butter", quantity: 1, unit: "tbsp", category: "Pantry" },
      { name: "Unsweetened cocoa powder", quantity: 1, unit: "tsp", category: "Pantry" },
      { name: "Mini chocolate chips", quantity: 1, unit: "tbsp", category: "Pantry" },
      { name: "Whey protein powder", quantity: 0.5, unit: "scoop", category: "Pantry" },
    ],
    instructions: [
      "Blend everything except the chocolate chips 60–90 seconds until creamy.",
      "Stir in the chocolate chips so they stay chunky.",
    ],
    servingWeightGrams: 365,
    mealSlots: ["breakfast", "snack"],
    mealPrep: true,
  },
  {
    id: "cherry-berry",
    label: "Cherry berry",
    replaceBase: true,
    ingredients: [
      ...smoothieBaseIngredients,
      { name: "Frozen cherries or mixed berries", quantity: 0.5, unit: "cup", category: "Produce" },
    ],
    instructions: [
      "Blend everything 60–90 seconds until completely smooth.",
      "Serve right away.",
    ],
    servingWeightGrams: 350,
    mealSlots: ["breakfast", "snack"],
    mealPrep: true,
  },
  {
    id: "green-spinach",
    label: "Green spinach",
    replaceBase: true,
    ingredients: [
      ...smoothieBaseIngredients,
      { name: "Baby spinach", quantity: 1, unit: "cup", category: "Produce" },
      { name: "Frozen pineapple (optional)", quantity: 0.25, unit: "cup", category: "Produce" },
    ],
    instructions: [
      "Blend the spinach, almond milk, and banana until no green flecks remain.",
      "Add the whey, ice, and any pineapple, then blend until smooth.",
    ],
    servingWeightGrams: 345,
    mealSlots: ["breakfast", "snack"],
    mealPrep: true,
  },
  {
    id: "mango-tropical",
    label: "Mango tropical",
    replaceBase: true,
    ingredients: [
      ...smoothieBaseIngredients,
      { name: "Frozen mango chunks", quantity: 0.5, unit: "cup", category: "Produce" },
      { name: "Lime juice", quantity: 1, unit: "tsp", category: "Produce" },
    ],
    instructions: [
      "Blend everything 60–90 seconds until silky.",
      "Serve right away.",
    ],
    servingWeightGrams: 355,
    mealSlots: ["breakfast", "snack"],
    mealPrep: true,
  },
];

const eggBiteVariations: RecipeVariationDetail[] = [
  {
    id: "bacon-gruyere",
    label: "Bacon & Gruyère",
    ingredients: [
      { name: "Cooked bacon, chopped", quantity: 2, unit: "slices", category: "Protein" },
      { name: "Gruyère cheese, shredded", quantity: 0.25, unit: "cup", category: "Dairy" },
    ],
    instructions: [
      "Heat oven to 325°F (165°C) and grease a muffin tin.",
      "Blend the eggs, egg whites, cottage cheese, and shredded cheese until smooth.",
      "Fold in the bacon and Gruyère, then pour into the tin.",
      "Bake 20–25 minutes until puffed and set.",
      "Cool, then refrigerate or freeze.",
    ],
  },
  {
    id: "egg-white-roasted-red-pepper",
    label: "Egg White & Roasted Red Pepper",
    ingredients: [
      { name: "Roasted red peppers, diced", quantity: 0.25, unit: "cup", category: "Produce" },
      { name: "Extra liquid egg whites", quantity: 0.25, unit: "cup", category: "Protein" },
    ],
    instructions: [
      "Heat oven to 325°F (165°C) and grease a muffin tin.",
      "Blend the eggs, all the egg whites, cottage cheese, and shredded cheese until smooth.",
      "Fold in the roasted red peppers, then pour into the tin.",
      "Bake 20–25 minutes until puffed and set.",
      "Cool, then refrigerate or freeze.",
    ],
  },
  {
    id: "ham-swiss-chives",
    label: "Ham & Swiss with Chives",
    ingredients: [
      { name: "Diced ham", quantity: 0.33, unit: "cup", category: "Protein" },
      { name: "Swiss cheese, shredded", quantity: 0.25, unit: "cup", category: "Dairy" },
      { name: "Fresh chives, chopped", quantity: 1, unit: "tbsp", category: "Produce" },
    ],
    instructions: [
      "Heat oven to 325°F (165°C) and grease a muffin tin.",
      "Blend the eggs, egg whites, cottage cheese, and shredded cheese until smooth.",
      "Stir in the ham, Swiss, and chives, then pour into the tin.",
      "Bake 20–25 minutes until puffed and set.",
      "Cool, then refrigerate or freeze.",
    ],
  },
  {
    id: "spinach-feta-sundried",
    label: "Egg White Spinach Feta & Sun-Dried Tomato",
    ingredients: [
      { name: "Baby spinach, chopped", quantity: 0.5, unit: "cup", category: "Produce" },
      { name: "Feta cheese, crumbled", quantity: 2, unit: "tbsp", category: "Dairy" },
      { name: "Sun-dried tomatoes, chopped", quantity: 2, unit: "tbsp", category: "Produce" },
    ],
    instructions: [
      "Heat oven to 325°F (165°C) and grease a muffin tin.",
      "Wilt the spinach in a pan, then squeeze it dry.",
      "Blend the eggs, egg whites, cottage cheese, and shredded cheese until smooth.",
      "Fold in the spinach, feta, and tomatoes, then pour into the tin.",
      "Bake 20–25 minutes until puffed and set.",
      "Cool, then refrigerate or freeze.",
    ],
  },
  {
    id: "chicken-sausage-pepper-jack",
    label: "Chicken Sausage & Pepper Jack",
    ingredients: [
      { name: "Chicken sausage, diced", quantity: 2, unit: "oz", category: "Protein" },
      { name: "Pepper Jack cheese, shredded", quantity: 0.25, unit: "cup", category: "Dairy" },
    ],
    instructions: [
      "Heat oven to 325°F (165°C) and grease a muffin tin.",
      "Lightly brown the chicken sausage, then let it cool.",
      "Blend the eggs, egg whites, cottage cheese, and shredded cheese until smooth.",
      "Fold in the sausage and Pepper Jack, then pour into the tin.",
      "Bake 20–25 minutes until puffed and set.",
      "Cool, then refrigerate or freeze.",
    ],
  },
  {
    id: "smoked-salmon-cream-cheese",
    label: "Smoked Salmon & Cream Cheese",
    ingredients: [
      { name: "Smoked salmon, chopped", quantity: 2, unit: "oz", category: "Protein" },
      { name: "Light cream cheese", quantity: 2, unit: "tbsp", category: "Dairy" },
      { name: "Capers (optional)", quantity: 1, unit: "tsp", category: "Pantry" },
    ],
    instructions: [
      "Heat oven to 325°F (165°C) and grease a muffin tin.",
      "Blend the eggs, egg whites, cottage cheese, and shredded cheese until smooth.",
      "Pour into the tin, then dot with the cream cheese, salmon, and any capers.",
      "Bake 20–25 minutes until puffed and set.",
      "Cool, then refrigerate or freeze.",
    ],
  },
  {
    id: "broccoli-sharp-cheddar",
    label: "Broccoli & Sharp Cheddar",
    ingredients: [
      { name: "Steamed broccoli florets, chopped", quantity: 0.5, unit: "cup", category: "Produce" },
      { name: "Sharp cheddar, shredded", quantity: 0.25, unit: "cup", category: "Dairy" },
    ],
    instructions: [
      "Heat oven to 325°F (165°C) and grease a muffin tin.",
      "Blend the eggs, egg whites, cottage cheese, and shredded cheese until smooth.",
      "Fold in the well-drained broccoli and cheddar, then pour into the tin.",
      "Bake 20–25 minutes until puffed and set.",
      "Cool, then refrigerate or freeze.",
    ],
  },
];

export const highProteinOvernightOats: RecipeSource = {
  id: "high-protein-overnight-oats-54",
  number: 28,
  name: "High Protein Overnight Oats",
  imageUrl: "/recipes/high-protein-overnight-oats.png",
  cuisine: "american",
  tags: ["high_protein", "meal_prep", "breakfast_friendly", "batch_friendly"],
  mealSlots: ["breakfast", "snack"],
  prepMinutes: 10,
  cookMinutes: 0,
  servingWeightGrams: 415,
  batchWeightGrams: 1660,
  mealPrepBatchServings: 4,
  ingredients: [
    { name: "Rolled oats", quantity: 0.5, unit: "cup", category: "Grains" },
    { name: "Plain Greek yogurt (0% or low sugar)", quantity: 0.5, unit: "cup", category: "Dairy" },
    { name: "Unsweetened almond milk", quantity: 0.5, unit: "cup", category: "Pantry" },
    { name: "Vanilla protein powder", quantity: 1, unit: "scoop", category: "Pantry" },
    { name: "Chia seeds", quantity: 1, unit: "tbsp", category: "Pantry" },
    { name: "Pinch of salt", quantity: 1, unit: "pinch", category: "Spices" },
  ],
  instructions: [],
  variationDetails: overnightOatsVariations,
  mealPrepNotes:
    "Keeps 4 days refrigerated in sealed jars. Do not freeze (texture breaks). Stir and add fresh fruit when serving if desired.",
};

export const highProteinSmoothie: RecipeSource = {
  id: "high-protein-smoothie-55",
  number: 29,
  name: "Protein Drink",
  imageUrl: "/recipes/high-protein-smoothie.png",
  searchAliases: ["protein smoothie", "high protein smoothie"],
  cuisine: "american",
  tags: ["high_protein", "quick", "breakfast_friendly"],
  // Snack or drink alongside a meal (see BEVERAGES), not a main meal by itself.
  mealSlots: ["snack"],
  prepMinutes: 2,
  cookMinutes: 0,
  servingWeightGrams: 270,
  batchWeightGrams: 1400,
  mealPrepBatchServings: 4,
  ingredients: [
    { name: "Whey protein powder", quantity: 1, unit: "scoop", category: "Pantry" },
    { name: "Water", quantity: 1, unit: "cup", category: "Pantry" },
  ],
  instructions: [
    "Add the whey protein powder to a shaker or glass.",
    "Pour in the cold water and shake or stir until dissolved.",
  ],
  variationDetails: smoothieVariations,
  mealPrepNotes:
    "Smoothie freezer packs: blend one batch, pour into 12–16 oz containers (~350 g each). Freeze; thaw in the fridge overnight and shake before drinking. Best within 24 hours once thawed.",
};

export const eggBiteVariationDetails = eggBiteVariations;
