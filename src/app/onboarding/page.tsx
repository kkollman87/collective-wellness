"use client";

import QuestionnaireEngine from "../../components/questionnaire/questionnaire-engine";
import { useQuestionnaire } from "../../lib/questionnaire-provider";

export default function OnboardingPage() {
  const { notifyProfileSaved } = useQuestionnaire();
  return <QuestionnaireEngine variant="page" onSaved={notifyProfileSaved} />;
}
