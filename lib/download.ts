/** Downloads a PDF from the internet. The address comes from a user, so it may not
 * point inside this computer or its network. */

import { lookup } from "node:dns/promises";
import { BlockList, isIPv6 } from "node:net";

const MOST_BYTES = 60_000_000;

const privateRanges = new BlockList();
for (const [net, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 3]] as const) {
  privateRanges.addSubnet(net, bits, "ipv4");
}
for (const [net, bits] of [["::", 127], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8]] as const) privateRanges.addSubnet(net, bits, "ipv6");

export async function isPublic(url: URL): Promise<boolean> {
  if (!/^https?:$/.test(url.protocol) || (url.port && !["80", "443"].includes(url.port))) return false;
  const found = await lookup(url.hostname.replace(/^\[|\]$/g, ""), { all: true });
  return found.length > 0 && found.every(({ address }) => !privateRanges.check(address, isIPv6(address) ? "ipv6" : "ipv4"));
}

/** The PDF, or a short reason why there is none. */
export async function downloadPdf(link: string, timeout = 60_000): Promise<{ data: Buffer; url: string } | { problem: string }> {
  try {
    const signal = AbortSignal.timeout(timeout);
    let url = new URL(link);
    for (let hop = 0; hop < 8; hop++) {
      if (!(await isPublic(url))) return { problem: "not a public web address" };
      const response = await fetch(url, {
        redirect: "manual", signal,
        headers: { "User-Agent": "Mozilla/5.0 (compatible; datasheet-assistant)", Accept: "application/pdf,*/*" },
      });
      const next = response.headers.get("location");
      if (response.status >= 300 && response.status < 400 && next) {
        await response.body?.cancel();
        url = new URL(next, url);
        continue;
      }
      if (!response.ok || !response.body) {
        await response.body?.cancel();
        return { problem: `the site answered ${response.status}` };
      }
      const parts: Uint8Array[] = [];
      let size = 0;
      for await (const part of response.body) {
        parts.push(part);
        size += part.length;
        // Stop early when it is a web page, or too large.
        if (size > 1024 && size - part.length <= 1024 && !isPdf(Buffer.concat(parts))) return { problem: "the link opens a web page, not a PDF" };
        if (size > MOST_BYTES) return { problem: "the file is larger than 60 MB" };
      }
      const data = Buffer.concat(parts);
      return isPdf(data) ? { data, url: url.href } : { problem: "the link opens a web page, not a PDF" };
    }
    return { problem: "the link redirects too many times" };
  } catch (error) {
    return { problem: (error as Error).name === "TimeoutError" ? "the site did not answer in time" : "the site could not be reached" };
  }
}

export const isPdf = (data: Buffer) => data.subarray(0, 1024).includes("%PDF");
