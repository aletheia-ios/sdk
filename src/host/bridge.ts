import type { Request, Response } from "@/types";

declare global {
  var __host: Host;

  // same names node's types use, so the two declarations merge when both are present;
  // methods, not properties, because node declares them as methods and a property
  // of the same name is a duplicate under merging
  interface Console {
    log(...args: unknown[]): void;
    warn(...args: unknown[]): void;
    error(...args: unknown[]): void;
  }

  var console: Console;
}

/**
 * An opaque reference to an element the host holds on its side of the bridge.
 *
 * The parsed document never crosses into JavaScript; every query goes back to the host
 * with one of these. Handles are released when the call that created them returns.
 */
export type Handle = number;

/**
 * One child of an element, as the host reports it: a text node with its text, or an
 * element by handle.
 */
export type ChildNode = { kind: "text"; text: string } | { kind: "element"; handle: Handle };

/**
 * The bridge the app installs into a source's JavaScript context before `main.js` runs.
 *
 * The doors out of the sandbox: the network, an HTML parser and, from Aletheia 1.11.0, the
 * source's own stored state, a server-corrected clock and page evaluation. Sources do not call this
 * directly; the wrappers in `@aletheia-ios/sdk/host` (`fetchJSON`, `parseHTML`, ...) do, so
 * a change to the bridge never reaches a source's own code.
 */
export interface Host {
  /**
   * Performs a request on the source's behalf.
   *
   * The host applies the credential, enforces the manifest's `hosts` allowlist and rate
   * limit, handles any challenge, and resolves once with the final response. It never
   * rejects on HTTP status.
   */
  fetch: (request: Request) => Promise<Response>;

  /** HTML parsing, backed by the host's own parser. Selectors use jsoup's dialect. */
  html: {
    /** Parses a document and returns a handle to its root. */
    parse: (text: string) => Handle;

    /** Runs a CSS selector under an element and returns the matches in document order. */
    select: (handle: Handle, selector: string) => Handle[];

    /** An attribute's value, or an empty string when absent. */
    attr: (handle: Handle, name: string) => string;

    /** The element's text with descendants, whitespace normalised. */
    text: (handle: Handle) => string;

    /** The element's own text, excluding descendants. */
    ownText: (handle: Handle) => string;

    /** The element's text with descendants, whitespace preserved. */
    wholeText: (handle: Handle) => string;

    /** The contents of a script or style element. */
    data: (handle: Handle) => string;

    /** The element's `class` attribute as written. */
    className: (handle: Handle) => string;

    /** The element's tag name, lowercase. */
    tagName: (handle: Handle) => string;

    /** The element's direct children, text nodes included. */
    childNodes: (handle: Handle) => ChildNode[];

    /** The parent element, or `null` at the root. */
    parent: (handle: Handle) => Handle | null;

    /** Converts an HTML fragment to the Markdown subset the app renders. */
    markdown: (html: string) => string;
  };
  /**
   * The source's own key-value state, persisted across launches and namespaced by the
   * host to the source's slug. Absent before Aletheia 1.11.0.
   *
   * Limits: a key is at most 128 UTF-16 units and may be empty, a value at most 65536 UTF-8
   * bytes, at most 64 live keys (expired ones pruned first; replacing at 64 is allowed).
   * `set` over a limit, with a non-string key or value, or with a `ttlSeconds` that is not
   * finite and above 0, throws with code `parse` naming the field.
   */
  store?: {
    /** The stored value, or `null` when absent or expired. Synchronous. */
    get: (key: string) => string | null;
    /** Stores a value, expiring after `ttlSeconds` when given; `null` means no expiry. */
    set: (key: string, value: string, ttlSeconds?: number | null) => void;
    /** Removes a value; a missing key is not an error. */
    remove: (key: string) => void;
  };
  /**
   * Whole milliseconds since the epoch, corrected by the skew the host measured from the `Date`
   * header of the source's `baseURL` host; local time when none is known. Absent before
   * Aletheia 1.11.0.
   */
  now?: () => number;
  /** Page evaluation in the app's WebKit stack. Absent before Aletheia 1.11.0. */
  web?: {
    /**
     * Loads `target` with `options.inject` as a document-start user script and resolves
     * with the JSON value of `options.until` once it is truthy, or with `inject`'s awaited
     * return value when `until` is absent.
     */
    evaluate: (target: PageTarget, options: EvaluateOptions) => Promise<unknown>;
  };
}

/**
 * What `evaluatePage` loads: a URL, or HTML the source already has, parsed as if served
 * from `baseURL` so relative URLs and same-origin rules resolve against it.
 *
 * Either way only hosts the manifest declares (its `hosts` and mirrors) may load.
 */
export type PageTarget = { url: string } | { html: string; baseURL: string };

/** How `evaluatePage` runs its script and when it answers. */
export interface EvaluateOptions {
  /**
   * The body of an async function the host runs at document start in the page's own world,
   * main frame only. Top-level declarations are locals; share state through `window`.
   */
  inject: string;
  /**
   * A JavaScript expression the host polls in the page; the call resolves with its
   * JSON value once it is truthy. Absent: resolves with `inject`'s awaited return value.
   */
  until?: string;
  /** Milliseconds before the call rejects with `timedOut`. Default 20000, at most 30000. */
  timeout?: number;
}

/**
 * The installed bridge.
 *
 * @throws when called outside the Aletheia host, for example in a bare Node process
 *   without a `__host` stub.
 */
export function host(): Host {
  if (typeof __host === "undefined") {
    throw new Error("__host is not installed: this bundle is running outside the Aletheia host");
  }

  return __host;
}
