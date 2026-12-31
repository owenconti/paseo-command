import { apiCatalog, title } from "../../.blood/engine";

/** The renderer, request handler and command dispatcher read the same limits. */
export const contract = apiCatalog<{
  maxPrompt: number;
  maxName: number;
  maxLabel: number;
  colors: string[];
  commands: string[];
}>(1);
export const parseName = (raw: string) => title<{ name: string; error: string }>(raw);
