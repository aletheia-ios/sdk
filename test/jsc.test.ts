import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { env } from "node:process";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import { VECTORS } from "./crypto-vectors";

// runs the built crypto bundle in macOS's jsc with every global the app's JSContext lacks
// deleted first: the shell has atob and btoa, the app does not, so a bundle that passes in a
// plain jsc can still fail on a phone. REQUIRE_JSC=1 (the macOS CI job) turns a missing jsc
// into a failure instead of a skip

const SYSTEM_JSC = "/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc";
// biome-ignore lint/style/noProcessEnv: the jsc path and CI requirement are the environment's to say
const JSC = env.JSC ?? (existsSync(SYSTEM_JSC) ? SYSTEM_JSC : undefined);
// biome-ignore lint/style/noProcessEnv: as above
const REQUIRED = env.REQUIRE_JSC === "1";

// what a bare app JSContext does not have; Uint8Array's base64 and hex methods exist on iOS 27
// but not on every supported iOS, so they go too
const PRELUDE = `
const names = ["atob", "btoa", "TextEncoder", "TextDecoder", "URL", "URLSearchParams", "fetch", "crypto", "setTimeout"];
for (const name of names) delete globalThis[name];
for (const name of ["fromBase64", "fromHex"]) delete Uint8Array[name];
for (const name of ["toBase64", "toHex", "setFromBase64", "setFromHex"]) delete Uint8Array.prototype[name];
globalThis.__missing = names.filter((name) => typeof globalThis[name] !== "undefined")
  .concat(typeof Uint8Array.fromBase64 === "undefined" && typeof Uint8Array.prototype.toHex === "undefined" ? [] : ["Uint8Array codecs"]);
`;

function dist(file: string): string {
  return fileURLToPath(import.meta.resolve(`@aletheia-ios/sdk/${file}`));
}

test("the crypto bundle gives every known answer in a bare JavaScriptCore", async ({ skip }) => {
  if (JSC === undefined && !REQUIRED) skip("no jsc on this machine");
  // arrange
  expect(JSC, "no jsc: set JSC to its path").toBeDefined();
  const dir = await mkdtemp(join(tmpdir(), "sdk-jsc-"));
  const main = `
import "./prelude.js";
import * as crypto from ${JSON.stringify(dist("crypto"))};
import { hexDecode, hexEncode } from ${JSON.stringify(dist("utils"))};
const vectors = ${JSON.stringify(VECTORS)};
const results = vectors.map((v) => {
  try { return hexEncode(crypto[v.fn](...v.args.map(hexDecode))); }
  catch (error) { return "threw: " + error; }
});
print(JSON.stringify({ missing: globalThis.__missing, results }));
`;
  await writeFile(join(dir, "prelude.js"), PRELUDE);
  await writeFile(join(dir, "main.js"), main);

  try {
    // act
    const output = execFileSync(JSC as string, ["-m", join(dir, "main.js")], {
      encoding: "utf8",
    });
    const { missing, results } = JSON.parse(output) as { missing: string[]; results: string[] };

    // assert
    expect(missing).toEqual([]);
    expect(results).toEqual(VECTORS.map((v) => v.expected));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
