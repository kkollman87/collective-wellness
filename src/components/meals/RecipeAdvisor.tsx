"use client";

import { useCallback, useState, type FormEvent } from "react";
import { DIETARY_EXCLUSION_LABELS, type MealPlanConfig } from "../../lib/meals";
import {
  generateAdvisorRecipes,
  type AdvisorMealFocus,
  type AdvisorRecipe,
  type AdvisorResponsePayload,
} from "../../lib/recipe-advisor";
import { formatClockTime, type TimeFormat } from "../../lib/time-format";

export type RecipeAdvisorProps = {
  config: MealPlanConfig;
  timeFormat: TimeFormat;
  userScope?: string | null;
};

const QUICK_CRAVING_CHIPS: ReadonlyArray<string> = [
  "High-protein 15-min bowl",
  "Warm Mediterranean skillet",
  "Anti-inflammatory omega dinner",
  "Light sleep-friendly evening meal",
];

export default function RecipeAdvisor({
  config,
  timeFormat,
}: RecipeAdvisorProps) {
  const [cravingPrompt, setCravingPrompt] = useState("");
  const [mealFocus, setMealFocus] = useState<AdvisorMealFocus>("full-window");
  const [maxPrepMinutes, setMaxPrepMinutes] = useState<number>(30);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<AdvisorResponsePayload | null>(null);
  const [errorMessage, setErrorMessage] = useState("");
  const [addedRecipeIds, setAddedRecipeIds] = useState<Record<string, boolean>>({});

  const eatingRangeFormatted = `${formatClockTime(config.eatingStartTime, timeFormat)} ${
    timeFormat === "24h" ? "-" : "to"
  } ${formatClockTime(config.eatingEndTime, timeFormat)}`;

  const requestRecipes = useCallback(
    async (cravingOverride?: string) => {
      setLoading(true);
      setErrorMessage("");
      const activeCraving = cravingOverride ?? cravingPrompt;
      const payload = {
        macroTargets: config.macroTargets,
        fastingWindow: config.fastingWindow,
        eatingStartTime: config.eatingStartTime,
        eatingEndTime: config.eatingEndTime,
        dietaryExclusions: config.dietaryExclusions,
        groceryStores: config.groceryStores,
        cravingPrompt: activeCraving,
        mealFocus,
        maxPrepMinutes,
      };

      try {
        const res = await fetch("/api/meals/advisor", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        if (res.ok) {
          const data = (await res.json()) as AdvisorResponsePayload;
          setResult(data);
          return;
        }
        // Fallback deterministically when offline or on static Android export
        const localData = await generateAdvisorRecipes(payload);
        setResult(localData);
      } catch {
        try {
          const localData = await generateAdvisorRecipes(payload);
          setResult(localData);
        } catch {
          setErrorMessage("Unable to generate recipes right now. Please try again.");
        }
      } finally {
        setLoading(false);
      }
    },
    [config, cravingPrompt, maxPrepMinutes, mealFocus],
  );

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    void requestRecipes();
  };

  const handleCopyIngredients = useCallback((recipe: AdvisorRecipe) => {
    setAddedRecipeIds((prev) => ({ ...prev, [recipe.id]: true }));
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("collective-wellness:advisor-recipe-ingredients", {
          detail: {
            recipeId: recipe.id,
            title: recipe.title,
            preferredStore: recipe.preferredStore,
            ingredients: recipe.ingredients.map((i) => `${i.amount} ${i.name}`),
          },
        }),
      );
    }
  }, []);

  return (
    <section
      className="onboarding-group recipe-advisor-panel"
      aria-labelledby="recipe-advisor-heading"
      data-testid="recipe-advisor-panel"
    >
      <div className="recipe-advisor-head">
        <div>
          <p className="eyebrow">DYNAMIC LLM NUTRITION &amp; RECIPE ADVISOR</p>
          <h2 id="recipe-advisor-heading">Generate custom recipes matched to your macros &amp; stores.</h2>
          <p className="group-hint">
            Tailored live to your calorie/macro targets, eating window ({eatingRangeFormatted}), dietary exclusions, and preferred grocery stores.
          </p>
        </div>
        <span className="sh-status-badge tone-green" data-testid="recipe-advisor-macro-pill">
          {config.macroTargets.calories} kcal · {config.macroTargets.proteinG}g P
        </span>
      </div>

      <div className="recipe-advisor-constraints" data-testid="recipe-advisor-constraints">
        <span className="coaching-context-tag">Window: {eatingRangeFormatted}</span>
        <span className="coaching-context-tag">
          Exclusions:{" "}
          {config.dietaryExclusions.length > 0
            ? config.dietaryExclusions.map((ex) => DIETARY_EXCLUSION_LABELS[ex]).join(", ")
            : "None"}
        </span>
        <span className="coaching-context-tag">
          Stores: {config.groceryStores.length > 0 ? config.groceryStores.join(", ") : "Trader Joe's"}
        </span>
      </div>

      <div className="recipe-advisor-chips">
        <span className="unlisted-suggestions-label">Quick ideas:</span>
        {QUICK_CRAVING_CHIPS.map((idea) => (
          <button
            key={idea}
            type="button"
            className="fitness-sync-chip"
            disabled={loading}
            onClick={() => {
              setCravingPrompt(idea);
              void requestRecipes(idea);
            }}
          >
            {idea}
          </button>
        ))}
      </div>

      <form className="recipe-advisor-form" onSubmit={handleSubmit} data-testid="recipe-advisor-form">
        <label className="sr-only" htmlFor="recipe-advisor-craving">
          Recipe craving or flavor preference
        </label>
        <input
          id="recipe-advisor-craving"
          type="text"
          className="recipe-advisor-input"
          data-testid="recipe-advisor-craving-input"
          placeholder="Craving, cuisine, or pantry ingredients (e.g., smoky black bean bowl, high-protein quick dinner)..."
          maxLength={240}
          value={cravingPrompt}
          onChange={(e) => setCravingPrompt(e.target.value)}
        />
        <label className="sr-only" htmlFor="recipe-advisor-focus">
          Meal focus
        </label>
        <select
          id="recipe-advisor-focus"
          className="recipe-advisor-select"
          data-testid="recipe-advisor-focus-select"
          value={mealFocus}
          onChange={(e) => setMealFocus(e.target.value as AdvisorMealFocus)}
        >
          <option value="full-window">Full eating window (3 meals)</option>
          <option value="break-fast">Break-fast meal</option>
          <option value="main-meal">Main meal</option>
          <option value="evening-close">Evening close</option>
        </select>
        <label className="sr-only" htmlFor="recipe-advisor-prep">
          Max prep time
        </label>
        <select
          id="recipe-advisor-prep"
          className="recipe-advisor-select"
          data-testid="recipe-advisor-prep-select"
          value={maxPrepMinutes}
          onChange={(e) => setMaxPrepMinutes(Number(e.target.value))}
        >
          <option value={15}>≤ 15 min prep</option>
          <option value={30}>≤ 30 min prep</option>
          <option value={45}>≤ 45 min prep</option>
        </select>
        <button
          type="submit"
          className="primary-link compact-log-btn"
          data-testid="recipe-advisor-generate-btn"
          disabled={loading}
        >
          {loading ? "Generating..." : "Generate recipes ↗"}
        </button>
      </form>

      {errorMessage && (
        <p className="save-warning" role="alert">
          {errorMessage}
        </p>
      )}

      {result && (
        <div className="recipe-advisor-results" aria-live="polite" data-testid="recipe-advisor-results">
          <div className="recipe-advisor-summary-bar" data-testid="recipe-advisor-summary">
            <p className="recipe-advisor-note">{result.nutritionistNote}</p>
            <div className="recipe-advisor-totals">
              <strong>
                {result.totals.calories} kcal ({result.totals.calorieMatchPct}% match)
              </strong>
              <span>
                P {result.totals.proteinG}g · C {result.totals.carbsG}g · F {result.totals.fatG}g
              </span>
            </div>
          </div>

          <div className="recipe-advisor-grid">
            {result.recipes.map((recipe) => {
              const isAdded = Boolean(addedRecipeIds[recipe.id]);
              return (
                <div
                  key={recipe.id}
                  className="advisor-recipe-card"
                  data-testid="advisor-recipe-card"
                >
                  <div className="advisor-recipe-head">
                    <div>
                      <span className="module-tag">
                        {formatClockTime(recipe.recommendedTime, timeFormat)} · {recipe.slot.toUpperCase()} · {recipe.prepMinutes} MIN
                      </span>
                      <h3>{recipe.title}</h3>
                    </div>
                    <span className="sh-status-badge tone-green">{recipe.macroFitScore}% fit</span>
                  </div>

                  <p className="advisor-recipe-summary">{recipe.summary}</p>
                  <p className="advisor-recipe-fasting">
                    <strong>Fasting fit:</strong> {recipe.fastingRationale}
                  </p>

                  <div className="advisor-recipe-macros">
                    <strong>{recipe.calories} kcal</strong>
                    <span>Protein {recipe.proteinG}g</span>
                    <span>Carbs {recipe.carbsG}g</span>
                    <span>Fat {recipe.fatG}g</span>
                    <span>{recipe.servings}× portion</span>
                  </div>

                  <div className="advisor-recipe-store" data-testid="advisor-recipe-store">
                    <span className="coaching-kind-pill tone-trainer">Shop at {recipe.preferredStore}</span>
                    <small>{recipe.storeTip}</small>
                  </div>

                  <ul className="advisor-ingredient-list">
                    {recipe.ingredients.map((ing) => (
                      <li key={`${recipe.id}-${ing.name}`}>
                        <span>
                          <strong>{ing.amount}</strong> {ing.name}
                        </span>
                        <small>{ing.aisle}</small>
                      </li>
                    ))}
                  </ul>

                  <details className="advisor-steps-details">
                    <summary>View step-by-step preparation ({recipe.steps.length} steps)</summary>
                    <ol className="advisor-steps-list">
                      {recipe.steps.map((step, i) => (
                        <li key={`${recipe.id}-step-${i}`}>{step}</li>
                      ))}
                    </ol>
                  </details>

                  <div className="advisor-recipe-actions">
                    <button
                      type="button"
                      className={isAdded ? "frequency-option selected compact-log-btn" : "secondary-button compact-log-btn"}
                      data-testid={`advisor-add-grocery-${recipe.id}`}
                      onClick={() => handleCopyIngredients(recipe)}
                    >
                      {isAdded ? "Queued for grocery list ✓" : "Send ingredients to grocery list"}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
