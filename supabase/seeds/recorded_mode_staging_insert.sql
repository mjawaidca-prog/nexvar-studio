-- Staging insert — Recorded Footage mode staging test job (Milestone 1, Dec 6 piece).
-- Generated 2026-12-06 by Ren. NOT YET RUN against the Studio database:
-- run it in the Supabase SQL Editor (email-account login, project
-- nexvar-studio) or via the usual relay, then check the verification
-- SELECT at the end.
-- PREREQUISITE: migration 0006_recorded_footage_mode.sql must be applied
-- first — this insert writes jobs.production_mode and jobs.input_assets,
-- which do not exist until 0006 lands.
-- Paste-safe: every multi-line literal is single-line parts joined by chr(10).
-- Idempotent: the job upserts on (slug).
--
-- CONTENT NOTES (docs/RECORDED-MODE-CONTRACT.md §6):
-- * The script is the words ACTUALLY SPOKEN in the recorded Ep 7
--   narration — verified by Whisper transcription of the narration MP3s
--   against the shipped captions.srt — saved as the staging fixture at
--   video-production/studio-builds/recorded-mode-staging/fixture-script.txt
--   (4,166 chars; sha256 of the text
--   d2b7d8e75b160fdfcc08542aedd23bb4a306c58bbd35c0822e5449fd30ce09bb).
--   It is NOT EP7_SCRIPT from lib/store.ts: the recorded narration speaks
--   a different, longer script than the store seed carries, and Tap 1
--   must bind to the words that were actually recorded. The fixture
--   already carries the 8 renumbered segments S1–S8 with the agreed
--   "(screen)" headers.
-- * input_assets lists the 8 narration recordings under
--   video-production/proof-run-ep7/narration/ (files keep their original
--   s2–s9 names; the asset ids/labels use the renumbered S1–S8).
--   sha256 is null at registration — the pipeline hashes and verifies the
--   files before rendering, and a missing recording stops the job with
--   the item named (no substitution, ever).
begin;

insert into public.jobs
  (channel_id, slug, kind, title, status, script_text, script_summary, package, claimed_by, status_note, production_mode, input_assets, created_at, updated_at)
