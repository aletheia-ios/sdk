import { SourceError } from "@/utils/error";

/**
 * The first Aletheia version that has each host feature.
 *
 * A package using a feature sets its `minAppVersion` to at least this; `@aletheia-ios/tools`
 * `check` fails one that does not. On an older app the wrapper throws `unsupported` instead
 * of crashing on a missing member.
 *
 * - `bytes` - `responseType: "bytes"` and `fetchBytes`
 * - `store` - `store`, the per-source key-value state
 * - `now` - `now`, the server-corrected clock
 * - `web` - `evaluatePage`
 */
export const HOST_FEATURES = {
  bytes: "1.11.0",
  store: "1.11.0",
  now: "1.11.0",
  web: "1.11.0",
} as const;

/** A feature named in `HOST_FEATURES`. */
export type HostFeature = keyof typeof HOST_FEATURES;

/** The error a wrapper throws when the running app predates `feature`. */
export function unsupported(feature: HostFeature): SourceError {
  return new SourceError("unsupported", `needs Aletheia ${HOST_FEATURES[feature]} or newer`);
}
