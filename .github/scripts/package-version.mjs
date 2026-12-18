#!/usr/bin/env node
// Reads and writes the app version in package.json and package-lock.json, keeping their formatting.
// Used by the release workflows (.github/workflows/release-*.yml).
//
//   node package-version.mjs get [file]               prints the version (default file: package.json)
//   node package-version.mjs set <version> [dir]      sets the version in <dir>/package.json and <dir>/package-lock.json
//   node package-version.mjs set-file <version> <file> sets the version in one package.json or package-lock.json
//   node package-version.mjs normalize <file>         replaces the version fields with a placeholder, in place;
//                                                     used to check that two branches differ only in their version
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const PLACEHOLDER = "0.0.0-version-placeholder";

function read(file) {
    const text = readFileSync(file, "utf8");
    return { text, json: JSON.parse(text) };
}

// Replaces only the version fields in the text, so the rest of the file (including odd formatting) stays as it is.
// package-lock.json repeats the version of the root package in packages[""].
function setVersion(file, version) {
    const { text, json } = read(file);
    const indent = text.match(/^\{\r?\n([ \t]+)"/)?.[1] ?? "  ";
    const field = (level, value) =>
        new RegExp(`^(${indent.repeat(level)}"version"\\s*:\\s*)${JSON.stringify(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "m");
    let result = text.replace(field(1, json.version), `$1${JSON.stringify(version)}`);
    if (json.packages?.[""]?.version !== undefined) {
        result = result.replace(field(3, json.packages[""].version), `$1${JSON.stringify(version)}`);
    }

    // Check the result: exactly the version fields changed, nothing else.
    const expected = structuredClone(json);
    expected.version = version;
    if (expected.packages?.[""]?.version !== undefined) expected.packages[""].version = version;
    if (JSON.stringify(JSON.parse(result)) !== JSON.stringify(expected)) {
        throw new Error(`${file}: could not set the version to ${version}; unexpected format`);
    }
    writeFileSync(file, result);
}

const [command, ...args] = process.argv.slice(2);
switch (command) {
    case "get":
        console.log(read(args[0] ?? "package.json").json.version);
        break;
    case "set": {
        const [version, dir = "."] = args;
        if (!version) throw new Error("set: version is required");
        setVersion(join(dir, "package.json"), version);
        if (existsSync(join(dir, "package-lock.json"))) setVersion(join(dir, "package-lock.json"), version);
        break;
    }
    case "set-file":
        if (!args[0] || !args[1]) throw new Error("set-file: version and file are required");
        setVersion(args[1], args[0]);
        break;
    case "normalize":
        if (!args[0]) throw new Error("normalize: file is required");
        setVersion(args[0], PLACEHOLDER);
        break;
    default:
        console.error("usage: package-version.mjs get [file] | set <version> [dir] | set-file <version> <file> | normalize <file>");
        process.exit(2);
}
