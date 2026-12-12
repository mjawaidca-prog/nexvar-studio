# Weekly video production pilot

**Goal:** publish a daily standalone Short/Reel from one weekly production batch, with one longer YouTube lesson. Use prepared narration and local rendering, not a daily chat session or paid avatar generation.

## A week that one person can run

| When | Work | Done when |
| --- | --- | --- |
| Monday | Pick one lesson and seven standalone questions. Draft a short script for each and keep the CRA source and applicable year next to numeric claims. | Eight distinct Studio jobs exist, or begin with just the lesson plus two shorts. |
| Tuesday | Review each script in Studio (Tap 1). Lock the exact script hash. Record your reusable opener and sign-off once; record or generate the middle narration locally. | Every scene has its approved lines, audio, and either a visual clip, stills, or a title card. Include any spoken bookends in the approved script. |
| Wednesday | Prepare three reusable formats: a timeline, a branching diagram, and a screen demonstration. Build moving clips in the graphics kit; use one strong visual beat per claim. Run the batch on the execution computer. | Every successful job has a video, captions, QC, and an export hash. Repair failed jobs individually, not the whole week. |
| Thursday | Submit finished packages through the existing Studio workflow. Watch the real clip in Tap 2, especially the hook, handoff between voices, captions and the last frame. | Each approved job has its own current package approval. Nothing is cleared merely by being in the same batch. |
| Friday | Hand approved versions to the social desk. Use one vertical master per short for YouTube Shorts and Facebook/Instagram Reels; use platform-specific captions and links in the posting pack. | The scheduled dates match your calendar. Mark published only when the desk returns a platform URL or receipt. |

Keep the first batch small: **one lesson plus two shorts**. If that batch passes the checks below without overnight intervention, the next batch can be one plus four, then one plus seven. Don't commit to a daily deadline before the first run proves operator time and reliability.

## First production pilot: Tax Calendar Agent

1. Start with the lesson plus two shorts: **“The T2 filing deadline is not the payment deadline”** and **“Test a tax agent before it touches real accounts.”**
2. The current illustrated preview is a visual reference, not an approved package. Keep its audio/video private and file it with the job, not in this Git repository. Verify dates with primary CRA pages and use fake account data in the dry run. Preserve the scope of each example (reporting period, remitter type, qualifying exceptions, and holiday adjustment).
3. Use the original founder recording only for lines it actually contains. The production opener and outro can be supplied once and registered as assets; use one voice for the middle. The operator can reuse hashed clips as scenes, but the renderer does not yet have an automatic bookend preset, does not generate a narrator, and does not decide which lines to cut.
4. For Shorts/Reels, storyboard to a maximum of ~55 seconds of voice and edit beats before render. The existing 9:16 renderer enforces **60 seconds including its cover and gaps**. The 1:26 style preview is not a drop-in 60-second manifest. Use a shared neutral end clip in v1; make distinct end-card MP4 versions only when the platform requires different on-screen wording, as separate reviewed exports/jobs.
5. In staging, check all three packages: actual playback, colour, subtitles, the two different voices, no provider use, exact bytes/hash, and owner-only Tap 2 preview. Log time spent in writing, edit, render, and approvals so the next batch size is based on evidence. Check the published link later through the social desk; no posting credentials are needed by the worker.

## Run it on the existing execution computer

Prerequisites: Node 24+ for the repo test runner, Bash, FFmpeg/FFprobe with libx264 and libass, the local graphics kit (`render.sh`), and local media files. On Windows run the worker inside WSL with the files and kit accessible there. Use only trusted manifests and the known local kit. Keep the batch and job manifests, source media, render logs, and packages out of Git; they can include private material. The worker needs no Studio database, payment, avatar, or social-account secrets.

Make one ordinary recorded-mode manifest per job. Copy **the canonical script and current Tap 1 hash from Studio**. The worker verifies that the hash matches the supplied text; it cannot authenticate who approved it or tell whether a real approval became stale. Confirm the approval in Studio at intake and rely on the existing server gates at package submission. Supply a SHA-256 for every narration file; supply hashes for footage and for other source assets when registering them. In each batch manifest use exactly one export. The lesson is 16:9; each standalone short is 9:16. Use lower-case slugs containing letters, digits, and hyphens. Use absolute paths for `assetsRoot` and `graphics.kitDir`.

Create an operator-owned `week.json` beside the job manifests:

```json
{
  "version": 1,
  "batchId": "tax-calendar-pilot",
  "jobs": [
    { "jobId": "tax-calendar-lesson", "manifest": "lesson.json" },
    { "jobId": "t2-file-vs-pay", "manifest": "short-01.json" },
    { "jobId": "test-with-fake-data", "manifest": "short-02.json" }
  ]
}
```

