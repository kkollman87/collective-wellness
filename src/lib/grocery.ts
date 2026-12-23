export const GROCERY_CATEGORIES = [
  "Produce",
  "Proteins",
  "Dairy & Alternatives",
  "Grains & Legumes",
  "Nuts, Seeds & Pantry",
  "Other",
] as const;

export type GroceryCategory = (typeof GROCERY_CATEGORIES)[number];
export type UnitDimension = "mass" | "volume" | "count";

export type RawGroceryIngredient =
  | string
  | {
      name: string;
      quantity?: number;
      unit?: string;
      category?: GroceryCategory;
      stores?: string[];
    };

export type NormalizedUnitAmount = {
  dimension: UnitDimension;
  baseAmount: number; // grams for mass, ml for volume, count for count
  displayQuantity: number;
  displayUnit: string;
  formatted: string;
};

export type CompiledGroceryItem = {
  id: string;
  canonicalKey: string;
  name: string;
  category: GroceryCategory;
  amounts: NormalizedUnitAmount[];
  quantityDisplay: string;
  occurrences: number;
  stores: string[];
};

export type GroceryCategoryGroup = {
  category: GroceryCategory;
  items: CompiledGroceryItem[];
};

export type CompiledGroceryList = {
  items: CompiledGroceryItem[];
  groups: GroceryCategoryGroup[];
  totalItems: number;
  rawIngredientCount: number;
  deduplicatedCount: number;
};

const MASS_TO_GRAMS: Record<string, number> = {
  mg: 0.001,
  milligram: 0.001,
  milligrams: 0.001,
  g: 1,
  gram: 1,
  grams: 1,
  gm: 1,
  gms: 1,
  kg: 1000,
  kilogram: 1000,
  kilograms: 1000,
  oz: 28.3495,
  ounce: 28.3495,
  ounces: 28.3495,
  lb: 453.592,
  lbs: 453.592,
  pound: 453.592,
  pounds: 453.592,
};

const VOLUME_TO_ML: Record<string, number> = {
  ml: 1,
  milliliter: 1,
  milliliters: 1,
  dl: 100,
  deciliter: 100,
  deciliters: 100,
  l: 1000,
  liter: 1000,
  liters: 1000,
  litre: 1000,
  litres: 1000,
  tsp: 4.92892,
  tsps: 4.92892,
  teaspoon: 4.92892,
  teaspoons: 4.92892,
  tbsp: 14.7868,
  tbs: 14.7868,
  tbl: 14.7868,
  tbls: 14.7868,
  tablespoon: 14.7868,
  tablespoons: 14.7868,
  "fl oz": 29.5735,
  floz: 29.5735,
  "fluid oz": 29.5735,
  "fluid ounce": 29.5735,
  "fluid ounces": 29.5735,
  cup: 236.588,
  cups: 236.588,
  pt: 473.176,
  pint: 473.176,
  pints: 473.176,
  qt: 946.353,
  quart: 946.353,
  quarts: 946.353,
  gal: 3785.41,
  gallon: 3785.41,
  gallons: 3785.41,
};

const PURE_COUNT_UNITS = new Set([
  "count",
  "each",
  "ea",
  "piece",
  "pieces",
  "pc",
  "pcs",
  "whole",
  "unit",
  "units",
  "item",
  "items",
  "serving",
  "servings",
]);

