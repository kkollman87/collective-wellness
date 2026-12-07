import { describe, expect, test } from "vitest";
import {
  buildFindHelpCategoryUrl,
  loadSavedCareLocation,
  RECOVERY_SUPPORT_RESOURCES,
  resolveCareLocation,
  resolveStateFromZip,
  saveCareLocation,
  US_STATE_SOCIAL_SERVICES,
} from "../../src/lib/care-resources";

describe("care recovery support resources and national + state-by-state social services locator", () => {
  test("includes verified Recovery Support cards for SAMHSA Helpline, AA, and NA", () => {
    const ids = RECOVERY_SUPPORT_RESOURCES.map((item) => item.id);
    expect(ids).toEqual(["samhsa", "aa", "na"]);

    const samhsa = RECOVERY_SUPPORT_RESOURCES.find((item) => item.id === "samhsa")!;
    expect(samhsa.phoneDisplay).toBe("1-800-662-4357");
    expect(samhsa.primaryUrl).toContain("samhsa.gov");

    const aa = RECOVERY_SUPPORT_RESOURCES.find((item) => item.id === "aa")!;
    expect(aa.name).toContain("Alcoholics Anonymous");
    expect(aa.primaryUrl).toContain("aa.org");

    const na = RECOVERY_SUPPORT_RESOURCES.find((item) => item.id === "na")!;
    expect(na.name).toContain("Narcotics Anonymous");
    expect(na.primaryUrl).toContain("na.org");
  });

  test("covers all 50 US states plus DC with valid FindHelp.org and 211 portal links", () => {
    expect(US_STATE_SOCIAL_SERVICES).toHaveLength(51);
    const codes = new Set(US_STATE_SOCIAL_SERVICES.map((s) => s.code));
    expect(codes.size).toBe(51);
    expect(codes.has("TX")).toBe(true);
    expect(codes.has("CA")).toBe(true);
    expect(codes.has("NY")).toBe(true);
    expect(codes.has("DC")).toBe(true);

    for (const entry of US_STATE_SOCIAL_SERVICES) {
      expect(entry.representativeZip).toMatch(/^\d{5}$/);
      expect(entry.findHelpUrl).toBe(`https://www.findhelp.org/search_results/${entry.representativeZip}`);
      expect(entry.state211Url).toMatch(/^https:\/\//);
    }
  });

  test("tailors FindHelp.org and 211.org URLs accurately from ZIP, city/state, explicit state, or national default", () => {
    const national = resolveCareLocation("", null);
    expect(national.findHelpUrl).toBe("https://www.findhelp.org/");
    expect(national.twoOneOneUrl).toBe("https://www.211.org/");
    expect(national.displayLabel).toBe("United States (National)");

    const byZip = resolveCareLocation("78701", null);
    expect(byZip.zip).toBe("78701");
    expect(byZip.stateCode).toBe("TX");
    expect(byZip.stateName).toBe("Texas");
    expect(byZip.findHelpUrl).toBe("https://www.findhelp.org/search_results/78701");
    expect(byZip.twoOneOneUrl).toBe("https://www.211.org/about-us/your-local-211?state=TX");
    expect(buildFindHelpCategoryUrl("food", byZip.zip)).toBe("https://www.findhelp.org/search/text?term=food&postal=78701");

    const byCityState = resolveCareLocation("Chicago, IL", null);
    expect(byCityState.stateCode).toBe("IL");
    expect(byCityState.zip).toBe("60602");
    expect(byCityState.findHelpUrl).toBe("https://www.findhelp.org/search_results/60602");
    expect(byCityState.twoOneOneUrl).toBe("https://www.211.org/about-us/your-local-211?state=IL");

    const byExplicitState = resolveCareLocation("", "CA");
    expect(byExplicitState.stateCode).toBe("CA");
    expect(byExplicitState.zip).toBe("94102");
    expect(byExplicitState.findHelpUrl).toBe("https://www.findhelp.org/search_results/94102");
    expect(byExplicitState.twoOneOneUrl).toBe("https://www.211.org/about-us/your-local-211?state=CA");

    expect(resolveStateFromZip("10001")?.code).toBe("NY");
    expect(resolveStateFromZip("98101")?.code).toBe("WA");
    expect(resolveStateFromZip("not-a-zip")).toBeNull();
  });

  test("persists and reloads saved care location cleanly without throwing on storage failure", () => {
    const map = new Map<string, string>();
    const storage = {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => {
        map.set(k, v);
      },
    };
    saveCareLocation({ rawLocation: "Austin, TX 78701", stateCode: "TX" }, storage, "u1");
    expect(loadSavedCareLocation(storage, "u1")).toEqual({ rawLocation: "Austin, TX 78701", stateCode: "TX" });

    const broken = {
      getItem: () => "{corrupt",
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
    };
    expect(loadSavedCareLocation(broken, "u1")).toEqual({ rawLocation: "", stateCode: "" });
    expect(() => saveCareLocation({ rawLocation: "78701", stateCode: "TX" }, broken, "u1")).not.toThrow();
  });
});
