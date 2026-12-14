import { expect, test } from "vitest";
import { Recipe } from "./recipe";

function paths(result: { error?: { issues: { path: PropertyKey[] }[] } }): string[] {
  return (result.error?.issues ?? []).map((issue) => issue.path.join("."));
}

function messages(result: { error?: { issues: { message: string }[] } }): string[] {
  return (result.error?.issues ?? []).map((issue) => issue.message);
}

const range = (length: number) => Array.from({ length }, (_, index) => index);

test("xor steps with hex or base64 keys parse", () => {
  // arrange
  const recipes = [
    [{ type: "xor", key: "ab".repeat(4) }],
    [{ type: "xor", key: "AQ==", encoding: "base64" }],
    [{ type: "xor", key: "AQI=", encoding: "base64" }],
  ];

  // act
  const results = recipes.map((recipe) => Recipe.safeParse(recipe).success);

  // assert
  expect(results).toEqual([true, true, true]);
});

test("decrypt steps for each cipher parse", () => {
  // arrange
  const recipes = [
    [{ type: "decrypt", cipher: "aes-cbc", key: "ab".repeat(16), iv: "ab".repeat(16) }],
    [{ type: "decrypt", cipher: "aes-cbc", key: "ab".repeat(32), padding: "none" }],
    [{ type: "decrypt", cipher: "aes-ecb", key: "ab".repeat(24), padding: "pkcs7" }],
    [{ type: "decrypt", cipher: "aes-ctr", key: "ab".repeat(16), iv: "ab".repeat(16) }],
    [{ type: "decrypt", cipher: "aes-gcm", key: "ab".repeat(32), iv: "ab".repeat(12) }],
    [
      {
        type: "decrypt",
        cipher: "chacha20-poly1305",
        key: `${"A".repeat(43)}=`,
        encoding: "base64",
      },
    ],
  ];

  // act
  const results = recipes.map((recipe) => Recipe.safeParse(recipe).success);

  // assert
  expect(results).toEqual([true, true, true, true, true, true]);
});

test("tiles steps and byte steps before a tiles step parse", () => {
  // arrange
  const recipes = [
    [{ type: "tiles", cols: 4, rows: 5, order: range(20).reverse() }],
    [{ type: "tiles", cols: 4, rows: 4, order: range(16), gutter: 8 }],
    [
      { type: "xor", key: "ab".repeat(2) },
      { type: "tiles", cols: 2, rows: 2, order: [3, 2, 1, 0] },
    ],
  ];

  // act
  const results = recipes.map((recipe) => Recipe.safeParse(recipe).success);

  // assert
  expect(results).toEqual([true, true, true]);
});

test("an empty recipe fails at the recipe itself", () => {
  // arrange
  const recipe: unknown[] = [];

  // act
  const result = Recipe.safeParse(recipe);

  // assert
  expect(paths(result)).toEqual([""]);
  expect(messages(result)).toEqual(["a recipe needs at least one step"]);
});

test("an unknown step type fails the union at its index", () => {
  // arrange
  const recipe = [{ type: "rotate" }];

  // act
  const result = Recipe.safeParse(recipe);

  // assert
  expect(result.success).toBe(false);
  expect(result.error?.issues.map((issue) => ({ path: issue.path, code: issue.code }))).toEqual([
    { path: [0, "type"], code: "invalid_union" },
  ]);
});

test("a tiles step that is not last fails", () => {
  // arrange
  const recipe = [
    { type: "tiles", cols: 2, rows: 2, order: [0, 1, 2, 3] },
    { type: "xor", key: "ab".repeat(2) },
  ];

  // act
  const result = Recipe.safeParse(recipe);

  // assert
  expect(paths(result)).toEqual(["0"]);
  expect(messages(result)).toEqual(["tiles must be the last step"]);
});

test("two tiles steps fail both as not last and as a second tiles step", () => {
  // arrange
  const recipe = [
    { type: "tiles", cols: 2, rows: 2, order: [0, 1, 2, 3] },
    { type: "tiles", cols: 2, rows: 2, order: [0, 1, 2, 3] },
  ];

  // act
  const result = Recipe.safeParse(recipe);

  // assert
  expect(paths(result)).toEqual(["0", "1"]);
  expect(messages(result)).toEqual([
    "tiles must be the last step",
    "a recipe has at most one tiles step",
  ]);
});

