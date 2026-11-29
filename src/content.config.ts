import { defineCollection } from "astro:content";
import { glob } from "astro/loaders";
import { z } from "astro/zod";

const month = z.string().regex(/^\d{4}-(?:0[1-9]|1[0-2])$/, "Use YYYY-MM.");
const projectDate = z
  .object({ start: month, end: month.optional() })
  .refine(
    ({ start, end }) => !end || start <= end,
    "The end month must be on or after the start.",
  );
const projects = defineCollection({
  loader: glob({ pattern: "*.md", base: "./src/content/projects" }),
  schema: ({ image }) =>
    z.object({
      title: z.string(),
      context: z.string(),
      date: projectDate,
      recognition: z.string().optional(),
      summary: z.string(),
      outcome: z.string(),
      tools: z.array(z.string()).min(1),
      source: z.url(),
      evidence: z
        .object({ kind: z.enum(["devpost", "paper"]), url: z.url() })
        .optional(),
      socialImage: z.object({ image: image(), alt: z.string() }).optional(),
      order: z.number().int().positive(),
    }),
});

export const collections = { projects };
