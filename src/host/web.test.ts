import { afterEach, expect, test } from "vitest";
import type { EvaluateOptions, Host, PageTarget } from "./bridge";
import { evaluatePage } from "./web";

const globals = globalThis as { __host?: Host | undefined };

afterEach(() => {
  globals.__host = undefined;
});

test("evaluatePage forwards target and options and resolves with the host's value", async () => {
  // arrange
  const seen: [PageTarget, EvaluateOptions][] = [];
  globals.__host = {
    fetch: () => Promise.reject(new Error("unused")),
    html: {} as Host["html"],
    web: {
      evaluate: (loaded, used) => {
        seen.push([loaded, used]);
        return Promise.resolve({ prefix: "tst" });
      },
    },
  };
  const target = { html: "<p>", baseURL: "https://example.com/" };
  const options = { inject: "window.x = 1", until: "window.keys", timeout: 5000 };

  // act
  const value = await evaluatePage(target, options);

  // assert
  expect(value).toEqual({ prefix: "tst" });
  expect(seen).toEqual([[target, options]]);
});

test("evaluatePage rejects with unsupported on a host without web", async () => {
  // arrange
  globals.__host = { fetch: () => Promise.reject(new Error("unused")), html: {} as Host["html"] };

  // act
  const act = evaluatePage({ url: "https://example.com/" }, { inject: "1" });

  // assert
  await expect(act).rejects.toMatchObject({
    name: "SourceError",
    code: "unsupported",
    message: "needs Aletheia 1.11.0 or newer",
  });
});
