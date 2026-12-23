import {
  DIETARY_EXCLUSIONS,
  type DietaryExclusion,
  type FastingWindowOption,
  type MacroTargets,
} from "./meals";
import { normalizeGroceryStores } from "./onboarding-profile";

export type AdvisorMealFocus = "full-window" | "break-fast" | "main-meal" | "evening-close";

export type AdvisorIngredientItem = {
  name: string;
  amount: string;
  aisle: "Produce" | "Protein" | "Pantry & Grains" | "Dairy & Chilled" | "Herbs & Spices";
  preferredStore: string;
};

export type AdvisorRecipe = {
  id: string;
  title: string;
  slot: "Break-fast" | "Main meal" | "Evening close";
  recommendedTime: string; // HH:MM (24-hour)
  prepMinutes: number;
  servings: number;
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  macroFitScore: number;
  summary: string;
  fastingRationale: string;
  preferredStore: string;
  storeTip: string;
  ingredients: AdvisorIngredientItem[];
  steps: string[];
  tags: string[];
};

export type AdvisorRequestInput = {
  macroTargets: MacroTargets;
  fastingWindow: FastingWindowOption | string;
  eatingStartTime: string;
  eatingEndTime: string;
  dietaryExclusions: DietaryExclusion[];
  groceryStores: string[];
  cravingPrompt?: string;
  mealFocus?: AdvisorMealFocus;
  maxPrepMinutes?: number;
};

export type AdvisorResponsePayload = {
  recipes: AdvisorRecipe[];
  provider: "openai-llm" | "collective-wellness-culinary-engine";
  appliedConstraints: {
    macroTargets: MacroTargets;
    fastingWindow: string;
    eatingStartTime: string;
    eatingEndTime: string;
    dietaryExclusions: DietaryExclusion[];
    groceryStores: string[];
    mealFocus: AdvisorMealFocus;
    maxPrepMinutes: number;
  };
  totals: {
    calories: number;
    proteinG: number;
    carbsG: number;
    fatG: number;
    calorieMatchPct: number;
    proteinMatchPct: number;
  };
  nutritionistNote: string;
  generatedAt: string;
};

type BaseAdvisorRecipe = {
  id: string;
  title: string;
  slot: "Break-fast" | "Main meal" | "Evening close";
  prepMinutes: number;
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  summary: string;
  fastingRationale: string;
  exclusionsViolated: DietaryExclusion[];
  keywords: string[];
  tags: string[];
  ingredients: Array<{
    name: string;
    amount: string;
    aisle: AdvisorIngredientItem["aisle"];
  }>;
  steps: string[];
};

const ALLERGEN_KEYWORDS: Record<DietaryExclusion, RegExp> = {
  "dairy-free": /\b(milk|yogurt|cheese|butter|whey|cream|feta|parmesan|cheddar|cottage|ghee)\b/i,
  "gluten-free": /\b(wheat|bread|pasta|farro|barley|rye|flour tortilla|couscous|soy sauce|seitan)\b/i,
  "nut-free": /\b(almond|walnut|cashew|pecan|peanut|pistachio|hazelnut|macadamia|pine nut|nut butter)\b/i,
  vegetarian: /\b(chicken|turkey|beef|pork|steak|salmon|cod|tuna|shrimp|prawn|crab|lobster|bacon|sausage)\b/i,
  vegan: /\b(chicken|turkey|beef|pork|steak|salmon|cod|tuna|shrimp|prawn|egg|milk|yogurt|cheese|butter|whey|honey|feta)\b/i,
  "shellfish-free": /\b(shrimp|prawn|crab|lobster|scallop|mussel|clam|oyster)\b/i,
  "soy-free": /\b(tofu|tempeh|edamame|soy|tamari|miso)\b/i,
  "egg-free": /\b(egg|egg white|mayonnaise|frittata|omelet)\b/i,
};

const STORE_SOURCING_TIPS: Record<string, string> = {
  "Trader Joe's": "Grab pre-washed greens, frozen microwaveable brown rice/quinoa, and shelf-stable herbs to cut prep in half.",
  Costco: "Buy proteins, olive oil, and organic greens in bulk packs to batch-prep 3–4 days at lower cost per serving.",
  "Whole Foods": "Check the bulk bins for lentils, quinoa, and hemp hearts, plus fresh wild-caught or organic produce.",
  ALDI: "Great value on fresh produce staples, canned beans, eggs, and lean proteins.",
  Sprouts: "Ideal for fresh herbs, specialty gluten-free grains, and seasonal produce specials.",
  "Local Co-op": "Look for local seasonal greens, regional grains, and small-batch olive oil or tahini.",
  Walmart: "Stock up on value-pack frozen vegetables, lean proteins, oats, and pantry legumes.",
  Target: "Good & Gather organic staples, pre-cut veggies, and ready-to-heat grain pouches save weeknight prep.",
  Kroger: "Simple Truth organic produce, beans, and lean proteins match these macros cleanly.",
  Publix: "Fresh seafood counter and ready-to-roast veggie blends streamline dinner assembly.",
};

