/**
 * ESM resolve hook for this test only: the Studio tree uses extensionless
 * relative imports ("./hash", "../types") because Next.js/tsc resolve them.
 * Node's ESM loader does not, so retry a failed relative resolution with
 * ".ts" appended. Registered by run.test.mjs before any dynamic import.
 */
export async function resolve(specifier, context, nextResolve) {
  try {
    return await nextResolve(specifier, context);
  } catch (err) {
    if (
      (specifier.startsWith("./") || specifier.startsWith("../")) &&
      !/\.(ts|js|mjs|json)$/.test(specifier)
    ) {
      return nextResolve(`${specifier}.ts`, context);
    }
    throw err;
  }
}