const CONTAINER_UNITS: Record<string, { singular: string; plural: string }> = {
  clove: { singular: "clove", plural: "cloves" },
  cloves: { singular: "clove", plural: "cloves" },
  bunch: { singular: "bunch", plural: "bunches" },
  bunches: { singular: "bunch", plural: "bunches" },
  slice: { singular: "slice", plural: "slices" },
  slices: { singular: "slice", plural: "slices" },
  can: { singular: "can", plural: "cans" },
  cans: { singular: "can", plural: "cans" },
  head: { singular: "head", plural: "heads" },
  heads: { singular: "head", plural: "heads" },
  fillet: { singular: "fillet", plural: "fillets" },
  fillets: { singular: "fillet", plural: "fillets" },
  stalk: { singular: "stalk", plural: "stalks" },
  stalks: { singular: "stalk", plural: "stalks" },
  sprig: { singular: "sprig", plural: "sprigs" },
  sprigs: { singular: "sprig", plural: "sprigs" },
  bag: { singular: "bag", plural: "bags" },
  bags: { singular: "bag", plural: "bags" },
  jar: { singular: "jar", plural: "jars" },
  jars: { singular: "jar", plural: "jars" },
  bottle: { singular: "bottle", plural: "bottles" },
  bottles: { singular: "bottle", plural: "bottles" },
  box: { singular: "box", plural: "boxes" },
  boxes: { singular: "box", plural: "boxes" },
  pkg: { singular: "package", plural: "packages" },
  pkgs: { singular: "package", plural: "packages" },
  package: { singular: "package", plural: "packages" },
  packages: { singular: "package", plural: "packages" },
  carton: { singular: "carton", plural: "cartons" },
  cartons: { singular: "carton", plural: "cartons" },
  scoop: { singular: "scoop", plural: "scoops" },
  scoops: { singular: "scoop", plural: "scoops" },
  stick: { singular: "stick", plural: "sticks" },
  sticks: { singular: "stick", plural: "sticks" },
  loaf: { singular: "loaf", plural: "loaves" },
  loaves: { singular: "loaf", plural: "loaves" },
  ear: { singular: "ear", plural: "ears" },
  ears: { singular: "ear", plural: "ears" },
  pinch: { singular: "pinch", plural: "pinches" },
  pinches: { singular: "pinch", plural: "pinches" },
  dash: { singular: "dash", plural: "dashes" },
  dashes: { singular: "dash", plural: "dashes" },
  handful: { singular: "handful", plural: "handfuls" },
  handfuls: { singular: "handful", plural: "handfuls" },
};

const PREP_MODIFIERS = new Set([
  "fresh",
  "freshly",
  "organic",
  "raw",
  "chopped",
  "diced",
  "sliced",
  "minced",
  "roasted",
  "steamed",
  "cooked",
  "uncooked",
  "dried",
  "frozen",
  "extra",
  "virgin",
  "extra-virgin",
  "baby",
  "lacinato",
  "curly",
  "pasture",
  "pasture-raised",
  "wild",
  "wild-caught",
  "atlantic",
  "firm",
  "extra-firm",
  "boneless",
  "skinless",
  "large",
  "medium",
  "small",
  "washed",
  "rinsed",
  "drained",
  "peeled",
  "pitted",
  "seeded",
  "seedless",
  "trimmed",
  "halved",
  "quartered",
  "grated",
  "shredded",
  "crushed",
  "toasted",
  "blanched",
  "sauteed",
  "grilled",
  "baked",
  "boiled",
  "seared",
  "finely",
  "coarsely",
  "thinly",
  "roughly",
  "lightly",
  "unsweetened",
  "plain",
  "nonfat",
  "fat-free",
  "low-fat",
  "reduced-fat",
  "full-fat",
  "unsalted",
  "salted",
  "canned",
  "packed",
  "ripe",
  "chilled",
  "cold",
  "warm",
  "florets",
  "spears",
  "wedges",
  "chunks",
  "strips",
  "cubes",
  "and",
  "or",
  "divided",
  "optional",
]);

