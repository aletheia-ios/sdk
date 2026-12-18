import { z } from "zod";
import { ContentRating, LanguageCode } from "./enums";
import { FilterSelection } from "./query";
import {
  builtinPlaceholders,
  contractVersion,
  headerName,
  host,
  placeholder,
  semver,
  slug,
  supersededSlug,
  templatedURL,
} from "./scalars";
import { Setting, SortOption } from "./settings";

export { Setting, SortOption } from "./settings";

/** Validates the manifest's `sort`, requiring `default` to name one of its options. */
export const Sort = z
  .strictObject({
    default: z.string().min(1),
    options: z.array(SortOption).min(1),
  })
  .refine((sort) => sort.options.some((option) => option.id === sort.default), {
    message: "default must be one of the option ids",
    path: ["default"],
  })
  .meta({
    id: "Sort",
    description:
      "The one sort axis. Declare only orderings the search endpoint can apply to a narrowed result set; a ranked shelf that ignores text is a preset route, not a sort.",
  });

/** Validates one `Preset`, refusing one that names both a sort and a route. */
export const Preset = z
  .strictObject({
    id: z.string().min(1),
    name: z.string().min(1),
    subtitle: z.string().optional(),
    order: z.int().nonnegative(),
    hidden: z.boolean().optional(),
    filters: z.array(FilterSelection).optional(),
    sort: z.string().optional().meta({
      description: "A declared sort option id. The preset is a normal search with this sort.",
    }),
    route: z.string().optional().meta({
      description:
        "Opaque key the source reads to pick a shelf endpoint. The preset then ignores text and filters.",
    }),
  })
  .refine((preset) => !(preset.sort && preset.route), {
    message: "a preset is a sort or a route, never both",
    path: ["route"],
  })
  .meta({ id: "Preset", description: "One tile on the source's home screen." });

const RequestWindow = z.strictObject({
  requests: z.int().positive(),
  per: z.number().positive().meta({ description: "Seconds." }),
});

/** Validates a `RateLimit`. */
export const RateLimit = RequestWindow.extend({
  images: RequestWindow.optional().meta({
    description:
      "Page images only: the reader, its prefetch and downloads. Covers are never limited. When absent, page images are not limited.",
  }),
}).meta({ id: "RateLimit", description: "Applied by the host on top of its per-host cap." });

/** One kind's headers: names are RFC 7230 tokens, values may use `${settingId}` placeholders. */
const HeaderMap = z.record(headerName, z.string());

/** Validates the manifest's `headers`: one optional map per request kind. */
const Headers = z
  .strictObject({
    all: HeaderMap.optional().meta({
      description: "Added to every request kind. A named kind wins over it on the same header.",
    }),
    api: HeaderMap.optional().meta({
      description:
        "Every request the package makes through the bridge: search, details, chapters, page lists, comments.",
    }),
    pages: HeaderMap.optional().meta({
      description: "Page images in the reader, downloads and the asset store.",
    }),
    covers: HeaderMap.optional().meta({
      description: "Cover art, on any host. The captured login's cookies stay on declared hosts.",
    }),
    ping: HeaderMap.optional().meta({ description: "The health badge request." }),
  })
  .meta({
    description:
      "Extra request headers by kind. Precedence, lowest to highest: app defaults, `all`, the kind, the script's own call headers (api only), the captured login. Values may use ${settingId}, but a secret setting only in `api` and `ping`: `all`, `pages` and `covers` can reach any host.",
  });

const manifestShape = z.strictObject({
  $schema: z.string().optional(),
  slug,
  replaces: z.array(supersededSlug).optional().meta({
    description:
      "Slugs this package takes over from, so a rename or a handover reconnects a reader's existing library rows instead of stranding them.",
  }),
  name: z.string().min(1),
  description: z.string(),
  version: semver,
  minAppVersion: semver.meta({ description: 'An older app reads "needs app update".' }),
  contractVersion,
  languages: z.array(LanguageCode).min(1),
  baseURL: templatedURL,
  pingURL: templatedURL.optional().meta({
    description: "Health check target. Defaults to baseURL; a `pingURL()` export overrides both.",
  }),
  mirrors: z.array(templatedURL).optional().meta({
    description:
      "Other base URLs that serve the same site with the same ids, best first. Their hosts count as declared hosts. The app moves to one when baseURL redirects elsewhere or stops answering, or when the reader picks one; scripts read the active one as ctx.baseURL.",
  }),
  hosts: z.array(host).meta({
    description:
      "The only hosts the script may fetch, besides the hosts of baseURL's mirrors. Empty is legal for an offline fixture source.",
  }),
  headers: Headers.optional(),
  rateLimit: RateLimit.optional(),
  contentRating: ContentRating,
  quotableSlug: z.boolean().optional().meta({
    description:
      "Whether a series slug is a code people quote (a gallery number). Shows and copies it in the UI.",
  }),
  sort: Sort,
  presets: z.array(Preset).optional(),
  settings: z.array(Setting).optional(),
});

type ManifestShape = z.infer<typeof manifestShape>;

/** Preset ids must be unique, and a preset's sort must be one of the declared sort options. */
function checkPresets(manifest: ManifestShape, ctx: z.RefinementCtx): void {
  const seen = new Set<string>();
  for (const [index, preset] of (manifest.presets ?? []).entries()) {
    if (seen.has(preset.id)) {
      ctx.addIssue({
        code: "custom",
        message: `duplicate preset id "${preset.id}"`,
        path: ["presets", index, "id"],
      });
    }
    seen.add(preset.id);
    if (preset.sort && !manifest.sort.options.some((option) => option.id === preset.sort)) {
      ctx.addIssue({
        code: "custom",
        message: `preset sort "${preset.sort}" is not a declared sort option`,
        path: ["presets", index, "sort"],
      });
    }
  }
}

