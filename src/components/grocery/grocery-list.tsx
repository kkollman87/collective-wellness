"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  compileGroceryList,
  loadCheckedGroceryIds,
  loadExtraGroceryItems,
  saveCheckedGroceryIds,
  saveExtraGroceryItems,
  splitIngredientInput,
  type GroceryCategory,
  type RawGroceryIngredient,
} from "../../lib/grocery";
import { buildMultiDayMealPlan, type MealPlanConfig } from "../../lib/meals";

const PLAN_DAY_OPTIONS = [1, 3, 5, 7] as const;
const QUICK_GROCERY_SUGGESTIONS = [
  "2 lemons",
  "1 avocado",
  "16 oz sparkling water",
  "170 g Greek yogurt",
] as const;

type GroceryApiResponse = {
  checkedIds?: string[];
  extraItems?: string[];
  daysCount?: number;
};

type GroceryListProps = {
  config: MealPlanConfig;
  userScope?: string | null;
  defaultDays?: number;
  onAddGroceryStore?: (storeName: string) => void;
};

export default function GroceryList({
  config,
  userScope = null,
  defaultDays = 3,
  onAddGroceryStore,
}: GroceryListProps) {
  const [daysCount, setDaysCount] = useState<number>(defaultDays);
  const [checkedIds, setCheckedIds] = useState<string[]>([]);
  const [hideChecked, setHideChecked] = useState<boolean>(false);
  const [activeCategory, setActiveCategory] = useState<GroceryCategory | "all">("all");
  const [extraInput, setExtraInput] = useState<string>("");
  const [customStoreInput, setCustomStoreInput] = useState<string>("");
  const [extraItems, setExtraItems] = useState<string[]>([]);
  const [syncBadge, setSyncBadge] = useState<string>("Saved on this device");

  const userEditedRef = useRef(false);
  const stateRef = useRef({ checkedIds, extraItems, daysCount });

  useEffect(() => {
    stateRef.current = { checkedIds, extraItems, daysCount };
  }, [checkedIds, extraItems, daysCount]);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    userEditedRef.current = false;

    async function hydrateGroceryState() {
      const localChecked = loadCheckedGroceryIds(localStorage, userScope);
      const localExtras = loadExtraGroceryItems(localStorage, userScope);
      if (active && !userEditedRef.current) {
        setCheckedIds(localChecked);
        setExtraItems(localExtras);
        stateRef.current = { checkedIds: localChecked, extraItems: localExtras, daysCount: stateRef.current.daysCount };
      }

      if (!userScope) return;
      try {
        const response = await fetch("/api/grocery", {
          credentials: "same-origin",
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok || !active || userEditedRef.current) return;
        const data = await response.json() as GroceryApiResponse;
        const mergedChecked = [...new Set([...(data.checkedIds ?? []), ...localChecked])];
        const serverExtras = Array.isArray(data.extraItems) ? data.extraItems : [];
        const mergedExtras = serverExtras.length > 0 ? serverExtras : localExtras;
        saveCheckedGroceryIds(mergedChecked, localStorage, userScope);
        saveExtraGroceryItems(mergedExtras, localStorage, userScope);
        setCheckedIds(mergedChecked);
        setExtraItems(mergedExtras);
        if (typeof data.daysCount === "number" && PLAN_DAY_OPTIONS.includes(data.daysCount as (typeof PLAN_DAY_OPTIONS)[number])) {
          setDaysCount(data.daysCount);
        }
        setSyncBadge("Synced across sessions");
      } catch {
        /* keep localStorage persistence */
      }
    }

    void hydrateGroceryState();
    return () => {
      active = false;
      controller.abort();
    };
  }, [userScope]);

  const persistGroceryState = useCallback(
    (nextChecked: string[], nextExtras: string[], nextDays: number) => {
      saveCheckedGroceryIds(nextChecked, localStorage, userScope);
      saveExtraGroceryItems(nextExtras, localStorage, userScope);
      stateRef.current = { checkedIds: nextChecked, extraItems: nextExtras, daysCount: nextDays };

      if (!userScope) {
        setSyncBadge("Saved on this device");
        return;
      }

      void fetch("/api/grocery", {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          checkedIds: nextChecked,
          extraItems: nextExtras,
          daysCount: nextDays,
        }),
      })
        .then((res) => {
          if (res.ok) setSyncBadge("Synced across sessions");
        })
        .catch(() => {
          /* localStorage already saved */
        });
    },
    [userScope],
  );

  // Listen for ingredients pushed from the Dynamic LLM Recipe Advisor.
  useEffect(() => {
    function onAdvisorIngredients(event: Event) {
      const detail = (event as CustomEvent<{ ingredients?: string[] }>).detail;
      if (!Array.isArray(detail?.ingredients) || detail.ingredients.length === 0) return;
      userEditedRef.current = true;
      const incoming = detail.ingredients.map((item) => item.trim()).filter(Boolean);
      const nextExtras = Array.from(new Set([...stateRef.current.extraItems, ...incoming]));
      setExtraItems(nextExtras);
      persistGroceryState(stateRef.current.checkedIds, nextExtras, stateRef.current.daysCount);
    }
    window.addEventListener("collective-wellness:advisor-recipe-ingredients", onAdvisorIngredients);
    return () => {
      window.removeEventListener("collective-wellness:advisor-recipe-ingredients", onAdvisorIngredients);
    };
  }, [persistGroceryState]);

  const compiled = useMemo(() => {
    const multiDay = buildMultiDayMealPlan(config, daysCount);
    const baseIngredients: RawGroceryIngredient[] = multiDay.days.flatMap((day) =>
      day.schedule.flatMap((meal) => meal.detailedIngredients),
    );
    return compileGroceryList([...baseIngredients, ...extraItems], config.groceryStores);
  }, [config, daysCount, extraItems]);

  const checkedSet = useMemo(() => new Set(checkedIds), [checkedIds]);
  const checkedInListCount = useMemo(
    () => compiled.items.filter((item) => checkedSet.has(item.id)).length,
    [compiled.items, checkedSet],
  );
  const completionPercent =
    compiled.totalItems > 0 ? Math.round((checkedInListCount / compiled.totalItems) * 100) : 0;
  const effectiveCategory: GroceryCategory | "all" =
    activeCategory === "all" || compiled.groups.some((group) => group.category === activeCategory)
      ? activeCategory
      : "all";
  const visibleGroups = useMemo(
    () =>
      effectiveCategory === "all"
        ? compiled.groups
        : compiled.groups.filter((group) => group.category === effectiveCategory),
    [compiled.groups, effectiveCategory],
  );
  const allItemsHidden =
    hideChecked &&
    visibleGroups.length > 0 &&
    visibleGroups.every((group) => group.items.every((item) => checkedSet.has(item.id)));

  function updateChecked(updater: (current: string[]) => string[]) {
    userEditedRef.current = true;
    const next = [...new Set(updater(stateRef.current.checkedIds))];
    setCheckedIds(next);
    persistGroceryState(next, stateRef.current.extraItems, stateRef.current.daysCount);
  }

  function toggleItem(id: string) {
    updateChecked((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  }

  function toggleAisleItems(itemIds: string[]) {
    const allChecked = itemIds.length > 0 && itemIds.every((id) => checkedSet.has(id));
    updateChecked((current) =>
      allChecked ? current.filter((id) => !itemIds.includes(id)) : [...current, ...itemIds],
    );
  }

  function handleDaysChange(nextDays: number) {
    userEditedRef.current = true;
    setDaysCount(nextDays);
    persistGroceryState(stateRef.current.checkedIds, stateRef.current.extraItems, nextDays);
  }

  function addExtraIngredient(rawItem: string) {
    const parsedItems = splitIngredientInput(rawItem);
    if (parsedItems.length === 0) return;
    userEditedRef.current = true;
    const nextExtras = [...stateRef.current.extraItems, ...parsedItems].slice(0, 80);
    setExtraItems(nextExtras);
    persistGroceryState(stateRef.current.checkedIds, nextExtras, stateRef.current.daysCount);
  }

  function removeExtraIngredientAt(index: number) {
    userEditedRef.current = true;
    const nextExtras = stateRef.current.extraItems.filter((_, idx) => idx !== index);
    setExtraItems(nextExtras);
    persistGroceryState(stateRef.current.checkedIds, nextExtras, stateRef.current.daysCount);
  }

  function clearExtraIngredients() {
    userEditedRef.current = true;
    setExtraItems([]);
    persistGroceryState(stateRef.current.checkedIds, [], stateRef.current.daysCount);
  }

  function handleAddExtra(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = extraInput.trim();
    if (!trimmed) return;
    addExtraIngredient(trimmed);
    setExtraInput("");
  }

  return (
    <section className="onboarding-group grocery-section" aria-label="Compiled grocery list" data-testid="smart-grocery-list">
      <div className="grocery-header">
        <div>
          <p className="eyebrow">SMART GROCERY LIST · {syncBadge.toUpperCase()}</p>
          <h2>Multi-day shopping list, deduplicated by aisle.</h2>
          <p className="group-hint" data-testid="grocery-summary-stats" aria-live="polite">
            {compiled.totalItems} unique items from {compiled.rawIngredientCount} recipe ingredients
            {compiled.deduplicatedCount > 0 ? ` (${compiled.deduplicatedCount} duplicates merged)` : ""} · {checkedInListCount}/{compiled.totalItems} checked
          </p>
        </div>

        <div className="frequency-options" role="group" aria-label="Grocery plan length">
          {PLAN_DAY_OPTIONS.map((count) => (
            <button
              key={count}
              type="button"
              aria-pressed={daysCount === count}
              className={daysCount === count ? "frequency-option selected" : "frequency-option"}
              onClick={() => handleDaysChange(count)}
            >
              {count} {count === 1 ? "day" : "days"}
            </button>
          ))}
        </div>
      </div>

      <div
        className="grocery-progress-track"
        role="progressbar"
        aria-label="Grocery shopping list completion"
        aria-valuemin={0}
        aria-valuemax={compiled.totalItems}
        aria-valuenow={checkedInListCount}
      >
        <span className="grocery-progress-fill" style={{ width: `${completionPercent}%` }} />
      </div>

      <div className="grocery-toolbar">
        <form className="grocery-add-form" onSubmit={handleAddExtra}>
          <label className="sr-only" htmlFor="grocery-extra-input">Add ingredient</label>
          <input
            id="grocery-extra-input"
            type="text"
            placeholder="Add item (e.g. 2 tbsp olive oil, 1 lb salmon)"
            value={extraInput}
            onChange={(event) => setExtraInput(event.target.value)}
          />
          <button type="submit" className="frequency-option">
            Add &amp; merge
          </button>
        </form>

        <div className="grocery-actions" role="group" aria-label="Grocery list actions">
          <label className="grocery-toggle">
            <input
              type="checkbox"
              checked={hideChecked}
              onChange={(event) => setHideChecked(event.target.checked)}
            />
            Hide checked
          </label>
          <button
            type="button"
            className="frequency-option"
            onClick={() => updateChecked(() => compiled.items.map((item) => item.id))}
          >
            Check all
          </button>
          <button
            type="button"
            className="frequency-option"
            onClick={() => updateChecked(() => [])}
          >
            Clear checked
          </button>
        </div>
      </div>

      <div className="grocery-quick-adds" aria-label="Quick add pantry staples">
        <span>Quick add:</span>
        {QUICK_GROCERY_SUGGESTIONS.map((item) => (
          <button
            key={item}
            type="button"
            className="grocery-quick-chip"
            onClick={() => addExtraIngredient(item)}
          >
            + {item}
          </button>
        ))}
      </div>

      {extraItems.length > 0 && (
        <div className="grocery-extra-items-bar" data-testid="grocery-extra-items-bar">
          <span className="grocery-extra-label">Added &amp; merged ({extraItems.length}):</span>
          <div className="grocery-extra-chips">
            {extraItems.map((item, idx) => (
              <span key={`${item}-${idx}`} className="grocery-extra-chip" data-testid="grocery-extra-chip">
                {item}
                <button
                  type="button"
                  aria-label={`Remove added ingredient ${item}`}
                  onClick={() => removeExtraIngredientAt(idx)}
                >
                  ×
                </button>
              </span>
            ))}
          </div>
          <button
            type="button"
            className="grocery-clear-extras-btn"
            data-testid="grocery-clear-extras-btn"
            onClick={clearExtraIngredients}
          >
            Clear added
          </button>
        </div>
      )}

      {compiled.groups.length > 1 && (
        <div className="grocery-aisle-filters" role="group" aria-label="Filter grocery list by aisle" data-testid="grocery-aisle-filters">
          <button
            type="button"
            aria-pressed={effectiveCategory === "all"}
            className={effectiveCategory === "all" ? "grocery-aisle-pill active" : "grocery-aisle-pill"}
            data-testid="grocery-filter-all"
            onClick={() => setActiveCategory("all")}
          >
            All aisles ({compiled.totalItems})
          </button>
          {compiled.groups.map((group) => {
            const catSlug = group.category.toLowerCase().replace(/[^a-z0-9]+/g, "-");
            const active = effectiveCategory === group.category;
            return (
              <button
                key={group.category}
                type="button"
                aria-pressed={active}
                className={active ? "grocery-aisle-pill active" : "grocery-aisle-pill"}
                data-testid={`grocery-filter-${catSlug}`}
                onClick={() => setActiveCategory(group.category)}
              >
                {group.category} ({group.items.length})
              </button>
            );
          })}
        </div>
      )}

      {onAddGroceryStore && (
        <div className="grocery-stores-sync-strip" data-testid="grocery-preferred-stores">
          <div className="profile-chip-row">
            <span className="eyebrow">PREFERRED STORES · TWO-WAY SYNC</span>
            {config.groceryStores.length > 0 ? (
              config.groceryStores.map((store) => (
                <span key={store} className="wearable-metric-chip" data-testid="grocery-store-chip">
                  {store}
                </span>
              ))
            ) : (
              <span className="wearable-metric-chip">No preferred stores yet</span>
            )}
          </div>
          <div className="custom-option-row compact">
            <input
              type="text"
              placeholder="Write in custom grocery store (syncs to Profile & Questionnaire)..."
              aria-label="Add custom grocery store in Grocery list"
              data-testid="grocery-add-custom-store-input"
              value={customStoreInput}
              onChange={(event) => setCustomStoreInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  const clean = customStoreInput.trim().replace(/\s+/g, " ").slice(0, 60);
                  if (clean) {
                    onAddGroceryStore(clean);
                    setCustomStoreInput("");
                  }
                }
              }}
            />
            <button
              type="button"
              className="secondary-button"
              data-testid="grocery-add-custom-store-btn"
              onClick={() => {
                const clean = customStoreInput.trim().replace(/\s+/g, " ").slice(0, 60);
                if (!clean) return;
                onAddGroceryStore(clean);
                setCustomStoreInput("");
              }}
            >
              Add store +
            </button>
          </div>
        </div>
      )}

      <div className="grocery-groups" data-testid="grocery-groups">
        {allItemsHidden ? (
          <div className="community-empty grocery-all-checked">
            <span aria-hidden="true">✓</span>
            <h3>All items checked off</h3>
            <p>Every ingredient on this {daysCount}-day list is checked. Uncheck &ldquo;Hide checked&rdquo; to review them.</p>
            <button type="button" className="frequency-option" onClick={() => setHideChecked(false)}>
              Show checked items
            </button>
          </div>
        ) : visibleGroups.map((group) => {
          const visibleItems = hideChecked ? group.items.filter((item) => !checkedSet.has(item.id)) : group.items;
          const groupCheckedCount = group.items.filter((item) => checkedSet.has(item.id)).length;
          const groupAllChecked = group.items.length > 0 && groupCheckedCount === group.items.length;
          if (visibleItems.length === 0) return null;

          const catSlug = group.category.toLowerCase().replace(/[^a-z0-9]+/g, "-");
          return (
            <article
              key={group.category}
              className="grocery-category-card"
              data-testid={`grocery-category-${catSlug}`}
              aria-labelledby={`grocery-heading-${catSlug}`}
            >
              <header className="grocery-category-head">
                <h3 id={`grocery-heading-${catSlug}`}>{group.category}</h3>
                <div className="grocery-category-head-actions">
                  <span className="module-tag">
                    {groupCheckedCount}/{group.items.length} CHECKED
                  </span>
                  <button
                    type="button"
                    className="grocery-aisle-toggle-btn"
                    data-testid={`grocery-toggle-aisle-${catSlug}`}
                    onClick={() => toggleAisleItems(group.items.map((item) => item.id))}
                  >
                    {groupAllChecked ? "Uncheck aisle" : "Check aisle"}
                  </button>
                </div>
              </header>

              <ul className="grocery-item-list">
                {visibleItems.map((item) => {
                  const isChecked = checkedSet.has(item.id);
                  return (
                    <li key={item.id} className={isChecked ? "grocery-item checked" : "grocery-item"}>
                      <label className="grocery-item-label">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => toggleItem(item.id)}
                        />
                        <span className="grocery-item-name">{item.name}</span>
                        {item.occurrences > 1 && (
                          <span
                            className="grocery-merged-badge"
                            data-testid={`grocery-merged-${item.id}`}
                            title={`Merged from ${item.occurrences} meal ingredients`}
                          >
                            ×{item.occurrences}
                          </span>
                        )}
                        <span className="grocery-item-qty" data-testid={`grocery-qty-${item.id}`}>
                          {item.quantityDisplay}
                        </span>
                      </label>
                      {item.stores.length > 0 && (
                        <small className="grocery-item-stores">{item.stores.join(" · ")}</small>
                      )}
                    </li>
                  );
                })}
              </ul>
            </article>
          );
        })}
      </div>
    </section>
  );
}
