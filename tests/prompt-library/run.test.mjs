// Prompt Library unit suite: input-declaration parsing, placeholder
// matching, tag parsing. Plain node, same pattern as tests/agents-llm.
import { register } from "node:module";
register("./loader.mjs", import.meta.url);

const { parsePromptInputs, placeholdersIn, inputMismatch, parseTags } = await import("../../lib/prompts.ts");

let failures = 0;
function check(label, cond) {
  if (cond) console.log(`ok - ${label}`);
  else { failures++; console.log(`FAIL - ${label}`); }
}
const ok = (r) => !("error" in r);

const good = parsePromptInputs(JSON.stringify([
  { name: "topic", description: "The subject", required: true },
  { name: "audience" },
]));
check("valid inputs parse", ok(good) && good.inputs.length === 2);
check("defaults filled", ok(good) && good.inputs[1].description === "" && good.inputs[1].required === false);
check("empty string means no inputs", ok(parsePromptInputs("")) && parsePromptInputs("").inputs.length === 0);
check("empty array ok", ok(parsePromptInputs("[]")));
check("non-json refused", !ok(parsePromptInputs("{nope")));
check("non-array refused", !ok(parsePromptInputs("{}")));
check("missing name refused", !ok(parsePromptInputs(JSON.stringify([{ description: "X" }]))));
check("bad identifier refused", !ok(parsePromptInputs(JSON.stringify([{ name: "not valid!" }]))));
check("duplicate names refused", !ok(parsePromptInputs(JSON.stringify([{ name: "a" }, { name: "a" }]))));
check("too many inputs refused", !ok(parsePromptInputs(JSON.stringify(Array.from({ length: 13 }, (_, i) => ({ name: `i${i}` }))))));

const ph = placeholdersIn("Write about {{topic}} for {{ audience }}. Again {{topic}}. Ignore {single}.");
check("placeholders extracted uniquely", ph.length === 2 && ph.includes("topic") && ph.includes("audience"));

const mismatch = inputMismatch({
  body: "Body with {{topic}} and {{missing}}",
  inputs: [
    { name: "topic", description: "", required: true },
    { name: "unused", description: "", required: false },
  ],
});
check("mismatch reports both directions", mismatch.undeclaredUsed.includes("missing") && mismatch.unusedDeclared.includes("unused"));
check("no mismatch when aligned", (() => {
  const m = inputMismatch({ body: "{{topic}}", inputs: [{ name: "topic", description: "", required: true }] });
  return m.undeclaredUsed.length === 0 && m.unusedDeclared.length === 0;
})());

check("tags parse + lowercase + dedupe", JSON.stringify(parseTags(" hooks, Shorts ,, hooks ")) === JSON.stringify(["hooks", "shorts"]));
check("tags empty", parseTags("").length === 0);

if (failures > 0) {
  console.error(`prompt-library suite: ${failures} failure(s)`);
  process.exit(1);
}
console.log("prompt-library suite: all checks passed");
