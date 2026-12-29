/** Runs the Python reader (browser.py) in the visitor's browser. Every message is one call, answered with JSON text.
 * scripts/browser-files.mjs puts this file next to Python and the packages it needs. */

import { loadPyodide } from "./pyodide.mjs";

const here = new URL("./", import.meta.url).href;
const get = async (name) => {
  const response = await fetch(here + name);
  if (!response.ok) throw new Error(`${name}: ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
};

let python, reader;
async function start() {
  const [loaded, wheels, code] = await Promise.all([
    loadPyodide({ indexURL: here }),
    Promise.all(["pdfplumber.whl", "pdfminer.whl"].map(get)),
    Promise.all(["browser.py", "check.py", "common.py", "extract.py", "split.py"].map(async (name) => [name, await get(name)])),
  ]);
  python = loaded;
  await python.loadPackage(["cryptography", "charset-normalizer"], { messageCallback() {} });
  for (const wheel of wheels) python.unpackArchive(wheel, "wheel");
  for (const [name, text] of code) python.FS.writeFile(name, text);
  reader = python.pyimport("browser");
}
const started = start();
started.catch(() => {}); // reported with the first call

self.onmessage = async ({ data: { id, call, args, file } }) => {
  try {
    await started;
    if (file) python.FS.writeFile("/tmp/sheet.pdf", new Uint8Array(file));
    self.postMessage({ id, result: call ? reader[call](...args) : "" });
  } catch (error) {
    self.postMessage({ id, error: String(error?.message ?? error).slice(-600) });
  }
};
