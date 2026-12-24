import { expect, test } from "vitest";
import { Request, Response } from "./query";

test("request accepts text and bytes as responseType and nothing else", () => {
  // arrange
  const types = ["text", "bytes", "json"];

  // act
  const results = types.map(
    (responseType) => Request.safeParse({ url: "https://x/", responseType }).success,
  );

  // assert
  expect(results).toEqual([true, true, false]);
});

test("response takes bytes as a Uint8Array and nothing else", () => {
  // arrange
  const base = { status: 200, headers: {}, url: "https://x/", text: "" };
  const bodies = [Uint8Array.of(1, 2), [1, 2], "AQI="];

  // act
  const results = bodies.map((bytes) => Response.safeParse({ ...base, bytes }).success);

  // assert
  expect(results).toEqual([true, false, false]);
  expect(Response.safeParse(base).success).toBe(true);
});
