"use client";

import Link from "next/link";
import { useQuestionnaire } from "../../lib/questionnaire-provider";

export default function QuestionnaireSetting() {
  const { openQuestionnaire } = useQuestionnaire();

  return (
    <div className="security-options" data-testid="settings-questionnaire-card">
      <div className="onboarding-actions">
        <button
          type="button"
          className="primary-link"
          data-testid="settings-questionnaire-button"
          onClick={openQuestionnaire}
        >
          Open wellness questionnaire <span aria-hidden="true">↗</span>
        </button>
        <Link className="text-link" href="/onboarding">
          Open full-page view →
        </Link>
      </div>
      <p>
        Update your 2–5 day workout frequency, 12 targeted body zones, wearable integrations, diet schedule, and nearby grocery stores anytime.
      </p>
    </div>
  );
}
