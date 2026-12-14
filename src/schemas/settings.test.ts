import { expect, test } from "vitest";
import { SourceManifest } from "./manifest";
import { Context } from "./query";

const MANIFEST = {
  slug: "com.example.komga",
  name: "Komga",
  description: "",
  version: "1.0.0",
  minAppVersion: "1.4.0",
  contractVersion: "1.0",
  languages: ["en"],
  baseURL: "${serverURL}",
  hosts: ["${serverURL}"],
  contentRating: "mixed",
  sort: { default: "created,desc", options: [{ id: "created,desc", name: "Recent" }] },
  presets: [{ id: "recent", name: "Recent", order: 0, sort: "created,desc" }],
  settings: [{ type: "text", id: "serverURL", name: "Server address" }],
};

function paths(result: { error?: { issues: { path: PropertyKey[] }[] } }): string[] {
  return (result.error?.issues ?? []).map((issue) => issue.path.join("."));
}

function withHeaders(headers: unknown, settings: unknown[] = []) {
  return SourceManifest.safeParse({
    ...MANIFEST,
    settings: [...MANIFEST.settings, ...settings],
    headers,
  });
}

const MULTI = {
  type: "multiSelect",
  id: "genres",
  name: "Exclude genres",
  options: [
    { id: "a", name: "A" },
    { id: "b", name: "B" },
    { id: "c", name: "C" },
  ],
};

function withSetting(setting: unknown) {
  return SourceManifest.safeParse({ ...MANIFEST, settings: [...MANIFEST.settings, setting] });
}

test("a multiSelect setting with only id, name and options parses", () => {
  // arrange
  const setting = MULTI;

  // act
  const result = withSetting(setting);

  // assert
  expect(result.success).toBe(true);
});

test("a multiSelect setting with every field parses", () => {
  // arrange
  const setting = {
    ...MULTI,
    default: ["a", "b"],
    min: 1,
    max: 2,
    description: "Hidden from browse and search",
  };

  // act
  const result = withSetting(setting);

  // assert
  expect(result.success).toBe(true);
});

test("an empty default parses when there is no minimum", () => {
  // arrange
  const setting = { ...MULTI, default: [] };

  // act
  const result = withSetting(setting);

  // assert
  expect(result.success).toBe(true);
});

test("a multiSelect with no options is refused at its options", () => {
  // arrange
  const setting = { ...MULTI, options: [] };

  // act
  const result = withSetting(setting);

  // assert
  expect(result.success).toBe(false);
  expect(paths(result)).toEqual(["settings.1.options"]);
});

test("a multiSelect with a repeated option id is refused at the repeat", () => {
  // arrange
  const setting = {
    ...MULTI,
    options: [
      { id: "a", name: "A" },
      { id: "b", name: "B" },
      { id: "a", name: "A again" },
    ],
  };

  // act
  const result = withSetting(setting);

  // assert
  expect(result.success).toBe(false);
  expect(paths(result)).toEqual(["settings.1.options.2.id"]);
});

test("a multiSelect default must name an option", () => {
  // arrange
  const setting = { ...MULTI, default: ["z"] };

  // act
  const result = withSetting(setting);

  // assert
  expect(result.success).toBe(false);
  expect(paths(result)).toEqual(["settings.1.default.0"]);
});

test("a multiSelect default may not repeat an option", () => {
  // arrange
  const setting = { ...MULTI, default: ["a", "a"] };

  // act
  const result = withSetting(setting);

  // assert
  expect(result.success).toBe(false);
  expect(paths(result)).toEqual(["settings.1.default.1"]);
});

test("a multiSelect whose min is above its max is refused at both", () => {
  // arrange
  const setting = { ...MULTI, min: 2, max: 1, default: ["a", "b"] };

  // act
  const result = withSetting(setting);

  // assert
  expect(result.success).toBe(false);
  expect(paths(result)).toEqual(expect.arrayContaining(["settings.1.min", "settings.1.default"]));
  expect(paths(result)).toHaveLength(2);
});

test("a multiSelect max may not exceed the option count", () => {
  // arrange
  const setting = { ...MULTI, max: 4 };

  // act
  const result = withSetting(setting);

  // assert
  expect(result.success).toBe(false);
  expect(paths(result)).toEqual(["settings.1.max"]);
});

test("a multiSelect default shorter than min is refused", () => {
  // arrange
  const setting = { ...MULTI, min: 2, default: ["a"] };

  // act
  const result = withSetting(setting);

  // assert
  expect(result.success).toBe(false);
  expect(paths(result)).toEqual(["settings.1.default"]);
});

test("a missing multiSelect default counts as empty against min", () => {
  // arrange
  const setting = { ...MULTI, min: 1 };

  // act
  const result = withSetting(setting);

  // assert
  expect(result.success).toBe(false);
  expect(paths(result)).toEqual(["settings.1.default"]);
});

test("a multiSelect default longer than max is refused", () => {
  // arrange
  const setting = { ...MULTI, max: 1, default: ["a", "b"] };

  // act
  const result = withSetting(setting);

  // assert
  expect(result.success).toBe(false);
  expect(paths(result)).toEqual(["settings.1.default"]);
});

test("a multiSelect rejects an unknown key", () => {
  // arrange
  const setting = { ...MULTI, exclude: true };

  // act
  const result = withSetting(setting);

  // assert
  expect(result.success).toBe(false);
});

test("a multiSelect id cannot be a placeholder", () => {
  // arrange
  const inBaseURL = {
    ...MANIFEST,
    settings: [...MANIFEST.settings, MULTI],
    baseURL: "https://example.com/${genres}",
  };
  const inHeader = withHeaders({ api: { "x-genres": "${genres}" } }, [MULTI]);
  const inHost = {
    ...MANIFEST,
    settings: [...MANIFEST.settings, MULTI],
    hosts: ["${serverURL}", "${genres}"],
  };
  const inPing = {
    ...MANIFEST,
    settings: [...MANIFEST.settings, MULTI],
    pingURL: "https://example.com/${genres}",
  };

  // act
  const base = SourceManifest.safeParse(inBaseURL);
  const host = SourceManifest.safeParse(inHost);
  const ping = SourceManifest.safeParse(inPing);

  // assert
  expect(paths(base)).toEqual(["baseURL"]);
  expect(base.error?.issues[0]?.message).toContain("multiSelect");
  expect(paths(inHeader)).toEqual(["headers.api.x-genres"]);
  expect(inHeader.error?.issues[0]?.message).toContain("multiSelect");
  expect(paths(host)).toEqual(["hosts.1"]);
  expect(host.error?.issues[0]?.message).toContain("multiSelect");
  expect(paths(ping)).toEqual(["pingURL"]);
  expect(ping.error?.issues[0]?.message).toContain("multiSelect");
});

test("Context accepts strings, booleans and string arrays", () => {
  // arrange
  const valid = { settings: { a: "x", b: true, c: ["p", "q"], d: [] } };
  const invalid = { settings: { a: [1] } };

  // act
  const results = [Context.safeParse(valid), Context.safeParse(invalid)];

  // assert
  expect(results.map((result) => result.success)).toEqual([true, false]);
});
