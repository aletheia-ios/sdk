import { expect, test } from "vitest";
import { PageURL, SeriesDetail, SeriesStub, searchPage } from "./series";

function paths(result: { error?: { issues: { path: PropertyKey[] }[] } }): string[] {
  return (result.error?.issues ?? []).map((issue) => issue.path.join("."));
}

const REFERER = "Referer";

const STUB = { slug: "a", title: "A", adult: false };

const DETAIL = {
  slug: "com.example.series",
  title: "Series",
  altTitles: [],
  synopsis: "",
  url: "https://example.com/series/1",
  classification: "Safe",
  publication: "Ongoing",
  covers: [
    "https://a.example/1.jpg",
    { url: "https://a.example/2.jpg", headers: { [REFERER]: "https://a.example/" } },
  ],
  tags: [],
  authors: [],
};

test("searchPage builds a page schema over the given item", () => {
  // arrange
  const schema = searchPage(SeriesStub);
  const page = {
    items: [{ slug: "a", title: "A", cover: null, adult: false }],
    next: "2",
  };
  const broken = { items: [{ slug: "" }], next: null };

  // act
  const results = [page, broken].map((input) => schema.safeParse(input).success);

  // assert
  expect(results).toEqual([true, false]);
});

test("a page keeps its headers and recipe", () => {
  // arrange
  const input = {
    index: 0,
    url: "https://example.com/1.jpg",
    headers: { [REFERER]: "https://example.com/" },
    recipe: [{ type: "tiles", cols: 2, rows: 2, order: [1, 0, 3, 2] }],
  };

  // act
  const result = PageURL.parse(input);

  // assert
  expect(result).toEqual(input);
});

test("a page with an empty recipe fails at recipe", () => {
  // arrange
  const input = { index: 0, url: "https://example.com/1.jpg", recipe: [] };

  // act
  const result = PageURL.safeParse(input);

  // assert
  expect(paths(result)).toEqual(["recipe"]);
});

test("a page whose first recipe step names an iv for aes-ecb fails at that iv", () => {
  // arrange
  const input = {
    index: 0,
    url: "https://example.com/1.jpg",
    recipe: [{ type: "decrypt", cipher: "aes-ecb", key: "ab".repeat(16), iv: "ab".repeat(16) }],
  };

  // act
  const result = PageURL.safeParse(input);

  // assert
  expect(paths(result)).toEqual(["recipe.0.iv"]);
});

test("a series stub accepts a cover as a URL, an object, an object with headers and a recipe, or null", () => {
  // arrange
  const covers = [
    "https://a.example/1.jpg",
    { url: "https://a.example/1.jpg" },
    {
      url: "https://a.example/1.jpg",
      headers: { [REFERER]: "https://a.example/" },
      recipe: [{ type: "tiles", cols: 2, rows: 2, order: [1, 0, 3, 2] }],
    },
    null,
  ];

  // act
  const results = covers.map((cover) => SeriesStub.safeParse({ ...STUB, cover }).success);

  // assert
  expect(results).toEqual([true, true, true, true]);
});

test("a series stub cover object must be strict and must name a url", () => {
  // arrange
  const covers = [{ url: "https://a.example/1.jpg", size: 1 }, { headers: {} }];

  // act
  const results = covers.map((cover) => SeriesStub.safeParse({ ...STUB, cover }).success);

  // assert
  expect(results).toEqual([false, false]);
});

test("series detail covers accept a mix of URLs and covers with headers", () => {
  // arrange
  const input = DETAIL;

  // act
  const result = SeriesDetail.safeParse(input);

  // assert
  expect(result.success).toBe(true);
});