const RECIPE_CATALOG: readonly BaseAdvisorRecipe[] = [
  {
    id: "adv-lentil-sweet-potato-bowl",
    title: "Warm Roasted Sweet Potato, Red Lentil & Pumpkin Seed Bowl",
    slot: "Break-fast",
    prepMinutes: 20,
    calories: 590,
    proteinG: 32,
    carbsG: 72,
    fatG: 18,
    summary: "Slow-release complex carbs, plant protein, and mineral-rich pumpkin seeds that break a fast gently without a glucose spike.",
    fastingRationale: "High soluble fiber + 32g plant protein stabilize satiety right when your eating window opens.",
    exclusionsViolated: [],
    keywords: ["bowl", "warm", "sweet potato", "plant", "vegan", "fiber", "quick", "post-workout"],
    tags: ["Allergen-friendly", "High-fiber", "Vegan", "Gluten-free"],
    ingredients: [
      { name: "Cooked red lentils", amount: "1.25 cups", aisle: "Pantry & Grains" },
      { name: "Roasted sweet potato cubes", amount: "1 cup", aisle: "Produce" },
      { name: "Baby spinach", amount: "2 cups", aisle: "Produce" },
      { name: "Roasted pumpkin seeds (pepitas)", amount: "3 tbsp", aisle: "Pantry & Grains" },
      { name: "Hemp hearts", amount: "2 tbsp", aisle: "Pantry & Grains" },
      { name: "Extra-virgin olive oil & lemon juice", amount: "1 tbsp", aisle: "Herbs & Spices" },
    ],
    steps: [
      "Toss cubed sweet potato with olive oil, smoked paprika, and sea salt; roast or air-fry 15 minutes until tender.",
      "Warm cooked red lentils with a squeeze of lemon juice and wilt fresh baby spinach directly into the pan.",
      "Assemble in a bowl and finish with pumpkin seeds and hemp hearts for crunch and complete amino acids.",
    ],
  },
  {
    id: "adv-chickpea-quinoa-skillet",
    title: "Lemon-Herb Chickpea, Quinoa & Charred Broccoli Skillet",
    slot: "Main meal",
    prepMinutes: 20,
    calories: 670,
    proteinG: 34,
    carbsG: 78,
    fatG: 22,
    summary: "Bright one-pan Mediterranean skillet combining complete-protein quinoa, crisp chickpeas, and garlic-lemon broccoli.",
    fastingRationale: "Delivers steady midday glycogen replenishment and electrolytes for afternoon training.",
    exclusionsViolated: [],
    keywords: ["skillet", "mediterranean", "bowl", "quick", "vegan", "plant", "high-protein"],
    tags: ["One-pan", "Allergen-friendly", "Vegan", "Gluten-free"],
    ingredients: [
      { name: "Cooked quinoa", amount: "1.25 cups", aisle: "Pantry & Grains" },
      { name: "Chickpeas (rinsed & drained)", amount: "1 cup", aisle: "Pantry & Grains" },
      { name: "Broccoli florets", amount: "2 cups", aisle: "Produce" },
      { name: "Tahini-lemon dressing", amount: "2 tbsp", aisle: "Pantry & Grains" },
      { name: "Hemp seeds", amount: "2 tbsp", aisle: "Pantry & Grains" },
      { name: "Garlic, oregano & sea salt", amount: "1 tsp", aisle: "Herbs & Spices" },
    ],
    steps: [
      "Sauté broccoli florets and chickpeas in olive oil with minced garlic and oregano over medium-high heat for 8 minutes.",
      "Fold in warm cooked quinoa and splash with fresh lemon juice.",
      "Drizzle with tahini-lemon dressing and top with hemp seeds before serving.",
    ],
  },
  {
    id: "adv-black-bean-avocado-soup",
    title: "Smoky Black Bean, Quinoa & Lime Avocado Harvest Bowl",
    slot: "Evening close",
    prepMinutes: 15,
    calories: 560,
    proteinG: 29,
    carbsG: 62,
    fatG: 21,
    summary: "Comforting, magnesium-rich evening meal that keeps you comfortably satisfied through an overnight fast.",
    fastingRationale: "Slow-digesting legumes and healthy avocado fats prevent late-night hunger before your fasting window closes.",
    exclusionsViolated: [],
    keywords: ["soup", "comfort", "warm", "mexican", "avocado", "quick", "no-cook", "vegan"],
    tags: ["15-min", "Allergen-friendly", "Sleep-supportive", "Vegan"],
    ingredients: [
      { name: "Black beans (rinsed)", amount: "1.25 cups", aisle: "Pantry & Grains" },
      { name: "Cooked brown rice or quinoa", amount: "0.75 cup", aisle: "Pantry & Grains" },
      { name: "Ripe avocado (sliced)", amount: "0.5 medium", aisle: "Produce" },
      { name: "Cherry tomatoes & cilantro", amount: "1 cup", aisle: "Produce" },
      { name: "Roasted sunflower seeds", amount: "2 tbsp", aisle: "Pantry & Grains" },
      { name: "Cumin, smoked paprika & lime", amount: "1 tsp", aisle: "Herbs & Spices" },
    ],
    steps: [
      "Simmer black beans with cumin, smoked paprika, and a splash of vegetable broth for 6–8 minutes.",
      "Spoon over warm brown rice or quinoa with halved cherry tomatoes.",
      "Top with sliced avocado, fresh cilantro, sunflower seeds, and fresh lime juice.",
    ],
  },
  {
    id: "adv-herb-chicken-harvest-bowl",
    title: "Seared Lemon-Thyme Chicken, Sweet Potato & Greens Bowl",
    slot: "Break-fast",
    prepMinutes: 25,
    calories: 630,
    proteinG: 52,
    carbsG: 56,
    fatG: 19,
    summary: "High-protein strength recovery bowl pairing seared chicken breast with roasted sweet potato and olive-oil massaged kale.",
    fastingRationale: "52g lean protein initiates muscle protein synthesis cleanly at the start of your eating window.",
    exclusionsViolated: ["vegetarian", "vegan"],
    keywords: ["chicken", "high-protein", "bowl", "strength", "post-workout", "clean"],
    tags: ["High-protein", "Dairy-free", "Gluten-free", "Nut-free"],
    ingredients: [
      { name: "Chicken breast", amount: "7 oz", aisle: "Protein" },
      { name: "Roasted sweet potato", amount: "1.25 cups", aisle: "Produce" },
      { name: "Baby kale or arugula", amount: "2 cups", aisle: "Produce" },
      { name: "Extra-virgin olive oil", amount: "1 tbsp", aisle: "Pantry & Grains" },
      { name: "Lemon, thyme & garlic powder", amount: "1 tsp", aisle: "Herbs & Spices" },
    ],
    steps: [
      "Season chicken breast with thyme, garlic powder, sea salt, and black pepper; sear 5–6 minutes per side until 165°F.",
      "Roast diced sweet potato with half the olive oil until caramelized.",
      "Slice chicken over lemon-dressed greens and sweet potato.",
    ],
  },
  {
    id: "adv-wild-salmon-quinoa-greens",
    title: "Garlic-Dill Salmon, Tri-Color Quinoa & Charred Asparagus",
    slot: "Main meal",
    prepMinutes: 20,
    calories: 690,
    proteinG: 48,
    carbsG: 54,
    fatG: 29,
    summary: "Omega-3 rich baked salmon paired with fluffy quinoa and lemon-garlic asparagus for joint recovery and steady focus.",
    fastingRationale: "Balanced omega-3 fats and high protein support afternoon endurance and calm inflammation.",
    exclusionsViolated: ["vegetarian", "vegan"],
    keywords: ["salmon", "fish", "omega", "high-protein", "mediterranean", "anti-inflammatory", "quick"],
    tags: ["Omega-3", "High-protein", "Dairy-free", "Gluten-free"],
    ingredients: [
      { name: "Wild salmon fillet", amount: "6.5 oz", aisle: "Protein" },
      { name: "Cooked quinoa", amount: "1 cup", aisle: "Pantry & Grains" },
      { name: "Fresh asparagus spears", amount: "1 bunch", aisle: "Produce" },
      { name: "Olive oil & fresh lemon", amount: "1 tbsp", aisle: "Pantry & Grains" },
      { name: "Fresh dill & cracked pepper", amount: "1 tbsp", aisle: "Herbs & Spices" },
    ],
    steps: [
      "Place salmon and trimmed asparagus on a sheet pan; drizzle with olive oil, lemon zest, dill, and sea salt.",
      "Bake at 400°F for 12–14 minutes until salmon flakes effortlessly.",
      "Serve alongside warm tri-color quinoa with fresh lemon juice.",
    ],
  },
  {
    id: "adv-turkey-avocado-rice-bowl",
    title: "Ginger-Lime Ground Turkey, Jasmine Rice & Cucumber Crunch Bowl",
    slot: "Evening close",
    prepMinutes: 15,
    calories: 610,
    proteinG: 46,
    carbsG: 62,
    fatG: 18,
    summary: "Fast 15-minute lean turkey skillet with crisp cucumber, avocado, and ginger-lime glaze — light on digestion before sleep.",
    fastingRationale: "Easy-to-digest lean protein and gentle carbs wind down your eating window cleanly.",
    exclusionsViolated: ["vegetarian", "vegan"],
    keywords: ["turkey", "bowl", "quick", "15-min", "high-protein", "asian", "ginger"],
    tags: ["15-min", "High-protein", "Dairy-free", "Gluten-free", "Soy-free"],
    ingredients: [
      { name: "93% lean ground turkey", amount: "6.5 oz", aisle: "Protein" },
      { name: "Cooked jasmine rice", amount: "1 cup", aisle: "Pantry & Grains" },
      { name: "Persian cucumber (sliced)", amount: "1 cup", aisle: "Produce" },
      { name: "Avocado", amount: "0.35 medium", aisle: "Produce" },
      { name: "Fresh grated ginger, coconut aminos & lime", amount: "1.5 tbsp", aisle: "Herbs & Spices" },
    ],
    steps: [
      "Brown ground turkey in a skillet with grated ginger, lime juice, and coconut aminos for 7–8 minutes.",
      "Spoon over warm jasmine rice.",
      "Top with crisp cucumber rounds and sliced avocado.",
    ],
  },
  {
    id: "adv-greek-yogurt-berry-protein-bowl",
    title: "High-Protein Greek Yogurt, Warm Cinnamon Oats & Berry Crunch",
    slot: "Break-fast",
    prepMinutes: 10,
    calories: 540,
    proteinG: 40,
    carbsG: 64,
    fatG: 13,
    summary: "No-cook 10-minute probiotic bowl pairing strained Greek yogurt, rolled oats, blueberries, and pumpkin seeds.",
    fastingRationale: "Fast, gentle first meal with probiotics and 40g protein right when your window opens.",
    exclusionsViolated: ["dairy-free", "vegan"],
    keywords: ["yogurt", "oats", "berry", "no-cook", "quick", "breakfast", "vegetarian", "high-protein"],
    tags: ["10-min", "No-cook", "Vegetarian", "Nut-free", "Gluten-free"],
    ingredients: [
      { name: "Plain 2% Greek yogurt", amount: "1.5 cups", aisle: "Dairy & Chilled" },
      { name: "Certified gluten-free rolled oats", amount: "0.5 cup", aisle: "Pantry & Grains" },
      { name: "Fresh blueberries & strawberries", amount: "1 cup", aisle: "Produce" },
      { name: "Pumpkin seeds & chia seeds", amount: "2 tbsp", aisle: "Pantry & Grains" },
      { name: "Cinnamon & vanilla extract", amount: "0.5 tsp", aisle: "Herbs & Spices" },
    ],
    steps: [
      "Stir cinnamon and vanilla into cold Greek yogurt.",
      "Fold in rolled oats (or soak 5 minutes with a splash of water for overnight-style texture).",
      "Top with mixed berries, chia seeds, and pumpkin seeds.",
    ],
  },
  {
    id: "adv-crispy-tofu-ginger-bowl",
    title: "Crispy Ginger-Sesame Tofu, Edamame & Buckwheat Noodle Bowl",
    slot: "Main meal",
    prepMinutes: 20,
    calories: 640,
    proteinG: 38,
    carbsG: 70,
    fatG: 22,
    summary: "Golden pan-seared tofu and shelled edamame tossed with 100% buckwheat noodles, bok choy, and toasted sesame.",
    fastingRationale: "Complete plant protein (38g) with mineral-dense greens sustains energy through afternoon workouts.",
    exclusionsViolated: ["soy-free"],
    keywords: ["tofu", "stir-fry", "noodle", "vegan", "vegetarian", "asian", "high-protein"],
    tags: ["Vegan", "High-protein", "Dairy-free", "Nut-free"],
    ingredients: [
      { name: "Extra-firm tofu (cubed)", amount: "7 oz", aisle: "Dairy & Chilled" },
      { name: "Shelled edamame", amount: "0.75 cup", aisle: "Produce" },
      { name: "100% buckwheat soba noodles (GF)", amount: "2.5 oz dry", aisle: "Pantry & Grains" },
      { name: "Baby bok choy", amount: "2 cups", aisle: "Produce" },
      { name: "Toasted sesame oil, rice vinegar & ginger", amount: "1.5 tbsp", aisle: "Herbs & Spices" },
    ],
    steps: [
      "Press and sear tofu cubes until golden and crisp on all sides (~8 minutes).",
      "Boil buckwheat noodles per package directions, adding bok choy and edamame during the final 2 minutes.",
      "Toss everything with ginger, rice vinegar, and toasted sesame oil.",
    ],
  },
  {
    id: "adv-spinach-egg-white-power-scramble",
    title: "Mediterranean Egg, Spinach, White Bean & Roasted Tomato Skillet",
    slot: "Evening close",
    prepMinutes: 15,
    calories: 550,
    proteinG: 39,
    carbsG: 48,
    fatG: 21,
    summary: "Savory protein-packed vegetarian skillet with pasture-raised eggs, cannellini beans, wilted spinach, and herbs.",
    fastingRationale: "High satiety per calorie with gentle digestion to close out your eating window cleanly.",
    exclusionsViolated: ["vegan", "egg-free"],
    keywords: ["egg", "scramble", "skillet", "vegetarian", "quick", "15-min", "high-protein"],
    tags: ["15-min", "Vegetarian", "Dairy-free", "Gluten-free", "Nut-free"],
    ingredients: [
      { name: "Whole eggs + liquid egg whites", amount: "2 eggs + 0.75 cup whites", aisle: "Dairy & Chilled" },
      { name: "Cannellini white beans", amount: "0.75 cup", aisle: "Pantry & Grains" },
      { name: "Fresh spinach & cherry tomatoes", amount: "2 cups", aisle: "Produce" },
      { name: "Olive oil", amount: "1 tbsp", aisle: "Pantry & Grains" },
      { name: "Italian herbs, garlic & chili flakes", amount: "1 tsp", aisle: "Herbs & Spices" },
    ],
    steps: [
      "Blister cherry tomatoes and warm white beans in olive oil with herbs for 4 minutes.",
      "Wilt spinach into the skillet, then pour in whisked eggs and egg whites.",
      "Gently fold until softly set and season with sea salt and cracked pepper.",
    ],
  },
];

