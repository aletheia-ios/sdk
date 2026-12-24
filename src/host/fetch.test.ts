import { afterEach, expect, test } from "vitest";
import type { Request, Response } from "@/types";
import { SourceError } from "@/utils/error";
import type { Host } from "./bridge";
import { fetchBytes, fetchJSON, fetchText, request } from "./fetch";

const globals = globalThis as { __host?: Host | undefined };

afterEach(() => {
  globals.__host = undefined;
});

function respond(status: number, text: string): void {
  globals.__host = {
    fetch: async (req: Request): Promise<Response> => ({ status, headers: {}, url: req.url, text }),
    html: {} as Host["html"],
  };
}

test("request returns the response untouched, whatever the status", async () => {
  // arrange
  respond(403, "nope");

  // act
  const response = await request({ url: "https://x/bad" });

  // assert
  expect(response).toEqual({ status: 403, headers: {}, url: "https://x/bad", text: "nope" });
});

test("fetchText returns the body on 2xx", async () => {
  // arrange
  respond(200, "hello");

  // act
  const text = await fetchText({ url: "https://x/text" });

  // assert
  expect(text).toBe("hello");
});

test("fetchText throws badResponse with the status outside 2xx", async () => {
  // arrange
  respond(403, "nope");

  // act
  const act = fetchText({ url: "https://x/bad" });

  // assert
  await expect(act).rejects.toMatchObject({
    name: "SourceError",
    code: "badResponse",
    status: 403,
  });
  await expect(act).rejects.toBeInstanceOf(SourceError);
});

test("fetchJSON parses the body", async () => {
  // arrange
  respond(200, '{"a":1}');

  // act
  const result = await fetchJSON<{ a: number }>({ url: "https://x/json" });

  // assert
  expect(result).toEqual({ a: 1 });
});

test("fetchJSON throws parse with the underlying error as cause", async () => {
  // arrange
  respond(200, "not json");

  // act
  const act = fetchJSON({ url: "https://x/text" });

  // assert
  await expect(act).rejects.toMatchObject({ code: "parse", cause: expect.any(SyntaxError) });
});

function respondWith(answer: (req: Request) => Response): Request[] {
  const seen: Request[] = [];
  globals.__host = {
    fetch: (req: Request): Promise<Response> => {
      seen.push(req);
      return Promise.resolve(answer(req));
    },
    html: {} as Host["html"],
  };
  return seen;
}

test("fetchBytes asks for bytes and returns them on 2xx", async () => {
  // arrange
  const body = Uint8Array.of(0, 128, 255);
  const seen = respondWith((req) => ({
    status: 200,
    headers: {},
    url: req.url,
    text: "",
    bytes: body,
  }));

  // act
  const bytes = await fetchBytes({ url: "https://x/bin", headers: { accept: "*/*" } });

  // assert
  expect(bytes).toBe(body);
  expect(seen).toEqual([
    { url: "https://x/bin", headers: { accept: "*/*" }, responseType: "bytes" },
  ]);
});

test("fetchBytes returns an empty body as empty bytes", async () => {
  // arrange
  respondWith((req) => ({
    status: 204,
    headers: {},
    url: req.url,
    text: "",
    bytes: new Uint8Array(),
  }));

  // act
  const bytes = await fetchBytes({ url: "https://x/empty" });

  // assert
  expect(bytes).toEqual(new Uint8Array());
});

test("fetchBytes throws badResponse with the status outside 2xx", async () => {
  // arrange
  respondWith((req) => ({
    status: 403,
    headers: {},
    url: req.url,
    text: "",
    bytes: new Uint8Array(),
  }));

  // act
  const act = fetchBytes({ url: "https://x/bad" });

  // assert
  await expect(act).rejects.toMatchObject({ code: "badResponse", status: 403 });
});

test("fetchBytes throws unsupported when the host answers with text alone", async () => {
  // arrange - an app older than 1.11.0 ignores responseType
  respond(200, "decoded as text");

  // act
  const act = fetchBytes({ url: "https://x/bin" });

  // assert
  await expect(act).rejects.toMatchObject({
    name: "SourceError",
    code: "unsupported",
    message: "needs Aletheia 1.11.0 or newer",
  });
});
