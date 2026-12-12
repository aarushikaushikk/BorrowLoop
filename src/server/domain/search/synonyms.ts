import "server-only";
import type { ItemCategory } from "@/generated/prisma/enums";

// US-4 AC1 (#10): a small, hand-written table from what people need to do to
// the items that do it. No AI. Phrases and words are lowercase, as parsed
// terms are. Keep it short; extend it as members' searches show gaps.

export type SynonymEntry = {
  /** Lowercase words, as they appear in the parsed terms ("hang shelves"). */
  phrase: string;
  /** Item words to search titles and descriptions for. */
  words: readonly string[];
  /** Categories whose items also match. */
  categories: readonly ItemCategory[];
};

export const SYNONYMS: readonly SynonymEntry[] = [
  {
    phrase: "hang shelves",
    words: ["drill", "stud finder", "level", "screwdriver", "wall anchors"],
    categories: ["TOOLS"],
  },
  { phrase: "hang pictures", words: ["hammer", "level", "picture hooks", "nails"], categories: ["TOOLS"] },
  { phrase: "assemble furniture", words: ["screwdriver", "allen key", "drill"], categories: ["TOOLS"] },
  { phrase: "camping", words: ["tent", "sleeping bag", "camping stove", "lantern"], categories: ["OUTDOOR"] },
  { phrase: "hiking", words: ["backpack", "trekking poles", "water filter"], categories: ["OUTDOOR"] },
  { phrase: "party", words: ["speaker", "projector", "string lights", "folding chairs"], categories: ["PARTY"] },
  { phrase: "movie night", words: ["projector", "screen", "speaker"], categories: ["ELECTRONICS"] },
  { phrase: "baking", words: ["mixer", "baking tray", "rolling pin", "cake tin"], categories: ["KITCHEN"] },
  { phrase: "moving", words: ["dolly", "hand truck", "moving boxes", "straps"], categories: [] },
];
