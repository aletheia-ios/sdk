import { readFile } from "node:fs/promises";
import { describe, expect, test } from "vitest";
import { aesGcmDecrypt, hmacSha256, inflateRaw, sha256 } from "@/crypto";
import {
  base64Decode,
  base64Encode,
  hexDecode,
  hexEncode,
  utf8Decode,
  utf8Encode,
} from "@/utils/bytes";

// checks the shared host v2 vectors against the sdk's own code, so a vector the app and tools
// both trust is never simply wrong; the store cases run against a small reference model of
// the contract's rules, the one the app's store and the tools emulator must agree with

type Text = string | { repeat: string; count: number };
interface Step {
  at: number;
  op: "set" | "get" | "remove";
  key: Text | number;
  value?: Text | number;
  ttlSeconds?: number | null;
  expect?: Text | null;
  throws?: string;
}
interface Vectors {
  version: number;
  bytes: { name: string; bodyBase64: string; length: number; sha256: string }[];
  store: {
    limits: { keyUTF16Units: number; valueUTF8Bytes: number; liveKeys: number };
    cases: { name: string; steps: Step[] }[];
  };
  mangafire: {
    prefix: string;
    hmacKeyHex: string;
    aesKeyHex: string;
    periodSeconds: number;
    periods: { unixSeconds: number; period: string }[];
    sign: { period: string; target: string; mac: string; vrf: string; url: string }[];
    envelope: { bodyBase64: string; plaintext: string; plaintextSha256: string };
  };
}

const source = new URL("../test-vectors/host-v2.json", import.meta.url);
const vectors = JSON.parse(await readFile(source, "utf8")) as Vectors;

const text = (value: Text): string =>
  typeof value === "string" ? value : value.repeat.repeat(value.count);

/** A step's key or value as the host receives it: strings expanded, anything else as-is. */
const given = (value: Text | number | undefined): unknown =>
  typeof value === "number" || value === undefined ? value : text(value);

/** The contract's store rules, in memory, with the clock passed in. */
function referenceStore(limits: Vectors["store"]["limits"]) {
  const entries = new Map<string, { value: string; expiresAt: number | null }>();
  const prune = (at: number) => {
    for (const [key, entry] of entries) {
      if (entry.expiresAt !== null && at >= entry.expiresAt) entries.delete(key);
    }
  };
  const check = (key: unknown, value: unknown, ttlSeconds: number | null | undefined) => {
    if (typeof key !== "string" || key.length > limits.keyUTF16Units) throw new Error("parse: key");
    if (typeof value !== "string" || utf8Encode(value).length > limits.valueUTF8Bytes) {
      throw new Error("parse: value");
    }
    const timed = ttlSeconds !== undefined && ttlSeconds !== null;
    if (timed && !(Number.isFinite(ttlSeconds) && ttlSeconds > 0))
      throw new Error("parse: ttlSeconds");
    return { key, value, expiresAt: timed ? ttlSeconds : null };
  };
  return {
    get(key: string, at: number): string | null {
      prune(at);
      return entries.get(key)?.value ?? null;
    },
    set(key: unknown, value: unknown, at: number, ttlSeconds?: number | null): void {
      const valid = check(key, value, ttlSeconds);
      prune(at);
      if (!entries.has(valid.key) && entries.size >= limits.liveKeys) throw new Error("parse: key");
      const expiresAt = valid.expiresAt === null ? null : at + valid.expiresAt * 1000;
      entries.set(valid.key, { value: valid.value, expiresAt });
    },
    remove(key: string): void {
      entries.delete(key);
    },
  };
}

/** Runs one step on the model; a get returns what it read. */
function run(model: ReturnType<typeof referenceStore>, step: Step): string | null | undefined {
  const key = given(step.key);
  if (step.op === "set") model.set(key, given(step.value), step.at, step.ttlSeconds);
  if (step.op === "remove") model.remove(key as string);
  return step.op === "get" ? model.get(key as string, step.at) : undefined;
}

test("the dist copy is the repo's file", async () => {
  // arrange
  const shipped = new URL(import.meta.resolve("@aletheia-ios/sdk/test-vectors/host-v2.json"));

  // act
  const [built, original] = await Promise.all([
    readFile(shipped, "utf8"),
    readFile(source, "utf8"),
  ]);

  // assert
  expect(built).toBe(original);
});

describe("bytes", () => {
  test.each(vectors.bytes)("$name", ({ bodyBase64, length, sha256: digest }) => {
    // arrange
    const body = base64Decode(bodyBase64);

    // act
    const hash = hexEncode(sha256(body));

    // assert
    expect(body.length).toBe(length);
    expect(hash).toBe(digest);
  });
});

describe("store", () => {
  test.each(vectors.store.cases)("$name", ({ steps }) => {
    // arrange
    const model = referenceStore(vectors.store.limits);

    for (const step of steps) {
      // act
      const act = () => run(model, step);

      // assert
      if (step.throws !== undefined) expect(act).toThrow(step.throws);
      else if (step.op === "get")
        expect(act()).toBe(
          step.expect === null || step.expect === undefined ? null : text(step.expect),
        );
      else act();
    }
  });
});

describe("mangafire", () => {
  const { mangafire } = vectors;
  const key = hexDecode(mangafire.hmacKeyHex);

  test.each(mangafire.periods)("period of $unixSeconds is $period", ({ unixSeconds, period }) => {
    // act
    const computed = Math.floor(unixSeconds / mangafire.periodSeconds).toString(36);

    // assert
    expect(computed).toBe(period);
  });

  test.each(mangafire.sign)(
    "signs $target in period $period",
    ({ period, target, mac, vrf, url }) => {
      // act
      const computed = base64Encode(hmacSha256(key, utf8Encode(`${period}\n${target}`)), {
        url: true,
      }).slice(0, 16);

      // assert
      expect(computed).toBe(mac);
      expect(vrf).toBe(`${mangafire.prefix}.${period}.${mac}`);
      expect(url).toBe(
        `https://mangafire.to${target}${target.includes("?") ? "&" : "?"}vrf=${vrf}`,
      );
    },
  );

  test("the envelope opens to its plaintext", () => {
    // arrange
    const body = base64Decode(mangafire.envelope.bodyBase64);
    const ivLength = 12;

    // act
    const opened = aesGcmDecrypt(
      hexDecode(mangafire.aesKeyHex),
      body.subarray(0, ivLength),
      body.subarray(ivLength),
    );
    const plain = inflateRaw(opened);

    // assert
    expect(utf8Decode(plain)).toBe(mangafire.envelope.plaintext);
    expect(hexEncode(sha256(plain))).toBe(mangafire.envelope.plaintextSha256);
  });

  test("the envelope equals the bytes vector of the same name", () => {
    // assert
    expect(vectors.bytes.map((b) => b.bodyBase64)).toContain(mangafire.envelope.bodyBase64);
  });
});
