#!/usr/bin/env node
// Lists known vulnerabilities of the lockfile, one block per package: severity, affected versions, who needs it.
import { spawnSync } from "node:child_process";
import fs from "node:fs";

const { stdout } = spawnSync("npm", ["audit", "--json", "--package-lock-only"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
const report = JSON.parse(stdout || "{}");
if (!report.vulnerabilities) {
    console.error(report.message ?? "npm audit returned no result.");
    process.exit(1);
}

const { packages } = JSON.parse(fs.readFileSync("package-lock.json", "utf8"));
const nameOf = (path) => path.split("node_modules/").pop();
const overrides = JSON.stringify(JSON.parse(fs.readFileSync("package.json", "utf8")).overrides ?? {});

/** Packages that depend on a name, with the range they ask for. */
function dependents(name) {
    return Object.entries(packages).flatMap(([path, info]) => {
        const range = { ...info.devDependencies, ...info.optionalDependencies, ...info.dependencies }[name];
        return range ? [`${path ? nameOf(path) : "package.json"} (${range})`] : [];
    });
}

const order = ["critical", "high", "moderate", "low", "info"];
const affected = Object.values(report.vulnerabilities)
    .map((entry) => ({ ...entry, advisories: entry.via.filter((via) => typeof via === "object") }))
    // Entries without an advisory are only affected through another package of the list
    .filter((entry) => entry.advisories.length)
    .sort((a, b) => order.indexOf(a.severity) - order.indexOf(b.severity));

console.log(`${affected.length} vulnerable packages`);
for (const entry of affected) {
    const installed = entry.nodes.map((path) => `${packages[path]?.version}${packages[path]?.dev ? " (dev only)" : ""}`);
    console.log(`\n${entry.name}: ${entry.severity}, installed ${[...new Set(installed)].join(", ")}`);
    console.log(`  needed by: ${[...new Set(dependents(entry.name))].join(", ")}`);
    if (overrides.includes(`"${entry.name}"`)) console.log("  has an entry in overrides");
    for (const via of entry.advisories) console.log(`  ${via.severity} ${via.url.split("/").pop()} affects ${via.range}: ${via.title}`);
}
