import { z } from "zod";

/** Validates one `SortOption`. */
export const SortOption = z.strictObject({
  id: z.string().min(1).meta({ description: "What the script receives as `query.sort`." }),
  name: z.string().min(1).meta({ description: "What the reader sees." }),
});

/** Validates one option of a select or multiSelect setting. */
const SettingOption = z.strictObject({
  id: z.string().min(1).meta({ description: "What ctx.settings holds when picked." }),
  name: z.string().min(1).meta({ description: "What the reader sees." }),
});

/** The fields every setting type shares. */
const settingFields = {
  id: z.string().min(1).meta({
    description:
      "Key in ctx.settings; usable as ${id} in URL and header fields, except a multiSelect's.",
  }),
  name: z.string().min(1).meta({ description: "Label the reader sees." }),
};

const multiSelectShape = z.strictObject({
  type: z.literal("multiSelect"),
  ...settingFields,
  options: z.array(SettingOption).min(1),
  default: z.array(z.string().min(1)).optional().meta({
    description: "Option ids picked until the reader changes them. Missing means none.",
  }),
  min: z
    .int()
    .nonnegative()
    .optional()
    .meta({ description: "Fewest picks the reader may leave. Missing means 0." }),
  max: z
    .int()
    .positive()
    .optional()
    .meta({ description: "Most picks the reader may make. Missing means every option." }),
  description: z
    .string()
    .min(1)
    .optional()
    .meta({ description: "Shown under the checklist, to say what picking an option does." }),
});

type MultiSelectShape = z.infer<typeof multiSelectShape>;

function checkMultiSelectIds(setting: MultiSelectShape, ctx: z.RefinementCtx): void {
  const optionIds = new Set<string>();
  for (const [index, option] of setting.options.entries()) {
    if (optionIds.has(option.id)) {
      ctx.addIssue({
        code: "custom",
        message: `duplicate option id "${option.id}"`,
        path: ["options", index, "id"],
      });
    }
    optionIds.add(option.id);
  }
  const seenDefaults = new Set<string>();
  for (const [index, id] of (setting.default ?? []).entries()) {
    if (!optionIds.has(id)) {
      ctx.addIssue({
        code: "custom",
        message: `default "${id}" is not one of the option ids`,
        path: ["default", index],
      });
    }
    if (seenDefaults.has(id)) {
      ctx.addIssue({
        code: "custom",
        message: `duplicate default "${id}"`,
        path: ["default", index],
      });
    }
    seenDefaults.add(id);
  }
}

function checkMultiSelectCounts(setting: MultiSelectShape, ctx: z.RefinementCtx): void {
  if (setting.min !== undefined && setting.max !== undefined && setting.min > setting.max) {
    ctx.addIssue({ code: "custom", message: "min must not be more than max", path: ["min"] });
  }
  if (setting.max !== undefined && setting.max > setting.options.length) {
    ctx.addIssue({
      code: "custom",
      message: "max must not be more than the number of options",
      path: ["max"],
    });
  }
  const picked = (setting.default ?? []).length;
  const low = setting.min ?? 0;
  const high = setting.max ?? setting.options.length;
  if (picked < low) {
    ctx.addIssue({
      code: "custom",
      message: "default must pick at least min options",
      path: ["default"],
    });
  }
  if (picked > high) {
    ctx.addIssue({
      code: "custom",
      message: "default must pick at most max options",
      path: ["default"],
    });
  }
}

/** Validates one `Setting`, one of the five types by `type`. */
export const Setting = z
  .discriminatedUnion("type", [
    z.strictObject({
      type: z.literal("text"),
      ...settingFields,
      placeholder: z.string().optional(),
      optional: z.boolean().optional(),
    }),
    z.strictObject({
      type: z.literal("secret"),
      ...settingFields,
      optional: z.boolean().optional(),
    }),
    z.strictObject({
      type: z.literal("toggle"),
      ...settingFields,
      default: z.boolean().optional(),
    }),
    z.strictObject({
      type: z.literal("select"),
      ...settingFields,
      options: z.array(SettingOption).min(1),
      default: z.string().optional(),
    }),
    multiSelectShape.superRefine((setting, ctx) => {
      checkMultiSelectIds(setting, ctx);
      checkMultiSelectCounts(setting, ctx);
    }),
  ])
  .meta({
    id: "Setting",
    description:
      'A value the reader sets. "secret" is stored in the Keychain; the rest on the source row. A multiSelect reaches ctx.settings as a string[] of picked option ids. A required one left empty disables the source.',
  });
