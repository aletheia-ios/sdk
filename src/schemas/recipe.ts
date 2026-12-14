import { z } from "zod";

const HEX = /^(?:[0-9a-fA-F]{2})+$/;

const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{4}|[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)$/;

const AES_128_KEY_BYTES = 16;

const AES_192_KEY_BYTES = 24;

const AES_256_KEY_BYTES = 32;

const AES_KEY_BYTES = [AES_128_KEY_BYTES, AES_192_KEY_BYTES, AES_256_KEY_BYTES];

const CHACHA_KEY_BYTES = 32;

const CBC_CTR_IV_BYTES = 16;

const GCM_CHACHA_IV_BYTES = 12;

const BASE64_CHARS_PER_GROUP = 4;

const BASE64_BYTES_PER_GROUP = 3;

function byteLength(value: string, encoding: "hex" | "base64"): number | null {
  if (encoding === "hex") return HEX.test(value) ? value.length / 2 : null;
  if (!BASE64.test(value)) return null;
  const padding = value.split("=").length - 1;
  return (value.length / BASE64_CHARS_PER_GROUP) * BASE64_BYTES_PER_GROUP - padding;
}

/** How key and iv are written: `"hex"` or `"base64"`. */
export const ByteEncoding = z.enum(["hex", "base64"]).meta({
  description:
    'How key and iv are written: "hex" (the default) or "base64" (standard alphabet, padded).',
});

/** A cipher a `decrypt` step can name. */
export const Cipher = z
  .enum(["aes-cbc", "aes-ecb", "aes-ctr", "aes-gcm", "chacha20-poly1305"])
  .meta({
    description:
      "For aes-gcm and chacha20-poly1305 the 16-byte tag is the last 16 bytes of the body, and there is no additional data.",
  });

/** One `xor` step: XORs the body with a repeating key. */
export const XorStep = z
  .strictObject({
    type: z.literal("xor"),
    key: z.string().min(1).meta({ description: "Repeated over the whole body, byte by byte." }),
    encoding: ByteEncoding.optional(),
  })
  .meta({ description: "XORs the body with a repeating key." });

/** One `decrypt` step: decrypts the body. */
export const DecryptStep = z
  .strictObject({
    type: z.literal("decrypt"),
    cipher: Cipher,
    key: z.string().min(1).meta({
      description: "The raw key, not a password: 16, 24 or 32 bytes for AES, 32 for ChaCha20.",
    }),
    iv: z.string().min(1).optional().meta({
      description:
        "16 bytes for aes-cbc and aes-ctr, 12 for aes-gcm and chacha20-poly1305; aes-ecb takes none. When omitted, the iv is read from the start of the body.",
    }),
    padding: z.enum(["pkcs7", "none"]).optional().meta({
      description: '"pkcs7" (the default) or "none". Only for aes-cbc and aes-ecb.',
    }),
    encoding: ByteEncoding.optional(),
  })
  .meta({ description: "Decrypts the body." });

/** One `tiles` step: reassembles an image cut into a grid of shuffled tiles. */
export const TilesStep = z
  .strictObject({
    type: z.literal("tiles"),
    cols: z.int().positive().meta({ description: "Tiles across." }),
    rows: z.int().positive().meta({ description: "Tiles down." }),
    order: z.array(z.int().nonnegative()).meta({
      description:
        "order[i] is the original position of the tile at scrambled position i, counting left to right, then top to bottom. Uses each position from 0 to cols × rows − 1 exactly once.",
    }),
    gutter: z.int().nonnegative().optional().meta({
      description:
        "Pixels between adjacent tiles in the scrambled image, the same across and down, none at the outer edge. Defaults to 0.",
    }),
  })
  .meta({
    description:
      "Reassembles an image cut into a grid of shuffled tiles. Each tile is (width − gutter × (cols − 1)) / cols pixels wide and (height − gutter × (rows − 1)) / rows high, rounded down; any remainder at the right and bottom edges is cropped.",
  });

/** One step of a recipe: `xor`, `decrypt` or `tiles`, by `type`. */
export const RecipeStep = z.discriminatedUnion("type", [XorStep, DecryptStep, TilesStep], {
  error: "type must be xor, decrypt or tiles",
});