values (
  (select id from public.channels where slug = 'ledgerpro-training'),
  'ep7-intercompany-recorded-staging',
  'training_episode',
  'LedgerPro Training Ep 7 — Intercompany (Recorded Footage Staging Test)',
  'script_review',
  'S1 · MEET THE COMPANIES (screen)' || chr(10) || 'We''ll work in the two sample companies built into LedgerPro: Prairie Peak Holdings Limited and Prairie Peak Renovations Limited. Everything I show you uses this fictional data, and you can follow along in your own copy of the sample companies. Holdings has already advanced money to Renovations, so there''s a real intercompany balance to look at.' || chr(10) || '' || chr(10) || 'S2 · LINKED ENTRIES (screen)' || chr(10) || 'Open the Intercompany module and choose Linked Entries. Every intercompany transaction lives here as one record, with both companies side by side. Here''s IC-0001, a twenty-five thousand dollar fund transfer from Holdings to Renovations, and IC-0002, a fifteen hundred seventy-five dollar recharge. Together they''re the twenty-six thousand five hundred seventy-five dollars that Renovations owes Holdings. Notice there''s no matching exercise to do — the link is created when the entry is posted, not reconstructed later.' || chr(10) || '' || chr(10) || 'S3 · THE BALANCE (screen)' || chr(10) || 'In Holdings'' chart of accounts, account 1150, Due from Prairie Peak Renovations, carries exactly twenty-six thousand five hundred seventy-five dollars. And in Renovations, the Due to account mirrors it. One number, two books, always the same story.' || chr(10) || '' || chr(10) || 'S4 · POST A $5,000 TRANSFER (screen)' || chr(10) || 'Now let''s post one. Back in Intercompany, choose New Transaction and Fund Transfer. From company: Prairie Peak Holdings. To company: Prairie Peak Renovations. Date: today. Amount: five thousand dollars — a further advance. Before anything is saved, LedgerPro previews both sides of the entry: Holdings will debit Due from and credit the bank; Renovations will debit the bank and credit Due to. Check the preview, then click Post. That''s the whole job. One entry, posted once.' || chr(10) || '' || chr(10) || 'S5 · VERIFY THE MIRROR (screen)' || chr(10) || 'Let''s verify. In Holdings, the journal shows debit Due from five thousand, credit Business Checking five thousand. Switch to Renovations: debit Business Checking five thousand, credit Due to five thousand. Same date, same amount, and both entries carry the same intercompany reference, so you can always trace one side from the other. And because both sides post in a single step, if one side can''t post, neither does — you can never end up with half a transaction. There''s also a duplicate guard on the form: if a submission is accidentally sent twice, LedgerPro returns the original entry instead of posting a copy.' || chr(10) || '' || chr(10) || 'S6 · THE FOUR KINDS (screen)' || chr(10) || 'Transfers are one of four kinds. Expense paid on behalf: one company pays the other''s cost — say Renovations pays an insurance bill that belongs to Holdings; the payer books Due from, and Holdings books the expense and Due to. Recharge: shared costs like rent or staff time pushed to the company that actually used them, at cost or with your markup — that''s what IC-0002 was. And Journal: a direct mirrored adjusting entry, including entries with an exchange rate when the two companies report in different currencies. Same pattern every time: enter it once, in one company, and the mirror follows.' || chr(10) || '' || chr(10) || 'S7 · VOIDING A PAIR, THE RIGHT WAY (screen)' || chr(10) || 'Mistakes happen, so here''s the rule for undoing one: never touch just one side. If I open either journal entry by itself, notice there''s no Edit and no Void button — the entry tells me it''s one side of an intercompany pair, and sends me to Linked Entries. That''s deliberate: changing one side alone is exactly how intercompany balances break. So, back in Linked Entries, I void the five thousand dollar transfer I just posted. LedgerPro asks me to confirm, then reverses both companies'' entries together and marks the pair Voided. If one side had already been reversed, it would complete the other side without double-reversing. Now the balances are back where we started: twenty-six thousand five hundred seventy-five dollars.' || chr(10) || '' || chr(10) || 'S8 · RECONCILIATION (screen)' || chr(10) || 'Finally, the proof. The Intercompany Reconciliation view compares the two companies directly: what Renovations says it owes, against what Holdings says it''s owed. Difference: zero dollars. Status: Matched. Run this before any year-end or consolidation work — it takes ten seconds, because the pairs were linked when they were posted, there''s nothing to hunt down.',
  'Staging test for the recorded-footage production mode (RECORDED-MODE-CONTRACT.md §6): the script is the words actually spoken in the recorded Ep 7 narration — verified against the MP3s and the shipped captions — in 8 narration-over-screen segments, S1–S8. The only inputs are the recorded narration files in video-production/proof-run-ep7 — no provider renders anywhere in the path, and the run writes a 0-credit ledger entry as its cost proof.',
  null,
  'Ren (execution plane)',
  'Staging test job — awaiting Muhammad''s script tap (Tap 1). Production mode recorded_footage was chosen explicitly at creation; it is never a fallback. Missing recordings stop the render and are named.',
  'recorded_footage',
  '[{"id": "asset-narration-s1", "role": "narration", "label": "Narration S1 — Meet the companies", "path": "video-production/proof-run-ep7/narration/s2.mp3", "sha256": null, "durationS": null, "required": true}, {"id": "asset-narration-s2", "role": "narration", "label": "Narration S2 — Linked entries", "path": "video-production/proof-run-ep7/narration/s3.mp3", "sha256": null, "durationS": null, "required": true}, {"id": "asset-narration-s3", "role": "narration", "label": "Narration S3 — The balance", "path": "video-production/proof-run-ep7/narration/s4.mp3", "sha256": null, "durationS": null, "required": true}, {"id": "asset-narration-s4", "role": "narration", "label": "Narration S4 — Post a $5,000 transfer", "path": "video-production/proof-run-ep7/narration/s5.mp3", "sha256": null, "durationS": null, "required": true}, {"id": "asset-narration-s5", "role": "narration", "label": "Narration S5 — Verify the mirror", "path": "video-production/proof-run-ep7/narration/s6.mp3", "sha256": null, "durationS": null, "required": true}, {"id": "asset-narration-s6", "role": "narration", "label": "Narration S6 — The four kinds", "path": "video-production/proof-run-ep7/narration/s7.mp3", "sha256": null, "durationS": null, "required": true}, {"id": "asset-narration-s7", "role": "narration", "label": "Narration S7 — Voiding a pair, the right way", "path": "video-production/proof-run-ep7/narration/s8.mp3", "sha256": null, "durationS": null, "required": true}, {"id": "asset-narration-s8", "role": "narration", "label": "Narration S8 — Reconciliation", "path": "video-production/proof-run-ep7/narration/s9.mp3", "sha256": null, "durationS": null, "required": true}]'::jsonb,
  '2026-12-06T09:00:00-06:00',
  '2026-12-06T09:00:00-06:00'
)
on conflict (slug) do update
  set channel_id = excluded.channel_id,
      kind = excluded.kind,
      title = excluded.title,
      status = excluded.status,
      script_text = excluded.script_text,
      script_summary = excluded.script_summary,
      package = excluded.package,
      claimed_by = excluded.claimed_by,
      status_note = excluded.status_note,
      production_mode = excluded.production_mode,
      input_assets = excluded.input_assets;

commit;

-- Verification: expect status script_review, production_mode
-- recorded_footage, 8 input assets, and script_chars 4166 (the verified
-- spoken script; its sha256 is
-- d2b7d8e75b160fdfcc08542aedd23bb4a306c58bbd35c0822e5449fd30ce09bb).
select j.slug, j.status, j.production_mode, j.title,
       jsonb_array_length(j.input_assets) as input_assets,
       length(j.script_text) as script_chars
from public.jobs j
where j.slug = 'ep7-intercompany-recorded-staging';
