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
  l: 1000,
  liter: 1000,
  liters: 1000,
  litre: 1000,
  litres: 1000,
  tsp: 4.92892,
  teaspoon: 4.92892,
  teaspoons: 4.92892,
  tbsp: 14.7868,
  tablespoon: 14.7868,
  tablespoons: 14.7868,
  "fl oz": 29.5735,
  floz: 29.5735,
  cup: 236.588,
  cups: 236.588,
};

const COUNT_UNITS = new Set([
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
  "clove",
  "cloves",
  "bunch",
  "bunches",
  "slice",
  "slices",
  "can",
  "cans",
  "head",
  "heads",
  "fillet",
  "fillets",
  "serving",
  "servings",
]);

const PREP_MODIFIERS = new Set([
  "fresh",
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
]);

const INGREDIENT_ALIASES: Record<string, string> = {
  evoo: "Olive oil",
  "olive oil": "Olive oil",
  "sesame oil": "Sesame oil",
  oats: "Rolled oats",
  "rolled oat": "Rolled oats",
  "rolled oats": "Rolled oats",
  "old-fashioned oats": "Rolled oats",
  "greek yogurt": "Greek yogurt",
  blueberry: "Blueberries",
  blueberries: "Blueberries",
  raspberry: "Raspberries",
  raspberries: "Raspberries",
  almond: "Almonds",
  almonds: "Almonds",
  "chia seed": "Chia seeds",
  "chia seeds": "Chia seeds",
  "hemp heart": "Hemp hearts",
  "hemp hearts": "Hemp hearts",
  "pumpkin seed": "Pumpkin seeds",
  "pumpkin seeds": "Pumpkin seeds",
  egg: "Eggs",
  eggs: "Eggs",
  spinach: "Spinach",
  kale: "Kale",
  "leafy green": "Leafy greens",
  "leafy greens": "Leafy greens",
  "sweet potato": "Sweet potatoes",
  "sweet potatoes": "Sweet potatoes",
  avocado: "Avocados",
  avocados: "Avocados",
  quinoa: "Quinoa",
  cinnamon: "Cinnamon",
  "chicken breast": "Chicken breast",
  chicken: "Chicken breast",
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
  salmon: "Salmon",
  "black bean": "Black beans",
  "black beans": "Black beans",
  "bell pepper": "Bell peppers",
  "bell peppers": "Bell peppers",
  "seasonal fruit": "Seasonal fruit",
  bean: "Beans",
  beans: "Beans",
};

const CATEGORY_KEYWORDS: Array<{ category: GroceryCategory; pattern: RegExp }> = [
  {
    category: "Produce",
    pattern:
      /\b(spinach|kale|leafy greens?|broccoli|asparagus|carrots?|bell peppers?|cucumbers?|avocados?|blueberries|raspberries|berries|lemons?|limes?|sweet potatoes?|potatoes?|tomatoes?|onions?|garlic|lettuce|fruit|apples?|bananas?|celery|zucchini|mushrooms?)\b/i,
  },
  {
    category: "Proteins",
    pattern: /\b(chicken|salmon|shrimp|tofu|eggs?|edamame|turkey|beef|tempeh|tuna|cod|steak|pork|seitan)\b/i,
  },
  {
    category: "Dairy & Alternatives",
    pattern: /\b(yogurt|milk|cheese|kefir|butter|cream|whey|cottage cheese|almond milk|oat milk|soy milk)\b/i,
  },
  {
    category: "Grains & Legumes",
    pattern: /\b(oats?|quinoa|farro|rice|chickpeas?|lentils?|beans?|pasta|bread|tortillas?|barley|couscous|buckwheat)\b/i,
  },
  {
    category: "Nuts, Seeds & Pantry",
    pattern:
      /\b(almonds?|walnuts?|cashews?|peanuts?|chia|hemp|pumpkin seeds?|flax|sunflower|olive oil|sesame oil|coconut oil|oil|cinnamon|vinegar|honey|maple|salt|pepper|spices?|tahini|nut butter)\b/i,
  },
];

