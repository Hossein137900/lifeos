import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";

async function main() {
  const root = process.cwd();
  const directory = join(root, "public", "pwa");
  await mkdir(directory, { recursive: true });

  const icon = await readFile(join(root, "public", "icon.svg"));
  await Promise.all([
    sharp(icon).resize(180, 180).png().toFile(join(root, "public", "apple-icon.png")),
    sharp(icon).resize(192, 192).png().toFile(join(directory, "icon-192.png")),
    sharp(icon).resize(512, 512).png().toFile(join(directory, "icon-512.png")),
  ]);

  const startup = `<svg xmlns="http://www.w3.org/2000/svg" width="1170" height="2532" viewBox="0 0 1170 2532">
  <defs>
    <radialGradient id="aurora"><stop stop-color="#26335c"/><stop offset="1" stop-color="#090c13"/></radialGradient>
    <linearGradient id="tile" x2="1" y2="1"><stop stop-color="#465b9e"/><stop offset="0.58" stop-color="#1a2442"/><stop offset="1" stop-color="#473769"/></linearGradient>
    <linearGradient id="word" x2="1" y2="0"><stop stop-color="#ffffff"/><stop offset="0.65" stop-color="#b5c5ff"/><stop offset="1" stop-color="#e0c3ff"/></linearGradient>
    <filter id="glow"><feGaussianBlur stdDeviation="62"/></filter>
  </defs>
  <rect width="1170" height="2532" fill="#090c13"/>
  <ellipse cx="585" cy="850" rx="560" ry="750" fill="url(#aurora)"/>
  <circle cx="585" cy="680" r="270" fill="#8ea8ff" opacity="0.1" filter="url(#glow)"/>
  <circle cx="585" cy="680" r="282" fill="none" stroke="#9eb4f9" stroke-opacity="0.28" stroke-width="2"/>
  <circle cx="585" cy="680" r="240" fill="none" stroke="#c6a9ff" stroke-opacity="0.2" stroke-width="2"/>
  <circle cx="812" cy="525" r="8" fill="#d3ddff"/>
  <rect x="425" y="520" width="320" height="320" rx="78" fill="url(#tile)" stroke="#aebfff" stroke-opacity="0.52" stroke-width="3"/>
  <path d="M64 17c5 28 19 42 47 47-28 5-42 19-47 47-5-28-19-42-47-47 28-5 42-19 47-47Z"
    transform="translate(425 520) scale(2.5)" fill="#b5c5ff"/>
  <circle cx="585" cy="680" r="27.5" fill="#1a2442"/>
  <text x="585" y="1265" text-anchor="middle" fill="url(#word)" font-family="Arial, sans-serif" font-size="148" font-weight="700" letter-spacing="-10">LifeOS</text>
  <rect x="335" y="1515" width="500" height="4" rx="2" fill="#8498ce" opacity="0.35"/>
  <rect x="425" y="1515" width="210" height="4" rx="2" fill="#b5c5ff"/>
</svg>`;
  await sharp(Buffer.from(startup)).png({ compressionLevel: 9 })
    .toFile(join(directory, "startup-iphone13.png"));
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
