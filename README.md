# @aletheia-ios/sdk

[![npm](https://img.shields.io/npm/v/@aletheia-ios/sdk?logo=npm)](https://www.npmjs.com/package/@aletheia-ios/sdk)
[![ci](https://github.com/aletheia-ios/sdk/actions/workflows/ci.yml/badge.svg)](https://github.com/aletheia-ios/sdk/actions/workflows/ci.yml)
[![license](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-7-3178c6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)

The contract for writing a source package for [Aletheia](https://aletheia.moe), an offline-first
reader for series, manhwa and manhua on iOS.

A source is a small TypeScript program that runs inside the app in JavaScriptCore. It tells the
app how to search a site, read a series, list its chapters and find its pages. The app does the
networking, the credentials and the HTML parsing; the source describes requests and maps
responses.

## Contents

- [Install](#install)
- [Quick start](#quick-start)
- [Usage](#usage)
  - [`types`](#aletheia-iossdktypes)
  - [`host`](#aletheia-iossdkhost)
  - [`utils`](#aletheia-iossdkutils)
  - [`crypto`](#aletheia-iossdkcrypto)
  - [`schemas` and `json-schema`](#aletheia-iossdkschemas-and-json-schema)
- [A package](#a-package)
- [Settings](#settings)
- [Mirrors](#mirrors)
- [Page and cover images](#page-and-cover-images)
- [Host features and app versions](#host-features-and-app-versions)
- [The runtime](#the-runtime)
- [Development](#development)
- [Related](#related)
- [Contributing](#contributing)
- [License](#license)

## Install

```sh
pnpm add -D @aletheia-ios/sdk
```

Requires Node 22 or later to build with. The published output is ES2022 and runs in
JavaScriptCore on iOS 26.

There is no root export. Import the subpath you need:

| Subpath | Holds | Reaches the device? |
|---|---|---|
| `@aletheia-ios/sdk/types` | the contract as TypeScript types: `Source`, the opt-in interfaces, every DTO | no, types only |
| `@aletheia-ios/sdk/host` | the bridge to the app: `fetchJSON`, `fetchText`, `fetchBytes`, `request`, `parseHTML`, `markdown`, `store`, `now`, `evaluatePage` | yes, about 1.2 kB gzipped |
| `@aletheia-ios/sdk/utils` | date parsers, byte codecs, query encoding, `allowsAdult`, `SourceError` | yes, only what you use |
| `@aletheia-ios/sdk/crypto` | AES-GCM, AES-CBC, HMAC-SHA256, SHA-256, MD5, inflate | yes, only what you use |
| `@aletheia-ios/sdk/schemas` | the same contract as Zod schemas, for tooling that validates package files | no, never import this from a source |
| `@aletheia-ios/sdk/json-schema/*` | JSON Schema for `source.json`, `filters.json`, `auth.json`, `index.json`, `page.json`, and the host's `request.json` and `response.json` | no, for your editor |
| `@aletheia-ios/sdk/test-vectors/*` | `host-v2.json`, the known answers hosts and tools test against | no, for tests |

## Quick start

The fastest route is [`@aletheia-ios/tools`](https://github.com/aletheia-ios/tools), which
scaffolds a working package and builds, checks and packs it:

```sh
pnpm add -D @aletheia-ios/sdk @aletheia-ios/tools
pnpm exec aletheia new mysite --name "My Site"
pnpm exec aletheia check
```

`new` gives you an offline source that already passes `check`. Replace `src/index.ts` with a
real one:

```ts
import { fetchJSON } from "@aletheia-ios/sdk/host";
import type { Source } from "@aletheia-ios/sdk/types";
import { allowsAdult, parseISO, withQuery } from "@aletheia-ios/sdk/utils";
import filters from "../filters.json";
import manifest from "../source.json";

const source: Source = {
  async search(query) {
    const gateOpen = allowsAdult(query, manifest.contentRating, filters);
    const page = Number(query.cursor ?? "1");
    const listing = await fetchJSON<Listing>({
      url: withQuery("https://api.example.com/series", { q: query.text ?? "", page: String(page), adult: String(gateOpen) }),
    });
    return {
      items: listing.results.map((row) => ({ slug: row.id, title: row.title, cover: row.cover, adult: row.nsfw })),
      next: listing.hasMore ? String(page + 1) : null,
    };
  },

  async details(seriesSlug) {
    const row = await fetchJSON<Series>({ url: `https://api.example.com/series/${seriesSlug}` });
    return {
      slug: row.id,
      title: row.title,
      altTitles: row.aliases,
      synopsis: row.summary,
      url: `https://example.com/series/${row.id}`,
      classification: row.nsfw ? "Explicit" : "Safe",
      publication: row.ongoing ? "Ongoing" : "Completed",
      covers: [row.cover],
      tags: row.tags,
      authors: row.authors,
    };
  },

  async chapters(seriesSlug) {
    const rows = await fetchJSON<Chapter[]>({ url: `https://api.example.com/series/${seriesSlug}/chapters` });
    return rows.map((row) => ({
      slug: row.id,
      title: row.title,
      number: row.number,
      language: "en",
      scanlator: row.group ?? "My Site",
      url: `https://example.com/read/${row.id}`,
      publishedDate: parseISO(row.publishedAt),
    }));
  },

  async content(_seriesSlug, chapterSlug) {
    const pages = await fetchJSON<string[]>({ url: `https://api.example.com/chapters/${chapterSlug}/pages` });
    return pages.map((url, index) => ({ index, url }));
  },
};

export default source;
```

## Usage

### `@aletheia-ios/sdk/types`

Everything a source implements or returns. Four required calls on `Source`; opt into more by
intersection, and the app derives what the source can do from which methods the exported
object has:

```ts
import type { Commenting, Revalidating, Source } from "@aletheia-ios/sdk/types";

const source: Source & Revalidating & Commenting = {
  // search, details, chapters, content
  async chaptersChanged(seriesSlug, stored) { /* "unchanged" or the full list */ },
  async comments(seriesSlug, chapterSlug, next) { /* one page of a thread */ },
};
```

| Interface | Adds | For |
|---|---|---|
| `Commenting` | `comments`, optional `replies` | a site with per-chapter discussion |
| `Revalidating` | `chaptersChanged` | a site whose feed states a trustworthy total |
| `ChallengeAware` | `isChallenge` | a site whose 403 is not always a bot wall |
| `SignedPing` | `pingURL` | a site whose health endpoint needs a signature |

Authentication is not an interface. A package that needs a credential ships an `auth.json`;
the app captures and applies it, and the source never sees it. Its `wall` says what the site
puts up without one: `challenge` (the default) is a bot check the host solves, and `login`
(needs `interactive: true`) is a site that asks the reader to log in. The host does not detect
a login wall, so the package throws `loginRequired` itself when the site answers with its
login page.

### `@aletheia-ios/sdk/host`

The only way out of the sandbox.

```ts
import { fetchJSON, fetchText, markdown, parseHTML, request } from "@aletheia-ios/sdk/host";

const doc = parseHTML(await fetchText({ url }));
const rows = doc.select("li.chapter");                  // jsoup dialect: :contains, :has, :containsData
const title = doc.first("h1")?.text() ?? "";
const synopsis = markdown(doc.first(".summary")?.data() ?? "");

const raw = await request({ url, credentials: "omit" }); // status never throws here
const body = await fetchBytes({ url });                  // Uint8Array, never decoded as text
```

`request` returns the response as-is; `fetchText` and `fetchJSON` throw `SourceError` outside
2xx. The host applies the credential, enforces the manifest's `hosts` allowlist and rate limit,
and handles any challenge before the promise resolves. A challenge sheet the reader taps
through happens inside that one `await`. A login wall is not a challenge: the request resolves
with the login page, and the package throws `loginRequired` from it. The app then shows Log In
and runs the call again once the reader has logged in.

`fetchBytes` sets `responseType: "bytes"` on the request, and the response carries the raw body
as `bytes` with `text` empty. Use it for an encrypted or compressed payload: text decoding drops
bytes that are invalid in the charset, and a decrypt over what is left fails.

From Aletheia 1.11.0 the host also keeps state for the source, tells the site's time, and runs
scripts in a page:

```ts
import { evaluatePage, now, store } from "@aletheia-ios/sdk/host";

let keys = store.getJSON<Keys>("keys");                    // null when absent or expired
if (keys === null) {
  keys = (await evaluatePage(
    { url: "https://example.com/" },
    { inject: "window.__keys = null; /* hook the page's own code */", until: "window.__keys" },
  )) as Keys;
  store.setJSON("keys", keys, 6 * 60 * 60);                // ttl in seconds
}
const period = Math.floor(now() / 600_000).toString(36);   // the site's clock, not the phone's
```

- `store` (`get`, `set`, `remove`, `getJSON`, `setJSON`) is synchronous, persisted across
  launches, private to the source and cleared when it is uninstalled. A key is at most 128
  UTF-16 units and may be empty, a value at most 65536 UTF-8 bytes, and a source holds at most
  64 live keys (expired ones are pruned first). `ttlSeconds` is finite and above 0. Over a limit,
  `set` throws `parse` naming the field. It is not for a reader's credentials: those belong in
  `auth.json`.
- `now()` is whole milliseconds since the epoch, corrected by the skew between the device and the
  `Date` header of the source's `baseURL` host. Use it for anything the site checks against its
  own clock.
- `evaluatePage(target, options)` loads `{ url }`, or `{ html, baseURL }` the source already has,
  in the app's WebKit stack with the source's own website data, so a Cloudflare clearance
  carries over. `inject` is the body of an async function run at document start in the page's
  own world, so it can hook the page's globals; share state by assigning to `window`. The call
  resolves with the JSON value of `until` once it is truthy, or with what `inject` returns when
  there is no `until`. `timeout` defaults to 20000 ms and is at most 30000. Only declared hosts
  may load as the page; a timeout rejects `timedOut`, an undeclared host `forbiddenHost`, and an
  app in the background `pageNotShown`. It is a full page load: cache what it returns.

On an older app each of these throws `SourceError` `unsupported` ("needs Aletheia 1.11.0 or
newer"). See [Host features and app versions](#host-features-and-app-versions).

### `@aletheia-ios/sdk/utils`

| Export | Does |
|---|---|
| `parseISO`, `parseDateTime`, `parseMonthName`, `parseRelative`, `parseDate`, `fromEpochSeconds` | site date text to epoch milliseconds, or `null` |
| `utf8Encode`, `utf8Decode`, `base64Encode`, `base64Decode`, `hexEncode`, `hexDecode` | byte codecs, for signers and decoders |
| `encodeComponent`, `queryString`, `withQuery`, `formBody`, `FORM_CONTENT_TYPE` | RFC 3986 strict query and form encoding, order preserved |
| `allowsAdult` | whether the reader opened the adult gate |
| `SourceError` | the failures the app understands: `noPages`, `notFound`, `badResponse`, `parse`, `outdated`, `loginRequired`, `unsupported` |

Every export has JSDoc with the reasoning and, where it applies, a link to the spec it
implements.

### `@aletheia-ios/sdk/crypto`

Pure JavaScript, so it runs in the app's bare JavaScriptCore: no WebCrypto, `atob` or
`TextEncoder`. It bundles exact versions of [`@noble/ciphers`](https://github.com/paulmillr/noble-ciphers),
[`@noble/hashes`](https://github.com/paulmillr/noble-hashes) and [`fflate`](https://github.com/101arrowz/fflate),
and your bundler keeps only what you import. Pair it with the byte codecs in `utils`.

```ts
import { aesGcmDecrypt, hmacSha256, inflateRaw } from "@aletheia-ios/sdk/crypto";
import { base64Encode, utf8Decode, utf8Encode } from "@aletheia-ios/sdk/utils";

const mac = base64Encode(hmacSha256(key, utf8Encode(`${period}\n${target}`)), { url: true });
const body = await fetchBytes({ url });
const json = JSON.parse(utf8Decode(inflateRaw(aesGcmDecrypt(aesKey, body.subarray(0, 12), body.subarray(12)))));
```

| Export | Does |
|---|---|
| `aesGcmDecrypt(key, iv, data)` | AES-GCM decrypt and authenticate; `data` is ciphertext then the 16-byte tag |
| `aesCbcDecrypt(key, iv, data)` / `aesCbcEncrypt(key, iv, data)` | AES-CBC with PKCS#7 padding |
| `hmacSha256(key, message)` | HMAC-SHA256 |
| `sha256(data)`, `md5(data)` | digests; MD5 only for sites that still use it |
| `inflateRaw(data)` / `inflate(data)` | raw DEFLATE / zlib-wrapped DEFLATE |

Each one throws on a wrong key length, a bad tag or bad padding. The licences of the bundled code
are in `dist/THIRD-PARTY-LICENSES.md`.

### `@aletheia-ios/sdk/schemas` and `json-schema`

The contract as Zod, for tooling. `@aletheia-ios/tools` uses it to validate package files; you
do not import it from a source. The same schemas are emitted as JSON Schema, so an editor
validates the files as you type:

```json
{
  "$schema": "./node_modules/@aletheia-ios/sdk/dist/json-schema/source.json",
  "slug": "com.example.mysite"
}
```

A slug is reverse-DNS and namespaced under a domain you control, because it is a global key:
a reader's library rows reference it, so two publishers both shipping `mysite` would collide.
If you rename a package, list what it used to be called in `replaces` so existing rows follow
it rather than being stranded.

## A package

Five files, zipped as `<slug>-v<version>.althsource` by `@aletheia-ios/tools`:

| File | Read by | Holds |
|---|---|---|
| `source.json` | the app, without running anything | identity, versions, URLs, `hosts` allowlist, sort, presets, settings |
| `filters.json` | the app | the Refine sheet |
| `auth.json` | the app | how to obtain a credential; present only when the site needs one |
| `icon.png` | the app | 512x512, rasterised from your `icon.svg` |
| `main.js` | JavaScriptCore | your source, bundled to one file |

Only `main.js` runs. The Sources screen, filter sheets and preset grids render from the JSON
alone.

## Settings

Settings are declared in `source.json` under `settings`. The app shows them in the source's
options and passes their current values as `ctx.settings`, keyed by `id`.

| type | Reader sees | `ctx.settings` value |
|---|---|---|
| `text` | a text field | string |
| `secret` | a text field stored in the Keychain | string |
| `toggle` | a switch | boolean |
| `select` | one option from a list | the option id as a string |
| `multiSelect` | a checklist | a `string[]` of picked option ids, in declared order |

A multiSelect may set `default`, `min` and `max`, and an optional `description` shown under
the checklist. Its id cannot be used as a `${placeholder}`.

```json
{
  "type": "multiSelect",
  "id": "excludeGenres",
  "name": "Exclude genres",
  "options": [
    { "id": "action", "name": "Action" },
    { "id": "horror", "name": "Horror" },
    { "id": "romance", "name": "Romance" }
  ],
  "default": [],
  "max": 2,
  "description": "Series in these genres are hidden from browse and search."
}
```

## Mirrors

Sites move domains. List the other base URLs that serve the same site, with the same ids, in
`mirrors`, best first. `baseURL` stays the primary.

```json
{
  "baseURL": "https://example.net",
  "mirrors": ["https://example.com"],
  "pingURL": "${baseURL}/robots.txt",
  "hosts": ["example.net"],
  "headers": { "pages": { "Referer": "${baseURL}", "Origin": "${baseURL}" } }
}
```

- A mirror's host counts as a declared host, so `hosts` does not need to repeat it.
- The reader can pick a mirror in the source's options. When the active one redirects to another
  host or stops answering, the app moves to the next mirror and tells the reader, unless they
  picked it themselves.
- `${baseURL}` is the active base URL. Use it in headers, `pingURL` and `auth.json`'s
  `challengeURL` so they follow the mirror. It cannot fill `baseURL`, `mirrors` or `hosts`, and
  no setting may use `baseURL` as its id.
- Scripts read the active base URL as `ctx.baseURL`. Build every URL from it, never from a
  hard-coded domain. Apps older than mirror support leave it out, so fall back:

```ts
const base = (ctx: Context) => ctx.baseURL ?? manifest.baseURL;
```

A redirect to a host the package does not declare is refused. A POST the site redirects to
another host fails as moved, rather than arriving as a GET without its body.

## Page and cover images

Three things change how the app fetches an image: its own headers, a recipe for its bytes, and a
rate limit of its own for page images.

### Per-image headers

A `PageURL` from `content` may carry `headers` and a `recipe`, and so may a cover object
(`{ "url", "headers", "recipe" }`). Headers are sent with that image only, over the manifest's
headers for its kind and under the captured login. Values are literal: the schema rejects a
`${settingId}` placeholder in an image header. A cover may still be a plain URL string.

```json
{
  "index": 0,
  "url": "https://img.example.com/1/001.jpg",
  "headers": { "Referer": "https://example.com/" }
}
```

### Recipes

Some sites scramble or encrypt their images. A recipe tells the app how to restore one: a list of
steps it runs on the image's bytes, in order, before it shows or stores the image. Byte steps
(`xor`, `decrypt`) come first, and at most one `tiles` step comes last. A step the app does not
know fails the call that returned it (a chapter's pages, or a search or details result with
such a cover) rather than showing scrambled images.

| Step | Fields | What it does |
|---|---|---|
| `xor` | `key`, `encoding` | XORs the body with `key`, repeated over the whole body, byte by byte |
| `decrypt` | `cipher`, `key`, `iv`, `padding`, `encoding` | decrypts the body |
| `tiles` | `cols`, `rows`, `order`, `gutter` | reassembles an image cut into a grid of shuffled tiles |

For `decrypt`:

- `cipher` is one of `aes-cbc`, `aes-ecb`, `aes-ctr`, `aes-gcm` or `chacha20-poly1305`.
- `key` is the raw key, not a password: 16, 24 or 32 bytes for AES, 32 for ChaCha20.
- `iv` is 16 bytes for `aes-cbc` and `aes-ctr`, 12 for `aes-gcm` and `chacha20-poly1305`, and none
  for `aes-ecb`. When you omit it, the app reads the iv from the start of the body.
- For `aes-gcm` and `chacha20-poly1305` the 16-byte tag is the last 16 bytes of the body, and there
  is no additional data.
- `padding` is `pkcs7` (the default) or `none`. It applies only to `aes-cbc` and `aes-ecb`.
- `encoding` is `hex` (the default) or `base64` (standard alphabet, padded). It applies to `key`
  and `iv`.

For `tiles`:

- `order[i]` is the original position of the tile at scrambled position `i`, counting left to
  right, then top to bottom. It uses each position from 0 to `cols × rows − 1` exactly once.
- `gutter` is the number of pixels between adjacent tiles in the scrambled image, the same across
  and down. There is none at the outer edge, and it defaults to 0.
- Each tile is `(width − gutter × (cols − 1)) / cols` pixels wide and
  `(height − gutter × (rows − 1)) / rows` high, rounded down. Any remainder at the right and
  bottom edges is cropped.

This page decrypts an AES-CBC image and then reassembles it from a 2×2 grid:

```json
{
  "index": 4,
  "url": "https://img.example.com/1/005.bin",
  "recipe": [
    {
      "type": "decrypt",
      "cipher": "aes-cbc",
      "key": "00112233445566778899aabbccddeeff",
      "iv": "0102030405060708090a0b0c0d0e0f10"
    },
    { "type": "tiles", "cols": 2, "rows": 2, "order": [3, 2, 1, 0] }
  ]
}
```

### `rateLimit.images`

`rateLimit.images` limits page images only: the reader, its prefetch and its downloads. Covers
are never limited, and the window is separate from the API limit. When you leave it out, page
images are not limited.

```json
{
  "rateLimit": { "requests": 3, "per": 1, "images": { "requests": 4, "per": 1 } }
}
```

## Host features and app versions

`HOST_FEATURES` from `@aletheia-ios/sdk/host` says which app version first has each host feature:

| Feature | Covers | Needs Aletheia |
|---|---|---|
| `bytes` | `responseType: "bytes"`, `fetchBytes` | 1.11.0 |
| `store` | `store` | 1.11.0 |
| `now` | `now` | 1.11.0 |
| `web` | `evaluatePage` | 1.11.0 |

Set your package's `minAppVersion` to at least the highest version among the features it uses;
`@aletheia-ios/tools` `check` fails a package that does not. On an older app the wrappers throw
`SourceError` `unsupported`, which the app shows as "Aletheia Needs Updating".

`@aletheia-ios/sdk/test-vectors/host-v2.json` holds the known answers for these features: byte
bodies with their SHA-256, the store's limit and expiry cases, and a signing and decryption case
with made-up keys. The app's tests and `@aletheia-ios/tools`' emulator both run against it.

## The runtime

Bare JavaScriptCore. No `fetch`, no DOM, no `TextEncoder`, no `atob`, no `URL`, no
`setTimeout`. This package compiles against `lib: ["es2022"]` alone, so reaching for one of
those is a type error rather than a crash on a phone. The host installs `console` and one
object, `__host`, which `host` wraps. Everything else you need is in `utils` and `crypto`.

Rules a source lives by:

- Never call `__host` directly. Use the wrappers so a bridge change never reaches your code.
- Never catch a rejection from a fetch without rethrowing. A cancelled request must stay cancelled.
- Return the contract's shapes exactly. The app validates every result; an extra field is
  ignored, a missing one fails the call.
- Dates are epoch milliseconds or `null`. Cursors and `PageURL.meta` are opaque strings the app
  hands back untouched.
- When `allowsAdult` says the gate is shut, the request must actively exclude adult content.
  Omitting the parameter is not the same: most sites default an unasked question the other way.

## Development

```sh
pnpm install     # also installs the git hooks
pnpm check       # typecheck, lint, build, test with coverage, publint, attw
pnpm test        # vitest with coverage thresholds
pnpm build       # dist/ plus dist/json-schema/
```

| Tool | Role |
|---|---|
| TypeScript 7 | strict, ES2022, no DOM lib |
| tsdown | one bundle per subpath, `.d.ts` included, zod left external |
| Biome | formatting and linting at the `all` preset |
| vitest | tests beside their modules, v8 coverage with thresholds |
| lefthook | pre-commit formats staged files and runs typecheck and tests; pre-push runs `pnpm check` |

Publishing is by tag through GitHub's OIDC trusted publishing; no npm token exists.

## Related

| Repository | What |
|---|---|
| [aletheia-ios/tools](https://github.com/aletheia-ios/tools) | the `aletheia` CLI: build, check, pack, index, serve, new, live |
| [aletheia-ios/sample](https://github.com/aletheia-ios/sample) | a real source (MangaDex) and the sample source list |

## Contributing

Issues and pull requests are welcome. Run `pnpm check` before opening one; the hooks run the
same checks on commit and push. Commit messages follow Conventional Commits, subject only:
`feat: add a date format`.

## License

[MIT](LICENSE)
