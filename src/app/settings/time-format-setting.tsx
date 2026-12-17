"use client";

import { useEffect, useState } from "react";
import {
  DEFAULT_TIME_FORMAT,
  dispatchTimeFormatUpdated,
  formatFastingWindowLabel,
  isValidTimeFormat,
  loadLocalTimeFormat,
  saveLocalTimeFormat,
  type TimeFormat,
} from "../../lib/time-format";

const OPTIONS: ReadonlyArray<{ value: TimeFormat; label: string; example: string }> = [
  {
    value: "12h",
    label: "12-hour (Default)",
    example: "2:00 PM - 10:00 PM · 7:15 AM",
  },
  {
    value: "24h",
    label: "24-hour",
    example: "14:00 - 22:00 · 07:15",
  },
];

export default function TimeFormatSetting() {
  const [format, setFormat] = useState<TimeFormat>(DEFAULT_TIME_FORMAT);
  const [ready, setReady] = useState(false);
  const [statusMessage, setStatusMessage] = useState("");

  useEffect(() => {
    let mounted = true;
    const localSaved = loadLocalTimeFormat(window.localStorage);
    queueMicrotask(() => {
      if (mounted) setFormat(localSaved);
    });

    fetch("/api/settings", { credentials: "same-origin", cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) return;
        const result = (await response.json()) as { timeFormat?: string };
        if (mounted && isValidTimeFormat(result.timeFormat)) {
          saveLocalTimeFormat(result.timeFormat, window.localStorage);
          setFormat(result.timeFormat);
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (mounted) setReady(true);
      });

    return () => {
      mounted = false;
    };
  }, []);

  function chooseFormat(next: TimeFormat) {
    setFormat(next);
    saveLocalTimeFormat(next, window.localStorage);
    dispatchTimeFormatUpdated(next);
    setStatusMessage(
      next === "24h"
        ? "Switched to 24-hour time across fasting windows and timestamps."
        : "Switched to 12-hour time across fasting windows and timestamps.",
    );
    void fetch("/api/settings", {
      method: "PATCH",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ timeFormat: next }),
    }).catch(() => undefined);
  }

  return (
    <fieldset className="setting-options" disabled={!ready} data-testid="time-format-setting">
      <legend className="sr-only">Global time format</legend>
      {OPTIONS.map((option) => {
        const selected = format === option.value;
        return (
          <label
            className={selected ? "setting-option selected" : "setting-option"}
            key={option.value}
            data-testid={`time-format-option-${option.value}`}
          >
            <input
              type="radio"
              name="global-time-format"
              value={option.value}
              checked={selected}
              onChange={() => chooseFormat(option.value)}
            />
            <span className="radio-dot" aria-hidden="true" />
            <span className="time-format-option-copy">
              <span>{option.label}</span>
              <small>{option.example}</small>
            </span>
            {selected && (
              <span className="selected-check" aria-hidden="true">
                ✓
              </span>
            )}
          </label>
        );
      })}
      <p className="setting-footnote" data-testid="time-format-preview">
        Preview: {formatFastingWindowLabel("16:8", format)} · {formatFastingWindowLabel("20:4", format)} ·{" "}
        {formatFastingWindowLabel("21:3", format)}
      </p>
      {statusMessage && (
        <p className="save-confirmation" aria-live="polite" data-testid="time-format-status">
          {statusMessage}
        </p>
      )}
    </fieldset>
  );
}
