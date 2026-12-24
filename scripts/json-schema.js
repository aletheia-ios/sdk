import { mkdir, writeFile } from "node:fs/promises";
import {
  AuthSpec,
  Filters,
  Index,
  PageURL,
  Request,
  Response,
  SourceManifest,
} from "@aletheia-ios/sdk/schemas";
import { z } from "zod";

const out = new URL("../dist/json-schema/", import.meta.url);
await mkdir(out, { recursive: true });

const files = {
  "source.json": SourceManifest,
  "filters.json": Filters,
  "auth.json": AuthSpec,
  "index.json": Index,
  "page.json": PageURL,
  "request.json": Request,
  "response.json": Response,
};

// Response.bytes is a Uint8Array, which JSON cannot carry: document it as an opaque typed
// array rather than failing the emit
const unrepresentable = {
  unrepresentable: "any",
  override: ({ zodSchema, jsonSchema }) => {
    if (zodSchema._zod.def.type === "custom") {
      jsonSchema.type = "object";
      jsonSchema["x-typedArray"] = "Uint8Array";
    }
  },
};

await Promise.all(
  Object.entries(files).map(([name, schema]) => {
    const json = z.toJSONSchema(schema, {
      io: "input",
      target: "draft-2020-12",
      ...unrepresentable,
    });
    return writeFile(new URL(name, out), `${JSON.stringify(json, null, 2)}\n`);
  }),
);
