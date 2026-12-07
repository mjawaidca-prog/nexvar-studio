import type { PromptInput } from "./types";

/**
 * Prompt Library helpers (brief §12). The library stores each template's
 * declared inputs as a JSON array of {name, description, required}; the
 * edit form carries them as JSON text, so parsing/validation lives here —
 * pure and unit-tested — and the server action refuses anything invalid
 * instead of storing a broken shape.
 */

export function parsePromptInputs(raw: string): { inputs: PromptInput[] } | { error: string } {
  const text = (raw ?? "").trim();
  if (!text) return { inputs: [] };
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { error: "Inputs must be a JSON array — check the brackets and quotes." };
  }
  if (!Array.isArray(parsed)) return { error: "Inputs must be a JSON array." };
  const inputs: PromptInput[] = [];
  const seen = new Set<string>();
  for (const item of parsed) {
    if (!item || typeof item !== "object") return { error: "Each input must be an object." };
    const r = item as Record<string, unknown>;
    const name = typeof r.name === "string" ? r.name.trim() : "";
    if (!name) return { error: "Every input needs a name." };
    if (!/^[a-zA-Z][a-zA-Z0-9_]*$/.test(name)) {
      return { error: `Input name "${name}" must start with a letter and use only letters, digits and underscores.` };
    }
    if (seen.has(name)) return { error: `Duplicate input name "${name}".` };
    seen.add(name);
    inputs.push({
      name,
      description: typeof r.description === "string" ? r.description : "",
      required: r.required === true,
    });
  }
  if (inputs.length > 12) return { error: "At most 12 inputs per template." };
  return { inputs };
}

/** {{name}} placeholders used by a template body — for the preview panel. */
export function placeholdersIn(body: string): string[] {
  const out: string[] = [];
  const re = /\{\{\s*([a-zA-Z][a-zA-Z0-9_]*)\s*\}\}/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(body ?? "")) !== null) {
    if (!out.includes(m[1])) out.push(m[1]);
  }
  return out;
}

/** Declared inputs that the body never uses, and placeholders with no declaration. */
export function inputMismatch(template: { body: string; inputs: PromptInput[] }): {
  unusedDeclared: string[];
  undeclaredUsed: string[];
} {
  const used = placeholdersIn(template.body);
  const declared = template.inputs.map((i) => i.name);
  return {
    unusedDeclared: declared.filter((d) => !used.includes(d)),
    undeclaredUsed: used.filter((u) => !declared.includes(u)),
  };
}

export function parseTags(raw: string): string[] {
  return [...new Set((raw ?? "").split(",").map((t) => t.trim().toLowerCase()).filter(Boolean))].slice(0, 12);
}