const INGREDIENT_ALIASES: Record<string, string> = {
  evoo: "Olive oil",
  "olive oil": "Olive oil",
  "sesame oil": "Sesame oil",
  "avocado oil": "Avocado oil",
  "coconut oil": "Coconut oil",
  oats: "Rolled oats",
  "rolled oat": "Rolled oats",
  "rolled oats": "Rolled oats",
  "old-fashioned oats": "Rolled oats",
  "old fashioned oats": "Rolled oats",
  "greek yogurt": "Greek yogurt",
  "oat milk": "Oat milk",
  "almond milk": "Almond milk",
  "soy milk": "Soy milk",
  "coconut milk": "Coconut milk",
  "almond butter": "Almond butter",
  "peanut butter": "Peanut butter",
  "cashew butter": "Cashew butter",
  "apple cider vinegar": "Apple cider vinegar",
  "garlic powder": "Garlic powder",
  "onion powder": "Onion powder",
  "black pepper": "Black pepper",
  "red pepper flakes": "Red pepper flakes",
  "chicken broth": "Chicken broth",
  "vegetable broth": "Vegetable broth",
  "bone broth": "Bone broth",
  "soy sauce": "Soy sauce",
  "sparkling water": "Sparkling water",
  seltzer: "Sparkling water",
  blueberry: "Blueberries",
  blueberries: "Blueberries",
  raspberry: "Raspberries",
  raspberries: "Raspberries",
  strawberry: "Strawberries",
  strawberries: "Strawberries",
  blackberry: "Blackberries",
  blackberries: "Blackberries",
  almond: "Almonds",
  almonds: "Almonds",
  walnut: "Walnuts",
  walnuts: "Walnuts",
  "chia seed": "Chia seeds",
  "chia seeds": "Chia seeds",
  "hemp heart": "Hemp hearts",
  "hemp hearts": "Hemp hearts",
  "pumpkin seed": "Pumpkin seeds",
  "pumpkin seeds": "Pumpkin seeds",
  pepita: "Pumpkin seeds",
  pepitas: "Pumpkin seeds",
  "ground flaxseed": "Flaxseed",
  "flax seed": "Flaxseed",
  flaxseed: "Flaxseed",
  egg: "Eggs",
  eggs: "Eggs",
  spinach: "Spinach",
  "spinach leaves": "Spinach",
  kale: "Kale",
  "kale leaves": "Kale",
  "leafy green": "Leafy greens",
  "leafy greens": "Leafy greens",
  "sweet potato": "Sweet potatoes",
  "sweet potatoes": "Sweet potatoes",
  avocado: "Avocados",
  avocados: "Avocados",
  quinoa: "Quinoa",
  cinnamon: "Cinnamon",
  "ground cinnamon": "Cinnamon",
  "chicken breast": "Chicken breast",
  chicken: "Chicken breast",
  "ground turkey": "Ground turkey",
  "ground beef": "Ground beef",
  farro: "Farro",
  cucumber: "Cucumbers",
  cucumbers: "Cucumbers",
  tofu: "Tofu",
  edamame: "Edamame",
  "jasmine rice": "Jasmine rice",
  "brown rice": "Brown rice",
  broccoli: "Broccoli",
  chickpea: "Chickpeas",
  chickpeas: "Chickpeas",
  garbanzo: "Chickpeas",
  "garbanzo bean": "Chickpeas",
  "garbanzo beans": "Chickpeas",
  "red lentil": "Red lentils",
  "red lentils": "Red lentils",
  carrot: "Carrots",
  carrots: "Carrots",
  shrimp: "Shrimp",
  asparagus: "Asparagus",
  lemon: "Lemons",
  lemons: "Lemons",
  lime: "Limes",
  limes: "Limes",
  salmon: "Salmon",
  "black bean": "Black beans",
  "black beans": "Black beans",
  "bell pepper": "Bell peppers",
  "bell peppers": "Bell peppers",
  "red bell pepper": "Bell peppers",
  "yellow bell pepper": "Bell peppers",
  "green bell pepper": "Bell peppers",
  tomato: "Tomatoes",
  tomatoes: "Tomatoes",
  "cherry tomato": "Tomatoes",
  "cherry tomatoes": "Tomatoes",
  "roma tomato": "Tomatoes",
  "roma tomatoes": "Tomatoes",
  garlic: "Garlic",
  "garlic clove": "Garlic",
  "garlic cloves": "Garlic",
  scallion: "Green onions",
  scallions: "Green onions",
  "green onion": "Green onions",
  "green onions": "Green onions",
  "spring onion": "Green onions",
  "spring onions": "Green onions",
  cilantro: "Cilantro",
  "coriander leaves": "Cilantro",
  "seasonal fruit": "Seasonal fruit",
  bean: "Beans",
  beans: "Beans",
};

