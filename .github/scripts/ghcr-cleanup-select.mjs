#!/usr/bin/env node
// Selects the GHCR package versions that snapshot-cleanup.yml deletes. Prints one line per version: "<id> <created_at> <tags>".
//   node ghcr-cleanup-select.mjs <versions.jsonl> <releases.json> [previews.json]
//     versions.jsonl  one GHCR package version (GitHub Packages API) per line
//     releases.json   { "vX.Y.Z": "<published_at>", ... } of the published GitHub Releases
//     previews.json   { "<PR number>": "<head sha, at least 8 characters>", ... } of the open PRs with the label
//                     `preview`. Without it, preview images are not touched.
//   env RETENTION_DAYS (default 30), KEEP_LATEST (default 5), NOW (ISO time, for tests)
//
// A version is deleted only if it has tags and ALL its tags match one rule, so untagged versions (e.g. parts of a
// multi-platform image) and Pro versions are never deleted. A promoted beta image carries the Pro tag too, so it is kept.
//   Snapshots (`...-snapshot`): created more than RETENTION_DAYS ago; the newest KEEP_LATEST are always kept, so the
//     version running on Dev never disappears.
//   Betas (`X.Y.Z-beta.N`): their Pro release vX.Y.Z was published more than RETENTION_DAYS ago.
//   PR previews (`pr-<number>-<sha8>`, preview.yml): the PR is no longer open with the label `preview`, or the image is
//     not the PR's head commit and was created more than PREVIEW_GRACE_HOURS (default 24) ago. preview-cleanup.yml
//     already deletes them when the PR is closed; this rule catches what is left over.
import { readFileSync } from "node:fs";

const [versionsFile, releasesFile, previewsFile] = process.argv.slice(2);
if (!versionsFile || !releasesFile) {
    console.error("usage: ghcr-cleanup-select.mjs <versions.jsonl> <releases.json>");
    process.exit(2);
}
const retentionDays = Number(process.env.RETENTION_DAYS ?? 30);
const keepLatest = Number(process.env.KEEP_LATEST ?? 5);
const now = process.env.NOW ? new Date(process.env.NOW) : new Date();
const cutoff = new Date(now.getTime() - retentionDays * 24 * 60 * 60 * 1000);
const previewGraceHours = Number(process.env.PREVIEW_GRACE_HOURS ?? 24);
const previewCutoff = new Date(now.getTime() - previewGraceHours * 60 * 60 * 1000);

const versions = readFileSync(versionsFile, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line));
const releases = JSON.parse(readFileSync(releasesFile, "utf8"));
const tagsOf = (version) => version.metadata?.container?.tags ?? [];
const onlyTags = (version, pattern) => tagsOf(version).length > 0 && tagsOf(version).every((tag) => pattern.test(tag));

const snapshots = versions
    .filter((version) => onlyTags(version, /-snapshot$/))
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
    .slice(keepLatest)
    .filter((version) => new Date(version.created_at) < cutoff);

const betaPattern = /^(\d+\.\d+\.\d+)-beta\.\d+$/;
const betas = versions
    .filter((version) => onlyTags(version, betaPattern))
    .filter((version) =>
        tagsOf(version).every((tag) => {
            const published = releases[`v${tag.match(betaPattern)[1]}`];
            return published !== undefined && new Date(published) < cutoff;
        }),
    );

const previewPattern = /^pr-(\d+)-([0-9a-f]{8})$/;
const previews = previewsFile ? JSON.parse(readFileSync(previewsFile, "utf8")) : null;
const previewImages = !previews
    ? []
    : versions
          .filter((version) => onlyTags(version, previewPattern))
          .filter((version) =>
              tagsOf(version).every((tag) => {
                  const [, number, sha8] = tag.match(previewPattern);
                  const head = previews[number];
                  if (head === undefined) return true;
                  return !head.startsWith(sha8) && new Date(version.created_at) < previewCutoff;
              }),
          );

for (const version of [...snapshots, ...betas, ...previewImages]) {
    console.log(`${version.id} ${version.created_at} ${tagsOf(version).join(",")}`);
}
