import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";

// what dist carries besides the bundles: the shared host v2 test vectors, and the licences
// of the code bundled into dist/crypto.js, whose headers the bundler does not all keep

const root = new URL("../", import.meta.url);
const dist = new URL("dist/", root);

await mkdir(new URL("test-vectors/", dist), { recursive: true });
await copyFile(
  new URL("test-vectors/host-v2.json", root),
  new URL("test-vectors/host-v2.json", dist),
);

const bundled = ["@noble/ciphers", "@noble/hashes", "fflate"];
const sections = await Promise.all(
  bundled.map(async (name) => {
    // devDependencies, so pnpm links each one at the top of node_modules
    const dir = new URL(`node_modules/${name}/`, root);
    const { version } = JSON.parse(await readFile(new URL("package.json", dir), "utf8"));
    const licence = await readFile(new URL("LICENSE", dir), "utf8");
    return `## ${name} ${version}\n\n${licence.trim()}\n`;
  }),
);
await writeFile(
  new URL("THIRD-PARTY-LICENSES.md", dist),
  `# Third-party licences\n\ndist/crypto.js bundles the following.\n\n${sections.join("\n")}`,
);