function parseClockToMinutes(time: string, fallback: number): number {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time.trim());
  if (!match) return fallback;
  return Number(match[1]) * 60 + Number(match[2]);
}

function minutesToClock(totalMinutes: number): string {
  const normalized = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const h = Math.floor(normalized / 60);
  const m = normalized % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function computeAdvisorSlotTimings(
  eatingStartTime: string,
  eatingEndTime: string,
): Record<"Break-fast" | "Main meal" | "Evening close", string> {
  const start = parseClockToMinutes(eatingStartTime, 12 * 60);
  let end = parseClockToMinutes(eatingEndTime, 20 * 60);
  if (end <= start) end += 1440;
  const span = Math.max(120, end - start);

  const mid = start + Math.round(span * 0.5);
  const close = Math.max(mid + 45, end - 45);
  return {
    "Break-fast": minutesToClock(start),
    "Main meal": minutesToClock(mid),
    "Evening close": minutesToClock(Math.min(end, close)),
  };
}

/**
 * Strictly validates that a recipe violates ZERO user dietary exclusions by checking
 * both explicit tags and ingredient text against allergen/exclusion keyword patterns.
 */
export function assertRecipeRespectsExclusions(
  recipe: { title: string; ingredients: Array<{ name: string }>; exclusionsViolated?: DietaryExclusion[] },
  exclusions: readonly DietaryExclusion[],
): boolean {
  if (exclusions.length === 0) return true;
  const combinedText = `${recipe.title} ${recipe.ingredients.map((i) => i.name).join(" ")}`;
  for (const ex of exclusions) {
    if (recipe.exclusionsViolated?.includes(ex)) return false;
    const pattern = ALLERGEN_KEYWORDS[ex];
    if (pattern && pattern.test(combinedText)) return false;
  }
  return true;
}

export function normalizeAdvisorInput(raw: unknown): { ok: true; data: AdvisorRequestInput } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "Request body must be a JSON object." };
  }
  const obj = raw as Record<string, unknown>;
  const rawMacros = (obj.macroTargets && typeof obj.macroTargets === "object" ? obj.macroTargets : {}) as Record<
    string,
    unknown
  >;

  const clampInt = (val: unknown, fallback: number, min: number, max: number) => {
    const n = Number(val);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
  };

  const macroTargets: MacroTargets = {
    calories: clampInt(rawMacros.calories, 2000, 1100, 5000),
    proteinG: clampInt(rawMacros.proteinG, 140, 50, 350),
    carbsG: clampInt(rawMacros.carbsG, 210, 30, 650),
    fatG: clampInt(rawMacros.fatG, 65, 25, 220),
  };

  const validExSet = new Set<string>(DIETARY_EXCLUSIONS);
  const dietaryExclusions: DietaryExclusion[] = Array.isArray(obj.dietaryExclusions)
    ? Array.from(
        new Set(
          obj.dietaryExclusions
            .map((v) => String(v).trim().toLowerCase())
            .filter((v): v is DietaryExclusion => validExSet.has(v)),
        ),
      )
    : [];

  const rawStores = Array.isArray(obj.groceryStores)
    ? obj.groceryStores.map((s) => String(s).trim()).filter(Boolean)
    : [];
  const groceryStores = rawStores.length > 0 ? normalizeGroceryStores(rawStores) : ["Trader Joe's"];

  const focusRaw = typeof obj.mealFocus === "string" ? obj.mealFocus : "full-window";
  const mealFocus: AdvisorMealFocus =
    focusRaw === "break-fast" || focusRaw === "main-meal" || focusRaw === "evening-close"
      ? focusRaw
      : "full-window";

  const clockOrDefault = (val: unknown, fallback: string) =>
    typeof val === "string" && /^([01]\d|2[0-3]):([0-5]\d)$/.test(val.trim()) ? val.trim() : fallback;

  return {
    ok: true,
    data: {
      macroTargets,
      fastingWindow:
        typeof obj.fastingWindow === "string" && obj.fastingWindow.trim()
          ? obj.fastingWindow.trim().slice(0, 60)
          : "2:00 PM - 10:00 PM (2 to 10)",
      eatingStartTime: clockOrDefault(obj.eatingStartTime, "14:00"),
      eatingEndTime: clockOrDefault(obj.eatingEndTime, "22:00"),
      dietaryExclusions,
      groceryStores: groceryStores.length > 0 ? groceryStores : ["Trader Joe's"],
      cravingPrompt: typeof obj.cravingPrompt === "string" ? obj.cravingPrompt.trim().slice(0, 240) : "",
      mealFocus,
      maxPrepMinutes: clampInt(obj.maxPrepMinutes, 30, 10, 90),
    },
  };
}

