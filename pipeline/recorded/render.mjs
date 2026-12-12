#!/usr/bin/env node
/**
 * Nexvar Studio — recorded-footage render pipeline (Milestone 1).
 *
 * Deterministic, standalone, plain Node (stdlib only: fs, path, crypto,
 * child_process). Imports nothing from the Studio app and makes no network
 * or provider calls of any kind: the only external commands it ever spawns
 * are ffprobe, ffmpeg and the HyperFrames kit's render.sh, and every one of
 * them is appended to <out>/commands.log and to report.json.
 *
 * Implements the recorded render contract; see docs/WEEKLY-VIDEO-PRODUCTION.md for batch and motion support:
 *   1. mode + Tap-1 script hash check        -> exit 2 blocked_script_hash
 *   2. input existence / sha256 validation   -> exit 3 blocked_missing_inputs
 *   3. graphics via the kit render.sh        -> exit 6 graphics_failed
 *   4. one-pass concat-FILTER assembly per export (9:16 cap 60s -> exit 4)
 *   5. captions from the approved script only (<= 82-char cues, .srt + burn-in)
 *   6. audio QC gates                        -> exit 5 qc_failed (no package.json)
 *   7. package.json on success               -> exit 0, status "done"
 *
 * Usage: node render.mjs --manifest <manifest.json> --out <dir> [--check]
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";

// ---------------------------------------------------------------------------
// Constants (house recipe: lib/agents/pipeline/assembly.ts + Ep 7 build)
// ---------------------------------------------------------------------------
const GAP_S = 0.4;
const INTRO_DEFAULT_S = 2.0;
const OUTRO_DEFAULT_S = 2.0;
const COVER_DEFAULT_S = 1.5;
const SHORT_CAP_S = 60.0;
const NAVY = "0x0B2447";
const GOLD = "0xE8B33C";
const FONT_BOLD = "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf";
const CREDIT_BREAKDOWN =
  "Recorded footage mode — narration + screen recordings supplied; no provider renders; 0 credits";

// ---------------------------------------------------------------------------
// Args / report plumbing
// ---------------------------------------------------------------------------
function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--manifest") args.manifest = argv[++i];
    else if (argv[i] === "--out") args.out = argv[++i];
    else if (argv[i] === "--check") args.check = true;
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
if (!args.manifest || !args.out) {
  console.error("usage: node render.mjs --manifest <manifest.json> --out <dir> [--check]");
  process.exit(1);
}
const outDir = path.resolve(args.out);
fs.mkdirSync(outDir, { recursive: true });
const commandsLogPath = path.join(outDir, "commands.log");
fs.writeFileSync(commandsLogPath, "");

const report = {
  status: "running",
  startedAt: new Date().toISOString(),
  manifest: path.resolve(args.manifest),
  outDir,
  commands: [],
  exports: [],
};
function writeReport() {
  report.finishedAt = new Date().toISOString();
  fs.writeFileSync(path.join(outDir, "report.json"), JSON.stringify(report, null, 2) + "\n");
}
function finish(code, status, extra = {}) {
  report.status = status;
  Object.assign(report, extra);
  writeReport();
  process.exit(code);
}

// ---------------------------------------------------------------------------
// Command runner — every spawned command is logged (the audit evidence)
// ---------------------------------------------------------------------------
function logCommand(argv) {
  const line = `${new Date().toISOString()}  ${argv.map((a) => (/\s/.test(a) ? JSON.stringify(a) : a)).join(" ")}`;
  fs.appendFileSync(commandsLogPath, line + "\n");
  report.commands.push(line);
}
function run(argv, opts = {}) {
  logCommand(argv);
  const r = spawnSync(argv[0], argv.slice(1), {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    cwd: opts.cwd || undefined,
    env: process.env,
  });
  if (r.error) throw new Error(`failed to spawn ${argv[0]}: ${r.error.message}`);
  return r; // { status, stdout, stderr }
}
function runOrThrow(argv, what) {
  const r = run(argv);
  if (r.status !== 0) {
    throw new Error(`${what} failed (exit ${r.status}): ${(r.stderr || "").slice(-1500)}`);
  }
  return r;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
const sha256Hex = (buf) => crypto.createHash("sha256").update(buf).digest("hex");
const sha256File = (p) => sha256Hex(fs.readFileSync(p));
const sha256Text = (s) => sha256Hex(Buffer.from(s, "utf8"));
const round3 = (n) => Math.round(n * 1000) / 1000;

function probeDuration(file) {
  const r = runOrThrow(
    ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file],
    `ffprobe duration ${file}`,
  );
  const d = parseFloat(r.stdout.trim());
  if (!Number.isFinite(d) || d <= 0) throw new Error(`ffprobe returned no duration for ${file}`);
  return d;
}
function probeStreams(file) {
  const r = runOrThrow(
    ["ffprobe", "-v", "error", "-show_entries",
     "stream=codec_type,codec_name,width,height,duration", "-show_entries", "format=duration",
     "-of", "json", file],
    `ffprobe streams ${file}`,
  );
  return JSON.parse(r.stdout);
}

/** Spoken lines per segment: `S<n> · …` headers, stop at SHOT LIST. */
function spokenTextBySegment(scriptText) {
  const out = [];
  let current = null;
  for (const rawLine of String(scriptText).split(/\r?\n/)) {
    const line = rawLine.trim();
    if (/^SHOT LIST\b/i.test(line)) break;
    const m = line.match(/^(S\d+)\s*·\s*(.*)$/);
    if (m) {
      current = { id: m[1], lines: [] };
      out.push(current);
    } else if (current && line) {
      current.lines.push(line);
    }
  }
  return out.map((s) => ({ id: s.id, text: s.lines.join(" ").replace(/\s+/g, " ").trim() }));
}

