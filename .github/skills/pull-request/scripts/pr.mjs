#!/usr/bin/env node
// Pull request helper with short output. Texts are read from stdin.
import { spawnSync } from "node:child_process";
import fs from "node:fs";

const REPO = "tn02103/uniformAdministrationApp";
const USAGE = `Usage: pr.mjs <command>
  push                       push the current branch (never forced, never a protected branch)
  checkout <pr>              switch to the branch of a PR and update it
  create <base> <title>      open a PR for the current branch, body from stdin
  show <pr>                  state, description and open comments
  body <pr>                  replace the description, text from stdin
  reply <pr> <comment-id>    answer a review comment, text from stdin
  comment <pr>               general comment, text from stdin
  failures <pr>              state of the checks, relevant log lines of the failed ones
  wait <pr>                  wait until CI is done, then print failures (run it in the background)`;

// The scripts, rules and the safety hook are part of the branch: they are missing on branches from before their introduction
const TOOLS = ".claude/hooks/guard-bash.mjs";
// Last job of the "Validate PR" workflow, it always runs
const LAST_CHECK = "E2E Tests";

function fail(message) {
    console.error(message);
    process.exit(1);
}

function run(command, args, input) {
    const result = spawnSync(command, args, { encoding: "utf8", input, maxBuffer: 256 * 1024 * 1024 });
    if (result.status !== 0) fail(`${command} ${args.slice(0, 3).join(" ")} failed:\n${(result.stderr || result.stdout).trim()}`);
    return result.stdout.trim();
}

const gh = (args, input) => run("gh", args, input);
const api = (args, input) => JSON.parse(gh(["api", ...args], input));
const currentBranch = () => run("git", ["branch", "--show-current"]);

function text() {
    const value = fs.readFileSync(0, "utf8").trim();
    if (!value) fail("The text on stdin is empty.");
    return value;
}

function number(value) {
    if (!/^\d+$/.test(value ?? "")) fail(USAGE);
    return value;
}

function push() {
    const branch = currentBranch();
    if (!branch || /^(main|develop|release|releases\/.*)$/.test(branch)) fail(`"${branch}" is not pushed: protected branch or detached HEAD.`);
    // Uses the login of the GitHub CLI, the terminal may have no other one
    run("git", ["-c", "credential.helper=", "-c", "credential.helper=!gh auth git-credential", "push", "-u", "origin", `refs/heads/${branch}:refs/heads/${branch}`]);
    console.log(`pushed ${branch} (${run("git", ["rev-parse", "--short", "HEAD"])})`);
}

const hasTools = (ref) => spawnSync("git", ["cat-file", "-e", `${ref}:${TOOLS}`]).status === 0;

function checkout(pr) {
    const { head, base, state } = api([`repos/${REPO}/pulls/${pr}`]);
    if (state !== "open") fail(`PR #${pr} is ${state}.`);
    if (head.repo?.full_name !== REPO) fail("The PR comes from a fork.");
    if (run("git", ["status", "--porcelain", "--untracked-files=no"])) fail("There are uncommitted changes. Nothing was switched.");
    run("git", ["fetch", "--quiet", "origin"]);
    const own = hasTools(`origin/${head.ref}`);
    if (!own && !hasTools(`origin/${base.ref}`)) {
        fail(`Neither ${head.ref} nor ${base.ref} contains the Claude Code setup. Nothing was switched. Merge develop into ${base.ref} first.`);
    }
    run("git", ["switch", "--quiet", head.ref]);
    run("git", ["merge", "--ff-only", "--quiet", `origin/${head.ref}`]);
    console.log(`on ${head.ref}, base ${base.ref}`);
    if (own) return;
    const merge = spawnSync("git", ["merge", "--no-edit", `origin/${base.ref}`], { encoding: "utf8" });
    console.log(merge.status === 0
        ? `Merged ${base.ref}, because the branch did not contain the Claude Code setup yet.`
        : `Merging ${base.ref} (needed for the Claude Code setup) is in progress and has conflicts:\n${merge.stdout.trim()}`);
}

