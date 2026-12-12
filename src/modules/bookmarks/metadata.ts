import { lookup } from "node:dns/promises";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";
import ipaddr from "ipaddr.js";

const MAX_HTML_BYTES = 256 * 1024;
const TIMEOUT_MS = 5000;

export function isPublicIp(address: string): boolean {
  try { return ipaddr.process(address).range() === "unicast"; }
  catch { return false; }
}

export function metadataUrl(raw: string): URL {
  let url: URL;
  try { url = new URL(raw); } catch { throw new Error("METADATA_URL_INVALID"); }
  const host = url.hostname.toLowerCase();
  if (url.protocol !== "https:" || (url.port && url.port !== "443") || url.username || url.password ||
      !host || isIP(host.replace(/^\[|\]$/g, "")) || host.includes(":") ||
      /(?:^|\.)(?:localhost|local|internal|onion|test|invalid)$/.test(host) ||
      host === "metadata.google.internal") throw new Error("METADATA_URL_BLOCKED");
  url.hash = "";
  return url;
}

function htmlText(value: string, limit: number): string {
  const entities: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
  return value.replace(/<[^>]*>/g, " ").replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (whole, entity: string) => {
    if (entity.startsWith("#")) {
      const code = entity[1]?.toLowerCase() === "x" ? Number.parseInt(entity.slice(2), 16) : Number(entity.slice(1));
      return Number.isInteger(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    }
    return entities[entity.toLowerCase()] ?? whole;
  }).replace(/\s+/g, " ").trim().slice(0, limit);
}

function metaContent(html: string, names: string[]): string {
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    const attrs = Object.fromEntries([...tag.matchAll(/([a-z][a-z0-9:_-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)]
      .map((match) => [match[1].toLowerCase(), match[2] ?? match[3] ?? match[4] ?? ""]));
    if (names.includes(String(attrs.property ?? attrs.name ?? "").toLowerCase())) return attrs.content ?? "";
  }
  return "";
}

export function pinnedLookup(destination: { address: string; family: number }) {
  return (_host: string, options: { all?: boolean }, callback: (error: NodeJS.ErrnoException | null,
    address: string | { address: string; family: number }[], family?: number) => void) => {
    callback(null, options.all ? [destination] : destination.address,
      options.all ? undefined : destination.family);
  };
}

export async function fetchBookmarkMetadata(raw: string): Promise<{ title: string; description: string }> {
  const url = metadataUrl(raw);
  const addresses = await lookup(url.hostname, { all: true });
  if (!addresses.length || addresses.some((item) => !isPublicIp(item.address)))
    throw new Error("METADATA_DESTINATION_BLOCKED");
  // The socket's lookup callback is pinned to a validated address. Redirects are never followed.
  const destination = addresses[0];
  const html = await new Promise<string>((resolve, reject) => {
    let finished = false;
    const done = (error?: Error, value?: string) => {
      if (finished) return;
      finished = true; clearTimeout(timer);
      if (error) reject(error); else resolve(value || "");
    };
    const req = httpsRequest(url, { method: "GET", agent: false,
      headers: { "Accept": "text/html", "Accept-Encoding": "identity", "User-Agent": "LifeOS-Metadata/1.0" },
      lookup: pinnedLookup(destination),
    }, (response) => {
      if (response.statusCode !== 200 || !/\btext\/html\b/i.test(String(response.headers["content-type"] || ""))) {
        response.resume(); done(new Error("METADATA_UNAVAILABLE")); return;
      }
      let total = 0;
      const chunks: Buffer[] = [];
      response.on("data", (part: Buffer) => {
        total += part.length;
        if (total > MAX_HTML_BYTES) { response.destroy(); done(new Error("METADATA_TOO_LARGE")); return; }
        chunks.push(part);
      });
      response.on("end", () => done(undefined, Buffer.concat(chunks).toString("utf8")));
      response.on("error", (error) => done(error));
    });
    req.on("error", (error) => done(error));
    const timer = setTimeout(() => req.destroy(new Error("METADATA_TIMEOUT")), TIMEOUT_MS);
    req.end();
  });
  const title = htmlText(metaContent(html, ["og:title", "twitter:title"]) ||
    html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] || "", 200);
  const description = htmlText(metaContent(html, ["og:description", "description", "twitter:description"]), 1000);
  if (!title && !description) throw new Error("METADATA_NOT_FOUND");
  return { title, description };
}