/**
 * Split spoken text into cues of at most maxChars, preferring sentence
 * boundaries, then phrase boundaries (commas / semicolons / colons / dashes),
 * then word boundaries. Concatenating the cues with single spaces reproduces
 * the input text modulo whitespace.
 */
function splitCues(text, maxChars = 82) {
  const norm = String(text).replace(/\s+/g, " ").trim();
  if (!norm) return [];
  const sentences = norm.match(/[^.!?]+(?:[.!?]+["'”’]?)?|\S[^.!?]*$/g) || [norm];
  const cues = [];
  for (const rawSentence of sentences) {
    const sentence = rawSentence.trim();
    if (!sentence) continue;
    if (sentence.length <= maxChars) { cues.push(sentence); continue; }
    // Phrase pieces: keep the delimiter attached to the preceding piece.
    const pieces = sentence.split(/(?<=[,;:—])\s+/).filter(Boolean);
    let cur = "";
    const flush = () => { if (cur) { cues.push(cur); cur = ""; } };
    for (const piece of pieces) {
      if (piece.length > maxChars) {
        flush();
        // Word-split an over-long piece.
        let chunk = "";
        for (const word of piece.split(" ")) {
          if (chunk && chunk.length + 1 + word.length > maxChars) { cues.push(chunk); chunk = word; }
          else chunk = chunk ? chunk + " " + word : word;
        }
        if (chunk) cur = chunk;
      } else if (!cur) {
        cur = piece;
      } else if (cur.length + 1 + piece.length <= maxChars) {
        cur += " " + piece;
      } else {
        flush(); cur = piece;
      }
    }
    flush();
  }
  return cues;
}

function srtTimestamp(sec) {
  const ms = Math.max(0, Math.round(sec * 1000));
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const r = ms % 1000;
  const p = (n, w) => String(n).padStart(w, "0");
  return `${p(h, 2)}:${p(m, 2)}:${p(s, 2)},${p(r, 3)}`;
}
function buildSrt(cues) {
  return cues.map((c, i) => `${i + 1}\n${srtTimestamp(c.startS)} --> ${srtTimestamp(c.endS)}\n${c.text}\n`).join("\n");
}
function escapeDrawtext(text) {
  return String(text)
    .replace(/\\/g, "\\\\")
    .replace(/:/g, "\\:")
    .replace(/'/g, "\\'")
    .replace(/%/g, "\\%")
    .replace(/\[/g, "\\[")
    .replace(/\]/g, "\\]");
}
function paramsFileContent(params) {
  return Object.entries(params).map(([k, v]) => `${k}=${v}`).join("\n") + "\n";
}

// ---------------------------------------------------------------------------
// Load manifest
// ---------------------------------------------------------------------------
let manifest;
try {
  manifest = JSON.parse(fs.readFileSync(path.resolve(args.manifest), "utf8"));
} catch (e) {
  finish(1, "error", { error: `cannot read manifest: ${e.message}` });
}
report.jobId = manifest.jobId ?? null;
report.title = manifest.title ?? null;

// ---------------------------------------------------------------------------
// Step 1 — mode + Tap-1 script hash
// ---------------------------------------------------------------------------
const scriptHash = sha256Text(manifest.scriptText ?? "");
report.scriptHash = scriptHash;
if (manifest.productionMode !== "recorded_footage" || scriptHash !== manifest.approvedScriptHash) {
  finish(2, "blocked_script_hash", {
    expectedHash: manifest.approvedScriptHash ?? null,
    actualHash: scriptHash,
    productionMode: manifest.productionMode ?? null,
  });
}

// ---------------------------------------------------------------------------
// Step 2 — input validation (collect ALL failures; never substitute)
// ---------------------------------------------------------------------------
const assetsRoot = path.resolve(manifest.assetsRoot || ".");
const resolveAsset = (p) => (path.isAbsolute(p) ? p : path.join(assetsRoot, p));
const missing = [];
const segments = Array.isArray(manifest.segments) ? manifest.segments : [];
if (segments.length === 0) missing.push({ segment: null, file: null, reason: "no_segments_in_manifest" });

for (const seg of segments) {
  if (!seg.narration) {
    missing.push({ segment: seg.id, file: null, reason: "narration_not_specified" });
  } else {
    const abs = resolveAsset(seg.narration);
    if (!fs.existsSync(abs)) {
      missing.push({ segment: seg.id, file: seg.narration, reason: "not_found" });
    } else if (seg.narrationSha256 && sha256File(abs) !== String(seg.narrationSha256).toLowerCase()) {
      missing.push({ segment: seg.id, file: seg.narration, reason: "sha256_mismatch" });
    }
  }
  if (seg.motion !== undefined) {
    const m = seg.motion;
    if (seg.card !== undefined || (Array.isArray(seg.stills) && seg.stills.length)) {
      missing.push({ segment: seg.id, reason: "motion_cannot_share_a_segment_with_stills_or_card" });
    } else if (!m || typeof m.file !== "string" || !m.file.trim()
      || typeof m.sha256 !== "string" || !/^[a-f0-9]{64}$/i.test(m.sha256)
      || (m.startS !== undefined && (!Number.isFinite(m.startS) || m.startS < 0))) {
      missing.push({ segment: seg.id, reason: "invalid_motion_file_hash_or_start" });
    } else {
      const file = resolveAsset(m.file);
      if (!fs.existsSync(file) || !fs.statSync(file).isFile())
        missing.push({ segment: seg.id, file: m.file, reason: "motion_file_not_found" });
      else if (sha256File(file) !== m.sha256.toLowerCase())
        missing.push({ segment: seg.id, file: m.file, reason: "motion_sha256_mismatch" });
    }
    continue;
  }
  if (seg.card) {
    if (seg.card !== "title") missing.push({ segment: seg.id, file: null, reason: `unknown_card_type:${seg.card}` });
    continue; // title-card segments carry no stills
  }
  const stills = Array.isArray(seg.stills) ? seg.stills : [];
  if (stills.length === 0) missing.push({ segment: seg.id, file: null, reason: "no_stills_specified" });
  stills.forEach((still, i) => {
    const file = typeof still === "string" ? still : still.file || still.path;
    const want = (typeof still === "object" && still.sha256) ||
      (Array.isArray(seg.stillsSha256) ? seg.stillsSha256[i] : null);
    if (!file) { missing.push({ segment: seg.id, file: null, reason: "still_path_not_specified" }); return; }
    const abs = resolveAsset(file);
    if (!fs.existsSync(abs)) missing.push({ segment: seg.id, file, reason: "not_found" });
    else if (want && sha256File(abs) !== String(want).toLowerCase()) {
      missing.push({ segment: seg.id, file, reason: "sha256_mismatch" });
    }
  });
}
if (missing.length > 0) finish(3, "blocked_missing_inputs", { missing });

// ---------------------------------------------------------------------------
// Segment timing (ffprobe) + spoken text
// ---------------------------------------------------------------------------
const spokenById = new Map(spokenTextBySegment(manifest.scriptText).map((s) => [s.id, s.text]));
try {
  for (const seg of segments) {
    seg._narrationAbs = resolveAsset(seg.narration);
    seg._durationS = probeDuration(seg._narrationAbs);
    const narrationStreams = probeStreams(seg._narrationAbs).streams ?? [];
    if (!narrationStreams.some((stream) => stream.codec_type === "audio")) {
      finish(3, "blocked_invalid_media", { segment: seg.id, reason: "narration_has_no_audio" });
    }
    seg._spoken = spokenById.get(seg.id) ?? "";
    if (seg.motion) {
      seg._motionAbs = resolveAsset(seg.motion.file);
      const video = probeStreams(seg._motionAbs).streams?.find((stream) => stream.codec_type === "video");
      const duration = Number(video?.duration);
      const end = (seg.motion.startS ?? 0) + seg._durationS;
      if (!video || !Number.isFinite(duration) || duration + 0.0005 < end) {
        finish(3, "blocked_invalid_media", { segment: seg.id, reason: "motion_does_not_cover_narration", requiredEndS: end });
      }
    }
  }
} catch (error) {
  finish(3, "blocked_invalid_media", { error: error.message });
}

// ---------------------------------------------------------------------------
// Export planning + timelines (incl. the 9:16 cap, checked before any render)
// ---------------------------------------------------------------------------
const exportSpecs = Array.isArray(manifest.exports) && manifest.exports.length > 0
  ? manifest.exports
  : [{ name: "tutorial-16x9", aspect: "16:9" }, { name: "short-9x16", aspect: "9:16" }];

const g = manifest.graphics || {};
const introDurS = parseFloat(g.intro?.DURATION ?? INTRO_DEFAULT_S) || INTRO_DEFAULT_S;
const outroDurS = parseFloat(g.outro?.DURATION ?? OUTRO_DEFAULT_S) || OUTRO_DEFAULT_S;
const coverDurS = parseFloat(g.cover?.DURATION ?? COVER_DEFAULT_S) || COVER_DEFAULT_S;

function buildTimeline(spec) {
  const is916 = spec.aspect === "9:16";
  const W = is916 ? 1080 : 1920;
  const H = is916 ? 1920 : 1080;
  const ids = is916 && Array.isArray(spec.segmentIds) ? spec.segmentIds : segments.map((s) => s.id);
  const chosen = ids.map((id) => segments.find((s) => s.id === id)).filter(Boolean);
  const items = []; // {kind: 'card'|'segment'|'gap', ...}
  if (is916) items.push({ kind: "card", role: "cover", durS: coverDurS });
  else items.push({ kind: "card", role: "intro", durS: introDurS });
  chosen.forEach((seg, i) => {
    if (i > 0) items.push({ kind: "gap", durS: GAP_S });
    items.push({ kind: "segment", seg, durS: seg._durationS });
  });
  if (!is916) items.push({ kind: "card", role: "outro", durS: outroDurS });
  let cursor = 0;
  for (const it of items) { it.startS = cursor; cursor += it.durS; it.endS = cursor; }
  return { spec, is916, W, H, items, totalS: cursor, chosen };
}

const ids = segments.map((seg) => seg.id);
if (ids.some((id) => typeof id !== "string" || !spokenById.get(id))
    || new Set(ids).size !== ids.length || spokenById.size !== ids.length
    || exportSpecs.some((e) => !e || !/^[a-z0-9][a-z0-9-]{0,62}$/.test(e.name ?? "")
      || !["16:9", "9:16"].includes(e.aspect)
      || (e.segmentIds !== undefined && (e.aspect !== "9:16" || !Array.isArray(e.segmentIds)
        || e.segmentIds.length === 0 || new Set(e.segmentIds).size !== e.segmentIds.length
        || e.segmentIds.some((id) => !ids.includes(id)))))
    || new Set(exportSpecs.map((e) => e.name)).size !== exportSpecs.length) {
  finish(1, "blocked_invalid_timeline", { error: "Use unique export names and valid, approved scene IDs." });
}
const plans = exportSpecs.map(buildTimeline);
for (const plan of plans) {
  if (plan.is916 && plan.totalS > SHORT_CAP_S) {
    finish(4, "short_over_cap", {
      export: plan.spec.name,
      totalS: round3(plan.totalS),
      capS: SHORT_CAP_S,
    });
  }
}

// ---------------------------------------------------------------------------
// Step 3 — graphics via the kit render.sh
// ---------------------------------------------------------------------------
if (args.check) {
  const kit = g.kitDir && path.join(g.kitDir, "render.sh");
  if (!kit || !fs.existsSync(kit) || !fs.statSync(kit).isFile())
    finish(6, "graphics_failed", { error: "The local graphics kit render.sh is missing." });
  finish(0, "preflight_passed", {
    plannedExports: plans.map((p) => ({ name: p.spec.name, aspect: p.spec.aspect, durationS: round3(p.totalS) })),
  });
}
const graphicsDir = path.join(outDir, "graphics");
fs.mkdirSync(graphicsDir, { recursive: true });
const cardFiles = {}; // role -> absolute mp4 path
const needIntro = plans.some((p) => !p.is916);
const needCover = plans.some((p) => p.is916);

function renderCard(template, role, params) {
  const kitDir = g.kitDir;
  if (!kitDir) throw new Error("manifest.graphics.kitDir is missing");
  const renderSh = path.join(kitDir, "render.sh");
  const paramsPath = path.join(graphicsDir, `${template}.params`);
  fs.writeFileSync(paramsPath, paramsFileContent(params));
  const outPath = path.join(graphicsDir, `${template}.mp4`);
  const r = run(["bash", renderSh, template, paramsPath, outPath]);
  if (r.status !== 0 || !fs.existsSync(outPath)) {
    finish(6, "graphics_failed", {
      template,
      stderrTail: (r.stderr || "").slice(-2000),
      stdoutTail: (r.stdout || "").slice(-2000),
    });
  }
  cardFiles[role] = outPath;
  return outPath;
}

try {
  if (needIntro) {
    const introParams = { ...(g.intro || {}) };
    if (!introParams.PHOTO && g.cover?.PHOTO) introParams.PHOTO = g.cover.PHOTO;
    if (!introParams.DURATION) introParams.DURATION = String(INTRO_DEFAULT_S);
    renderCard("intro-card", "intro", introParams);
    const outroParams = { ...(g.outro || {}) };
    if (!outroParams.TITLE_SIZE) outroParams.TITLE_SIZE = "86";
    if (!outroParams.DURATION) outroParams.DURATION = String(OUTRO_DEFAULT_S);
    renderCard("outro-card", "outro", outroParams);
  }
  if (needCover) {
    const coverParams = { ...(g.cover || {}) };
    if (!coverParams.THEME) coverParams.THEME = "nexvar";
    if (!coverParams.DURATION) coverParams.DURATION = String(COVER_DEFAULT_S);
    renderCard("short-cover", "cover", coverParams);
  }
} catch (e) {
  if (report.status === "graphics_failed") throw e;
  finish(6, "graphics_failed", { error: e.message });
}
for (const plan of plans) {
  for (const it of plan.items) if (it.kind === "card") it.file = cardFiles[it.role];
}

// ---------------------------------------------------------------------------
// Steps 4+5 — captions per export, then ONE ffmpeg pass per export
// ---------------------------------------------------------------------------
function exportCues(plan) {
  const cues = [];
  for (const it of plan.items) {
    if (it.kind !== "segment" || !it.seg._spoken) continue;
    const chunks = splitCues(it.seg._spoken, 82);
    const totalChars = chunks.reduce((a, c) => a + c.length, 0);
    let t = it.startS;
    for (const chunk of chunks) {
      const d = it.durS * (chunk.length / totalChars);
      cues.push({ startS: round3(t), endS: round3(t + d), text: chunk });
      t += d;
    }
  }
  return cues;
}

function assembleExport(plan) {
  const { W, H } = plan;
  const name = plan.spec.name;
  const outFile = path.join(outDir, `${name}.mp4`);
  const inputs = []; // argv fragments in input order
  const filters = [];
  const concatParts = [];
  let inputIdx = 0;
  const nextInput = (inputArgs) => { inputs.push(...inputArgs); return inputIdx++; };

  const silentAudio = (label, durS) => {
    const idx = nextInput(["-f", "lavfi", "-t", durS.toFixed(3), "-i", "anullsrc=r=48000:cl=stereo"]);
    filters.push(`[${idx}:a]atrim=0:${durS.toFixed(3)},asetpts=N/SR/TB,aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo[${label}]`);
  };
  const videoChain = (srcLabel, label, durS, extra = "") => {
    filters.push(
      `[${srcLabel}]fps=30,scale=${W}:${H}:force_original_aspect_ratio=decrease,` +
      `pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=${NAVY},setsar=1,format=yuv420p,` +
      `trim=0:${durS.toFixed(3)},setpts=N/30/TB${extra}[${label}]`,
    );
  };

  plan.items.forEach((it, n) => {
    const vLabel = `v${n}`;
    const aLabel = `a${n}`;
    if (it.kind === "card") {
      const idx = nextInput(["-stream_loop", "-1", "-t", it.durS.toFixed(3), "-i", it.file]);
      videoChain(`${idx}:v`, vLabel, it.durS);
      silentAudio(aLabel, it.durS);
    } else if (it.kind === "gap") {
      const idx = nextInput(["-f", "lavfi", "-t", it.durS.toFixed(3), "-i", `color=c=${NAVY}:s=${W}x${H}:r=30`]);
      filters.push(`[${idx}:v]setsar=1,format=yuv420p,trim=0:${it.durS.toFixed(3)},setpts=N/30/TB[${vLabel}]`);
      silentAudio(aLabel, it.durS);
    } else {
      // Segment: narration audio plus one motion clip, stills, or a title card.
      const aIdx = nextInput(["-i", it.seg._narrationAbs]);
      filters.push(
        `[${aIdx}:a]aresample=48000,apad,atrim=0:${it.durS.toFixed(3)},asetpts=N/SR/TB,` +
        `aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo[${aLabel}]`,
      );
      if (it.seg.card === "title") {
        const idx = nextInput(["-f", "lavfi", "-t", it.durS.toFixed(3), "-i", `color=c=${NAVY}:s=${W}x${H}:r=30`]);
        const title = escapeDrawtext(it.seg.cardTitle || it.seg.label || it.seg.id);
        const fontSize = plan.is916 ? 54 : 64;
        filters.push(
          `[${idx}:v]drawtext=fontfile=${FONT_BOLD}:text='${title}':fontcolor=${GOLD}:fontsize=${fontSize}:` +
          `x=(w-text_w)/2:y=(h-text_h)/2,setsar=1,format=yuv420p,trim=0:${it.durS.toFixed(3)},setpts=N/30/TB[${vLabel}]`,
        );
      } else if (it.seg._motionAbs) {
        const idx = nextInput(["-ss", String(it.seg.motion.startS ?? 0), "-i", it.seg._motionAbs]);
        videoChain(`${idx}:v`, vLabel, it.durS);
      } else {
        const stills = it.seg.stills.map((s) => resolveAsset(typeof s === "string" ? s : s.file || s.path));
        const sub = it.durS / stills.length;
        const subLabels = [];
        stills.forEach((still, i) => {
          const idx = nextInput(["-loop", "1", "-t", sub.toFixed(3), "-i", still]);
          const lbl = `v${n}s${i}`;
          videoChain(`${idx}:v`, lbl, sub);
          subLabels.push(lbl);
        });
        if (subLabels.length === 1) {
          filters.push(`[${subLabels[0]}]null[${vLabel}]`);
        } else {
          filters.push(`${subLabels.map((l) => `[${l}]`).join("")}concat=n=${subLabels.length}:v=1:a=0[${vLabel}]`);
        }
      }
    }
    concatParts.push(`[${vLabel}][${aLabel}]`);
  });

  filters.push(`${concatParts.join("")}concat=n=${plan.items.length}:v=1:a=1[vc][ac]`);
  // Captions burned in the same graph; loudness normalised on the final mix.
  // Single-pass loudnorm (deterministic; see README for the choice).
  filters.push(`[vc]subtitles='${name}.srt':force_style='FontName=Liberation Sans,FontSize=20,PrimaryColour=&HFFFFFF&,OutlineColour=&H800B2447&,BorderStyle=1,Outline=2,Shadow=0,Alignment=2,MarginV=36'[vout]`);
  filters.push(`[ac]loudnorm=I=-16:TP=-1.5:LRA=11[aout]`);

  const argv = ["ffmpeg", "-y", "-v", "error", ...inputs,
    "-filter_complex", filters.join(";"),
    "-map", "[vout]", "-map", "[aout]",
    "-c:v", "libx264", "-crf", "19", "-preset", "medium", "-pix_fmt", "yuv420p",
    "-c:a", "aac", "-b:a", "192k", "-ar", "48000",
    outFile];
  const r = run(argv, { cwd: outDir });
  if (r.status !== 0) {
    throw new Error(`assembly of ${name} failed (exit ${r.status}): ${(r.stderr || "").slice(-2000)}`);
  }
  return outFile;
}

// Write SRTs first (assembly burns them in), then assemble each export.
for (const plan of plans) {
  plan.cues = exportCues(plan);
  fs.writeFileSync(path.join(outDir, `${plan.spec.name}.srt`), buildSrt(plan.cues));
}
const builtExports = [];
try {
  for (const plan of plans) {
    const file = assembleExport(plan);
    plan._file = file;
    builtExports.push({ name: plan.spec.name, file: path.basename(file) });
  }
} catch (e) {
  finish(1, "assembly_failed", { error: e.message, exports: builtExports });
}

// ---------------------------------------------------------------------------
// Step 6 — QC per export
// ---------------------------------------------------------------------------
function parseSilences(stderr) {
  const runs = [];
  let start = null;
  for (const line of String(stderr).split("\n")) {
    let m = line.match(/silence_start:\s*([\d.]+)/);
    if (m) start = parseFloat(m[1]);
    m = line.match(/silence_end:\s*([\d.]+)\s*\|\s*silence_duration:\s*([\d.]+)/);
    if (m && start !== null) {
      runs.push({ startS: round3(start), endS: round3(parseFloat(m[1])), durationS: round3(parseFloat(m[2])) });
      start = null;
    }
  }
  return runs;
}

let anyQcFail = false;
const exportResults = [];
for (const plan of plans) {
  const name = plan.spec.name;
  const file = plan._file;
  const probe = probeStreams(file);
  const vStream = (probe.streams || []).find((s) => s.codec_type === "video");
  const aStream = (probe.streams || []).find((s) => s.codec_type === "audio");
  const durationS = round3(parseFloat(probe.format?.duration ?? "0"));

  const ln = run(["ffmpeg", "-i", file, "-af", "loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json", "-f", "null", "-"]);
  const jsonMatch = (ln.stderr || "").match(/\[Parsed_loudnorm[^\]]*\]\s*(\{[\s\S]*?\n\})/);
  let loudness = null;
  if (jsonMatch) {
    const j = JSON.parse(jsonMatch[1]);
    loudness = { integratedLUFS: parseFloat(j.input_i), truePeakDb: parseFloat(j.input_tp), lra: parseFloat(j.input_lra) };
  }
  const sd = run(["ffmpeg", "-i", file, "-af", "silencedetect=noise=-45dB:d=1.0", "-f", "null", "-"]);
  const silences = parseSilences(sd.stderr || "");

  const expectedSilent = plan.items
    .filter((it) => it.kind === "card" || it.kind === "gap")
    .map((it) => ({ startS: round3(it.startS), endS: round3(it.endS) }));
  const TOL = 0.15;
  const unexpectedSilences = silences.filter(
    (runSil) => !expectedSilent.some((e) => runSil.startS >= e.startS - TOL && runSil.endS <= e.endS + TOL),
  );

  const gates = {
    videoCodecH264: !!vStream && vStream.codec_name === "h264",
    audioCodecAac: !!aStream && aStream.codec_name === "aac",
    dimensions: !!vStream && vStream.width === plan.W && vStream.height === plan.H,
    duration: Math.abs(durationS - plan.totalS) <= 0.5,
    loudnessIntegrated: !!loudness && Math.abs(loudness.integratedLUFS - (-16)) <= 1.0,
    truePeak: !!loudness && loudness.truePeakDb <= -1.0,
    noUnexpectedSilence: unexpectedSilences.length === 0,
  };
  const pass = Object.values(gates).every(Boolean);
  if (!pass) anyQcFail = true;

  const qc = {
    name, file: path.basename(file), pass, gates,
    durationS, expectedDurationS: round3(plan.totalS),
    streams: {
      video: vStream ? { codec: vStream.codec_name, width: vStream.width, height: vStream.height } : null,
      audio: aStream ? { codec: aStream.codec_name } : null,
    },
    loudness,
    silences,
    expectedSilentRegions: expectedSilent,
    unexpectedSilences,
  };
  fs.writeFileSync(path.join(outDir, `qc-${name}.json`), JSON.stringify(qc, null, 2) + "\n");
  exportResults.push({
    name, file: path.basename(file),
    sha256: sha256File(file),
    durationS,
    qc: { pass, integratedLUFS: loudness?.integratedLUFS ?? null, truePeakDb: loudness?.truePeakDb ?? null },
    _plan: plan,
  });
}
report.exports = exportResults.map(({ _plan, ...rest }) => rest);
if (anyQcFail) {
  finish(5, "qc_failed", { exports: report.exports });
}

// ---------------------------------------------------------------------------
// Step 7 — package.json
// ---------------------------------------------------------------------------
const tutorial = exportResults.find((e) => e._plan && !e._plan.is916) || exportResults[0];
const totalSec = Math.round(tutorial.durationS);
const durationLabel = `${Math.floor(totalSec / 60)}:${String(totalSec % 60).padStart(2, "0")}`;
// The batch pilot submits a single export. Include local artifact hashes in
// its receipt package so the review handoff can verify before uploading.
function singleExportEvidence() {
  if (exportResults.length !== 1) return {};
  const { name, _plan } = exportResults[0];
  const artifact = (file) => ({ file, sha256: sha256File(path.join(outDir, file)) });
  return {
    captionsFile: artifact(`${name}.srt`),
    qcReport: { ...artifact(`qc-${name}.json`), pass: true },
    coverFile: artifact(`graphics/${_plan.is916 ? "short-cover" : "intro-card"}.mp4`),
  };
}
const pkg = {
  title: manifest.package?.title ?? manifest.title ?? "",
  description: manifest.package?.description ?? "",
  captionsStatus: "ready",
  durationLabel,
  creditCost: 0,
  creditBreakdown: CREDIT_BREAKDOWN,
  coverCard: `${needCover ? "short-cover render (9:16)" : "intro-card render (16:9)"} · export sha256 ${tutorial.sha256.slice(0, 12)}`,
  exports: exportResults.map(({ _plan, ...rest }) => rest),
  ...singleExportEvidence(),
  ledgerEntry: {
    label: `Recorded footage render — ${manifest.package?.title ?? manifest.title ?? manifest.jobId ?? "untitled"}`,
    creditsDelta: 0,
    productionMode: "recorded_footage",
  },
};
fs.writeFileSync(path.join(outDir, "package.json"), JSON.stringify(pkg, null, 2) + "\n");
finish(0, "done", { exports: report.exports, package: "package.json" });
