// Collects what a visitor's browser needs, in public/. npm runs this after an install, and before dev and build.
// - pdfjs/: fonts and decoders the PDF viewer loads while it runs
// - reader/<version>/: Python as WebAssembly, and the reader from prep/. The version is made from the files, so browsers can keep them.
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const at = (...parts) => path.join(root, ...parts);

mkdirSync(at("public", "pdfjs"), { recursive: true });
for (const dir of ["cmaps", "standard_fonts", "wasm", "iccs"]) cpSync(at("node_modules", "pdfjs-dist", dir), at("public", "pdfjs", dir), { recursive: true });

const pyodide = at("node_modules", "pyodide");
const lock = JSON.parse(readFileSync(path.join(pyodide, "pyodide-lock.json"), "utf8"));
const { version } = JSON.parse(readFileSync(path.join(pyodide, "package.json"), "utf8"));

// The same versions as in prep/uv.lock. A file with another checksum is refused.
const pypi = (folder, file, sha256, as) => ({ url: `https://files.pythonhosted.org/packages/${folder}/${file}`, sha256, as });
const WHEELS = [
  pypi("25/27/0b40cb094fe566445fef76ff5c458b63031baf17c246b40b116d472ce2ac", "pdfplumber-0.11.11-py3-none-any.whl", "81fd7c493ac69a0645a68da49320e4e2cace05d99824439accc7b5b3d955f3bc", "pdfplumber.whl"),
  pypi("20/8b/28c4eaec9d6b036a52cb44720408f26b1a143ca9bce76cc19e8f5de00ab4", "pdfminer_six-20260107-py3-none-any.whl", "366585ba97e80dffa8f00cebe303d2f381884d8637af4ce422f1df3ef38111a9", "pdfminer.whl"),
];
const needed = new Set();
const need = (name) => { if (needed.has(name)) return; needed.add(name); lock.packages[name].depends.forEach(need); };
["cryptography", "charset-normalizer"].forEach(need);
for (const name of needed) {
  const { file_name, sha256 } = lock.packages[name];
  WHEELS.push({ url: `https://cdn.jsdelivr.net/pyodide/v${version}/full/${file_name}`, sha256, as: file_name });
}

const sha = (data) => createHash("sha256").update(data).digest("hex");
const cache = at("node_modules", ".cache", "reader");
mkdirSync(cache, { recursive: true });
async function download({ url, sha256, as }) {
  const kept = path.join(cache, sha256);
  if (existsSync(kept)) { const data = readFileSync(kept); if (sha(data) === sha256) return [as, data]; }
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  const data = Buffer.from(await response.arrayBuffer());
  if (sha(data) !== sha256) throw new Error(`${url} is not the expected file.`);
  writeFileSync(kept, data);
  return [as, data];
}

const files = [
  ...await Promise.all(WHEELS.map(download)),
  ...["pyodide.mjs", "pyodide.asm.mjs", "pyodide.asm.wasm", "python_stdlib.zip", "pyodide-lock.json"].map((name) => [name, readFileSync(path.join(pyodide, name))]),
  ...["browser.py", "check.py", "common.py", "extract.py", "split.py", "worker.mjs"].map((name) => [name, readFileSync(at("prep", name))]),
];
const name = sha(files.map(([as, data]) => `${as} ${sha(data)}`).join("\n")).slice(0, 12);
const out = at("public", "reader");
if (!existsSync(path.join(out, name))) {
  const building = path.join(out, `${name}.new`);
  rmSync(building, { recursive: true, force: true });
  mkdirSync(building, { recursive: true });
  for (const [as, data] of files) writeFileSync(path.join(building, as), data);
  renameSync(building, path.join(out, name));
}
writeFileSync(path.join(out, "version.json"), JSON.stringify({ base: `/reader/${name}/` }));
for (const old of readdirSync(out)) if (old !== name && old !== "version.json") rmSync(path.join(out, old), { recursive: true });
