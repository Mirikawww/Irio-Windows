---
name: nightly-release-notes
description: Generate bilingual Irio for Windows nightly release notes from a verified main-branch commit range. Use only in the nightly VPS build pipeline.
---

# Nightly release notes

1. Run `generate-nightly-notes.py` only after fetching `origin/main` and recording the exact source commit and unique `YYMMDDNN` nightly version.
2. Read the latest successful `source_commit` from `/windows-build/api/status`. If missing or not an ancestor of the checked-out source, fall back to the latest valid Tauri `activity.toCommit` in `src/releases/whats-new.json`. If neither is a valid ancestor, use a bounded 20-commit initial range and omit activity statistics.
3. Derive candidate changes from the commit subjects and diff summary between the selected base and exact source commit. Never claim a behavior without evidence. Omit build, release-version-only, dependency, repository-layout, branding-only, and internal test changes from user-facing feature lists unless they visibly change product behavior.
4. Use the configured text API only through `NIGHTLY_NOTES_API_URL`, `NIGHTLY_NOTES_API_KEY` and `NIGHTLY_NOTES_MODEL`. Credentials must come from a VPS-only environment file with `0600` permissions. Never log request headers, API tokens or raw provider error bodies.
5. Require parseable JSON with concise Chinese and English notes and complete bilingual feature entries. Preview identifiers must match the app's supported `conversation`, `providers` or `markdown` previews. Skip unsupported previews while retaining the Markdown. Invalid response structure fails the build.
6. Write the exact-version feature manifest into the isolated build checkout and return both `whats-new.json` and Markdown notes with the executable to Actions. Actions uses that manifest only for the build and does not push a commit to `main`.
7. Publish the Markdown alongside the artifact on the VPS and expose its URL in the read-only nightly update/status metadata.

The notes are automatically generated drafts for this nightly artifact. Do not silently edit the checked-in main manifest, create a release/tag, or publish an official release.

## Chinese entries

Start every Chinese change with 新增了, 修复了, 修改了 or 优化了, in this order. Skip empty categories. Use a Markdown bullet for each change, without separate category headings. Use the same prefixes for Chinese What's New descriptions. Leave versions, English translations and empty-build notices unchanged.
