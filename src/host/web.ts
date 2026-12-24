import { type EvaluateOptions, host, type PageTarget } from "./bridge";
import { unsupported } from "./features";

/**
 * Loads a page in the app's WebKit stack, runs a script in it, and returns a JSON value.
 *
 * For a site whose own JavaScript computes something a source cannot reproduce, such as a
 * signing key assembled at runtime. The page shares the source's website data, so a
 * Cloudflare clearance the reader already has applies, and a challenge goes through the
 * app's usual challenge sheet before the call continues.
 *
 * `options.inject` is the body of an async function the host runs at document start, in the
 * page's own JavaScript world and main frame only, so it sees and can hook the page's globals
 * (`window.fetch`, `SubtleCrypto.prototype.importKey`). Its top-level `var` and `function`
 * declarations are locals: share state with `until` or the page by assigning to `window`.
 * Code before its first `await` runs before any page script.
 *
 * With `options.until`, the host polls that expression in the same world and resolves with
 * its value once it is truthy. Without it, the call resolves with what `inject` returns,
 * awaited. The result crosses as JSON, so return plain data, never a DOM node or a function.
 * The page can read and tamper with anything in its world: never put source data there.
 *
 * Pass `{ html, baseURL }` instead of `{ url }` to load markup the source already fetched,
 * which skips a request. Only hosts the manifest declares, its `hosts` and mirrors, may
 * load as the page itself; subresources (scripts, images, XHR) load from anywhere, as in a
 * browser. Concurrent identical calls share one load. The script deadline is paused while
 * the call runs.
 *
 * Expensive: a full page load. Cache what it returns, for example in `store`.
 *
 * Needs Aletheia 1.11.0.
 *
 * @throws `SourceError` with code `unsupported` on an older app. The host rejects with code
 *   `timedOut` when `options.timeout` (default 20000 ms, at most 30000) passes first;
 *   `forbiddenHost` when the page lands on a host the manifest does not declare; `parse` on
 *   bad options, when `inject` or `until` throws, or when the value has no JSON form;
 *   `pageNotShown` when the app is in the background with nowhere to show the page;
 *   `badResponse` (403) on a challenge for a source without `auth.json`, and `network` when
 *   the challenge cannot be solved; and `cancelled` when the source is reloaded or released.
 */
export function evaluatePage(target: PageTarget, options: EvaluateOptions): Promise<unknown> {
  const { web } = host();
  if (web === undefined) return Promise.reject(unsupported("web"));
  return web.evaluate(target, options);
}
