#!/usr/bin/env node
// Runs one check and prints only the result and the failures. The full output goes to a log file.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const VITEST = {
    unit: "vitest.dal-unit.config.ts",
    integration: "vitest.dal-integration.config.ts",
    components: "vitest.frontend.config.ts",
};
const COMMANDS = {
    lint: ["npx", "eslint", "src", "tests"],
    types: ["npx", "tsc", "--noEmit"],
    build: ["npm", "run", "build:test"],
};
const PORT = 3021;
const MAX_FAILURES = 15;
const MAX_LINES = 14;

const [suite, ...args] = process.argv.slice(2);
if (!(suite in VITEST) && !(suite in COMMANDS) && suite !== "e2e") {
    console.error("Usage: run.mjs <unit|integration|components|e2e|lint|types|build> [file filters or runner options]");
    process.exit(2);
}

const logDir = path.resolve("node_modules/.cache/agent-logs");
fs.mkdirSync(logDir, { recursive: true });
const logFile = path.join(logDir, `${suite}.log`);

// eslint-disable-next-line no-control-regex
const strip = (text) => String(text).replace(/\u001b\[[0-9;]*m/g, "");
// Without stack lines of libraries
const cut = (text, lines) => strip(text).trim().split("\n")
    .filter((line) => !/^\s+at .*(node_modules|<anonymous>|node:internal)/.test(line))
    .slice(0, lines).join("\n");

function run(command, env = {}) {
    const fd = fs.openSync(logFile, "w");
    const result = spawnSync(command[0], command.slice(1), {
        stdio: ["ignore", fd, fd],
        env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: undefined, ...env },
    });
    fs.closeSync(fd);
    return result.status ?? 1;
}

function finish(status, summary) {
    console.log(`${status === 0 ? "PASS" : "FAIL"} ${suite}${summary ? `: ${summary}` : ""}`);
    if (status !== 0) console.log(`full log: ${path.relative(process.cwd(), logFile)}`);
    process.exit(status === 0 ? 0 : 1);
}

/** The check did not start, so there is no log. */
function refuse(reason) {
    console.log(`NOT RUN ${suite}: ${reason}`);
    process.exit(1);
}

function printLogTail(lines = 40) {
    console.log(strip(fs.readFileSync(logFile, "utf8")).trimEnd().split("\n").slice(-lines).join("\n"));
}

function runVitest() {
    const jsonFile = path.join(logDir, `${suite}.json`);
    fs.rmSync(jsonFile, { force: true });
    const status = run([
        "npx", "vitest", "run", "--config", VITEST[suite],
        "--reporter=default", "--reporter=json", `--outputFile.json=${jsonFile}`, ...args,
    ]);
    if (!fs.existsSync(jsonFile)) {
        printLogTail();
        finish(1, "the runner did not produce a result");
    }
    const report = JSON.parse(fs.readFileSync(jsonFile, "utf8"));
    const failures = [];
    for (const file of report.testResults) {
        const name = path.relative(process.cwd(), file.name);
        const failed = file.assertionResults.filter((test) => test.status === "failed");
        for (const test of failed) {
            failures.push(`${name} > ${test.fullName}\n${cut(test.failureMessages.join("\n"), MAX_LINES)}`);
        }
        if (file.status === "failed" && !failed.length) failures.push(`${name}\n${cut(file.message, MAX_LINES)}`);
    }
    for (const failure of failures.slice(0, MAX_FAILURES)) console.log(`--- ${failure}`);
    if (failures.length > MAX_FAILURES) console.log(`... and ${failures.length - MAX_FAILURES} more failures`);
    if (status !== 0 && !failures.length) printLogTail();
    // Tests filtered out with -t count as total, but did not run
    const notRun = report.numTotalTests - report.numPassedTests - report.numFailedTests;
    if (status === 0 && report.numPassedTests === 0) finish(1, "no test ran, check the filter");
    finish(status, `${report.numPassedTests} passed, ${report.numFailedTests} failed, ${notRun} not run`);
}

/** Folder of the process that listens on the app port: null = port free, "unknown" = not readable. */
function serverFolder() {
    const { stdout } = spawnSync("ss", ["-ltnpH", `sport = :${PORT}`], { encoding: "utf8" });
    if (!stdout?.trim()) return null;
    const pid = stdout.match(/pid=(\d+)/)?.[1];
    try {
        return fs.realpathSync(`/proc/${pid}/cwd`);
    } catch {
        return "unknown";
    }
}

function newestChange(target) {
    if (!fs.existsSync(target)) return 0;
    const stat = fs.statSync(target);
    if (!stat.isDirectory()) return stat.mtimeMs;
    return Math.max(0, ...fs.readdirSync(target)
        .filter((entry) => !/\.test\.|__snapshots__/.test(entry))
        .map((entry) => newestChange(path.join(target, entry))));
}

function runE2e() {
    const folder = serverFolder();
    // Playwright would reuse it: another folder, a dev server or a build from before the last change
    if (folder) {
        refuse(`port ${PORT} is already used by a server (folder: ${folder}). Playwright must start its own to test the current build. Stop it first`);
    }
    const buildTime = fs.existsSync("build/BUILD_ID") ? fs.statSync("build/BUILD_ID").mtimeMs : 0;
    const sources = ["src", "public/locales", "prisma/schema.prisma", "next.config.js", "package-lock.json"];
    if (buildTime < Math.max(...sources.map(newestChange))) {
        refuse("the build is missing or older than the source code. Run the build check first");
    }
    fs.rmSync("playwright-report/json/report.json", { force: true });
    const status = run(["npx", "playwright", "test", ...args], { PLAYWRIGHT_HTML_OPEN: "never" });
    if (!fs.existsSync("playwright-report/json/report.json")) {
        printLogTail();
        finish(1, "the runner did not produce a result");
    }
    if (status !== 0) {
        const script = path.resolve(import.meta.dirname, "../../playwright-results/scripts/failures.js");
        const { stdout } = spawnSync("node", [script], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
        console.log(stdout.split("\n---\n").slice(0, MAX_FAILURES + 1).join("\n---\n").trim());
    }
    const { stats } = JSON.parse(fs.readFileSync("playwright-report/json/report.json", "utf8"));
    if (status === 0 && !stats.expected && !stats.flaky) finish(1, "no test ran, check the filter");
    finish(status, `${stats.expected} passed, ${stats.unexpected} failed, ${stats.flaky} flaky, ${stats.skipped} skipped`);
}

if (suite === "e2e") runE2e();
else if (suite in VITEST) runVitest();
else {
    // For lint, file arguments replace the default folders
    const command = suite === "lint" && args.length ? ["npx", "eslint", ...args] : [...COMMANDS[suite], ...args];
    const status = run(command);
    if (status !== 0) printLogTail(60);
    finish(status);
}
