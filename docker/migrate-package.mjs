// Writes the package.json for the migrate tools in the Docker image (/app/migrate) to stdout.
// Versions are taken from the app's package-lock.json, so they never drift from the app.
//
// Usage: node docker/migrate-package.mjs <project-root>
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = process.argv[2] ?? ".";
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const lock = JSON.parse(readFileSync(join(root, "package-lock.json"), "utf8"));

// prisma: CLI for migrate/reset/seed. bcrypt: native module, kept external in the seed bundle.
const dependencies = Object.fromEntries(
    ["prisma", "bcrypt"].map((name) => {
        const version = lock.packages[`node_modules/${name}`]?.version;
        if (!version) throw new Error(`${name} not found in package-lock.json`);
        return [name, version];
    })
);

process.stdout.write(JSON.stringify({
    name: `${pkg.name}-migrate`,
    version: pkg.version,
    private: true,
    type: "module",
    dependencies,
    allowScripts: pkg.allowScripts,
    overrides: pkg.overrides,
}, null, 4) + "\n");
