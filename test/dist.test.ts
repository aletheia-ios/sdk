import { readFile } from "node:fs/promises";
import { expect, test } from "vitest";

// these read the built package through its own exports map, so they fail if the build
// stops producing what the map promises

const ZOD_IMPORT = /from\s+["']zod["']/;
const HOSTS_DESCRIPTION = /only hosts/i;
const CHECKLIST_DESCRIPTION = /checklist/i;
const LOGIN_WALL_DESCRIPTION = /log in/i;

function published(subpath: string): Promise<string> {
  return readFile(new URL(import.meta.resolve(`@aletheia-ios/sdk/${subpath}`)), "utf8");
}

test("device-side bundles carry no zod", async () => {
  // arrange
  const subpaths = ["types", "host", "utils", "crypto"];

  // act
  const bundles = await Promise.all(subpaths.map(published));

  // assert
  for (const bundle of bundles) expect(bundle).not.toMatch(ZOD_IMPORT);
});

test("the types bundle has no runtime", async () => {
  // arrange
  const subpath = "types";

  // act
  const bundle = await published(subpath);

  // assert
  expect(bundle.trim()).toBe("");
});

test("json schemas are emitted with field descriptions", async () => {
  // arrange
  const subpath = "json-schema/source.json";

  // act
  const schema = JSON.parse(await published(subpath));

  // assert
  expect(schema.$ref).toBe("#/$defs/SourceManifest");
  expect(schema.$defs.SourceManifest.properties.hosts.description).toMatch(HOSTS_DESCRIPTION);
});

test("the emitted Setting describes multiSelect", async () => {
  // arrange
  const subpath = "json-schema/source.json";

  // act
  const schema = JSON.parse(await published(subpath));
  const member = schema.$defs.Setting.oneOf.find(
    (arm: { properties?: { type?: { const?: string } } }) =>
      arm.properties?.type?.const === "multiSelect",
  );

  // assert
  expect(member).toBeDefined();
  expect(member.properties.default.type).toBe("array");
  expect(member.properties.description.description).toMatch(CHECKLIST_DESCRIPTION);
});

test("the auth json schema lists the wall", async () => {
  // arrange
  const subpath = "json-schema/auth.json";

  // act
  const schema = JSON.parse(await published(subpath));

  // assert
  expect(schema.$ref).toBe("#/$defs/AuthSpec");
  expect(schema.$defs.AuthSpec.properties.wall.enum).toEqual(["challenge", "login"]);
  expect(schema.$defs.AuthSpec.properties.wall.description).toMatch(LOGIN_WALL_DESCRIPTION);
});

test("the page schema documents recipes and per-image headers", async () => {
  // arrange
  const subpath = "json-schema/page.json";

  // act
  const schema = JSON.parse(await published(subpath));

  // assert
  expect(schema.properties.recipe.description).toMatch(/in order/i);
  expect(schema.properties.headers.description).toMatch(/this image only/i);
});

test("the crypto bundle is self-contained", async () => {
  // arrange - noble and fflate are bundled in, so a source never resolves them
  const subpath = "crypto";

  // act
  const bundle = await published(subpath);

  // assert
  expect(bundle).not.toMatch(/^import\s/m);
});

test("the licences of the bundled code ship beside it", async () => {
  // arrange
  const file = new URL("THIRD-PARTY-LICENSES.md", import.meta.resolve("@aletheia-ios/sdk/crypto"));

  // act
  const notices = await readFile(file, "utf8");

  // assert
  for (const name of ["@noble/ciphers", "@noble/hashes", "fflate"])
    expect(notices).toContain(`## ${name} `);
});

test("the emitted Request and Response schemas describe bytes", async () => {
  // arrange
  const [request, response] = await Promise.all(
    ["json-schema/request.json", "json-schema/response.json"].map(async (s) =>
      JSON.parse(await published(s)),
    ),
  );

  // act
  const { responseType } = request.$defs.Request.properties;
  const { bytes } = response.$defs.Response.properties;

  // assert
  expect(responseType.enum).toEqual(["text", "bytes"]);
  expect(bytes.description).toMatch(/Uint8Array/);
});
