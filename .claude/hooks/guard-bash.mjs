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

function branchExists(name, cwd) {
    return ["refs/heads/", "refs/remotes/origin/"].some((prefix) => {
        try {
            execFileSync("git", ["rev-parse", "--verify", "--quiet", prefix + name], { cwd, stdio: "ignore" });
            return true;
        } catch {
            return false;
        }
    });
}

/** Checks a git command. Returns the branch after it, if the command switches the branch. */
function checkGit(tokens, cwd, switchedTo) {
    let i = 1;
    while (tokens[i]?.startsWith("-")) {
        if (tokens[i] === "-C") cwd = path.resolve(cwd, tokens[i + 1] ?? ".");
        i += ["-C", "-c", "--git-dir", "--work-tree"].includes(tokens[i]) ? 2 : 1;
    }
    if (tokens[i] === "switch" || tokens[i] === "checkout") {
        const rest = tokens.slice(i + 1);
        const create = rest.findIndex((token) => ["-c", "-C", "-b", "-B", "--create"].includes(token));
        if (create !== -1) return rest[create + 1];
        const name = rest.includes("--") ? undefined : rest.find((token) => !token.startsWith("-"));
        // `git checkout <file>` does not switch
        return name && (tokens[i] === "switch" || branchExists(name, cwd)) ? name : switchedTo;
    }
    if (tokens[i] !== "push") return switchedTo;

    const args = tokens.slice(i + 1).filter((token) => !/^\d*[<>]/.test(token));
    if (args.some((arg) => arg === "--all" || arg === "--mirror")) {
        deny("Blocked: this would also push protected branches. Push only the feature branch.");
    }
    const [, ...refs] = args.filter((arg) => !arg.startsWith("-"));
    const targets = refs.length ? refs : ["HEAD"];
    for (const ref of targets) {
        let target = ref.replace(/^\+/, "").split(":").pop().replace(/^refs\/heads\//, "");
        // A variable or $(git branch --show-current) is most likely the current branch
        if (target === "HEAD" || target === "@" || /[$`]/.test(target)) target = switchedTo ?? currentBranch(cwd);
        if (PROTECTED.test(target)) {
            deny(`Blocked: "${target}" is a protected branch. Push a feature branch and open a pull request.`);
        }
    }
    return switchedTo;
}

function checkReset(part, tokens, cwd, command) {
    const resets = /\bprisma\b.*\bmigrate\s+reset\b/.test(part)
        || /\bprisma\b.*\bdb\s+push\b.*(--force-reset|--accept-data-loss)/.test(part)
        || /\bnpm\b.*\bdb:reset\b/.test(part);
    if (!resets) return;

    if (/\bexport\s+DATABASE_URL\b|(^|[;&|\n]\s*)(source|\.)\s|--env-file|\bdotenv\b/.test(command)) {
        deny("Blocked: this command changes the environment, so the database of the reset is unclear. Run the reset on its own.");
    }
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

// Words that can stand before the real command
const PREFIX = /^(\w+=.*|env|command|sudo|time|nohup|timeout|if|then|else|do|while|!|\d+[smh]?|-\S+)$/;

function checkCommand(raw, startFolder) {
    let cwd = startFolder;
    let switchedTo;
    // Text in heredocs (commit messages, PR bodies) is no command
    const command = raw
        .replace(/<<-?\s*(['"]?)(\w+)\1([^\n]*)\n[\s\S]*?\n\s*\2(?=\s|\)|$)/g, "$3")
        .replace(/\\\n/g, " ");
    const parts = command.match(/(?:[^;&|\n'"]|'[^']*'|"[^"]*"|[<>]&|&>)+/g) ?? [];

    for (const part of parts) {
        const tokens = words(part.trim().replace(/^[({\s]+/, "").replace(/(?<!\$\([^)]*)[)}\s]+$/, ""));
        // Only the start of a command counts, so that texts like `git commit -m "git push"` stay allowed
        const start = tokens.findIndex((token) => !PREFIX.test(token));
        if (start === -1) continue;
        const call = tokens.slice(start);
        if (call[0] === "cd" && call[1]) {
            cwd = path.resolve(cwd, call[1]);
            switchedTo = undefined;
        } else if (/(^|\/)git$/.test(call[0])) {
            switchedTo = checkGit(call, cwd, switchedTo);
        } else if (/(^|\/)(ba|z)?sh$/.test(call[0])) {
            const script = call.findIndex((token) => /^-\w*c$/.test(token));
            if (script !== -1) checkCommand(call[script + 1] ?? "", cwd);
        } else if (/^(npx|npm|pnpm|yarn|prisma|.*\/prisma)$/.test(call[0])) {
            checkReset(part, tokens, cwd, command);
        }
    }
}

const input = JSON.parse(fs.readFileSync(0, "utf8"));
checkCommand(input.tool_input?.command ?? "", input.cwd ?? process.cwd());
