import { expect, test } from "vitest";
import { AuthSpec } from "./auth";

test("auth spec accepts cookie and meta requirements and refuses an empty or mixed one", () => {
  // arrange
  const spec = {
    requirements: [
      { cookie: "cf_clearance" },
      { cookie: "session", optional: true },
      { meta: "csrf-token", header: "X-CSRF-TOKEN" },
    ],
    challengeURL: "https://x.com/error/404",
    userAgent: null,
    maneuver: "Complete the check.",
    interactive: true,
    pinChallengeURL: true,
  };
  const empty = { ...spec, requirements: [] };
  const mixed = { ...spec, requirements: [{ cookie: "a", header: "b" }] };

  // act
  const results = [spec, empty, mixed].map((input) => AuthSpec.safeParse(input).success);

  // assert
  expect(results).toEqual([true, false, false]);
});

test("auth spec accepts a login wall, a challenge wall and no wall", () => {
  // arrange
  const base = {
    requirements: [{ cookie: "session" }],
    challengeURL: "https://x.com/wp-login.php",
    userAgent: null,
    maneuver: "Log in.",
    interactive: true,
  };
  const inputs = [{ ...base, wall: "login" }, { ...base, wall: "challenge" }, base];

  // act
  const results = inputs.map((input) => AuthSpec.safeParse(input).success);

  // assert
  expect(results).toEqual([true, true, true]);
});

test("auth spec refuses an unknown wall", () => {
  // arrange
  const input = {
    requirements: [{ cookie: "session" }],
    challengeURL: "https://x.com/wp-login.php",
    userAgent: null,
    maneuver: "Log in.",
    interactive: true,
    wall: "other",
  };

  // act
  const result = AuthSpec.safeParse(input);

  // assert
  expect(result.success).toBe(false);
});

test("auth spec refuses a login wall that is not interactive", () => {
  // arrange
  const input = {
    requirements: [{ cookie: "session" }],
    challengeURL: "https://x.com/wp-login.php",
    userAgent: null,
    maneuver: "Log in.",
    interactive: false,
    wall: "login",
  };

  // act
  const result = AuthSpec.safeParse(input);

  // assert
  expect(result.success).toBe(false);
  expect(result.error?.issues[0]?.path).toEqual(["interactive"]);
});

test("auth spec allows a challenge wall that is not interactive", () => {
  // arrange
  const input = {
    requirements: [{ cookie: "session" }],
    challengeURL: "https://x.com/wp-login.php",
    userAgent: null,
    maneuver: "Log in.",
    interactive: false,
    wall: "challenge",
  };

  // act
  const result = AuthSpec.safeParse(input);

  // assert
  expect(result.success).toBe(true);
});
