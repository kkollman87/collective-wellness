import { describe, expect, test } from "vitest";
import {
  canonicalizeIngredientName,
  classifyIngredientCategory,
  compileGroceryList,
  GROCERY_CATEGORIES,
  loadCheckedGroceryIds,
  parseIngredientString,
  saveCheckedGroceryIds,
  splitIngredientInput,
} from "../../src/lib/grocery";
import { buildMultiDayMealPlan } from "../../src/lib/meals";

describe("grocery ingredient deduplication, unit normalization, and category grouping", () => {
  test("deduplicates aliases, prep modifiers, casing, and singular/plural variants into one item", () => {
    expect(canonicalizeIngredientName("Extra virgin olive oil").displayName).toBe("Olive oil");
    expect(canonicalizeIngredientName("EVOO").displayName).toBe("Olive oil");
    expect(canonicalizeIngredientName("Fresh organic blueberries").displayName).toBe("Blueberries");
    expect(canonicalizeIngredientName("blueberry").displayName).toBe("Blueberries");
    expect(canonicalizeIngredientName("Lacinato kale").displayName).toBe("Kale");
    expect(canonicalizeIngredientName("Pasture-raised eggs").displayName).toBe("Eggs");

    const compiled = compileGroceryList([
      "1 tbsp extra virgin olive oil",
      "3 tsp EVOO",
      "2 tbsp Olive Oil",
      "1/2 cup fresh blueberries",
      "1 1/2 cups blueberry",
      "2 roasted carrots",
      "3 fresh carrot",
    ]);

    expect(compiled.totalItems).toBe(3);
    expect(compiled.rawIngredientCount).toBe(7);
    expect(compiled.deduplicatedCount).toBe(4);

    const oliveOil = compiled.items.find((item) => item.name === "Olive oil");
    // 1 tbsp + 3 tsp (= 1 tbsp) + 2 tbsp = 4 tbsp
    expect(oliveOil?.quantityDisplay).toBe("4 tbsp");
    expect(oliveOil?.category).toBe("Nuts, Seeds & Pantry");

    const blueberries = compiled.items.find((item) => item.name === "Blueberries");
    // 0.5 cup + 1.5 cups = 2 cups
    expect(blueberries?.quantityDisplay).toBe("2 cups");
    expect(blueberries?.category).toBe("Produce");

    const carrots = compiled.items.find((item) => item.name === "Carrots");
    expect(carrots?.quantityDisplay).toBe("5");
    expect(carrots?.category).toBe("Produce");
  });

  test("normalizes mass, volume, and mixed dimensions safely without corrupting totals", () => {
    expect(parseIngredientString("1 1/2 cups rolled oats")).toEqual({
      name: "rolled oats",
      quantity: 1.5,
      unit: "cups",
    });

    const compiled = compileGroceryList([
      { name: "Chicken breast", quantity: 8, unit: "oz" },
      { name: "Boneless skinless chicken breast", quantity: 1, unit: "lb" },
      { name: "Chicken", quantity: 320, unit: "g" },
      // Mixed dimension check: avocado listed in both grams and count stays cleanly separated inside one deduplicated item.
      { name: "Avocado", quantity: 150, unit: "g" },
      { name: "Fresh avocados", quantity: 2, unit: "count" },
      // Volume rollover: 16 tbsp = 1 cup -> 16 tbsp + 1 cup = 2 cups
      { name: "Rolled oats", quantity: 16, unit: "tbsp" },
      { name: "Old-fashioned oats", quantity: 1, unit: "cup" },
    ]);

    const chicken = compiled.items.find((item) => item.name === "Chicken breast");
    // 8 oz (226.8g) + 1 lb (453.6g) + 320g = 1000.4g -> 1 kg
    expect(chicken?.quantityDisplay).toBe("1 kg");
    expect(chicken?.category).toBe("Proteins");

    const avocado = compiled.items.find((item) => item.name === "Avocados");
    expect(avocado?.quantityDisplay).toBe("150 g + 2");
    expect(avocado?.occurrences).toBe(2);

    const oats = compiled.items.find((item) => item.name === "Rolled oats");
    expect(oats?.quantityDisplay).toBe("2 cups");
    expect(oats?.category).toBe("Grains & Legumes");
  });

  test("groups multi-day meal plans in deterministic aisle order and respects dietary exclusions", () => {
    const { days, compiledGrocery } = buildMultiDayMealPlan(
      {
        fastingWindow: "16:8",
        macroTargets: { calories: 2100, proteinG: 145, carbsG: 220, fatG: 65 },
        dietaryExclusions: ["vegan", "nut-free"],
        groceryStores: ["Trader Joe's", "Costco"],
      },
      5,
    );

    expect(days).toHaveLength(5);
    expect(compiledGrocery.totalItems).toBeGreaterThan(0);
    expect(compiledGrocery.deduplicatedCount).toBeGreaterThan(0);

    // Groups strictly follow GROCERY_CATEGORIES aisle order.
    const groupOrder = compiledGrocery.groups.map((group) => GROCERY_CATEGORIES.indexOf(group.category));
    expect(groupOrder).toEqual([...groupOrder].sort((a, b) => a - b));

    // No dairy, meat, eggs, or nuts leak into the compiled vegan/nut-free list.
    const names = compiledGrocery.items.map((item) => item.name.toLowerCase());
    expect(names.some((name) => /chicken|salmon|shrimp|egg|yogurt|almond/.test(name))).toBe(false);

    // Every item carries the user's preferred stores.
    expect(compiledGrocery.items.every((item) => item.stores.includes("Trader Joe's") && item.stores.includes("Costco"))).toBe(true);
    expect(classifyIngredientCategory("Greek yogurt")).toBe("Dairy & Alternatives");
    expect(classifyIngredientCategory("Mystery exotic item")).toBe("Other");
  });

  test("persists checked grocery item IDs per user scope", () => {
    const map = new Map<string, string>();
    const storage = {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => {
        map.set(key, value);
      },
    };
    saveCheckedGroceryIds(["olive-oil", "quinoa", "olive-oil"], storage, "user-1");
    saveCheckedGroceryIds(["spinach"], storage, "user-2");

    expect(loadCheckedGroceryIds(storage, "user-1")).toEqual(["olive-oil", "quinoa"]);
    expect(loadCheckedGroceryIds(storage, "user-2")).toEqual(["spinach"]);
  });

  test("handles unicode fractions, tight spacing, fl oz, ml-to-L rollovers, invalid inputs, and storage errors", () => {
    expect(parseIngredientString("½ cup fresh blueberries")).toEqual({
      name: "fresh blueberries",
      quantity: 0.5,
      unit: "cup",
    });
    expect(parseIngredientString("1¼ lbs chicken breast")).toEqual({
      name: "chicken breast",
      quantity: 1.25,
      unit: "lbs",
    });
    expect(parseIngredientString("200g salmon")).toEqual({
      name: "salmon",
      quantity: 200,
      unit: "g",
    });
    expect(parseIngredientString("8 fl. oz. oat milk")).toEqual({
      name: "oat milk",
      quantity: 8,
      unit: "fl oz",
    });

    const compiled = compileGroceryList([
      "600 ml oat milk",
      "450 ml oat milk",
      "½ cup blueberries",
      "1/2 cup blueberries",
      // Blank, zero, divide-by-zero, and negative inputs stay safe and never produce NaN.
      "",
      "   ",
      "1/0 cups rolled oats",
      { name: "Quinoa", quantity: Number.NaN, unit: "cup" },
      { name: "Quinoa", quantity: -3, unit: "cup" },
      { name: "  !Jalapeno!  ", quantity: 2, unit: "count" },
    ]);

    const oatMilk = compiled.items.find((item) => item.name === "Oat milk");
    // 600 ml + 450 ml = 1050 ml -> 1.05 L
    expect(oatMilk?.quantityDisplay).toBe("1.05 L");
    expect(oatMilk?.category).toBe("Dairy & Alternatives");

    const berries = compiled.items.find((item) => item.name === "Blueberries");
    expect(berries?.quantityDisplay).toBe("1 cup");

    const jalapeno = compiled.items.find((item) => item.canonicalKey.includes("jalapeno"));
    expect(jalapeno?.id).toBe("jalapeno");

    // Empty input returns clean zeroed list.
    expect(compileGroceryList([])).toEqual({
      items: [],
      groups: [],
      totalItems: 0,
      rawIngredientCount: 0,
      deduplicatedCount: 0,
    });

    // Corrupt JSON and throwing storage never crash.
    const brokenStorage = {
      getItem: () => "{invalid",
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
    };
    expect(loadCheckedGroceryIds(brokenStorage, "u1")).toEqual([]);
    expect(() => saveCheckedGroceryIds(["olive-oil"], brokenStorage, "u1")).not.toThrow();
  });

  test("handles 'of' connectors, ranges, multipliers, package weights, container units, pints/quarts, diacritics, and compound aisle classification", () => {
    // Batch splitting splits separate quantity items while preserving comma prep suffixes.
    expect(splitIngredientInput("2 tbsp olive oil, 1 lb salmon")).toEqual(["2 tbsp olive oil", "1 lb salmon"]);
    expect(splitIngredientInput("2 cups baby spinach, washed and chopped")).toEqual([
      "2 cups baby spinach, washed and chopped",
    ]);

    // Parsing edge cases: "of", hyphenated mixed numbers, multipliers, ranges, parenthetical package weights.
    expect(parseIngredientString("2 cups of baby spinach")).toEqual({
      name: "baby spinach",
      quantity: 2,
      unit: "cups",
    });
    expect(parseIngredientString("1-1/2 cups rolled oats")).toEqual({
      name: "rolled oats",
      quantity: 1.5,
      unit: "cups",
    });
    expect(parseIngredientString("2 x 150 g firm tofu")).toEqual({
      name: "firm tofu",
      quantity: 300,
      unit: "g",
    });
    expect(parseIngredientString("2-3 cloves garlic")).toEqual({
      name: "garlic",
      quantity: 3,
      unit: "cloves",
    });
    expect(parseIngredientString("2 cans (15 oz) black beans")).toEqual({
      name: "black beans",
      quantity: 30,
      unit: "oz",
    });

    const compiled = compileGroceryList([
      "2 cups of baby spinach, washed and chopped",
      "2 cups spinach leaves",
      "1 pint fresh blueberries",
      "1 cup blueberry",
      "2 cloves garlic, minced",
      "3 cloves garlic",
      "1 head garlic",
      "2 cans (15 oz) black beans, drained and rinsed",
      "150 g black beans",
      "1 Jalapeño",
      "2 !Jalapeno!",
      "1 cup plain nonfat Greek yogurt",
      "1 cup Greek yogurt",
      "1 bunch scallions",
      "1 bunch green onions",
    ]);

    const spinach = compiled.items.find((item) => item.name === "Spinach");
    expect(spinach?.quantityDisplay).toBe("4 cups");
    expect(spinach?.category).toBe("Produce");

    // 1 pint (2 cups) + 1 cup = 3 cups
    const berries = compiled.items.find((item) => item.name === "Blueberries");
    expect(berries?.quantityDisplay).toBe("3 cups");

    // Distinct container units stay accurately labeled and separated (5 cloves + 1 head, never "6")
    const garlic = compiled.items.find((item) => item.name === "Garlic");
    expect(garlic?.quantityDisplay).toBe("5 cloves + 1 head");
    expect(garlic?.category).toBe("Produce");

    // 2 cans (15 oz = 850.485 g) + 150 g = 1000.485 g -> 1 kg
    const blackBeans = compiled.items.find((item) => item.name === "Black beans");
    expect(blackBeans?.quantityDisplay).toBe("1 kg");
    expect(blackBeans?.category).toBe("Grains & Legumes");

    // Diacritics & punctuation deduplicate cleanly into one item
    const jalapenos = compiled.items.filter((item) => item.id === "jalapeno");
    expect(jalapenos).toHaveLength(1);
    expect(jalapenos[0].quantityDisplay).toBe("3");
    expect(jalapenos[0].category).toBe("Produce");

    // Prep/fat modifiers deduplicate Greek yogurt cleanly
    const yogurt = compiled.items.find((item) => item.name === "Greek yogurt");
    expect(yogurt?.quantityDisplay).toBe("2 cups");
    expect(yogurt?.category).toBe("Dairy & Alternatives");

    // Scallions & green onions merge into Green onions (2 bunches)
    const greenOnions = compiled.items.find((item) => item.name === "Green onions");
    expect(greenOnions?.quantityDisplay).toBe("2 bunches");
    expect(greenOnions?.category).toBe("Produce");

    // Compound pantry items are NEVER misclassified by substring collisions
    expect(classifyIngredientCategory("Almond butter")).toBe("Nuts, Seeds & Pantry");
    expect(classifyIngredientCategory("Peanut butter")).toBe("Nuts, Seeds & Pantry");
    expect(classifyIngredientCategory("Apple cider vinegar")).toBe("Nuts, Seeds & Pantry");
    expect(classifyIngredientCategory("Garlic powder")).toBe("Nuts, Seeds & Pantry");
    expect(classifyIngredientCategory("Onion powder")).toBe("Nuts, Seeds & Pantry");
    expect(classifyIngredientCategory("Black pepper")).toBe("Nuts, Seeds & Pantry");
    expect(classifyIngredientCategory("Chicken broth")).toBe("Nuts, Seeds & Pantry");
    expect(classifyIngredientCategory("Soy sauce")).toBe("Nuts, Seeds & Pantry");
    expect(classifyIngredientCategory("Sparkling water")).toBe("Nuts, Seeds & Pantry");
    expect(classifyIngredientCategory("Almond milk")).toBe("Dairy & Alternatives");
    expect(classifyIngredientCategory("Oat milk")).toBe("Dairy & Alternatives");
    expect(classifyIngredientCategory("Eggplant")).toBe("Produce");
  });
});
