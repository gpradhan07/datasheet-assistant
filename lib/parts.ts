/** The list of known chips, and guesses at where a maker keeps a datasheet. */

import { readFileSync } from "node:fs";
import path from "node:path";
import type { Part } from "./types";

type Index = { urls: string[]; parts: [name: string, package_: string, description: string, url: number][] };
type Known = Part & { key: string };

const plain = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");

let known: Known[] | undefined;
function all(): Known[] {
  if (!known) {
    const { urls, parts } = JSON.parse(readFileSync(path.join(/*turbopackIgnore: true*/ process.cwd(), "parts.json"), "utf8")) as Index;
    known = parts.map(([name, pack, description, url]) => ({ name, package: pack, description, url: urls[url], key: plain(name) }));
  }
  return known;
}

/** Best matches first: the exact name, then names that start with the text, then names that contain it. */
export function searchParts(text: string, limit = 7): Part[] {
  const wanted = plain(text);
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  if (wanted.length < 2) return [];
  const scored: [number, Known][] = [];
  for (const part of all()) {
    // In KiCad an x stands for any letter: STM32F411CEUx.
    const at = part.key.indexOf(wanted);
    let score = 0;
    if (part.key === wanted) score = 1000;
    else if (at === 0) score = 500 - part.key.length;
    else if (at > 0) score = 300 - at - part.key.length;
    else if (wanted.startsWith(part.key) && part.key.length >= 5) score = 200 + part.key.length; // LM358DR for LM358
    else if (words.length && words.every((w) => part.description.toLowerCase().includes(w))) score = 50 - part.key.length / 10;
    if (score > 0) scored.push([score, part]);
  }
  scored.sort((a, b) => b[0] - a[0] || a[1].key.localeCompare(b[1].key));
  // Versions of one chip share a datasheet. Show it once.
  const seen = new Set<string>();
  const out: Part[] = [];
  for (const [, { key: _, ...part }] of scored) {
    if (seen.has(part.url)) continue;
    seen.add(part.url);
    out.push(part);
    if (out.length === limit) break;
  }
  return out;
}

/** How many chips are in the list, for the start page. Rounded down, so the number is never too high. */
export function partCounts(): { label: string; count: number }[] {
  const round = (n: number) => Math.floor(n / 100) * 100;
  const kind = (words: RegExp) => round(all().filter((p) => words.test(p.description)).length);
  return [
    { label: "chips and parts", count: Math.floor(all().length / 1000) * 1000 },
    { label: "power chips", count: kind(/regulator|\bldo\b|buck|boost|converter|charger|step-?(down|up)|power supply|pmic/i) },
    { label: "microcontrollers", count: kind(/\bmcu\b|microcontroller|cortex|\bavr\b|risc-v/i) },
    { label: "sensors", count: kind(/sensor|accelerometer|gyro|magnetometer|thermometer|\bhall\b/i) },
  ];
}

export const partFor = (url: string): Part | undefined => all().find((p) => p.url === url);

const MAKERS: [host: string, maker: string][] = [
  ["ti.com", "Texas Instruments"], ["st.com", "STMicroelectronics"], ["analog.com", "Analog Devices"], ["maximintegrated.com", "Analog Devices"],
  ["microchip.com", "Microchip"], ["atmel.com", "Microchip"], ["infineon.com", "Infineon"], ["onsemi.com", "onsemi"], ["nxp.com", "NXP"],
  ["nexperia.com", "Nexperia"], ["diodes.com", "Diodes Incorporated"], ["vishay.com", "Vishay"], ["espressif.com", "Espressif"],
  ["raspberrypi.com", "Raspberry Pi"], ["raspberrypi.org", "Raspberry Pi"], ["bosch-sensortec.com", "Bosch Sensortec"], ["nordicsemi.com", "Nordic Semiconductor"],
  ["renesas.com", "Renesas"], ["intersil.com", "Renesas"], ["silabs.com", "Silicon Labs"], ["wolfspeed.com", "Wolfspeed"], ["toshiba.semicon-storage.com", "Toshiba"],
  ["minicircuits.com", "Mini-Circuits"], ["allegromicro.com", "Allegro MicroSystems"], ["littelfuse.com", "Littelfuse"], ["akm.com", "AKM"], ["winbond.com", "Winbond"],
  ["sensirion.com", "Sensirion"], ["melexis.com", "Melexis"], ["monolithicpower.com", "Monolithic Power Systems"], ["latticesemi.com", "Lattice"],
];

export function makerOf(url: string): string {
  const host = new URL(url).hostname.replace(/^www\./, "");
  return MAKERS.find(([h]) => host === h || host.endsWith(`.${h}`))?.[1] ?? host;
}

/** Links to try for a part that is not in the list. These makers name the file after the part. */
export function guesses(name: string): string[] {
  const lower = encodeURIComponent(name.toLowerCase());
  const upper = encodeURIComponent(name.toUpperCase());
  const family = lower.replace(/(?<=\d)[a-z]+\d?$/, ""); // lm358dr -> lm358
  return [...new Set([
    `https://www.ti.com/lit/ds/symlink/${lower}.pdf`,
    `https://www.st.com/resource/en/datasheet/${lower}.pdf`,
    `https://www.analog.com/media/en/technical-documentation/data-sheets/${upper}.pdf`,
    `https://www.nxp.com/docs/en/data-sheet/${upper}.pdf`,
    `https://www.onsemi.com/pdf/datasheet/${lower}-d.pdf`,
    `https://www.diodes.com/assets/Datasheets/${upper}.pdf`,
    `https://www.espressif.com/sites/default/files/documentation/${lower}_datasheet_en.pdf`,
    `https://datasheets.raspberrypi.com/${lower}/${lower}-datasheet.pdf`,
    `https://www.ti.com/lit/ds/symlink/${family}.pdf`,
  ])];
}

