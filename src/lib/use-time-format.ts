"use client";

import { useEffect, useState } from "react";
import {
  DEFAULT_TIME_FORMAT,
  isValidTimeFormat,
  loadLocalTimeFormat,
  normalizeTimeFormat,
  saveLocalTimeFormat,
  TIME_FORMAT_STORAGE_KEY,
  TIME_FORMAT_UPDATED_EVENT,
  type TimeFormat,
} from "./time-format";

export function useTimeFormat(): TimeFormat {
  const [timeFormat, setTimeFormat] = useState<TimeFormat>(DEFAULT_TIME_FORMAT);

  useEffect(() => {
    let active = true;
    const localFmt = loadLocalTimeFormat(window.localStorage);
    queueMicrotask(() => {
      if (active) setTimeFormat(localFmt);
    });

    const onUpdated = (event: Event) => {
      const detail = (event as CustomEvent<TimeFormat>).detail;
      setTimeFormat(normalizeTimeFormat(detail));
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === TIME_FORMAT_STORAGE_KEY) {
        setTimeFormat(normalizeTimeFormat(event.newValue));
      }
    };
    window.addEventListener(TIME_FORMAT_UPDATED_EVENT, onUpdated);
    window.addEventListener("storage", onStorage);

    const controller = new AbortController();
    void fetch("/api/settings", {
      credentials: "same-origin",
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) return;
        const data = (await res.json()) as { timeFormat?: string };
        if (active && isValidTimeFormat(data.timeFormat)) {
          saveLocalTimeFormat(data.timeFormat, window.localStorage);
          setTimeFormat(data.timeFormat);
        }
      })
      .catch(() => undefined);

    return () => {
      active = false;
      controller.abort();
      window.removeEventListener(TIME_FORMAT_UPDATED_EVENT, onUpdated);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  return timeFormat;
}
