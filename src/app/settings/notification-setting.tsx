"use client";

import { useEffect, useState } from "react";

const STORAGE_KEY = "collective-wellness:notification-delivery";
const methods = ["Push", "In-app", "Email", "Muted"] as const;
type Method = (typeof methods)[number];
const normalizeMethod = (value: string): Method | null => {
  const match = methods.find((method) => method.toLowerCase() === value.toLowerCase());
  return match ?? null;
};

export default function NotificationSetting() {
  const [method, setMethod] = useState<Method>("In-app");
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let mounted = true;
    fetch("/api/settings", { credentials: "same-origin", cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("Settings API unavailable");
        const result = await response.json() as { notificationMethod?: string };
        const normalized = result.notificationMethod ? normalizeMethod(result.notificationMethod) : null;
        if (mounted && normalized) setMethod(normalized);
      })
      .catch(() => {
        const saved = window.localStorage.getItem(STORAGE_KEY);
        const normalized = saved ? normalizeMethod(saved) : null;
        if (mounted && normalized) setMethod(normalized);
      })
      .finally(() => { if (mounted) setReady(true); });
    return () => { mounted = false; };
  }, []);

  function chooseMethod(value: Method) {
    setMethod(value);
    window.localStorage.setItem(STORAGE_KEY, value.toLowerCase());
    void fetch("/api/settings", { method: "PATCH", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ notificationMethod: value.toLowerCase() }) }).catch(() => undefined);
  }

  return <fieldset className="setting-options" disabled={!ready}>
    <legend className="sr-only">Notification delivery method</legend>
    {methods.map((item) => <label className={method === item ? "setting-option selected" : "setting-option"} key={item}>
      <input type="radio" name="notification-method" value={item} checked={method === item} onChange={() => chooseMethod(item)} />
      <span className="radio-dot" aria-hidden="true" /><span>{item}</span>
      {method === item && <span className="selected-check" aria-hidden="true">✓</span>}
    </label>)}
    <p className="setting-footnote">Saved on this device until account sync is available.</p>
  </fieldset>;
}