From the repo root:

```sh
node pipeline/batch/run.mjs --batch /path/to/week.json --check
node pipeline/batch/run.mjs --batch /path/to/week.json --out /path/to/output/pilot-run-01
node pipeline/batch/run.mjs --batch /path/to/week.json --only t2-file-vs-pay --out /path/to/output/pilot-run-02
```

Create the output **parent** first; the run folder must be new. Preflight probes media and validates all selected jobs before starting a render. `--check` writes no persistent outputs. During rendering, a worker failure is logged for that job and the others still run; the batch exits nonzero if any failed. Re-run only repaired jobs in a new folder. Successful jobs are **locally rendered, not approved**. The batch receipt points to each completed job’s existing `package.json`, captions, report, and QC evidence. Submit through the existing package path and use the [Tap 2 preview workflow](PACKAGE-PREVIEWS.md) after the export hash is recorded. Keep posting manual until review and delivery are proven.

For an animated diagram, screen recording, or founder clip, supply it as a pre-rendered asset on its approved scene:

```json
{
  "id": "S2",
  "label": "One year-end, different clocks",
  "narration": "audio/s2.wav",
  "narrationSha256": "<64-character hash of narration>",
  "motion": {
    "file": "motion/s2.mp4",
    "sha256": "<64-character hash of the video>",
    "startS": 0
  }
}
```

Use `motion` **instead of** stills or `card` on that scene. The video must have a measurable video-stream duration and cover the whole audio slot from `startS`. No looping or silent replacement. Embedded audio is ignored: for a synchronized founder scene, extract its approved line from the same take and align the video start. Use source framing for the export aspect ratio. Captions still use the existing approved text and estimated phrase timing; listen through Tap 2 before publishing. Word-accurate alignment, richer scene-template automation, and direct inbox-to-worker dispatch can follow after the pilot. No database changes, scheduled job, auto-approval or auto-publication are part of this update.

## Draft follow-up: one render receipt to Tap 2

This pilot adds a separate operator command. The batch renderer stays offline.
The review handoff can verify files locally or submit **one first package** to
an explicitly configured **staging** project with the existing migrations and
private preview bucket. Do not point a staging build at the live Studio database.

1. On staging, create a recorded-mode Short, link its factual sources, and have
   Muhammad approve its real script in Tap 1. Render it with this revision of
   the batch runner; set a nonempty title and public-facing package description.
2. Run the local check. It reads the new batch receipt, recomputes the package,
   video, caption, cover and QC hashes, and checks the preview format. It makes
   **no network requests** and does not require any keys:

   ```sh
   node scripts/submit-render-review.mjs --receipt /path/to/run/batch-report.json --job ai-inbox-pilot
   ```

3. Only when authorized for staging, supply the server-side environment
   variables `NEXVAR_STAGING_SUPABASE_URL` and `NEXVAR_STAGING_SERVICE_ROLE_KEY`
   through your secret store. Set `NEXVAR_STAGING_ANON_KEY` as well if your key
   is delivered as an Authorization-header surrogate. Use the exact same
   staging URL as the explicit command argument. Production credentials are
   not read and the known live project's URL is refused:

   ```sh
   node scripts/submit-render-review.mjs --receipt /path/to/run/batch-report.json --job ai-inbox-pilot \
     --submit-to-staging "$NEXVAR_STAGING_SUPABASE_URL"
   ```

4. Confirm the job is in **Package Review** and plays from the owner's session.
   Check the hook, sound and captions on a phone. Compare the export SHA in
   the receipt, the submission result and the package evidence. Verify that
   nothing approved itself and that the social desk has received nothing.
   Replay the command once for the same job: it should report
   `already_in_package_review`, not create a second revision. Try stale-script
   and mismatched-file cases only with disposable staging fixtures.

The worker needs a current Tap 1 and a job in `script_approved` or
`in_production` with no previous package. It uploads to the existing private
bucket and moves to review in one conditional database write. The existing Tap 2
action still makes the release manifest and records approval. The worker never
calls an avatar provider, books ledger entries, changes approval rows, or posts.
Revisions of already submitted packages are deliberately out of this first pilot.

Preview paths contain the digest of the uploaded bytes. A write conflict after
upload can leave an unlinked private object; do not delete it automatically,
since another submission may already refer to it. Clean up only after confirming
there is no reference. An outcome with an uncertain network response should be
checked in Studio before rerunning. Final media, manifests, credentials and
render receipts stay off GitHub.
