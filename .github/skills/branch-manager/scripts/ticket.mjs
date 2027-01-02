#!/usr/bin/env node
// Usage: ticket.mjs show <ticket> | update <ticket> [new title]   (update: new description from stdin)
import { spawnSync } from "node:child_process";
import fs from "node:fs";

const REPO = "tn02103/uniformAdministrationApp";

function fail(message) {
    console.error(message);
    process.exit(1);
}

function api(args, input) {
    const result = spawnSync("gh", ["api", ...args], { encoding: "utf8", input, maxBuffer: 64 * 1024 * 1024 });
    if (result.status !== 0) fail((result.stderr || result.stdout).trim());
    return JSON.parse(result.stdout);
}

const [command, ticket, title] = process.argv.slice(2);
if (!["show", "update"].includes(command) || !/^\d+$/.test(ticket ?? "")) fail("Usage: ticket.mjs show <ticket> | update <ticket> [new title]");

if (command === "update") {
    const body = fs.readFileSync(0, "utf8").trim();
    if (!body) fail("The description on stdin is empty.");
    console.log(api(["-X", "PATCH", `repos/${REPO}/issues/${ticket}`, "--input", "-"], JSON.stringify(title ? { body, title } : { body })).html_url);
} else {
    const [owner, name] = REPO.split("/");
    const issue = api(["graphql", "-F", `number=${ticket}`, "-f", `query=query($number: Int!) {
        repository(owner: "${owner}", name: "${name}") { issue(number: $number) {
            title state body author { login } issueType { name } labels(first: 10) { nodes { name } }
            parent { number title } subIssues(first: 50) { nodes { number title state } }
            closedByPullRequestsReferences(first: 10, includeClosedPrs: true) { nodes { number title state } }
            comments(last: 50) { nodes { author { login } authorAssociation createdAt body } } } } }`]).data.repository.issue;
    const list = (label, nodes) => nodes.length && console.log(`${label}:\n${nodes.map((n) => `  #${n.number} ${n.state} ${n.title}`).join("\n")}`);
    console.log(`#${ticket} ${issue.title}\n${issue.state}, type: ${issue.issueType?.name ?? "none"}, labels: ${issue.labels.nodes.map((l) => l.name).join(", ") || "none"}, by ${issue.author?.login}`);
    if (issue.parent) console.log(`parent: #${issue.parent.number} ${issue.parent.title}`);
    list("sub-issues", issue.subIssues.nodes);
    // GitHub links only PRs against the default branch. Find open ones against an epic or release branch too
    const linked = issue.closedByPullRequestsReferences.nodes;
    const closes = (body) => [...(body ?? "").matchAll(/\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s+#(\d+)/gi)]
        .some((match) => match[1] === ticket);
    const open = api([`repos/${REPO}/pulls?state=open&per_page=100`])
        .filter((pr) => pr.head.ref.includes(`/#${ticket}-`) || closes(pr.body))
        .filter((pr) => !linked.some((other) => other.number === pr.number))
        .map((pr) => ({ number: pr.number, title: pr.title, state: "OPEN" }));
    list("pull requests", [...linked, ...open]);
    console.log(`\n${issue.body}`);
    if (issue.comments.nodes.length) console.log("\n== Comments");
    for (const c of issue.comments.nodes) console.log(`[${c.author?.login ?? "ghost"} (${c.authorAssociation.toLowerCase()}), ${c.createdAt.slice(0, 10)}] ${c.body}`);
}