/** Kinds the app does not gate to declared hosts, so they must never carry a secret. */
const UNGATED_KINDS = ["all", "pages", "covers"];

/** Every header as `[kind, name, value]`. */
function headerEntries(manifest: ManifestShape): [string, string, string][] {
  return Object.entries(manifest.headers ?? {}).flatMap(([kind, map]) =>
    Object.entries(map ?? {}).map(([name, value]): [string, string, string] => [kind, name, value]),
  );
}

/**
 * Two names in one kind differing only in case would be ambiguous, and a secret setting must
 * not reach a header the app sends to hosts the package never declared.
 */
function checkHeaders(manifest: ManifestShape, ctx: z.RefinementCtx): void {
  const secretIds = new Set(
    (manifest.settings ?? []).filter((entry) => entry.type === "secret").map((entry) => entry.id),
  );
  const seen = new Set<string>();
  for (const [kind, name, value] of headerEntries(manifest)) {
    const path = ["headers", kind, name];
    const lower = `${kind}:${name.toLowerCase()}`;
    if (seen.has(lower)) {
      ctx.addIssue({
        code: "custom",
        message: `header "${name}" repeats another key that differs only in case`,
        path,
      });
    }
    seen.add(lower);
    if (!UNGATED_KINDS.includes(kind)) continue;
    for (const [, id] of value.matchAll(placeholder)) {
      if (id !== undefined && secretIds.has(id)) {
        ctx.addIssue({
          code: "custom",
          message: `"\${${id}}" is a secret setting; "${kind}" headers can reach any host, so only "api" and "ping" may use it`,
          path,
        });
      }
    }
  }
}

/** Every URL and header field that may hold a placeholder, and whether it follows the base URL. */
function templatedFields(manifest: ManifestShape): [string[], string | undefined, boolean][] {
  const indexed = (field: string, values: string[]): [string[], string, boolean][] =>
    values.map((value, index) => [[field, String(index)], value, false]);

  return [
    [["baseURL"], manifest.baseURL, false],
    [["pingURL"], manifest.pingURL, true],
    ...indexed("mirrors", manifest.mirrors ?? []),
    ...indexed("hosts", manifest.hosts),
    ...headerEntries(manifest).map(([kind, name, value]): [string[], string, boolean] => [
      ["headers", kind, name],
      value,
      true,
    ]),
  ];
}

/** Why a placeholder cannot stand where it is, or `undefined` when it can. */
function placeholderProblem(
  id: string,
  followsBase: boolean,
  settings: ManifestShape["settings"],
): string | undefined {
  if (builtinPlaceholders.has(id)) {
    return followsBase
      ? undefined
      : `"\${${id}}" is the active base URL; only headers and pingURL may use it`;
  }
  const setting = (settings ?? []).find((entry) => entry.id === id);
  if (setting === undefined) {
    return `"\${${id}}" does not name a declared setting`;
  }
  if (setting.type === "multiSelect") {
    return `"\${${id}}" is a multiSelect setting; its value is a list and cannot fill a URL or header`;
  }
  return undefined;
}

/**
 * Every `${id}` in a URL or header field must name a declared setting that is not a
 * multiSelect, or a built-in placeholder in a field that follows the active base URL. No
 * setting may take a built-in's id.
 */
function checkPlaceholders(manifest: ManifestShape, ctx: z.RefinementCtx): void {
  for (const [index, entry] of (manifest.settings ?? []).entries()) {
    if (builtinPlaceholders.has(entry.id)) {
      ctx.addIssue({
        code: "custom",
        message: `"${entry.id}" is a built-in placeholder; pick another setting id`,
        path: ["settings", index, "id"],
      });
    }
  }
  for (const [path, value, followsBase] of templatedFields(manifest)) {
    for (const [, id] of (value ?? "").matchAll(placeholder)) {
      const message = id && placeholderProblem(id, followsBase, manifest.settings);
      if (message) {
        ctx.addIssue({ code: "custom", message, path });
      }
    }
  }
}

const TRAILING_SLASHES = /\/+$/;

/** A mirror that repeats baseURL or another mirror would fail over to the site that just failed. */
function checkMirrors(manifest: ManifestShape, ctx: z.RefinementCtx): void {
  const seen = new Set([manifest.baseURL.replace(TRAILING_SLASHES, "")]);
  for (const [index, mirror] of (manifest.mirrors ?? []).entries()) {
    const normalised = mirror.replace(TRAILING_SLASHES, "");
    if (seen.has(normalised)) {
      ctx.addIssue({
        code: "custom",
        message: `mirror "${mirror}" repeats baseURL or an earlier mirror`,
        path: ["mirrors", index],
      });
    }
    seen.add(normalised);
  }
}

/**
 * Validates `source.json`.
 *
 * Beyond the field shapes: preset ids are unique, a preset's sort names a declared sort
 * option, every `${placeholder}` in a URL or header field names a declared setting that is not
 * a multiSelect or is `${baseURL}` in a header or pingURL, and no mirror repeats baseURL or
 * another mirror.
 */
export const SourceManifest = manifestShape
  .superRefine((manifest, ctx) => {
    checkPresets(manifest, ctx);
    checkPlaceholders(manifest, ctx);
    checkHeaders(manifest, ctx);
    checkMirrors(manifest, ctx);
  })
  .meta({
    id: "SourceManifest",
    description: "source.json - everything the app knows about a source without running it.",
  });