const CATEGORY_KEYWORDS: Array<{ category: GroceryCategory; pattern: RegExp }> = [
  // High-precedence compound pantry items that contain produce, dairy, or protein words.
  {
    category: "Nuts, Seeds & Pantry",
    pattern:
      /\b((almond|peanut|cashew|sunflower|nut)\s+butter|tahini|vinegar|broth|stock|(garlic|onion|chili|curry|cocoa|baking)\s+powder|(black|white|cayenne|cracked)\s+pepper|red\s+pepper\s+flakes|peppercorns?|(olive|sesame|avocado|coconut|vegetable|canola)\s+oil|soy\s+sauce|tamari|fish\s+sauce|worcestershire|hot\s+sauce|sriracha|salsa|mustard|ketchup|mayo(nnaise)?|hummus|pesto|marinara|tomato\s+(paste|sauce))\b/i,
  },
  // Dairy & plant-based milk alternatives before grains/nuts so "oat milk" & "almond milk" stay in Dairy & Alternatives.
  {
    category: "Dairy & Alternatives",
    pattern:
      /\b(yogurt|milk|cheese|kefir|butter|ghee|cream|half-and-half|whey|cottage\s+cheese|ricotta|mozzarella|parmesan|cheddar|feta|sour\s+cream)\b/i,
  },
  {
    category: "Produce",
    pattern:
      /\b(spinach|kale|leafy\s+greens?|arugula|chard|collards?|broccoli|cauliflower|brussels?\s+sprouts?|asparagus|carrots?|bell\s+peppers?|jalapenos?|cucumbers?|avocados?|blueberries|raspberries|strawberries|blackberries|berries|lemons?|limes?|oranges?|grapefruits?|sweet\s+potatoes?|potatoes?|tomatoes?|onions?|scallions?|shallots?|garlic|ginger|lettuce|cabbage|fruit|apples?|bananas?|pears?|peaches?|mangos?|mangoes?|pineapple|grapes?|celery|zucchini|squash|eggplant|mushrooms?|beets?|radishes?|corn|green\s+beans?|peas|cilantro|parsley|basil|mint|dill|rosemary|thyme|chives)\b/i,
  },
  {
    category: "Proteins",
    pattern:
      /\b(chicken|salmon|shrimp|tofu|eggs?|edamame|turkey|beef|tempeh|tuna|cod|halibut|tilapia|sardines?|mackerel|trout|steak|pork|lamb|bison|seitan|protein\s+powder)\b/i,
  },
  {
    category: "Grains & Legumes",
    pattern:
      /\b(oats?|quinoa|farro|rice|chickpeas?|lentils?|beans?|pasta|noodles?|bread|sourdough|tortillas?|pita|barley|couscous|buckwheat|millet|bulgur|polenta|cornmeal|flour|crackers?|granola)\b/i,
  },
  {
    category: "Nuts, Seeds & Pantry",
    pattern:
      /\b(almonds?|walnuts?|cashews?|peanuts?|pecans?|pistachios?|macadamia|hazelnuts?|pine\s+nuts?|chia|hemp|pumpkin\s+seeds?|pepitas?|flax(seeds?)?|sunflower|sesame|oil|cinnamon|cumin|paprika|turmeric|oregano|nutmeg|cardamom|honey|maple|agave|sugar|salt|pepper|spices?|seasoning|sparkling\s+water|seltzer|coffee|tea|matcha|cacao|dark\s+chocolate|olives?|capers?)\b/i,
  },
];