/** Tickets from the branch name and the closing keywords. GitHub links them only for PRs against the default branch. */
function ticketsOf(branch, body) {
    const closing = [...(body ?? "").matchAll(/\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s+#(\d+)/gi)].map((match) => match[1]);
    return [...new Set([branch.match(/#(\d+)-/)?.[1], ...closing].filter(Boolean))];
}

function show(pr) {
    const [owner, name] = REPO.split("/");
    const data = api(["graphql", "-F", `number=${pr}`, "-f", `query=query($number: Int!) {
        repository(owner: "${owner}", name: "${name}") { pullRequest(number: $number) {
            title state mergeable baseRefName headRefName isCrossRepository body author { login }
            reviews(last: 30) { nodes { author { login } authorAssociation state body } }
            comments(last: 30) { nodes { author { login } authorAssociation body } }
            reviewThreads(first: 100) { totalCount nodes { isResolved isOutdated path line originalLine
                comments(first: 30) { nodes { databaseId author { login } authorAssociation body } } } } } } }`]).data.repository.pullRequest;
    if (!data) fail(`PR #${pr} not found.`);

    const by = (item) => `${item.author?.login ?? "ghost"} (${item.authorAssociation.toLowerCase()})`;
    console.log(`#${pr} ${data.title}\n${data.state}, ${data.mergeable}, ${data.headRefName}${data.isCrossRepository ? " (fork)" : ""} -> ${data.baseRefName}, by ${data.author?.login}`);
    console.log(`tickets: ${ticketsOf(data.headRefName, data.body).map((ticket) => `#${ticket}`).join(", ") || "none"}\n\n== Description\n${data.body}`);

    const open = data.reviewThreads.nodes.filter((thread) => !thread.isResolved);
    console.log(`\n== Open review threads: ${open.length}${data.reviewThreads.totalCount > 100 ? " (only the first 100 threads were read)" : ""}`);
    for (const thread of open) {
        console.log(`\n--- ${thread.path}:${thread.line ?? thread.originalLine ?? "file"}${thread.isOutdated ? " (outdated)" : ""}, reply to ${thread.comments.nodes[0].databaseId}`);
        for (const comment of thread.comments.nodes) console.log(`[${by(comment)}] ${comment.body}`);
    }
    const general = [...data.reviews.nodes, ...data.comments.nodes].filter((item) => item.body.trim());
    console.log(`\n== General comments: ${general.length}`);
    for (const item of general) console.log(`[${by(item)}] ${item.body}`);
}

function excerpt(log) {
    const lines = log
        // eslint-disable-next-line no-control-regex
        .replace(/\u001b\[[0-9;]*m/g, "").split("\n").map((line) => line.replace(/^\uFEFF?\d{4}-\d\d-\d\dT[\d:.]+Z ?/, ""));
    const end = lines.findIndex((line) => line.startsWith("##[error]"));
    const last = end === -1 ? lines.length : end + 1;
    const heading = lines.findIndex((line) => /⎯ (Failed (Tests|Suites)|Unhandled Errors)|^\s+1\) \[/.test(line));
    const start = heading !== -1 && heading < last ? heading : Math.max(0, last - 50);
    return lines.slice(start, last)
        .filter((line) => line.trim() && !/^\s+(at|❯) .*(node_modules|node:internal)/.test(line))
        .slice(0, 70).join("\n");
}

function checksOf(pr) {
    const { head, mergeable } = api([`repos/${REPO}/pulls/${pr}`]);
    return { sha: head.sha, mergeable, runs: api([`repos/${REPO}/commits/${head.sha}/check-runs?per_page=100`]).check_runs };
}

function failures(pr) {
    const { sha, mergeable, runs } = checksOf(pr);
    const running = runs.filter((check) => check.status !== "completed").map((check) => check.name);
    const passed = runs.filter((check) => check.conclusion === "success");
    const failed = runs.filter((check) => check.status === "completed" && !["success", "skipped", "neutral"].includes(check.conclusion));
    console.log(`commit ${sha.slice(0, 8)}: ${passed.length} passed, ${failed.length} failed, ${running.length} running${running.length ? ` (${running.join(", ")})` : ""}`);
    if (mergeable === false) console.log("The PR has conflicts: GitHub does not run the checks until they are solved.");
    if (!runs.some((check) => check.name === LAST_CHECK)) console.log("NOT COMPLETE: the tests of \"Validate PR\" have not finished for this commit.");
    for (const check of failed) {
        console.log(`\n== ${check.name}: ${check.conclusion}\n${check.html_url}`);
        if (check.app.slug !== "github-actions") {
            console.log(check.output?.summary ?? "");
            continue;
        }
        const log = spawnSync("gh", ["api", `repos/${REPO}/actions/jobs/${check.id}/logs`], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
        if (log.status !== 0) console.log("The log is not available.");
        // The summary job of the E2E shards also fails if they never started
        else if (/finished with result: skipped/.test(log.stdout)) console.log("Did not run because an earlier check failed.");
        else console.log(excerpt(log.stdout));
    }
}

async function wait(pr) {
    const minute = 60_000;
    for (const start = Date.now(); Date.now() - start < 90 * minute; await new Promise((resolve) => setTimeout(resolve, minute))) {
        const { mergeable, runs } = checksOf(pr);
        if (mergeable === false) break;
        if (runs.some((check) => check.name === LAST_CHECK) && runs.every((check) => check.status === "completed")) break;
    }
    failures(pr);
}

const [command, ...args] = process.argv.slice(2);
if (command === "push") push();
else if (command === "checkout") checkout(number(args[0]));
else if (command === "wait") await wait(number(args[0]));
else if (command === "create") {
    if (args.length !== 2) fail(USAGE);
    console.log(gh(["pr", "create", "--base", args[0], "--head", currentBranch(), "--title", args[1], "--body-file", "-"], text()).split("\n").pop());
} else if (command === "show") show(number(args[0]));
else if (command === "failures") failures(number(args[0]));
else if (command === "body") console.log(api(["-X", "PATCH", `repos/${REPO}/pulls/${number(args[0])}`, "-F", "body=@-"], text()).html_url);
else if (command === "reply") console.log(api(["-X", "POST", `repos/${REPO}/pulls/${number(args[0])}/comments/${number(args[1])}/replies`, "-F", "body=@-"], text()).html_url);
else if (command === "comment") console.log(api(["-X", "POST", `repos/${REPO}/issues/${number(args[0])}/comments`, "-F", "body=@-"], text()).html_url);
else fail(USAGE);
