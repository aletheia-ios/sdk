import { deflateRawSync, deflateSync } from "node:zlib";
import { expect, test } from "vitest";
import { hexDecode, hexEncode, utf8Encode } from "@/utils/bytes";
import { VECTORS } from "../../test/crypto-vectors";
import {
  aesCbcDecrypt,
  aesCbcEncrypt,
  aesGcmDecrypt,
  hmacSha256,
  inflate,
  inflateRaw,
  md5,
  sha256,
} from "./index";

const crypto = {
  aesGcmDecrypt,
  aesCbcDecrypt,
  aesCbcEncrypt,
  hmacSha256,
  sha256,
  md5,
  inflateRaw,
  inflate,
};

test.each(VECTORS)("$name", ({ fn, args, expected }) => {
  // arrange
  const bytes = args.map(hexDecode) as [Uint8Array, Uint8Array, Uint8Array];
  const call = crypto[fn] as (...input: Uint8Array[]) => Uint8Array;

  // act
  const result = call(...bytes);

  // assert
  expect(hexEncode(result)).toBe(expected);
});

test("aesGcmDecrypt throws when the tag does not match", () => {
  // arrange
  const key = new Uint8Array(32);
  const iv = new Uint8Array(12);
  const damaged = hexDecode("cea7403d4d606b6e074ec5d3baf39d18d0d1c8a799996bf0265b98b5d48ab918");

  // act
  const act = () => crypto.aesGcmDecrypt(key, iv, damaged);

  // assert
  expect(act).toThrow();
});

test("aesCbcDecrypt throws on padding that is not PKCS#7", () => {
  // arrange - the F.2.5 ciphertext alone ends in a plaintext block, not padding
  const [vector] = VECTORS.filter((v) => v.fn === "aesCbcEncrypt");
  const [key = "", iv = ""] = vector?.args ?? [];
  const unpadded = hexDecode(vector?.expected.slice(0, 128) ?? "");

  // act
  const act = () => crypto.aesCbcDecrypt(hexDecode(key), hexDecode(iv), unpadded);

  // assert
  expect(act).toThrow();
});

test("aesCbcEncrypt and aesCbcDecrypt round-trip an unaligned message", () => {
  // arrange
  const key = new Uint8Array(16).fill(7);
  const iv = new Uint8Array(16).fill(9);
  const message = utf8Encode("seventeen bytes!!");

  // act
  const sealed = crypto.aesCbcEncrypt(key, iv, message);
  const opened = crypto.aesCbcDecrypt(key, iv, sealed);

  // assert
  expect(sealed.length).toBe(32);
  expect(opened).toEqual(message);
});

test("inflateRaw and inflate undo zlib on a larger body", () => {
  // arrange
  const body = utf8Encode(JSON.stringify({ items: Array.from({ length: 500 }, (_, i) => i) }));

  // act
  const raw = crypto.inflateRaw(new Uint8Array(deflateRawSync(body)));
  const wrapped = crypto.inflate(new Uint8Array(deflateSync(body)));

  // assert
  expect(raw).toEqual(body);
  expect(wrapped).toEqual(body);
});

test("inflate throws on a body without a zlib header", () => {
  // arrange
  const raw = hexDecode("cb48cdc9c90700");

  // act
  const act = () => crypto.inflate(raw);

  // assert
  expect(act).toThrow();
});
