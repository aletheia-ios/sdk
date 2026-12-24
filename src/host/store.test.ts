import { afterEach, expect, test } from "vitest";
import { SourceError } from "@/utils/error";
import type { Host } from "./bridge";
import { now, store } from "./store";

const globals = globalThis as { __host?: Host | undefined };

afterEach(() => {
  globals.__host = undefined;
});

type Call = [string, ...unknown[]];

function install(initial: Record<string, string> = {}): Call[] {
  const values = new Map(Object.entries(initial));
  const calls: Call[] = [];
  globals.__host = {
    fetch: () => Promise.reject(new Error("unused")),
    html: {} as Host["html"],
    store: {
      get: (key) => values.get(key) ?? null,
      set: (...args: [string, string, (number | null)?]) => {
        calls.push(["set", ...args]);
        values.set(args[0], args[1]);
      },
      remove: (key) => {
        calls.push(["remove", key]);
        values.delete(key);
      },
    },
    now: () => 1234,
  };
  return calls;
}

function installOld(): void {
  globals.__host = { fetch: () => Promise.reject(new Error("unused")), html: {} as Host["html"] };
}

test("get returns the stored value and null for a missing key", () => {
  // arrange
  install({ k: "v" });

  // act
  const found = [store.get("k"), store.get("missing")];

  // assert
  expect(found).toEqual(["v", null]);
});

test("set passes ttlSeconds only when given", () => {
  // arrange
  const calls = install();

  // act
  store.set("a", "1");
  store.set("b", "2", 60);

  // assert
  expect(calls).toEqual([
    ["set", "a", "1"],
    ["set", "b", "2", 60],
  ]);
});

test("remove forwards to the host", () => {
  // arrange
  const calls = install({ k: "v" });

  // act
  store.remove("k");

  // assert
  expect(calls).toEqual([["remove", "k"]]);
  expect(store.get("k")).toBeNull();
});

test("setJSON and getJSON round-trip a value", () => {
  // arrange
  const calls = install();
  const keys = { prefix: "tst", hmac: [1, 2, 3] };

  // act
  store.setJSON("keys", keys, 600);
  const read = store.getJSON<typeof keys>("keys");

  // assert
  expect(read).toEqual(keys);
  expect(calls).toEqual([["set", "keys", JSON.stringify(keys), 600]]);
});

test("getJSON returns null for a missing key", () => {
  // arrange
  install();

  // act
  const read = store.getJSON("missing");

  // assert
  expect(read).toBeNull();
});

test("getJSON throws parse when the stored value is not json", () => {
  // arrange
  install({ k: "not json" });

  // act
  const act = () => store.getJSON("k");

  // assert
  expect(act).toThrow(expect.objectContaining({ code: "parse", cause: expect.any(SyntaxError) }));
});

test("setJSON throws parse for a value with no json form", () => {
  // arrange
  const calls = install();

  // act
  const act = () => store.setJSON("k", undefined);

  // assert
  expect(act).toThrow(SourceError);
  expect(act).toThrow(expect.objectContaining({ code: "parse" }));
  expect(calls).toEqual([]);
});

test("now returns the host's corrected clock", () => {
  // arrange
  install();

  // act
  const time = now();

  // assert
  expect(time).toBe(1234);
});

test.each([
  ["store.get", () => store.get("k")],
  ["store.set", () => store.set("k", "v")],
  ["store.remove", () => store.remove("k")],
  ["store.getJSON", () => store.getJSON("k")],
  ["store.setJSON", () => store.setJSON("k", 1)],
  ["now", () => now()],
])("%s throws unsupported on a host without it", (_name, call) => {
  // arrange
  installOld();

  // act
  const act = call;

  // assert
  expect(act).toThrow(
    expect.objectContaining({ code: "unsupported", message: "needs Aletheia 1.11.0 or newer" }),
  );
});
