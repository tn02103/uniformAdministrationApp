#!/usr/bin/env node
// Pull request helper with short output. Texts are read from stdin.
import { spawnSync } from "node:child_process";
import fs from "node:fs";

const REPO = "tn02103/uniformAdministrationApp";
const USAGE = `Usage: pr.mjs <command>
  push                       push the current branch (never forced, never a protected branch)
  create <base> <title>      open a PR for the current branch, body from stdin
  show <pr>                  state, description and open comments
  body <pr>                  replace the description, text from stdin
  reply <pr> <comment-id>    answer a review comment, text from stdin
  comment <pr>               general comment, text from stdin
  failures <pr>              relevant log lines of the failed checks`;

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

function show(pr) {
    const [owner, name] = REPO.split("/");
    const data = api(["graphql", "-F", `number=${pr}`, "-f", `query=query($number: Int!) {
        repository(owner: "${owner}", name: "${name}") { pullRequest(number: $number) {
            title state mergeable baseRefName headRefName isCrossRepository body author { login }
            closingIssuesReferences(first: 5) { nodes { number } }
            reviews(last: 30) { nodes { author { login } authorAssociation state body } }
            comments(last: 30) { nodes { author { login } authorAssociation body } }
            reviewThreads(first: 100) { totalCount nodes { isResolved isOutdated path line originalLine
                comments(first: 30) { nodes { databaseId author { login } authorAssociation body } } } } } } }`]).data.repository.pullRequest;
    if (!data) fail(`PR #${pr} not found.`);

    const by = (item) => `${item.author?.login ?? "ghost"} (${item.authorAssociation.toLowerCase()})`;
    console.log(`#${pr} ${data.title}\n${data.state}, ${data.mergeable}, ${data.headRefName}${data.isCrossRepository ? " (fork)" : ""} -> ${data.baseRefName}, by ${data.author?.login}`);
    console.log(`tickets: ${data.closingIssuesReferences.nodes.map((issue) => `#${issue.number}`).join(", ") || "none"}\n\n== Description\n${data.body}`);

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

function failures(pr) {
    const { head } = api([`repos/${REPO}/pulls/${pr}`]);
    const runs = api([`repos/${REPO}/commits/${head.sha}/check-runs?per_page=100`]).check_runs;
    const running = runs.filter((check) => check.status !== "completed").map((check) => check.name);
    const failed = runs.filter((check) => ["failure", "timed_out"].includes(check.conclusion));
    console.log(`commit ${head.sha.slice(0, 8)}: ${failed.length} failed, ${running.length} running${running.length ? ` (${running.join(", ")})` : ""}`);
    for (const check of failed) {
        console.log(`\n== ${check.name}\n${check.html_url}`);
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

const [command, ...args] = process.argv.slice(2);
if (command === "push") push();
else if (command === "create") {
    if (args.length !== 2) fail(USAGE);
    console.log(gh(["pr", "create", "--base", args[0], "--head", currentBranch(), "--title", args[1], "--body-file", "-"], text()).split("\n").pop());
} else if (command === "show") show(number(args[0]));
else if (command === "failures") failures(number(args[0]));
else if (command === "body") console.log(api(["-X", "PATCH", `repos/${REPO}/pulls/${number(args[0])}`, "-F", "body=@-"], text()).html_url);
else if (command === "reply") console.log(api(["-X", "POST", `repos/${REPO}/pulls/${number(args[0])}/comments/${number(args[1])}/replies`, "-F", "body=@-"], text()).html_url);
else if (command === "comment") console.log(api(["-X", "POST", `repos/${REPO}/issues/${number(args[0])}/comments`, "-F", "body=@-"], text()).html_url);
else fail(USAGE);