function stripDiacritics(text: string): string {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

function singularizeWord(word: string): string {
  if (word.length <= 3) return word;
  if (word.endsWith("ies") && word.length > 4) return `${word.slice(0, -3)}y`;
  if (word.endsWith("oes") && word.length > 4) return word.slice(0, -2);
  if (/(ches|shes|xes|zes)$/.test(word) && word.length > 4) return word.slice(0, -2);
  if (word.endsWith("ves") && word.length > 4) return `${word.slice(0, -3)}f`;
  if (word.endsWith("s") && !word.endsWith("ss") && !word.endsWith("us") && !word.endsWith("is")) {
    return word.slice(0, -1);
  }
  return word;
}

function titleCase(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return "";
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

export function canonicalizeIngredientName(rawName: string): { key: string; displayName: string } {
  const cleaned = stripDiacritics(rawName)
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/[,;•*!?"'()]+/g, " ")
    .replace(/\s+-\s+/g, " ")
    .replace(/^[-–—]+|[-–—]+$/g, " ")
    .replace(/^of\s+/i, "")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned) return { key: "", displayName: "" };

  // Direct alias hit before stripping modifiers (preserves e.g. "rolled oats", "sweet potato", "red lentils", "ground turkey").
  if (INGREDIENT_ALIASES[cleaned]) {
    const displayName = INGREDIENT_ALIASES[cleaned];
    return { key: displayName.toLowerCase(), displayName };
  }

  const tokens = cleaned
    .split(" ")
    .map((token) => token.replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, ""))
    .filter(Boolean);
  if (tokens.length === 0) return { key: "", displayName: "" };

  const cleanedJoined = tokens.join(" ");
  if (INGREDIENT_ALIASES[cleanedJoined]) {
    const displayName = INGREDIENT_ALIASES[cleanedJoined];
    return { key: displayName.toLowerCase(), displayName };
  }

  const filtered = tokens.filter((token) => !PREP_MODIFIERS.has(token));
  const coreTokens = filtered.length > 0 ? filtered : tokens;
  const joined = coreTokens.join(" ");

  if (INGREDIENT_ALIASES[joined]) {
    const displayName = INGREDIENT_ALIASES[joined];
    return { key: displayName.toLowerCase(), displayName };
  }

  const singularTokens = [...coreTokens];
  singularTokens[singularTokens.length - 1] = singularizeWord(singularTokens[singularTokens.length - 1]);
  const singularJoined = singularTokens.join(" ");

  if (INGREDIENT_ALIASES[singularJoined]) {
    const displayName = INGREDIENT_ALIASES[singularJoined];
    return { key: displayName.toLowerCase(), displayName };
  }

  const displayName = titleCase(joined);
  return { key: singularJoined, displayName };
}

export function classifyIngredientCategory(name: string): GroceryCategory {
  for (const rule of CATEGORY_KEYWORDS) {
    if (rule.pattern.test(name)) return rule.category;
  }
  return "Other";
}

function parseQuantityToken(token: string): number | null {
  const trimmed = token.trim();
  if (!trimmed) return null;
  if (/^\d+\s+\d+\/\d+$/.test(trimmed)) {
    const [whole, frac] = trimmed.split(/\s+/);
    const [num, den] = frac.split("/").map(Number);
    if (den > 0) return Number(whole) + num / den;
  }
  if (/^\d+\/\d+$/.test(trimmed)) {
    const [num, den] = trimmed.split("/").map(Number);
    if (den > 0) return num / den;
  }
  const num = Number(trimmed);
  return Number.isFinite(num) && num > 0 ? num : null;
}

export function normalizeUnit(rawUnit?: string): {
  dimension: UnitDimension;
  factorToBase: number;
  containerKey?: string;
} {
  const cleaned = (rawUnit ?? "").trim().toLowerCase().replace(/\.$/, "").replace(/\s+/g, " ");
  if (!cleaned || PURE_COUNT_UNITS.has(cleaned)) {
    return { dimension: "count", factorToBase: 1 };
  }
  if (cleaned in MASS_TO_GRAMS) {
    return { dimension: "mass", factorToBase: MASS_TO_GRAMS[cleaned] };
  }
  if (cleaned in VOLUME_TO_ML) {
    return { dimension: "volume", factorToBase: VOLUME_TO_ML[cleaned] };
  }
  if (cleaned in CONTAINER_UNITS) {
    return { dimension: "count", factorToBase: 1, containerKey: CONTAINER_UNITS[cleaned].singular };
  }
  return { dimension: "count", factorToBase: 1 };
}

const UNICODE_FRACTIONS: Record<string, string> = {
  "¼": "1/4",
  "½": "1/2",
  "¾": "3/4",
  "⅓": "1/3",
  "⅔": "2/3",
  "⅛": "1/8",
  "⅜": "3/8",
  "⅝": "5/8",
  "⅞": "7/8",
};

function normalizeUnicodeFractions(raw: string): string {
  return raw
    .replace(/(\d)([¼½¾⅓⅔⅛⅜⅝⅞])/g, (_, whole: string, frac: string) => `${whole} ${UNICODE_FRACTIONS[frac]}`)
    .replace(/[¼½¾⅓⅔⅛⅜⅝⅞]/g, (frac) => UNICODE_FRACTIONS[frac] ?? frac)
    .replace(/\b(\d+)-(\d+\/\d+)\b/g, "$1 $2");
}

function stripLeadingOf(name: string): string {
  return name.replace(/^of\s+/i, "").trim();
}

/**
 * Splits multi-item user input (e.g. "2 tbsp olive oil, 1 lb salmon") into separate ingredient lines
 * while keeping comma-separated prep descriptors intact (e.g. "2 cups spinach, washed and chopped").
 */
export function splitIngredientInput(raw: string): string[] {
  const normalized = raw.replace(/\r\n/g, "\n").trim();
  if (!normalized) return [];

  const chunks: string[] = [];
  for (const line of normalized.split(/[\n;]+/)) {
    const trimmedLine = line.trim();
    if (!trimmedLine) continue;
    const parts = trimmedLine.split(/,\s*(?=(?:\d|[¼½¾⅓⅔⅛⅜⅝⅞]))/);
    for (const part of parts) {
      const clean = part.trim();
      if (clean) chunks.push(clean);
    }
  }
  return chunks;
}

export function parseIngredientString(raw: string): { name: string; quantity: number; unit: string } {
  const trimmed = normalizeUnicodeFractions(raw).trim().replace(/\s+/g, " ");
  if (!trimmed) return { name: "", quantity: 1, unit: "count" };

  // Handle multiplier form e.g. "2 x 150 g tofu" or "2x 6 oz salmon".
  const multiMatch = trimmed.match(/^(\d+(?:\.\d+)?)\s*[x×]\s*(\d+\s+\d+\/\d+|\d+\/\d+|\d+(?:\.\d+)?)\s*(.+)$/i);
  if (multiMatch) {
    const multiplier = parseQuantityToken(multiMatch[1]) ?? 1;
    const inner = parseIngredientString(`${multiMatch[2]} ${multiMatch[3]}`);
    return {
      name: inner.name,
      quantity: roundFriendly(multiplier * inner.quantity, 4),
      unit: inner.unit,
    };
  }

  // Handle leading quantity range e.g. "2-3 cloves garlic" or "1 to 2 tbsp olive oil" -> take upper bound for shopping safety.
  const rangeNormalized = trimmed.replace(
    /^(\d+(?:\.\d+)?|\d+\/\d+)\s*(?:-|–|—|to)\s*(\d+(?:\.\d+)?|\d+\/\d+)\s+/i,
    "$2 ",
  );

  // Match optional leading quantity (e.g. "1 1/2", "3/4", "2.5", "200") and optional unit.
  const qtyMatch = rangeNormalized.match(/^(\d+\s+\d+\/\d+|\d+\/\d+|\d+(?:\.\d+)?)\s*(.*)$/);
  if (!qtyMatch) {
    return { name: trimmed, quantity: 1, unit: "count" };
  }

  const quantity = parseQuantityToken(qtyMatch[1]) ?? 1;
  const remainder = qtyMatch[2].trim();
  if (!remainder) return { name: trimmed, quantity, unit: "count" };

  // Check two-word fluid ounce units first ("fl oz", "fl. oz.", "fluid oz", "fluid ounces").
  const flOzMatch = remainder.match(/^(fl\.?\s*oz\.?|fluid\s+ounces?|fluid\s+oz\.?)\s+(.+)$/i);
  if (flOzMatch) {
    return { name: stripLeadingOf(flOzMatch[2]), quantity, unit: "fl oz" };
  }

  // Check single-word unit prefix, including parenthetical package weight e.g. "2 cans (15 oz) black beans".
  const wordMatch = remainder.match(/^([a-zA-Z]+\.?)\s+(.+)$/);
  if (wordMatch) {
    const candidateUnit = wordMatch[1].toLowerCase().replace(/\.$/, "");
    if (
      candidateUnit in MASS_TO_GRAMS ||
      candidateUnit in VOLUME_TO_ML ||
      PURE_COUNT_UNITS.has(candidateUnit) ||
      candidateUnit in CONTAINER_UNITS
    ) {
      let restName = stripLeadingOf(wordMatch[2]);
      if (candidateUnit in CONTAINER_UNITS) {
        const parenWeight = restName.match(
          /^\((\d+\s+\d+\/\d+|\d+\/\d+|\d+(?:\.\d+)?)\s*(fl\.?\s*oz\.?|[a-zA-Z]+\.?)\)\s+(.+)$/i,
        );
        if (parenWeight) {
          const innerQty = parseQuantityToken(parenWeight[1]);
          const innerUnit = parenWeight[2].toLowerCase().replace(/\.$/, "").replace(/\s+/g, " ");
          const normalizedInner = innerUnit.startsWith("fl") ? "fl oz" : innerUnit;
          if (innerQty && (normalizedInner in MASS_TO_GRAMS || normalizedInner in VOLUME_TO_ML)) {
            return {
              name: stripLeadingOf(parenWeight[3]),
              quantity: roundFriendly(quantity * innerQty, 4),
              unit: normalizedInner,
            };
          }
        }
      }
      restName = stripLeadingOf(restName);
      return { name: restName, quantity, unit: candidateUnit };
    }
  }

  return { name: stripLeadingOf(remainder), quantity, unit: "count" };
}

function roundFriendly(value: number, decimals = 2): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

export function formatNormalizedAmount(
  dimension: UnitDimension,
  baseAmount: number,
  containerKey?: string,
): NormalizedUnitAmount {
  const safeBase = Number.isFinite(baseAmount) && baseAmount > 0 ? baseAmount : 0;

  if (dimension === "mass") {
    if (safeBase >= 1000) {
      const kg = roundFriendly(safeBase / 1000, 2);
      return { dimension, baseAmount: safeBase, displayQuantity: kg, displayUnit: "kg", formatted: `${kg} kg` };
    }
    const grams = Math.round(safeBase);
    return { dimension, baseAmount: safeBase, displayQuantity: grams, displayUnit: "g", formatted: `${grams} g` };
  }

  if (dimension === "volume") {
    if (safeBase >= 1000) {
      const liters = roundFriendly(safeBase / 1000, 2);
      return { dimension, baseAmount: safeBase, displayQuantity: liters, displayUnit: "L", formatted: `${liters} L` };
    }
    if (safeBase >= VOLUME_TO_ML.cup * 0.45) {
      const cups = roundFriendly(safeBase / VOLUME_TO_ML.cup, 2);
      const unit = cups === 1 ? "cup" : "cups";
      return { dimension, baseAmount: safeBase, displayQuantity: cups, displayUnit: unit, formatted: `${cups} ${unit}` };
    }
    if (safeBase >= VOLUME_TO_ML.tbsp * 0.9) {
      const tbsp = Math.max(0.5, Math.round((safeBase / VOLUME_TO_ML.tbsp) * 2) / 2);
      return { dimension, baseAmount: safeBase, displayQuantity: tbsp, displayUnit: "tbsp", formatted: `${tbsp} tbsp` };
    }
    const tsp = Math.max(0.25, Math.round((safeBase / VOLUME_TO_ML.tsp) * 4) / 4);
    return { dimension, baseAmount: safeBase, displayQuantity: tsp, displayUnit: "tsp", formatted: `${tsp} tsp` };
  }

  const count = roundFriendly(safeBase, 2);
  if (containerKey && containerKey in CONTAINER_UNITS) {
    const labels = CONTAINER_UNITS[containerKey];
    const displayUnit = count === 1 ? labels.singular : labels.plural;
    return {
      dimension: "count",
      baseAmount: safeBase,
      displayQuantity: count,
      displayUnit,
      formatted: `${count} ${displayUnit}`,
    };
  }
  return { dimension: "count", baseAmount: safeBase, displayQuantity: count, displayUnit: "count", formatted: `${count}` };
}

export function compileGroceryList(
  rawIngredients: readonly RawGroceryIngredient[],
  defaultStores: readonly string[] = [],
): CompiledGroceryList {
  const buckets = new Map<
    string,
    {
      canonicalKey: string;
      name: string;
      category: GroceryCategory;
      dimensions: Map<UnitDimension, number>;
      containers: Map<string, number>;
      occurrences: number;
      stores: Set<string>;
    }
  >();

  let rawCount = 0;

  for (const entry of rawIngredients) {
    const parsed =
      typeof entry === "string"
        ? { ...parseIngredientString(entry), category: undefined, stores: undefined }
        : {
            name: entry.name,
            quantity: Number.isFinite(entry.quantity) && (entry.quantity ?? 0) > 0 ? (entry.quantity as number) : 1,
            unit: entry.unit ?? "count",
            category: entry.category,
            stores: entry.stores,
          };

    const { key, displayName } = canonicalizeIngredientName(parsed.name);
    if (!key) continue;
    rawCount += 1;

    const { dimension, factorToBase, containerKey } = normalizeUnit(parsed.unit);
    const addedBase = parsed.quantity * factorToBase;
    const category = parsed.category ?? classifyIngredientCategory(displayName);

    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        canonicalKey: key,
        name: displayName,
        category,
        dimensions: new Map<UnitDimension, number>(),
        containers: new Map<string, number>(),
        occurrences: 0,
        stores: new Set<string>(defaultStores),
      };
      buckets.set(key, bucket);
    }

    bucket.occurrences += 1;
    if (containerKey) {
      bucket.containers.set(containerKey, (bucket.containers.get(containerKey) ?? 0) + addedBase);
    } else {
      bucket.dimensions.set(dimension, (bucket.dimensions.get(dimension) ?? 0) + addedBase);
    }
    if (parsed.stores) {
      for (const store of parsed.stores) {
        if (store.trim()) bucket.stores.add(store.trim());
      }
    }
  }

  const dimensionOrder: UnitDimension[] = ["mass", "volume", "count"];
  const items: CompiledGroceryItem[] = [...buckets.values()].map((bucket) => {
    const amounts: NormalizedUnitAmount[] = dimensionOrder
      .filter((dim) => bucket.dimensions.has(dim))
      .map((dim) => formatNormalizedAmount(dim, bucket.dimensions.get(dim) ?? 0));

    const containerEntries = [...bucket.containers.entries()].sort(([a], [b]) => a.localeCompare(b));
    for (const [containerKey, total] of containerEntries) {
      amounts.push(formatNormalizedAmount("count", total, containerKey));
    }

    return {
      id: bucket.canonicalKey.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "item",
      canonicalKey: bucket.canonicalKey,
      name: bucket.name,
      category: bucket.category,
      amounts,
      quantityDisplay: amounts.map((item) => item.formatted).join(" + "),
      occurrences: bucket.occurrences,
      stores: [...bucket.stores],
    };
  });

  const groups: GroceryCategoryGroup[] = GROCERY_CATEGORIES.map((category) => ({
    category,
    items: items
      .filter((item) => item.category === category)
      .sort((a, b) => a.name.localeCompare(b.name)),
  })).filter((group) => group.items.length > 0);

  const orderedItems = groups.flatMap((group) => group.items);

  return {
    items: orderedItems,
    groups,
    totalItems: orderedItems.length,
    rawIngredientCount: rawCount,
    deduplicatedCount: Math.max(0, rawCount - orderedItems.length),
  };
}

