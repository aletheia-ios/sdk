// known answers for @aletheia-ios/sdk/crypto, all hex; each one is from the cited standard and was
// also reproduced with node's OpenSSL, an implementation independent of the noble one under test

/** One call and the answer it must give. `args` are hex byte strings, in parameter order. */
export interface Vector {
  name: string;
  fn:
    | "aesGcmDecrypt"
    | "aesCbcDecrypt"
    | "aesCbcEncrypt"
    | "hmacSha256"
    | "sha256"
    | "md5"
    | "inflateRaw"
    | "inflate";
  args: string[];
  expected: string;
}

const hex = (text: string): string =>
  Array.from(text, (character) => character.charCodeAt(0).toString(16).padStart(2, "0")).join("");

// NIST SP 800-38A F.2.5 (CBC-AES256.Encrypt), the four blocks
const CBC_KEY = "603deb1015ca71be2b73aef0857d77811f352c073b6108d72d9810a30914dff4";
const CBC_IV = "000102030405060708090a0b0c0d0e0f";
const CBC_PLAIN =
  "6bc1bee22e409f96e93d7e117393172aae2d8a571e03ac9c9eb76fac45af8e5130c81c46a35ce411e5fbc1191a0a52eff69f2445df4f9b17ad2b417be66c3710";
const CBC_CIPHER =
  "f58c4c04d6e5f1ba779eabfb5f7bfbd69cfc4e967edb808d679f777bc6702c7d39f23369a9d9bacfa530e26304231461b2eb05e2c39be9fcda6c19078c6a9d1b";
// the PKCS#7 block (sixteen 0x10) that follows a block-aligned plaintext, from OpenSSL
const CBC_PAD_BLOCK = "3f461796d6b0d6b2e0c2a72b4d80e644";

export const VECTORS: Vector[] = [
  {
    // McGrew and Viega, "The Galois/Counter Mode of Operation", test case 2 (AES-128)
    name: "aes-128-gcm gcm-spec test case 2",
    fn: "aesGcmDecrypt",
    args: [
      "00".repeat(16),
      "00".repeat(12),
      "0388dace60b6a392f328c2b971b2fe78ab6e47d42cec13bdf53a67b21257bddf",
    ],
    expected: "00".repeat(16),
  },
  {
    // the same paper, test case 14 (AES-256)
    name: "aes-256-gcm gcm-spec test case 14",
    fn: "aesGcmDecrypt",
    args: [
      "00".repeat(32),
      "00".repeat(12),
      "cea7403d4d606b6e074ec5d3baf39d18d0d1c8a799996bf0265b98b5d48ab919",
    ],
    expected: "00".repeat(16),
  },
  {
    name: "aes-256-cbc encrypt NIST SP 800-38A F.2.5, then the PKCS#7 block",
    fn: "aesCbcEncrypt",
    args: [CBC_KEY, CBC_IV, CBC_PLAIN],
    expected: CBC_CIPHER + CBC_PAD_BLOCK,
  },
  {
    name: "aes-256-cbc decrypt NIST SP 800-38A F.2.6, padding stripped",
    fn: "aesCbcDecrypt",
    args: [CBC_KEY, CBC_IV, CBC_CIPHER + CBC_PAD_BLOCK],
    expected: CBC_PLAIN,
  },
  {
    name: "hmac-sha256 RFC 4231 test case 1",
    fn: "hmacSha256",
    args: ["0b".repeat(20), hex("Hi There")],
    expected: "b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7",
  },
  {
    name: "hmac-sha256 RFC 4231 test case 2",
    fn: "hmacSha256",
    args: [hex("Jefe"), hex("what do ya want for nothing?")],
    expected: "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843",
  },
  {
    name: "sha256 FIPS 180-4 example abc",
    fn: "sha256",
    args: [hex("abc")],
    expected: "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
  },
  {
    name: "sha256 of nothing",
    fn: "sha256",
    args: [""],
    expected: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
  },
  {
    name: "md5 RFC 1321 empty",
    fn: "md5",
    args: [""],
    expected: "d41d8cd98f00b204e9800998ecf8427e",
  },
  {
    name: "md5 RFC 1321 abc",
    fn: "md5",
    args: [hex("abc")],
    expected: "900150983cd24fb0d6963f7d28e17f72",
  },
  {
    name: "md5 RFC 1321 message digest",
    fn: "md5",
    args: [hex("message digest")],
    expected: "f96b697d7cb7938d525a2f31aaf161d0",
  },
  {
    // zlib's deflateRawSync("hello")
    name: "inflateRaw of zlib's raw deflate of hello",
    fn: "inflateRaw",
    args: ["cb48cdc9c90700"],
    expected: hex("hello"),
  },
  {
    // zlib's deflateSync("hello")
    name: "inflate of zlib's deflate of hello",
    fn: "inflate",
    args: ["789ccb48cdc9c90700062c0215"],
    expected: hex("hello"),
  },
];
