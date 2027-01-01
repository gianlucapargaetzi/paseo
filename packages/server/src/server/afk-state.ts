import { readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { writeJsonFileAtomic } from "./atomic-file.js";

// A file of its own: config.json rejects unknown daemon keys, so an `afk` key there would stop a
// daemon without this feature from starting.
const AfkStateSchema = z.object({ afk: z.boolean() });

function afkStatePath(paseoHome: string): string {
  return path.join(paseoHome, "afk.json");
}

export async function readAfkState(paseoHome: string): Promise<boolean> {
  try {
    return AfkStateSchema.parse(JSON.parse(await readFile(afkStatePath(paseoHome), "utf8"))).afk;
  } catch {
    return false;
  }
}

export function writeAfkState(paseoHome: string, afk: boolean): Promise<void> {
  return writeJsonFileAtomic(afkStatePath(paseoHome), { afk });
}
