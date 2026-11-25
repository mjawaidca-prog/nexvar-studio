#!/usr/bin/env node
/**
 * LLM provider-switch test runner — plain node, no test framework.
 *
 * Executes the REAL config resolution in lib/agents/llm.ts
 * (resolveLlmConfig / providerLabelFor / llmProviderSummary) with plain
 * env objects — no network, no real keys:
 *
 *   (a) No env → unconfigured, OpenAI defaults (base + gpt-4o-mini).
 *   (b) Legacy OPENAI_API_KEY / OPENAI_MODEL still work unchanged.
 *   (c) LLM_API_KEY takes precedence; LLM_BASE_URL selects the provider
 *       (SenseNova label for token.sensenova.ai); trailing slashes trim.
 *   (d) LLM_MODEL takes precedence over OPENAI_MODEL.
 *   (e) Unknown hosts label by hostname; a malformed base URL labels
 *       "custom provider" instead of throwing.
 *   (f) With no key in the process env, the shared client is the stub
 *       and reports provider "stub".
 *
 * Command (from the repo root):
 *
 *     node tests/agents-llm/run.test.mjs
 *
 * Exit code 0 = all checks pass; 1 = at least one mismatch.
 */

import { register } from "node:module";
register("./loader.mjs", import.meta.url);

const { resolveLlmConfig, providerLabelFor, llmProviderSummary, getLlmClient } = await import(
  "../../lib/agents/llm.ts"
);

let checks = 0;
let failures = 0;

function check(label, actual, expected) {
  checks += 1;
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) {
    console.log(`  ok    ${label}`);
  } else {
    failures += 1;
    console.log(`  FAIL  ${label}`);
    console.log(`        expected: ${e}`);
    console.log(`        actual:   ${a}`);
  }
}

// (a) defaults
{
  const c = resolveLlmConfig({});
  check("no env: unconfigured", c.configured, false);
  check("no env: provider OpenAI", c.provider, "OpenAI");
  check("no env: base url", c.baseUrl, "https://api.openai.com/v1");
  check("no env: model default", c.model, "gpt-4o-mini");
  check("no env: no key", c.apiKey, undefined);
}

// (b) legacy names
{
  const c = resolveLlmConfig({ OPENAI_API_KEY: "sk-legacy", OPENAI_MODEL: "gpt-4o" });
  check("legacy: configured", c.configured, true);
  check("legacy: key", c.apiKey, "sk-legacy");
  check("legacy: model", c.model, "gpt-4o");
  check("legacy: provider still OpenAI", c.provider, "OpenAI");
}

// (c) the switch — SenseNova
{
  const c = resolveLlmConfig({
    OPENAI_API_KEY: "sk-legacy",
    LLM_API_KEY: "sn-key",
    LLM_BASE_URL: "https://token.sensenova.ai/v1/",
    LLM_MODEL: "sensenova-6.8-flash-lite",
  });
  check("switch: LLM_API_KEY wins", c.apiKey, "sn-key");
  check("switch: provider SenseNova", c.provider, "SenseNova");
  check("switch: base trimmed", c.baseUrl, "https://token.sensenova.ai/v1");
  check("switch: model", c.model, "sensenova-6.8-flash-lite");
  check("switch: configured", c.configured, true);
}

// (d) model precedence without a base switch
{
  const c = resolveLlmConfig({ LLM_API_KEY: "k", OPENAI_MODEL: "gpt-4o", LLM_MODEL: "gpt-5-mini" });
  check("model precedence: LLM_MODEL wins", c.model, "gpt-5-mini");
  check("model precedence: base stays OpenAI", c.provider, "OpenAI");
}

// (e) labels
check("label: openai host", providerLabelFor("https://api.openai.com/v1"), "OpenAI");
check("label: sensenova host", providerLabelFor("https://token.sensenova.ai/v1"), "SenseNova");
check("label: unknown host", providerLabelFor("https://llm.example.com/v1"), "llm.example.com");
check("label: malformed", providerLabelFor("not a url"), "custom provider");

// (f) summary + stub factory in a key-less process env
{
  delete process.env.LLM_API_KEY;
  delete process.env.OPENAI_API_KEY;
  const s = llmProviderSummary();
  check("summary: unconfigured without keys", s.configured, false);
  const client = getLlmClient();
  check("factory: stub without a key", client.isStub, true);
  check("factory: stub provider label", client.provider, "stub");
}

console.log(`\n${checks} checks, ${failures} failure(s)`);
process.exit(failures === 0 ? 0 : 1);
