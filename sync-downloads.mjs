// Per-OS "latest" (D67). Lives in the public reks-releases repo, run there by
// sync-downloads.yml: writes updates/<os>-<arch>.json (what each installed app reads) and the
// README's download block, each from the newest published release that has that OS. It keeps
// no state, so running it again is always safe. Node built-ins only: it is copied on its own.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import process from "node:process";
import { pathToFileURL } from "node:url";

// The updater's {{target}}-{{arch}} names; must match plugins.updater.endpoints.
const TARGETS = ["darwin-aarch64", "darwin-x86_64", "windows-x86_64", "linux-x86_64"];

const ROWS = [
  { system: "macOS, Apple Silicon", files: [["dmg", /_aarch64\.dmg$/]] },
  { system: "macOS, Intel", files: [["dmg", /_x64\.dmg$/]] },
  { system: "Windows 10/11", files: [["installer", /-setup\.exe$/]] },
  {
    system: "Linux",
    files: [
      ["AppImage", /\.AppImage$/],
      ["deb", /\.deb$/],
    ],
  },
];

const START = "<!-- downloads:start -->";
const END = "<!-- downloads:end -->";

const versionOf = (release) => release.tag_name.slice(1).split(".").map(Number);

/** What installed apps may be offered: no drafts or pre-releases, newest version first. */
export function published(releases) {
  return releases
    .filter((r) => !r.draft && !r.prerelease && /^v\d+\.\d+\.\d+$/.test(r.tag_name))
    .sort((a, b) => {
      const [x, y] = [versionOf(a), versionOf(b)];
      return y[0] - x[0] || y[1] - x[1] || y[2] - x[2];
    });
}

/** One target's part of a release's latest.json, or null if it wasn't built. */
export function manifestFor(latest, target) {
  const platforms = Object.fromEntries(
    Object.entries(latest.platforms ?? {}).filter(
      // Also the per-installer keys, e.g. linux-x86_64-deb.
      ([key]) => key === target || key.startsWith(`${target}-`),
    ),
  );
  return Object.keys(platforms).length > 0 ? { ...latest, platforms } : null;
}

/** For each target, the manifest of the newest release that has it. A target no release
 * has is absent, so its file is left as it is. `readLatest` must throw on a failed
 * download: skipping to an older release would offer the wrong "newest". */
export async function manifests(releases, readLatest) {
  const found = {};
  for (const release of published(releases)) {
    const missing = TARGETS.filter((t) => !found[t]);
    if (missing.length === 0) break;
    const asset = release.assets.find((a) => a.name === "latest.json");
    if (!asset) continue;
    const latest = await readLatest(asset.browser_download_url);
    for (const target of missing) {
      const manifest = manifestFor(latest, target);
      if (manifest) found[target] = manifest;
    }
  }
  return found;
}

export function downloadTable(releases) {
  const sorted = published(releases);
  const rows = ROWS.flatMap(({ system, files }) => {
    for (const release of sorted) {
      const links = files.flatMap(([label, pattern]) => {
        const asset = release.assets.find((a) => pattern.test(a.name));
        return asset ? [`[${label}](${asset.browser_download_url})`] : [];
      });
      if (links.length > 0) {
        return [`| ${system} | ${release.tag_name.slice(1)} | ${links.join(" · ")} |`];
      }
    }
    return [];
  });
  return ["| System | Version | Download |", "| --- | --- | --- |", ...rows].join("\n");
}

/** The README with the marked block replaced; null without exactly one pair of markers. */
export function withDownloads(readme, table) {
  const [before, rest, ...more] = readme.split(START);
  if (rest === undefined || more.length > 0) return null;
  const parts = rest.split(END);
  if (parts.length !== 2) return null;
  return `${before}${START}\n${table}\n${END}${parts[1]}`;
}

async function getJson(url) {
  // The token only for the API: asset downloads redirect to another host.
  const auth =
    process.env.GITHUB_TOKEN && url.startsWith("https://api.github.com/")
      ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` }
      : {};
  const response = await fetch(url, { headers: auth });
  if (!response.ok) throw new Error(`${response.status} for ${url}`);
  return response.json();
}

async function main() {
  const api = `https://api.github.com/repos/${process.env.GITHUB_REPOSITORY}/releases`;
  // shortcut: one page, the newest 100 releases; page through them if an OS ever goes
  // that long without one.
  const releases = await getJson(`${api}?per_page=100`);
  // Everything is fetched before anything is written.
  const found = await manifests(releases, getJson);
  mkdirSync("updates", { recursive: true });
  for (const [target, manifest] of Object.entries(found)) {
    writeFileSync(`updates/${target}.json`, `${JSON.stringify(manifest, null, 2)}\n`);
    console.log(`${target}: ${manifest.version}`);
  }
  const readme = withDownloads(readFileSync("README.md", "utf8"), downloadTable(releases));
  if (readme === null) console.log(`::warning::README.md has no ${START} … ${END} block`);
  else writeFileSync("README.md", readme);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) await main();
