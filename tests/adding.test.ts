import { expect, test } from "vitest";
import { sentenceAt } from "@/components/best-match";
import { partIn } from "@/lib/add";
import { downloadPdf, isPublic } from "@/lib/download";
import { linkIn } from "@/lib/links";
import { guesses, makerOf, partCounts, searchParts } from "@/lib/parts";

test("a part number finds its datasheet, whatever way it is typed", () => {
  for (const [typed, name] of [["lm358", "LM358"], ["ds18b20", "DS18B20"], ["esp32", "ESP32"], ["mpu 6050", "MPU-6050"], ["RP2040", "RP2040"]]) {
    expect(searchParts(typed)[0].name).toBe(name);
  }
  expect(searchParts("LM358DR")[0].name).toBe("LM358");
  expect(searchParts("zzz999")).toEqual([]);
});

test("versions that share a datasheet are listed once", () => {
  const urls = searchParts("STM32F103", 20).map((p) => p.url);
  expect(new Set(urls).size).toBe(urls.length);
});

test("the start page never claims more chips than the list has", () => {
  const [all, ...kinds] = partCounts();
  expect(all).toEqual({ label: "chips and parts", count: 19000 });
  for (const { count } of kinds) expect(count).toBeGreaterThan(400);
  expect(kinds.every(({ count }) => count < all.count)).toBe(true);
});

test("a dropped file is named after its chip", () => {
  expect(partIn("bst-bme280-ds002.pdf", ["BME280", "BMP280"]).name).toBe("BME280");
  expect(partIn("DS10314.pdf", ["STM32F411CC"]).name).toBe("STM32F411CC");
  expect(partIn("stm32f411ce.pdf", ["STM32F411CC", "STM32F411CE"]).name).toBe("STM32F411CE");
  expect(partIn("nRF52811-product-brief.pdf", ["nRF52811"]).part?.name).toMatch(/^nRF52811/);
  expect(partIn("meeting notes.pdf", []).name).toBe("meeting notes");
});

test("links are told apart from part numbers", () => {
  expect(linkIn("https://www.ti.com/lit/ds/symlink/ina219.pdf")).toContain("ina219");
  expect(linkIn("www.ti.com/lit/x.pdf")).toBe("https://www.ti.com/lit/x.pdf");
  expect(linkIn("LM358")).toBeNull();
  expect(makerOf("https://www.ti.com/x.pdf")).toBe("Texas Instruments");
  expect(makerOf("https://notti.com/x.pdf")).toBe("notti.com");
  expect(guesses("a/../b")[0]).toBe("https://www.ti.com/lit/ds/symlink/a%2F..%2Fb.pdf");
});

test("addresses inside this computer or its network are refused", async () => {
  for (const url of ["http://127.0.0.1/", "http://localhost/a.pdf", "http://192.168.0.1/", "http://169.254.169.254/", "http://[::1]/", "http://[::ffff:127.0.0.1]/", "http://0.0.0.0/", "ftp://8.8.8.8/", "http://8.8.8.8:8080/"]) {
    expect(await isPublic(new URL(url)), url).toBe(false);
  }
  expect(await isPublic(new URL("http://8.8.8.8/"))).toBe(true);
  expect(await downloadPdf("http://127.0.0.1:3000/")).toEqual({ problem: "not a public web address" });
});

test("the closest text is shown as a whole sentence", () => {
  expect(sentenceAt(["Intro", "• SRAM up to 8 MB is supported and up to 4", "MB can be mapped at a time.", "Note:"], 1)).toBe("SRAM up to 8 MB is supported and up to 4 MB can be mapped at a time.");
  expect(sentenceAt(["• one", "• two"], 0)).toBe("one");
});
