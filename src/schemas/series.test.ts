import { expect, test } from "vitest";
import { paths } from "../../test/issues";
import { PageURL, SeriesDetail, SeriesStub, searchPage } from "./series";

const REFERER = "Referer";
const AUTHORIZATION = "Authorization";
const COOKIE = "Cookie";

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

test("a page header with a placeholder fails", () => {
  // arrange
  const input = {
    index: 0,
    url: "https://a.example/1.jpg",
    headers: { [AUTHORIZATION]: "Bearer ${token}" },
  };

  // act
  const result = PageURL.safeParse(input);

  // assert
  expect(paths(result)).toEqual(["headers.Authorization"]);
  expect(result.error?.issues.map((issue) => issue.message)).toEqual([
    "image headers are literal; ${settingId} works only in the manifest's headers",
  ]);
});

test("a cover header with a placeholder fails and a lone dollar passes", () => {
  // arrange
  const cover = { url: "https://a.example/c.jpg", headers: { [COOKIE]: "id=${id}" } };
  const page = { index: 0, url: "https://a.example/1.jpg", headers: { [COOKIE]: "price=$5" } };

  // act
  const coverResult = SeriesStub.safeParse({ ...STUB, cover });
  const pageResult = PageURL.safeParse(page);

  // assert
  expect(paths(coverResult)).toEqual(["cover.headers.Cookie"]);
  expect(pageResult.success).toBe(true);
});
