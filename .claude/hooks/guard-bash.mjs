#!/usr/bin/env node
// PreToolUse hook for Bash. Blocks pushes to protected branches and database resets outside this computer.
// It is a safety net against mistakes, not a security boundary.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { parseEnv } from "node:util";

const PROTECTED = /^(main|develop|release|releases\/.*)$/;
const LOCAL_HOSTS = ["localhost", "127.0.0.1", "[::1]"];

function deny(reason) {
    console.error(reason);
    process.exit(2);
}

const unquote = (word) => word.replace(/^(['"])(.*)\1$/, "$2");
const words = (part) => (part.match(/(?:[^\s'"]|'[^']*'|"[^"]*")+/g) ?? []).map(unquote);

function currentBranch(cwd) {
    try {
        return execFileSync("git", ["branch", "--show-current"], { cwd, encoding: "utf8" }).trim();
    } catch {
        return "";
    }
}

function checkPush(tokens, cwd) {
    const git = tokens.findIndex((token) => token === "git" || token.endsWith("/git"));
    if (git === -1) return;
    let i = git + 1;
    while (tokens[i]?.startsWith("-")) {
        if (tokens[i] === "-C") cwd = path.resolve(cwd, tokens[i + 1] ?? ".");
        i += ["-C", "-c", "--git-dir", "--work-tree"].includes(tokens[i]) ? 2 : 1;
    }
    if (tokens[i] !== "push") return;

    const args = tokens.slice(i + 1).filter((token) => !/^\d*[<>]/.test(token));
    if (args.some((arg) => arg === "--all" || arg === "--mirror")) {
        deny("Blocked: this would also push protected branches. Push only the feature branch.");
    }
    const [, ...refs] = args.filter((arg) => !arg.startsWith("-"));
    const targets = refs.length ? refs : ["HEAD"];
    for (const ref of targets) {
        let target = ref.replace(/^\+/, "").split(":").pop().replace(/^refs\/heads\//, "");
        if (target === "HEAD" || target === "@") target = currentBranch(cwd);
        if (PROTECTED.test(target)) {
            deny(`Blocked: "${target}" is a protected branch. Push a feature branch and open a pull request.`);
        }
    }
}

function checkReset(part, tokens, cwd) {
    const resets = /\bprisma\b.*\bmigrate\s+reset\b/.test(part)
        || /\bprisma\b.*\bdb\s+push\b.*(--force-reset|--accept-data-loss)/.test(part)
        || /\bnpm\b.*\bdb:reset\b/.test(part);
    if (!resets) return;

    const inline = tokens.find((token) => token.startsWith("DATABASE_URL="));
    let url = inline ? unquote(inline.slice("DATABASE_URL=".length)) : process.env.DATABASE_URL;
    const envFile = path.join(cwd, ".env");
    if (!url && fs.existsSync(envFile)) url = parseEnv(fs.readFileSync(envFile, "utf8")).DATABASE_URL;
    let host;
    try {
        host = new URL(url).hostname;
    } catch {
        deny("Blocked: the database of this reset could not be determined.");
    }
    if (!LOCAL_HOSTS.includes(host)) deny(`Blocked: DATABASE_URL points to "${host}". Only a local database may be reset.`);
}

const input = JSON.parse(fs.readFileSync(0, "utf8"));
let cwd = input.cwd ?? process.cwd();
// Text in heredocs (commit messages, PR bodies) is no command
const command = (input.tool_input?.command ?? "")
    .replace(/<<-?\s*(['"]?)(\w+)\1([^\n]*)\n[\s\S]*?\n\s*\2(?=\s|\)|$)/g, "$3")
    .replace(/\\\n/g, " ");
const parts = command.match(/(?:[^;&|\n'"]|'[^']*'|"[^"]*"|[<>]&|&>)+/g) ?? [];

for (const part of parts) {
    const tokens = words(part.trim().replace(/^[({\s]+/, "").replace(/[)}\s]+$/, ""));
    if (tokens[0] === "cd" && tokens[1]) cwd = path.resolve(cwd, tokens[1]);
    // Only the start of a command counts, so that texts like `git commit -m "git push"` stay allowed
    const start = tokens.findIndex((token) => !/^\w+=/.test(token) && !["env", "command", "sudo", "time"].includes(token));
    if (start === -1) continue;
    if (/(^|\/)git$/.test(tokens[start])) checkPush(tokens.slice(start), cwd);
    if (/^(npx|npm|pnpm|yarn|prisma|.*\/prisma)$/.test(tokens[start])) checkReset(part, tokens, cwd);
}
