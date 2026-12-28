import * as Font from "expo-font";

import { logDevWarning } from "@/utils/devLog";
import { fontCache, getFontFile } from "./cache";
import { DEFAULT_FONT, hasFont } from "./catalog";
import { resolveFontSource } from "./resolver";
import type { FontLoadResult, FontName } from "./types";

class FontManager {
  private inFlightLoads = new Map<string, Promise<FontLoadResult>>();

  /**
   * Checks whether the font file is downloaded and cached locally.
   */
  isCached(fontName: FontName): boolean {
    if (fontName === DEFAULT_FONT) {
      return true;
    }
    return fontCache.has(fontName);
  }

  /**
   * Loads a font by canonical family name.
   *
   * Coordinates:
   *   1. Deduplication of concurrent in-flight requests.
   *   2. Cache lookup.
   *   3. On-demand downloading.
   *   4. expo-font registration.
   *   5. Auto-recovery from corrupt cache files.
   *   6. Fallback to Source Sans 3 on failure.
   */
  async load(fontName: FontName): Promise<FontLoadResult> {
    // 1. Validation against catalog
    if (!hasFont(fontName)) {
      logDevWarning("fontManager:load", `Font "${fontName}" does not exist in catalog.`);
      return { success: false, fontFamily: DEFAULT_FONT };
    }

    // 2. Default font is bundled
    if (fontName === DEFAULT_FONT) {
      return { success: true, fontFamily: DEFAULT_FONT };
    }

    // 3. Already loaded. A deleted font stays loaded until restart, but it needs its file again.
    if (Font.isLoaded(fontName) && fontCache.has(fontName)) {
      return { success: true, fontFamily: fontName };
    }

    // 4. Deduplicate concurrent in-flight requests
    const existingPromise = this.inFlightLoads.get(fontName);
    if (existingPromise) {
      return existingPromise;
    }

    const loadPromise = this.executeLoad(fontName);
    this.inFlightLoads.set(fontName, loadPromise);

    try {
      return await loadPromise;
    } finally {
      this.inFlightLoads.delete(fontName);
    }
  }

  /**
   * Removes a font file from the local cache.
   */
  async remove(fontName: FontName): Promise<void> {
    await fontCache.remove(fontName);
  }

  private async executeLoad(fontName: FontName): Promise<FontLoadResult> {
    // If cached, try loading the cached file first
    if (fontCache.has(fontName)) {
      try {
        const file = getFontFile(fontName);
        await Font.loadAsync({ [fontName]: file.uri });
        return { success: true, fontFamily: fontName };
      } catch (error) {
        logDevWarning(`fontManager:cachedLoadFailed (${fontName}) - invalidating cache`, error);
        // Invalidate corrupt cache file and attempt fresh download below
        await fontCache.remove(fontName);
      }
    }

    // Download from remote font source
    try {
      const source = resolveFontSource(fontName);
      const savedFile = await fontCache.save(fontName, source.url);
      await Font.loadAsync({ [fontName]: savedFile.uri });
      return { success: true, fontFamily: fontName };
    } catch (error) {
      logDevWarning(`fontManager:downloadOrLoadFailed (${fontName})`, error);
      return { success: false, fontFamily: DEFAULT_FONT };
    }
  }
}

export const fontManager = new FontManager();

/** How long app start and a restore wait for a chosen font before they use the default font. */
export const FONT_LOAD_TIMEOUT_MS = 2000;
