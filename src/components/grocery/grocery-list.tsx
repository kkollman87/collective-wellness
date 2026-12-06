"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  compileGroceryList,
  loadCheckedGroceryIds,
  saveCheckedGroceryIds,
  type RawGroceryIngredient,
} from "../../lib/grocery";
import { buildMultiDayMealPlan, type MealPlanConfig } from "../../lib/meals";

const PLAN_DAY_OPTIONS = [1, 3, 5, 7] as const;

type GroceryListProps = {
  config: MealPlanConfig;
  userScope?: string | null;
  defaultDays?: number;
};

export default function GroceryList({ config, userScope = null, defaultDays = 3 }: GroceryListProps) {
  const [daysCount, setDaysCount] = useState<number>(defaultDays);
  const [checkedIds, setCheckedIds] = useState<string[]>([]);
  const [hideChecked, setHideChecked] = useState<boolean>(false);
  const [extraInput, setExtraInput] = useState<string>("");
  const [extraItems, setExtraItems] = useState<string[]>([]);
  const userToggledRef = useRef(false);

  useEffect(() => {
    let active = true;
    userToggledRef.current = false;
    void Promise.resolve().then(() => {
      if (!active || userToggledRef.current) return;
      setCheckedIds(loadCheckedGroceryIds(localStorage, userScope));
    });
    return () => {
      active = false;
    };
  }, [userScope]);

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
  const allItemsHidden = hideChecked && compiled.totalItems > 0 && checkedInListCount >= compiled.totalItems;

  function updateChecked(updater: (current: string[]) => string[]) {
    userToggledRef.current = true;
    setCheckedIds((current) => {
      const next = [...new Set(updater(current))];
      saveCheckedGroceryIds(next, localStorage, userScope);
      return next;
    });
  }

  function toggleItem(id: string) {
    updateChecked((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  }

  function handleAddExtra(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = extraInput.trim();
    if (!trimmed) return;
    setExtraItems((current) => [...current, trimmed]);
    setExtraInput("");
  }

  return (
    <section className="onboarding-group grocery-section" aria-label="Compiled grocery list">
      <div className="grocery-header">
        <div>
          <p className="eyebrow">GROCERY LIST</p>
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
              onClick={() => setDaysCount(count)}
            >
              {count} {count === 1 ? "day" : "days"}
            </button>
          ))}
        </div>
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
        ) : compiled.groups.map((group) => {
          const visibleItems = hideChecked ? group.items.filter((item) => !checkedSet.has(item.id)) : group.items;
          const groupCheckedCount = group.items.filter((item) => checkedSet.has(item.id)).length;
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
                <span className="module-tag">
                  {groupCheckedCount}/{group.items.length} CHECKED
                </span>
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
