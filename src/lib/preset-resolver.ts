/**
 * Generic preset resolution utilities.
 *
 * This module is intentionally kept dependency-free (no imports from other
 * preset files) to avoid circular-import issues — preset files import from
 * here, and resolveVoicePresetId (which depends on resolved presets) lives
 * in its own module.
 */

/**
 * Creates a typed resolver for any preset array.
 * Looks up by `id`, falls back to the default, then falls back to the first element.
 */
export const createPresetResolver = <T extends {id: string}>(
  presets: readonly T[],
  defaultId: string
): ((presetId?: string) => T) => {
  return (presetId?: string): T => {
    return (
      presets.find((p) => p.id === presetId) ??
      presets.find((p) => p.id === defaultId) ??
      presets[0]
    );
  };
};