test("an order with the wrong number of entries fails at order", () => {
  // arrange
  const recipe = [{ type: "tiles", cols: 2, rows: 2, order: [0, 1, 2] }];

  // act
  const result = Recipe.safeParse(recipe);

  // assert
  expect(paths(result)).toEqual(["0.order"]);
  expect(messages(result)).toEqual(["order has 3 entries; cols × rows is 4"]);
});

test("an order that repeats or skips a position fails at order", () => {
  // arrange
  const recipes = [
    [{ type: "tiles", cols: 2, rows: 2, order: [0, 0, 1, 2] }],
    [{ type: "tiles", cols: 2, rows: 2, order: [0, 1, 2, 4] }],
  ];

  // act
  const results = recipes.map((recipe) => Recipe.safeParse(recipe));

  // assert
  expect(results.map(paths)).toEqual([["0.order"], ["0.order"]]);
  expect(results.map(messages)).toEqual([
    ["order must use each position from 0 to 3 exactly once"],
    ["order must use each position from 0 to 3 exactly once"],
  ]);
});

test("a key of the wrong size for its cipher fails at key", () => {
  // arrange
  const recipes = [
    [{ type: "decrypt", cipher: "aes-cbc", key: "ab".repeat(15), iv: "ab".repeat(16) }],
    [{ type: "decrypt", cipher: "chacha20-poly1305", key: "ab".repeat(16) }],
  ];

  // act
  const results = recipes.map((recipe) => Recipe.safeParse(recipe));

  // assert
  expect(results.map(paths)).toEqual([["0.key"], ["0.key"]]);
  expect(results.map(messages)).toEqual([
    ["aes-cbc needs a 16, 24 or 32 byte key, got 15"],
    ["chacha20-poly1305 needs a 32 byte key, got 16"],
  ]);
});

test("an iv of the wrong size for its cipher fails at iv", () => {
  // arrange
  const recipes = [
    [{ type: "decrypt", cipher: "aes-gcm", key: "ab".repeat(16), iv: "ab".repeat(16) }],
    [{ type: "decrypt", cipher: "aes-ecb", key: "ab".repeat(16), iv: "ab".repeat(16) }],
  ];

  // act
  const results = recipes.map((recipe) => Recipe.safeParse(recipe));

  // assert
  expect(results.map(paths)).toEqual([["0.iv"], ["0.iv"]]);
  expect(results.map(messages)).toEqual([
    ["aes-gcm needs a 12 byte iv, got 16"],
    ["aes-ecb takes no iv"],
  ]);
});

test("padding on a cipher other than aes-cbc or aes-ecb fails at padding", () => {
  // arrange
  const recipes = [
    [{ type: "decrypt", cipher: "aes-gcm", key: "ab".repeat(16), padding: "pkcs7" }],
    [{ type: "decrypt", cipher: "aes-ctr", key: "ab".repeat(16), padding: "pkcs7" }],
    [
      {
        type: "decrypt",
        cipher: "chacha20-poly1305",
        key: "ab".repeat(32),
        padding: "pkcs7",
      },
    ],
  ];

  // act
  const results = recipes.map((recipe) => Recipe.safeParse(recipe));

  // assert
  expect(results.map(paths)).toEqual([["0.padding"], ["0.padding"], ["0.padding"]]);
  expect(results.map(messages)).toEqual([
    ["padding applies only to aes-cbc and aes-ecb"],
    ["padding applies only to aes-cbc and aes-ecb"],
    ["padding applies only to aes-cbc and aes-ecb"],
  ]);
});

test("a key that is not valid hex or base64 fails at key", () => {
  // arrange
  const recipes = [
    [{ type: "xor", key: "zz" }],
    [{ type: "xor", key: "abc" }],
    [{ type: "xor", key: "abc", encoding: "base64" }],
    [{ type: "xor", key: "a=bc", encoding: "base64" }],
  ];

  // act
  const results = recipes.map((recipe) => Recipe.safeParse(recipe));

  // assert
  expect(results.map(paths)).toEqual([["0.key"], ["0.key"], ["0.key"], ["0.key"]]);
  expect(results.map(messages)).toEqual([
    ["key is not valid hex"],
    ["key is not valid hex"],
    ["key is not valid base64"],
    ["key is not valid base64"],
  ]);
});

test("an iv that is not valid hex fails at iv", () => {
  // arrange
  const recipe = [{ type: "decrypt", cipher: "aes-cbc", key: "ab".repeat(16), iv: "xyz" }];

  // act
  const result = Recipe.safeParse(recipe);

  // assert
  expect(paths(result)).toEqual(["0.iv"]);
  expect(messages(result)).toEqual(["iv is not valid hex"]);
});