function singularizeWord(word: string): string {
  if (word.length <= 3) return word;
  if (word.endsWith("ies") && word.length > 4) return `${word.slice(0, -3)}y`;
  if (word.endsWith("oes") && word.length > 4) return word.slice(0, -2);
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
  const cleaned = rawName
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/[,;]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned) return { key: "", displayName: "" };

  // Direct alias hit before stripping modifiers (preserves e.g. "rolled oats", "sweet potato", "red lentils").
  if (INGREDIENT_ALIASES[cleaned]) {
    const displayName = INGREDIENT_ALIASES[cleaned];
    return { key: displayName.toLowerCase(), displayName };
  }

  const tokens = cleaned.split(" ").filter(Boolean);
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

export function normalizeUnit(rawUnit?: string): { dimension: UnitDimension; factorToBase: number } {
  const cleaned = (rawUnit ?? "").trim().toLowerCase().replace(/\.$/, "");
  if (!cleaned || COUNT_UNITS.has(cleaned)) {
    return { dimension: "count", factorToBase: 1 };
  }
  if (cleaned in MASS_TO_GRAMS) {
    return { dimension: "mass", factorToBase: MASS_TO_GRAMS[cleaned] };
  }
  if (cleaned in VOLUME_TO_ML) {
    return { dimension: "volume", factorToBase: VOLUME_TO_ML[cleaned] };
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
    .replace(/[¼½¾⅓⅔⅛⅜⅝⅞]/g, (frac) => UNICODE_FRACTIONS[frac] ?? frac);
}

export function parseIngredientString(raw: string): { name: string; quantity: number; unit: string } {
  const trimmed = normalizeUnicodeFractions(raw).trim().replace(/\s+/g, " ");
  if (!trimmed) return { name: "", quantity: 1, unit: "count" };

  // Match optional leading quantity (e.g. "1 1/2", "3/4", "2.5", "200") and optional unit.
  const qtyMatch = trimmed.match(/^(\d+\s+\d+\/\d+|\d+\/\d+|\d+(?:\.\d+)?)\s*(.*)$/);
  if (!qtyMatch) {
    return { name: trimmed, quantity: 1, unit: "count" };
  }

  const quantity = parseQuantityToken(qtyMatch[1]) ?? 1;
  const remainder = qtyMatch[2].trim();
  if (!remainder) return { name: trimmed, quantity, unit: "count" };

  // Check two-word unit "fl oz" first.
  const flOzMatch = remainder.match(/^(fl\.?\s*oz\.?)\s+(.+)$/i);
  if (flOzMatch) {
    return { name: flOzMatch[2].trim(), quantity, unit: "fl oz" };
  }

  // Check single-word unit prefix.
  const wordMatch = remainder.match(/^([a-zA-Z]+\.?)\s+(.+)$/);
  if (wordMatch) {
    const candidateUnit = wordMatch[1].toLowerCase().replace(/\.$/, "");
    if (candidateUnit in MASS_TO_GRAMS || candidateUnit in VOLUME_TO_ML || COUNT_UNITS.has(candidateUnit)) {
      return { name: wordMatch[2].trim(), quantity, unit: candidateUnit };
    }
  }

  return { name: remainder, quantity, unit: "count" };
}

function roundFriendly(value: number, decimals = 2): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

export function formatNormalizedAmount(dimension: UnitDimension, baseAmount: number): NormalizedUnitAmount {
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

    const { dimension, factorToBase } = normalizeUnit(parsed.unit);
    const addedBase = parsed.quantity * factorToBase;
    const category = parsed.category ?? classifyIngredientCategory(displayName);

    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        canonicalKey: key,
        name: displayName,
        category,
        dimensions: new Map<UnitDimension, number>(),
        occurrences: 0,
        stores: new Set<string>(defaultStores),
      };
      buckets.set(key, bucket);
    }

    bucket.occurrences += 1;
    bucket.dimensions.set(dimension, (bucket.dimensions.get(dimension) ?? 0) + addedBase);
    if (parsed.stores) {
      for (const store of parsed.stores) {
        if (store.trim()) bucket.stores.add(store.trim());
      }
    }
  }

  const dimensionOrder: UnitDimension[] = ["mass", "volume", "count"];
  const items: CompiledGroceryItem[] = [...buckets.values()].map((bucket) => {
    const amounts = dimensionOrder
      .filter((dim) => bucket.dimensions.has(dim))
      .map((dim) => formatNormalizedAmount(dim, bucket.dimensions.get(dim) ?? 0));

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
