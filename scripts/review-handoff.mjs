/** Shared execution-plane helpers. No CLI side effects and no credentials read here. */
import { createHash } from "node:crypto";

export const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

export function reviewObjectPath(slug, bytesHash) {
  if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(slug) || !/^[0-9a-f]{64}$/.test(bytesHash)) {
    throw new Error("Invalid job slug or preview digest.");
  }
  return `${slug}/${bytesHash}.mp4`;
}

export function serviceFetch(serviceKey, anonKey) {
  return (input, init = {}) => {
    const headers = new Headers(init.headers ?? (input && typeof input === "object" ? input.headers : undefined));
    headers.set("apikey", anonKey);
    headers.set("Authorization", `Bearer ${serviceKey}`);
    return fetch(input, { ...init, headers });
  };
}

/**
 * Compare the row we read before preparing/uploading media. Decisions and
 * drafts bump revision; status/script/package guards also catch older writers.
 */
export async function saveAgainstSnapshot(client, job, patch) {
  let write = client.from("jobs").update(patch)
    .eq("id", job.id).eq("revision", job.revision).eq("status", job.status)
    .eq("production_mode", job.production_mode).eq("script_text", job.script_text)
    .eq("updated_at", job.updated_at);
  write = job.package === null ? write.is("package", null) : write.eq("package", JSON.stringify(job.package));
  const { data, error } = await write.select("id").maybeSingle();
  if (error) throw new Error(`Studio refused the update: ${error.message}`);
  if (!data) throw new Error("Job changed during upload. No package update was saved. Recheck it in Studio.");
}
