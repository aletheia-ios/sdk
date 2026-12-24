import { SourceError } from "@/utils/error";
import { host } from "./bridge";
import { unsupported } from "./features";

/** The installed store, or `unsupported` on an app older than 1.11.0. */
function backing(): NonNullable<ReturnType<typeof host>["store"]> {
  const installed = host().store;
  if (installed === undefined) throw unsupported("store");
  return installed;
}

/**
 * The source's own key-value state: keys, tokens and anything else worth keeping between
 * calls and across launches.
 *
 * The host namespaces it to the source's slug, keeps it out of backups, and clears it when
 * the source is uninstalled or the reader erases all data. It is not a secret store: keep
 * a reader's credentials in `auth.json`, never here.
 *
 * Limits: a key is at most 128 UTF-16 units (its `.length`) and may be empty; a value is at
 * most 65536 bytes of UTF-8; a source holds at most 64 live keys, with expired ones pruned
 * first, and replacing one of the 64 is always allowed. Over a limit, `set` throws with code
 * `parse` naming the field. Every method is synchronous.
 *
 * Needs Aletheia 1.11.0; on an older app every method throws a `SourceError` with code
 * `unsupported`.
 */
export const store = {
  /** The stored value, or `null` when it is absent or has expired. */
  get(key: string): string | null {
    return backing().get(key);
  },

  /**
   * Stores a value, replacing any earlier one.
   *
   * A value set at time `t` with `ttlSeconds` reads `null` from `t + ttlSeconds * 1000` ms
   * on. Setting again replaces the expiry too: without `ttlSeconds` the value no longer
   * expires.
   *
   * @param ttlSeconds seconds until the value reads as `null`, finite and above 0 (fractions
   *   are fine); absent keeps it until removed
   * @throws with code `parse`, naming the field, over a limit or on a `ttlSeconds` of 0 or
   *   below.
   */
  set(key: string, value: string, ttlSeconds?: number): void {
    if (ttlSeconds === undefined) backing().set(key, value);
    else backing().set(key, value, ttlSeconds);
  },

  /** Removes a value. A key that is not there is not an error. */
  remove(key: string): void {
    backing().remove(key);
  },

  /**
   * The stored value parsed as JSON, or `null` when absent or expired.
   *
   * The type parameter is a promise about what was stored, not a check.
   *
   * @throws `SourceError` with code `parse` when the stored value is not JSON, which means
   *   something other than `setJSON` wrote it.
   */
  getJSON<T>(key: string): T | null {
    const text = backing().get(key);
    if (text === null) return null;
    try {
      return JSON.parse(text) as T;
    } catch (cause) {
      // biome-ignore lint/style/useErrorCause: the cause is forwarded through SourceError's options
      throw new SourceError("parse", `stored value is not json: ${key}`, { cause });
    }
  },

  /**
   * Stores a value as JSON. The limits apply to the JSON text.
   *
   * @param ttlSeconds seconds until the value reads as `null`; absent keeps it until removed
   * @throws with code `parse` over a limit, and a `SourceError` with code `parse` when the
   *   value has no JSON form (`undefined`, a function).
   */
  setJSON(key: string, value: unknown, ttlSeconds?: number): void {
    const text: string | undefined = JSON.stringify(value);
    if (text === undefined) throw new SourceError("parse", `no json form: ${key}`);
    store.set(key, text, ttlSeconds);
  },
};

/**
 * Milliseconds since the epoch on the site's clock, a whole number.
 *
 * The host measures the difference between each response's `Date` header and the device
 * clock, and corrects by the one for the source's `baseURL` host. Before any response from
 * that host it is the device clock. Use it for anything the site checks against its own
 * time, such as a signature's time window: a phone's clock can be minutes off.
 *
 * Needs Aletheia 1.11.0.
 *
 * @throws `SourceError` with code `unsupported` on an older app.
 */
export function now(): number {
  const clock = host().now;
  if (clock === undefined) throw unsupported("now");
  return clock();
}
