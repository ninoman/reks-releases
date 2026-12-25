// Fills the download links from GitHub releases with the same rule as sync-downloads.mjs:
// per OS, the newest published vX.Y.Z release that has its file. Without script, or if the
// API fails, each link keeps its static href (the releases page), so nothing breaks.
const API = "https://api.github.com/repos/ninoman/reks-releases/releases?per_page=100";

const PATTERNS = {
  "mac-arm": /_aarch64\.dmg$/,
  "mac-intel": /_x64\.dmg$/,
  windows: /-setup\.exe$/,
  appimage: /\.AppImage$/,
  deb: /\.deb$/,
};

const versionOf = (r) => r.tag_name.slice(1).split(".").map(Number);

function published(releases) {
  return releases
    .filter((r) => !r.draft && !r.prerelease && /^v\d+\.\d+\.\d+$/.test(r.tag_name))
    .sort((a, b) => {
      const [x, y] = [versionOf(a), versionOf(b)];
      return y[0] - x[0] || y[1] - x[1] || y[2] - x[2];
    });
}

/** { key: { url, version } } for every key some release has. */
export function pick(releases) {
  const sorted = published(releases);
  const found = {};
  for (const [key, pattern] of Object.entries(PATTERNS)) {
    for (const r of sorted) {
      const asset = r.assets.find((a) => pattern.test(a.name));
      if (asset) {
        found[key] = { url: asset.browser_download_url, version: r.tag_name.slice(1) };
        break;
      }
    }
  }
  return found;
}

async function main() {
  const response = await fetch(API, { headers: { Accept: "application/vnd.github+json" } });
  if (!response.ok) return;
  const found = pick(await response.json());
  for (const el of document.querySelectorAll("[data-dl]")) {
    const hit = found[el.dataset.dl];
    if (hit) el.href = hit.url;
  }
  for (const el of document.querySelectorAll("[data-dl-version]")) {
    const hit = found[el.dataset.dlVersion];
    if (hit) el.textContent = hit.version;
  }
}

if (typeof document !== "undefined") main().catch(() => {});