export const GROCERY_CHECKED_STORAGE_KEY = "collective-wellness:grocery-checked";

export function groceryCheckedStorageKey(scope?: string | null): string {
  const trimmed = typeof scope === "string" ? scope.trim().toLowerCase() : "";
  return trimmed ? `${GROCERY_CHECKED_STORAGE_KEY}:${trimmed}` : GROCERY_CHECKED_STORAGE_KEY;
}

type CheckedStorage = Pick<Storage, "getItem" | "setItem">;

export function loadCheckedGroceryIds(storage: CheckedStorage, scope?: string | null): string[] {
  try {
    const raw = storage.getItem(groceryCheckedStorageKey(scope));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

export function saveCheckedGroceryIds(ids: readonly string[], storage: CheckedStorage, scope?: string | null): void {
  try {
    storage.setItem(groceryCheckedStorageKey(scope), JSON.stringify([...new Set(ids)]));
  } catch {
    /* ignore storage quota errors */
  }
}

export const GROCERY_EXTRA_STORAGE_KEY = "collective-wellness:grocery-extra";

export type SavedGroceryState = {
  checkedIds: string[];
  extraItems: string[];
  daysCount: number;
};

export function groceryExtraStorageKey(scope?: string | null): string {
  const trimmed = typeof scope === "string" ? scope.trim().toLowerCase() : "";
  return trimmed ? `${GROCERY_EXTRA_STORAGE_KEY}:${trimmed}` : GROCERY_EXTRA_STORAGE_KEY;
}

export function loadExtraGroceryItems(storage: CheckedStorage, scope?: string | null): string[] {
  try {
    const raw = storage.getItem(groceryExtraStorageKey(scope));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string" && item.trim().length > 0).slice(0, 80)
      : [];
  } catch {
    return [];
  }
}

export function saveExtraGroceryItems(items: readonly string[], storage: CheckedStorage, scope?: string | null): void {
  try {
    const cleaned = items.map((item) => item.trim()).filter(Boolean).slice(0, 80);
    storage.setItem(groceryExtraStorageKey(scope), JSON.stringify(cleaned));
  } catch {
    /* ignore storage quota errors */
  }
}
