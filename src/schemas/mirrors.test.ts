import { expect, test } from "vitest";
import { paths } from "../../test/issues";
import { SourceManifest } from "./manifest";

const MIRRORED = {
  slug: "com.example.mirrored",
  name: "Mirrored",
  description: "",
  version: "1.0.0",
  minAppVersion: "1.4.0",
  contractVersion: "1.0",
  languages: ["en"],
  contentRating: "mixed",
  sort: { default: "new", options: [{ id: "new", name: "New" }] },
  baseURL: "https://example.net",
  mirrors: ["https://example.com"],
  hosts: ["example.net"],
  pingURL: "${baseURL}/robots.txt",
  headers: { pages: { referer: "${baseURL}", origin: "${baseURL}" } },
  settings: [],
};

test("a mirrored manifest can follow the active base URL in pingURL and headers", () => {
  // arrange
  const manifest = MIRRORED;

  // act
  const result = SourceManifest.safeParse(manifest);

  // assert
  expect(result.success).toBe(true);
});

test("${baseURL} cannot fill baseURL, a mirror or a host, since it is resolved from them", () => {
  // arrange
  const inBase = { ...MIRRORED, baseURL: "${baseURL}" };
  const inMirror = { ...MIRRORED, mirrors: ["${baseURL}"] };
  const inHost = { ...MIRRORED, hosts: ["${baseURL}"] };

  // act
  const results = [inBase, inMirror, inHost].map((manifest) => SourceManifest.safeParse(manifest));

  // assert
  expect(results.map(paths)).toEqual([["baseURL"], ["mirrors.0"], ["hosts.0"]]);
});

test("a mirror cannot repeat baseURL or another mirror", () => {
  // arrange
  const repeatsBase = { ...MIRRORED, mirrors: ["https://example.net/"] };
  const repeatsMirror = { ...MIRRORED, mirrors: ["https://example.com", "https://example.com"] };

  // act
  const results = [repeatsBase, repeatsMirror].map((manifest) =>
    SourceManifest.safeParse(manifest),
  );

  // assert
  expect(results.map(paths)).toEqual([["mirrors.0"], ["mirrors.1"]]);
});

test("a mirror's placeholder must name a declared setting", () => {
  // arrange
  const undeclared = { ...MIRRORED, mirrors: ["${backupURL}"] };

  // act
  const result = SourceManifest.safeParse(undeclared);

  // assert
  expect(paths(result)).toEqual(["mirrors.0"]);
});

test("no setting may take a built-in placeholder's id", () => {
  // arrange
  const claimed = { ...MIRRORED, settings: [{ type: "text", id: "baseURL", name: "Base" }] };

  // act
  const result = SourceManifest.safeParse(claimed);

  // assert
  expect(paths(result)).toEqual(["settings.0.id"]);
});
