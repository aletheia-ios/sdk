// pure JavaScript on pinned @noble/ciphers, @noble/hashes and fflate, bundled into dist so the
// code that ships is the code the jsc test ran; none of it reaches for atob, TextEncoder or WebCrypto

import { cbc, gcm } from "@noble/ciphers/aes.js";
import { hmac } from "@noble/hashes/hmac.js";
import { md5 as nobleMd5 } from "@noble/hashes/legacy.js";
import { sha256 as nobleSha256 } from "@noble/hashes/sha2.js";
import { inflateSync, unzlibSync } from "fflate";

/**
 * Decrypts and authenticates AES-GCM.
 *
 * `data` is the ciphertext followed by its 16-byte tag, the layout WebCrypto and most sites
 * use. No additional data. When a site prefixes the IV, split it off first:
 * `aesGcmDecrypt(key, body.subarray(0, 12), body.subarray(12))`.
 *
 * @param key 16, 24 or 32 bytes
 * @param iv the nonce, usually 12 bytes
 * @throws when the tag does not match, which is what a wrong key, a wrong IV or a body
 *   damaged on the way (decoded as text, say) all look like; and on a bad key length.
 * @see https://csrc.nist.gov/pubs/sp/800/38/d/final NIST SP 800-38D
 */
export function aesGcmDecrypt(key: Uint8Array, iv: Uint8Array, data: Uint8Array): Uint8Array {
  return gcm(key, iv).decrypt(data);
}

/**
 * Decrypts AES-CBC and strips PKCS#7 padding.
 *
 * @param key 16, 24 or 32 bytes
 * @param iv 16 bytes
 * @throws on padding that is not valid PKCS#7, the usual sign of a wrong key or IV; on a
 *   length that is not a multiple of 16; and on a bad key or IV length.
 * @see https://csrc.nist.gov/pubs/sp/800/38/a/final NIST SP 800-38A
 * @see https://www.rfc-editor.org/rfc/rfc5652#section-6.3 PKCS#7 padding
 */
export function aesCbcDecrypt(key: Uint8Array, iv: Uint8Array, data: Uint8Array): Uint8Array {
  return cbc(key, iv).decrypt(data);
}

/**
 * Encrypts AES-CBC with PKCS#7 padding, for a site that wants an encrypted request body.
 *
 * The output is always a whole number of blocks and one block longer than `data` when
 * `data` is already block-aligned, as PKCS#7 requires.
 *
 * @param key 16, 24 or 32 bytes
 * @param iv 16 bytes
 * @throws on a bad key or IV length.
 * @see https://csrc.nist.gov/pubs/sp/800/38/a/final NIST SP 800-38A
 * @see https://www.rfc-editor.org/rfc/rfc5652#section-6.3 PKCS#7 padding
 */
export function aesCbcEncrypt(key: Uint8Array, iv: Uint8Array, data: Uint8Array): Uint8Array {
  return cbc(key, iv).encrypt(data);
}

/**
 * HMAC-SHA256 of a message.
 *
 * For a request signature: encode text with `utf8Encode` from `@aletheia-ios/sdk/utils`,
 * and the result with `base64Encode` or `hexEncode`.
 *
 * @see https://www.rfc-editor.org/rfc/rfc2104 HMAC
 * @see https://www.rfc-editor.org/rfc/rfc4231 HMAC-SHA256 test vectors
 */
export function hmacSha256(key: Uint8Array, message: Uint8Array): Uint8Array {
  return hmac(nobleSha256, key, message);
}

/**
 * SHA-256 digest, 32 bytes.
 *
 * @see https://csrc.nist.gov/pubs/fips/180-4/upd1/final FIPS 180-4
 */
export function sha256(data: Uint8Array): Uint8Array {
  return nobleSha256(data);
}

/**
 * MD5 digest, 16 bytes.
 *
 * Broken as a security function; here because sites still derive keys and cache names with
 * it. Never choose it for anything new.
 *
 * @see https://www.rfc-editor.org/rfc/rfc1321 MD5
 */
export function md5(data: Uint8Array): Uint8Array {
  return nobleMd5(data);
}

/**
 * Inflates raw DEFLATE, with no zlib or gzip header.
 *
 * What a site that calls `pako.inflateRaw` or `DecompressionStream("deflate-raw")` sends.
 *
 * @throws on data that is not valid DEFLATE.
 * @see https://www.rfc-editor.org/rfc/rfc1951 DEFLATE
 */
export function inflateRaw(data: Uint8Array): Uint8Array {
  return inflateSync(data);
}

/**
 * Inflates zlib-wrapped DEFLATE: the two-byte header, the stream, then an Adler-32 checksum.
 *
 * What `pako.inflate` and `DecompressionStream("deflate")` read. A body starting `78 9c`
 * (or `78 01`, `78 da`) is this; anything else is likely raw, for `inflateRaw`.
 *
 * @throws on a bad header or checksum, or data that is not valid DEFLATE.
 * @see https://www.rfc-editor.org/rfc/rfc1950 zlib
 */
export function inflate(data: Uint8Array): Uint8Array {
  return unzlibSync(data);
}
