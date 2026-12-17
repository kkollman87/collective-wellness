"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import QuestionnaireEngine from "../components/questionnaire/questionnaire-engine";
import type { OnboardingProfile } from "./onboarding-profile";

type QuestionnaireContextValue = {
  isOpen: boolean;
  openQuestionnaire: () => void;
  closeQuestionnaire: () => void;
  latestProfile: OnboardingProfile | null;
  profileRevision: number;
  notifyProfileSaved: (profile: OnboardingProfile) => void;
};

const QuestionnaireContext = createContext<QuestionnaireContextValue | null>(null);

export function QuestionnaireProvider({ children }: { children: React.ReactNode }) {
  const [isOpen, setIsOpen] = useState(false);
  const [latestProfile, setLatestProfile] = useState<OnboardingProfile | null>(null);
  const [profileRevision, setProfileRevision] = useState(0);

  const openQuestionnaire = useCallback(() => setIsOpen(true), []);
  const closeQuestionnaire = useCallback(() => setIsOpen(false), []);

  const notifyProfileSaved = useCallback((profile: OnboardingProfile) => {
    setLatestProfile(profile);
    setProfileRevision((prev) => prev + 1);
  }, []);

  // Keep QuestionnaireProvider in sync with two-way updates dispatched from /fitness or other modules.
  useEffect(() => {
    const handleProfileUpdated = (event: Event) => {
      const detail = (event as CustomEvent<OnboardingProfile>).detail;
      if (detail && typeof detail === "object") {
        setLatestProfile(detail);
        setProfileRevision((prev) => prev + 1);
      }
    };
    window.addEventListener("collective-wellness:profile-updated", handleProfileUpdated);
    return () => window.removeEventListener("collective-wellness:profile-updated", handleProfileUpdated);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsOpen(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen]);

  return (
    <QuestionnaireContext.Provider
      value={{
        isOpen,
        openQuestionnaire,
        closeQuestionnaire,
        latestProfile,
        profileRevision,
        notifyProfileSaved,
      }}
    >
      {children}
      {isOpen && (
        <div
          className="questionnaire-backdrop"
          data-testid="questionnaire-backdrop"
          onClick={(event) => {
            if (event.target === event.currentTarget) closeQuestionnaire();
          }}
        >
          <div
            className="questionnaire-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="Wellness questionnaire"
            data-testid="questionnaire-drawer"
          >
            <QuestionnaireEngine
              variant="drawer"
              onSaved={(saved) => {
                notifyProfileSaved(saved);
              }}
              onClose={closeQuestionnaire}
            />
          </div>
        </div>
      )}
    </QuestionnaireContext.Provider>
  );
}

export function useQuestionnaire() {
  const ctx = useContext(QuestionnaireContext);
  if (!ctx) {
    throw new Error("useQuestionnaire must be used within QuestionnaireProvider");
  }
  return ctx;
}