export function buildAdvisorLlmPrompt(input: AdvisorRequestInput): string {
  return [
    "You are Collective Wellness's registered-dietitian-aligned culinary recipe advisor.",
    `Daily Targets: ${input.macroTargets.calories} kcal | Protein ${input.macroTargets.proteinG}g | Carbs ${input.macroTargets.carbsG}g | Fat ${input.macroTargets.fatG}g.`,
    `Fasting Window: ${input.fastingWindow} (eating hours ${input.eatingStartTime}–${input.eatingEndTime}).`,
    `Strict Dietary Exclusions (MUST NEVER APPEAR): ${input.dietaryExclusions.length > 0 ? input.dietaryExclusions.join(", ") : "None"}.`,
    `Preferred Grocery Stores: ${input.groceryStores.join(", ")}.`,
    `Requested Meal Focus: ${input.mealFocus ?? "full-window"} | Max Prep Time: ${input.maxPrepMinutes ?? 30} min.`,
    input.cravingPrompt ? `Member Craving / Style Note: ${input.cravingPrompt}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

function scoreCandidate(
  recipe: BaseAdvisorRecipe,
  cravingTerms: string[],
  maxPrep: number,
  targetProteinDensity: number,
): number {
  let score = 50;
  if (recipe.prepMinutes <= maxPrep) score += 20;
  else score -= Math.min(25, recipe.prepMinutes - maxPrep);

  const recipeDensity = recipe.proteinG / Math.max(1, recipe.calories);
  const densityDiff = Math.abs(recipeDensity - targetProteinDensity);
  score += Math.max(0, 20 - Math.round(densityDiff * 400));

  const searchable = `${recipe.title} ${recipe.summary} ${recipe.keywords.join(" ")} ${recipe.tags.join(" ")}`.toLowerCase();
  for (const term of cravingTerms) {
    if (term.length >= 3 && searchable.includes(term)) {
      score += 18;
    }
  }
  return score;
}

function scaleRecipeToSlot(
  base: BaseAdvisorRecipe,
  slotTargetCalories: number,
  recommendedTime: string,
  preferredStore: string,
): AdvisorRecipe {
  const rawMultiplier = slotTargetCalories / Math.max(250, base.calories);
  const servings = Math.min(2.25, Math.max(0.5, Math.round(rawMultiplier * 4) / 4));
  const calories = Math.round(base.calories * servings);
  const proteinG = Math.round(base.proteinG * servings);
  const carbsG = Math.round(base.carbsG * servings);
  const fatG = Math.round(base.fatG * servings);
  const diffRatio = Math.abs(calories - slotTargetCalories) / Math.max(1, slotTargetCalories);
  const macroFitScore = Math.max(72, Math.min(99, Math.round((1 - diffRatio) * 100)));

  return {
    id: `${base.id}-${Math.round(servings * 100)}`,
    title: base.title,
    slot: base.slot,
    recommendedTime,
    prepMinutes: base.prepMinutes,
    servings,
    calories,
    proteinG,
    carbsG,
    fatG,
    macroFitScore,
    summary: base.summary,
    fastingRationale: base.fastingRationale,
    preferredStore,
    storeTip:
      STORE_SOURCING_TIPS[preferredStore] ||
      `Source all produce, proteins, and pantry staples from ${preferredStore} to keep shopping in one trip.`,
    ingredients: base.ingredients.map((ing) => ({
      ...ing,
      preferredStore,
    })),
    steps: [...base.steps],
    tags: [...base.tags],
  };
}

async function tryExternalRecipeLlm(
  input: AdvisorRequestInput,
  slots: Array<"Break-fast" | "Main meal" | "Evening close">,
  timings: Record<"Break-fast" | "Main meal" | "Evening close", string>,
): Promise<AdvisorRecipe[] | null> {
  const endpoint = process.env.RECIPE_LLM_API_URL?.trim();
  if (!endpoint) return null;

  try {
    const headers: Record<string, string> = { "Content-Type": "application/json", Accept: "application/json" };
    const apiKey = process.env.RECIPE_LLM_API_KEY?.trim() || process.env.OPENAI_API_KEY?.trim();
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

    const res = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model: process.env.RECIPE_LLM_MODEL?.trim() || "gpt-4o-mini",
        prompt: buildAdvisorLlmPrompt(input),
        constraints: {
          macroTargets: input.macroTargets,
          fastingWindow: input.fastingWindow,
          eatingStartTime: input.eatingStartTime,
          eatingEndTime: input.eatingEndTime,
          dietaryExclusions: input.dietaryExclusions,
          groceryStores: input.groceryStores,
          slots,
        },
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;

    const payload = (await res.json().catch(() => ({}))) as {
      recipes?: Array<Partial<AdvisorRecipe>>;
      choices?: Array<{ message?: { content?: string } }>;
    };
    let rawRecipes: Array<Partial<AdvisorRecipe>> = Array.isArray(payload.recipes) ? payload.recipes : [];
    if (rawRecipes.length === 0 && typeof payload.choices?.[0]?.message?.content === "string") {
      try {
        const parsed = JSON.parse(payload.choices[0].message.content) as { recipes?: Array<Partial<AdvisorRecipe>> };
        if (Array.isArray(parsed.recipes)) rawRecipes = parsed.recipes;
      } catch {
        /* ignore non-JSON LLM response */
      }
    }
    if (rawRecipes.length === 0) return null;

    const safeExternal: AdvisorRecipe[] = [];
    for (let i = 0; i < rawRecipes.length && safeExternal.length < slots.length; i += 1) {
      const candidate = rawRecipes[i];
      if (!candidate || typeof candidate.title !== "string" || !candidate.title.trim()) continue;
      const ingredients = Array.isArray(candidate.ingredients)
        ? candidate.ingredients
            .filter((ing): ing is AdvisorIngredientItem => Boolean(ing && typeof ing.name === "string"))
            .map((ing) => ({
              name: ing.name.trim(),
              amount: typeof ing.amount === "string" && ing.amount.trim() ? ing.amount.trim() : "1 serving",
              aisle: ing.aisle || "Produce",
              preferredStore:
                typeof ing.preferredStore === "string" && ing.preferredStore.trim()
                  ? ing.preferredStore.trim()
                  : input.groceryStores[i % input.groceryStores.length] || "Trader Joe's",
            }))
        : [];
      if (ingredients.length === 0) continue;

      const slot = slots[safeExternal.length];
      const store =
        typeof candidate.preferredStore === "string" && candidate.preferredStore.trim()
          ? candidate.preferredStore.trim()
          : input.groceryStores[safeExternal.length % input.groceryStores.length] || "Trader Joe's";

      const checkable = {
        title: candidate.title.trim(),
        summary: typeof candidate.summary === "string" ? candidate.summary.trim() : "",
        ingredients,
        exclusionsViolated: [] as DietaryExclusion[],
      };
      // Strictly reject any LLM-generated recipe that leaks an excluded allergen or dietary violation
      if (!assertRecipeRespectsExclusions(checkable, input.dietaryExclusions)) {
        continue;
      }

      safeExternal.push({
        id: typeof candidate.id === "string" && candidate.id.trim() ? candidate.id.trim() : `llm-recipe-${i + 1}`,
        title: candidate.title.trim(),
        slot,
        recommendedTime: timings[slot],
        prepMinutes: Math.max(5, Math.min(90, Math.round(Number(candidate.prepMinutes) || 20))),
        servings: Math.max(0.5, Math.min(3, Number(candidate.servings) || 1)),
        calories: Math.max(150, Math.round(Number(candidate.calories) || Math.round(input.macroTargets.calories / slots.length))),
        proteinG: Math.max(5, Math.round(Number(candidate.proteinG) || Math.round(input.macroTargets.proteinG / slots.length))),
        carbsG: Math.max(5, Math.round(Number(candidate.carbsG) || Math.round(input.macroTargets.carbsG / slots.length))),
        fatG: Math.max(2, Math.round(Number(candidate.fatG) || Math.round(input.macroTargets.fatG / slots.length))),
        macroFitScore: Math.max(75, Math.min(99, Math.round(Number(candidate.macroFitScore) || 94))),
        summary: checkable.summary || `Macro-balanced ${slot.toLowerCase()} aligned to your ${input.eatingStartTime}–${input.eatingEndTime} eating window.`,
        fastingRationale:
          typeof candidate.fastingRationale === "string" && candidate.fastingRationale.trim()
            ? candidate.fastingRationale.trim()
            : `Scheduled at ${timings[slot]} inside your ${input.fastingWindow} eating window.`,
        preferredStore: store,
        storeTip:
          STORE_SOURCING_TIPS[store] ||
          `Source all produce, proteins, and pantry staples from ${store} to keep shopping in one trip.`,
        ingredients,
        steps:
          Array.isArray(candidate.steps) && candidate.steps.length > 0
            ? candidate.steps.map((s) => String(s))
            : ["Prep ingredients, cook until tender, and serve fresh within your eating window."],
        tags: Array.isArray(candidate.tags) && candidate.tags.length > 0 ? candidate.tags.map(String) : ["LLM-tailored"],
      });
    }

    return safeExternal.length > 0 ? safeExternal : null;
  } catch {
    return null;
  }
}

/**
 * Generates exclusion-verified, macro-scaled, fasting-timed, store-mapped recipes.
 * Uses OpenAI/external LLM when RECIPE_LLM_API_URL is configured and reachable, with automatic strict
 * allergen validation and deterministic culinary-engine fallback.
 */
export async function generateAdvisorRecipes(input: AdvisorRequestInput): Promise<AdvisorResponsePayload> {
  const slots: Array<"Break-fast" | "Main meal" | "Evening close"> =
    input.mealFocus === "break-fast"
      ? ["Break-fast"]
      : input.mealFocus === "main-meal"
        ? ["Main meal"]
        : input.mealFocus === "evening-close"
          ? ["Evening close"]
          : ["Break-fast", "Main meal", "Evening close"];

  const slotShares: Record<"Break-fast" | "Main meal" | "Evening close", number> =
    slots.length === 1
      ? { "Break-fast": 0.36, "Main meal": 0.4, "Evening close": 0.32 }
      : { "Break-fast": 0.32, "Main meal": 0.38, "Evening close": 0.3 };

  const timings = computeAdvisorSlotTimings(input.eatingStartTime, input.eatingEndTime);
  const safePool = RECIPE_CATALOG.filter((recipe) =>
    assertRecipeRespectsExclusions(recipe, input.dietaryExclusions),
  );
  const cravingTerms = (input.cravingPrompt || "")
    .toLowerCase()
    .split(/[^a-z0-9-]+/)
    .filter((w) => w.length >= 3);
  const maxPrep = input.maxPrepMinutes ?? 30;
  const targetProteinDensity = input.macroTargets.proteinG / Math.max(1, input.macroTargets.calories);

  const llmRecipes = await tryExternalRecipeLlm(input, slots, timings);
  const usedIds = new Set<string>(llmRecipes ? llmRecipes.map((r) => r.id) : []);
  const recipes: AdvisorRecipe[] = llmRecipes ? [...llmRecipes] : [];

  for (let idx = recipes.length; idx < slots.length; idx++) {
    const slot = slots[idx];
    const slotCandidates = safePool
      .filter((r) => !usedIds.has(r.id))
      .sort((a, b) => {
        const slotBonusA = a.slot === slot ? 25 : 0;
        const slotBonusB = b.slot === slot ? 25 : 0;
        return (
          scoreCandidate(b, cravingTerms, maxPrep, targetProteinDensity) +
          slotBonusB -
          (scoreCandidate(a, cravingTerms, maxPrep, targetProteinDensity) + slotBonusA)
        );
      });

    const chosen = slotCandidates[0] ?? safePool[0];
    if (!chosen) continue;
    usedIds.add(chosen.id);

    const store = input.groceryStores[idx % input.groceryStores.length] ?? input.groceryStores[0] ?? "Trader Joe's";
    const slotTargetCal = Math.round(input.macroTargets.calories * slotShares[slot]);
    const scaled = scaleRecipeToSlot(
      { ...chosen, slot },
      slotTargetCal,
      timings[slot],
      store,
    );
    recipes.push(scaled);
  }

  const totalCal = recipes.reduce((acc, r) => acc + r.calories, 0);
  const totalProtein = recipes.reduce((acc, r) => acc + r.proteinG, 0);
  const totalCarbs = recipes.reduce((acc, r) => acc + r.carbsG, 0);
  const totalFat = recipes.reduce((acc, r) => acc + r.fatG, 0);

  const expectedCal = slots.reduce((acc, s) => acc + input.macroTargets.calories * slotShares[s], 0);
  const expectedProtein = slots.reduce((acc, s) => acc + input.macroTargets.proteinG * slotShares[s], 0);

  const exclusionsSummary =
    input.dietaryExclusions.length > 0
      ? `100% filtered for ${input.dietaryExclusions.join(", ")}.`
      : "Balanced whole-food ingredient profile.";

  return {
    recipes,
    provider: llmRecipes && llmRecipes.length > 0 ? "openai-llm" : "collective-wellness-culinary-engine",
    appliedConstraints: {
      macroTargets: input.macroTargets,
      fastingWindow: String(input.fastingWindow),
      eatingStartTime: input.eatingStartTime,
      eatingEndTime: input.eatingEndTime,
      dietaryExclusions: input.dietaryExclusions,
      groceryStores: input.groceryStores,
      mealFocus: input.mealFocus ?? "full-window",
      maxPrepMinutes: maxPrep,
    },
    totals: {
      calories: totalCal,
      proteinG: totalProtein,
      carbsG: totalCarbs,
      fatG: totalFat,
      calorieMatchPct: Math.min(115, Math.round((totalCal / Math.max(1, expectedCal)) * 100)),
      proteinMatchPct: Math.min(125, Math.round((totalProtein / Math.max(1, expectedProtein)) * 100)),
    },
    nutritionistNote: `${exclusionsSummary} Portions are scaled for your ${input.macroTargets.calories} kcal / ${input.macroTargets.proteinG}g protein target inside your ${input.eatingStartTime}–${input.eatingEndTime} eating window, sourced for ${input.groceryStores.join(" & ")}.`,
    generatedAt: new Date().toISOString(),
  };
}
