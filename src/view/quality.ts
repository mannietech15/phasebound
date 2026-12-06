import { QUALITY } from "../config";

export type QualityName = keyof typeof QUALITY;
export type QualityPreset = (typeof QUALITY)[QualityName];

const STORAGE_KEY = "phasebound.quality";
const DEFAULT: QualityName = "medium";

function isQualityName(value: string | null): value is QualityName {
  return value !== null && Object.hasOwn(QUALITY, value);
}

/** The preset to use: `?quality=` in the address wins, then the saved choice, then `fallback`. */
export function chooseQuality(params: URLSearchParams, fallback: QualityName = DEFAULT): QualityName {
  const fromUrl = params.get("quality");
  if (isQualityName(fromUrl)) return fromUrl;
  let saved: string | null = null;
  try {
    saved = localStorage.getItem(STORAGE_KEY);
  } catch {
    // Storage can be blocked (private mode, strict settings): fall back to the default.
  }
  return isQualityName(saved) ? saved : fallback;
}

/**
 * Saves a new choice. Anti-aliasing can only be chosen when the WebGL context is created, so
 * the page reloads to apply it; a reload is simpler and safer than rebuilding the renderer.
 */
export function saveQuality(name: QualityName): void {
  try {
    localStorage.setItem(STORAGE_KEY, name);
  } catch {
    // Without storage the choice still applies through the address bar below.
  }
  const url = new URL(location.href);
  url.searchParams.set("quality", name);
  location.replace(url);
}

export function qualityNames(): QualityName[] {
  return Object.keys(QUALITY).filter(isQualityName);
}