function checkDecryptKey(
  step: z.infer<typeof DecryptStep>,
  index: number,
  keyBytes: number,
  ctx: z.RefinementCtx,
): void {
  if (step.cipher === "chacha20-poly1305") {
    if (keyBytes !== CHACHA_KEY_BYTES) {
      ctx.addIssue({
        code: "custom",
        message: `chacha20-poly1305 needs a ${CHACHA_KEY_BYTES} byte key, got ${keyBytes}`,
        path: [index, "key"],
      });
    }
  } else if (!AES_KEY_BYTES.includes(keyBytes)) {
    ctx.addIssue({
      code: "custom",
      message: `${step.cipher} needs a 16, 24 or 32 byte key, got ${keyBytes}`,
      path: [index, "key"],
    });
  }
}

function checkDecryptIv(
  step: z.infer<typeof DecryptStep>,
  index: number,
  ctx: z.RefinementCtx,
): void {
  if (step.iv === undefined) return;
  if (step.cipher === "aes-ecb") {
    ctx.addIssue({ code: "custom", message: "aes-ecb takes no iv", path: [index, "iv"] });
    return;
  }
  const encoding = step.encoding ?? "hex";
  const expected =
    step.cipher === "aes-cbc" || step.cipher === "aes-ctr" ? CBC_CTR_IV_BYTES : GCM_CHACHA_IV_BYTES;
  const ivBytes = byteLength(step.iv, encoding);
  if (ivBytes === null) {
    ctx.addIssue({ code: "custom", message: `iv is not valid ${encoding}`, path: [index, "iv"] });
  } else if (ivBytes !== expected) {
    ctx.addIssue({
      code: "custom",
      message: `${step.cipher} needs a ${expected} byte iv, got ${ivBytes}`,
      path: [index, "iv"],
    });
  }
}

function checkDecryptPadding(
  step: z.infer<typeof DecryptStep>,
  index: number,
  ctx: z.RefinementCtx,
): void {
  if (step.padding !== undefined && step.cipher !== "aes-cbc" && step.cipher !== "aes-ecb") {
    ctx.addIssue({
      code: "custom",
      message: "padding applies only to aes-cbc and aes-ecb",
      path: [index, "padding"],
    });
  }
}

function checkTiles(
  step: z.infer<typeof TilesStep>,
  index: number,
  steps: z.infer<typeof RecipeStep>[],
  ctx: z.RefinementCtx,
): void {
  if (index !== steps.length - 1) {
    ctx.addIssue({ code: "custom", message: "tiles must be the last step", path: [index] });
  }
  if (steps.slice(0, index).some((earlier) => earlier.type === "tiles")) {
    ctx.addIssue({
      code: "custom",
      message: "a recipe has at most one tiles step",
      path: [index],
    });
  }
  const positions = step.cols * step.rows;
  if (step.order.length !== positions) {
    ctx.addIssue({
      code: "custom",
      message: `order has ${step.order.length} entries; cols × rows is ${positions}`,
      path: [index, "order"],
    });
  } else if (
    step.order.some((position) => position >= positions) ||
    new Set(step.order).size !== positions
  ) {
    ctx.addIssue({
      code: "custom",
      message: `order must use each position from 0 to ${positions - 1} exactly once`,
      path: [index, "order"],
    });
  }
}

function checkRecipe(steps: z.infer<typeof RecipeStep>[], ctx: z.RefinementCtx): void {
  steps.forEach((step, index) => {
    if (step.type === "tiles") {
      checkTiles(step, index, steps, ctx);
      return;
    }
    const encoding = step.encoding ?? "hex";
    const keyBytes = byteLength(step.key, encoding);
    if (keyBytes === null) {
      ctx.addIssue({
        code: "custom",
        message: `key is not valid ${encoding}`,
        path: [index, "key"],
      });
    }
    if (step.type !== "decrypt") return;
    if (keyBytes !== null) checkDecryptKey(step, index, keyBytes, ctx);
    checkDecryptIv(step, index, ctx);
    checkDecryptPadding(step, index, ctx);
  });
}

/** The steps the app runs on an image's bytes, in order. */
export const Recipe = z
  .array(RecipeStep)
  .min(1, "a recipe needs at least one step")
  .superRefine(checkRecipe)
  .meta({
    description:
      "Steps the app runs on the image's bytes, in order, before it shows or stores the image. Byte steps (xor, decrypt) come first; at most one tiles step, and it is the last.",
  });
