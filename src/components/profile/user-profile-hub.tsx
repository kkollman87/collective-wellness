"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useAuth } from "../../lib/auth-provider";
import {
  createDefaultUserProfile,
  DANCING_WOLF_PRESETS,
  dispatchUserProfileUpdated,
  getDancingWolfPreset,
  loadLocalUserProfile,
  normalizeUserProfile,
  saveLocalUserProfile,
  type DancingWolfPresetId,
  type UserProfileAvatar,
  type UserProfileData,
} from "../../lib/profile-avatar";
import AvatarCropper from "./avatar-cropper";
import { DancingWolfSvg, ProfileAvatarCircle } from "./dancing-wolf-avatar";
import GamificationShowcase from "./gamification-showcase";
import ProfilePlanSections from "./profile-plan-sections";

type AvatarEditorTab = "wolves" | "upload";

export default function UserProfileHub() {
  const { user, ready } = useAuth();
  const userScope = user?.id ?? user?.email ?? null;

  const [profile, setProfile] = useState<UserProfileData>(() => createDefaultUserProfile());
  const [activeTab, setActiveTab] = useState<AvatarEditorTab>("wolves");
  const [saving, setSaving] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string>("");
  const [statusWarning, setStatusWarning] = useState<boolean>(false);

  useEffect(() => {
    if (!ready) return;
    let active = true;
    const controller = new AbortController();

    async function hydrate() {
      const fallbackName = user?.displayName ?? "";
      const local = loadLocalUserProfile(window.localStorage, userScope, fallbackName);
      let resolved = local;

      if (userScope) {
        try {
          const response = await fetch("/api/profile", {
            credentials: "same-origin",
            cache: "no-store",
            signal: controller.signal,
          });
          if (response.ok) {
            const data = await response.json() as { profile?: UserProfileData };
            if (data.profile) {
              resolved = saveLocalUserProfile(
                normalizeUserProfile(data.profile, fallbackName),
                window.localStorage,
                userScope,
              );
            }
          }
        } catch {
          /* fall back to local profile */
        }
      }

      if (!active || controller.signal.aborted) return;
      setProfile(resolved);
    }

    void hydrate();
    return () => {
      active = false;
      controller.abort();
    };
  }, [ready, user?.displayName, userScope]);

  function selectWolfPreset(presetId: DancingWolfPresetId) {
    setProfile((prev) => ({
      ...prev,
      avatar: { kind: "preset", presetId },
    }));
    setStatusMessage("");
  }

  function handleCroppedPhoto(imageDataUrl: string) {
    setProfile((prev) => ({
      ...prev,
      avatar: { kind: "custom", imageDataUrl },
    }));
    setStatusWarning(false);
    setStatusMessage("Circular crop applied to preview — click Save profile to persist.");
  }

  async function handleSaveProfile(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setStatusWarning(false);

    const payload = {
      displayName: profile.displayName.trim() || user?.displayName || "Collective Member",
      bio: profile.bio.trim(),
      avatar: profile.avatar as UserProfileAvatar,
    };

    const optimistic = saveLocalUserProfile(
      {
        ...payload,
        updatedAt: new Date().toISOString(),
      },
      window.localStorage,
      userScope,
    );
    setProfile(optimistic);
    dispatchUserProfileUpdated(optimistic);

    if (!userScope) {
      setStatusMessage("Profile and avatar saved on this device.");
      setSaving(false);
      return;
    }

    try {
      const response = await fetch("/api/profile", {
        method: "PUT",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!response.ok) {
        setStatusWarning(true);
        setStatusMessage("Saved locally. Cloud profile sync failed — try again.");
        return;
      }
      const data = await response.json() as { profile?: UserProfileData };
      const synced = data.profile
        ? saveLocalUserProfile(normalizeUserProfile(data.profile, payload.displayName), window.localStorage, userScope)
        : optimistic;
      setProfile(synced);
      dispatchUserProfileUpdated(synced);
      setStatusMessage("Profile and avatar saved to your account.");
    } catch {
      setStatusWarning(true);
      setStatusMessage("Saved locally. Cloud profile sync unavailable.");
    } finally {
      setSaving(false);
    }
  }

  const activeAvatarLabel =
    profile.avatar.kind === "custom"
      ? "Custom cropped photo"
      : getDancingWolfPreset(profile.avatar.presetId).name;

  return (
    <main className="page-shell subpage-shell">
      <section className="subpage-panel profile-hub-panel" data-testid="user-profile-page">
        <p className="eyebrow">USER PROFILE</p>
        <h1>Your Collective identity.</h1>
        <p className="hero-copy">
          Pick a single-color dancing wolf silhouette or upload and circular-crop your own photo. Your avatar updates across the top navigation bar immediately when saved.
        </p>

        {/* Live Profile Hero Preview */}
        <section className="profile-hero-card sh-card" aria-label="Profile preview" data-testid="profile-hero-preview">
          <div className="profile-hero-left">
            <ProfileAvatarCircle
              avatar={profile.avatar}
              size={88}
              alt={profile.displayName || "User profile avatar"}
              className="profile-hero-avatar"
            />
            <div className="profile-hero-text">
              <span className="sh-status-badge tone-green" data-testid="profile-avatar-label">
                {activeAvatarLabel}
              </span>
              <h2>{profile.displayName || user?.displayName || "Collective Member"}</h2>
              <p className="profile-hero-email">
                {user?.email ?? "Guest preview · sign in to sync across devices"}
              </p>
              {profile.bio && <p className="profile-hero-bio">{profile.bio}</p>}
            </div>
          </div>
          <Link href="/onboarding" className="secondary-button">
            Wellness quiz ↗
          </Link>
        </section>

        {/* Profile Form & Avatar Studio */}
        <form className="profile-editor-form sh-card" onSubmit={(e) => void handleSaveProfile(e)} data-testid="profile-editor-form">
          <div className="profile-fields-grid">
            <label className="fasting-picker">
              Display name
              <input
                type="text"
                maxLength={80}
                placeholder="Your name"
                value={profile.displayName}
                aria-label="Display name"
                data-testid="profile-display-name-input"
                onChange={(e) => setProfile((prev) => ({ ...prev, displayName: e.target.value }))}
              />
            </label>
            <label className="fasting-picker">
              Short bio / wellness intention
              <input
                type="text"
                maxLength={240}
                placeholder="Trail runner, evening flow arts, mindful mornings..."
                value={profile.bio}
                aria-label="Short bio"
                data-testid="profile-bio-input"
                onChange={(e) => setProfile((prev) => ({ ...prev, bio: e.target.value }))}
              />
            </label>
          </div>

          <div className="profile-avatar-studio">
            <div className="profile-studio-tabs" role="tablist" aria-label="Avatar source">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "wolves"}
                className={activeTab === "wolves" ? "frequency-option selected" : "frequency-option"}
                data-testid="profile-tab-wolves"
                onClick={() => setActiveTab("wolves")}
              >
                Dancing Wolf Icons ({DANCING_WOLF_PRESETS.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "upload"}
                className={activeTab === "upload" ? "frequency-option selected" : "frequency-option"}
                data-testid="profile-tab-upload"
                onClick={() => setActiveTab("upload")}
              >
                Upload &amp; Crop Photo
              </button>
            </div>

            {activeTab === "wolves" ? (
              <div
                className="dancing-wolf-grid"
                role="group"
                aria-label="Single-color dancing wolf presets"
                data-testid="dancing-wolf-grid"
              >
                {DANCING_WOLF_PRESETS.map((preset) => {
                  const selected = profile.avatar.kind === "preset" && profile.avatar.presetId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      aria-pressed={selected}
                      className={selected ? "dancing-wolf-btn selected" : "dancing-wolf-btn"}
                      data-testid={`wolf-preset-${preset.id}`}
                      onClick={() => selectWolfPreset(preset.id)}
                    >
                      <DancingWolfSvg presetId={preset.id} size={52} />
                      <span>{preset.name}</span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <AvatarCropper onCropped={handleCroppedPhoto} />
            )}
          </div>

          <div className="profile-save-row">
            <button
              type="submit"
              className="primary-link"
              disabled={saving}
              data-testid="save-profile-button"
            >
              {saving ? "Saving..." : "Save profile"} <span aria-hidden="true">✓</span>
            </button>
            <Link className="text-link" href="/settings">
              Account settings →
            </Link>
          </div>

          {statusMessage && (
            <p
              className={statusWarning ? "save-warning" : "save-confirmation"}
              role="status"
              aria-live="polite"
              data-testid="profile-save-status"
            >
              {statusMessage}
            </p>
          )}
        </form>

        <GamificationShowcase />

        <ProfilePlanSections />

        <div className="subpage-footer-link">
          <Link className="text-link" href="/">← Back to Today Hub</Link>
        </div>
      </section>
    </main>
  );
}
