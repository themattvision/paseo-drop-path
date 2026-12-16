import { execFile } from "node:child_process";
import { readdir, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join, sep } from "node:path";
import { promisify } from "node:util";

import type { RpcInput, RpcOutput } from "@getpaseo/plugin";
import type { locateDroppedRpc } from "../shared/locate";

type LocateInput = RpcInput<typeof locateDroppedRpc>;
type LocateOutput = RpcOutput<typeof locateDroppedRpc>;
type Dropped = LocateInput["files"][number];

const run = promisify(execFile);
const MTIME_TOLERANCE_MS = 2000;
const USUAL_FOLDERS = [
  "Downloads",
  "Desktop",
  "Documents",
  "Movies",
  "Pictures",
  "Music",
  "Screenshot e Registrazioni Schermo",
  "File Temporanei Agenti AI",
  "Asset Smanettone",
];

// Cartelle usuali e il loro primo livello: coprono anche i file appena creati,
// che Spotlight non ha ancora indicizzato.
async function nearbyCandidates(name: string): Promise<string[]> {
  const home = homedir();
  const roots = [home, ...USUAL_FOLDERS.map((folder) => join(home, folder))];
  const candidates = roots.map((root) => join(root, name));
  await Promise.all(
    roots.slice(1).map(async (root) => {
      const entries = await readdir(root, { withFileTypes: true }).catch(() => []);
      for (const entry of entries) {
        if (entry.isDirectory()) candidates.push(join(root, entry.name, name));
      }
    }),
  );
  return candidates;
}

async function spotlightCandidates(name: string): Promise<string[]> {
  if (process.platform !== "darwin") return [];
  try {
    const { stdout } = await run("/usr/bin/mdfind", ["-0", "-name", name], {
      timeout: 2500,
      maxBuffer: 8 * 1024 * 1024,
    });
    const wanted = name.normalize("NFC");
    return stdout.split("\0").filter((path) => path && basename(path).normalize("NFC") === wanted);
  } catch {
    return [];
  }
}

async function matches(path: string, file: Dropped): Promise<boolean> {
  const info = await stat(path).catch(() => null);
  if (!info) return false;
  if (file.directory) {
    if (!info.isDirectory()) return false;
    return file.lastModified <= 0 || Math.abs(info.mtimeMs - file.lastModified) < MTIME_TOLERANCE_MS;
  }
  return (
    info.isFile() &&
    info.size === file.size &&
    Math.abs(info.mtimeMs - file.lastModified) < MTIME_TOLERANCE_MS
  );
}

// Le copie (archivio, cestino, Library) hanno spesso stesso peso e stessa data: vengono per ultime.
function rank(path: string): number {
  const home = homedir();
  if (path.startsWith(join(home, ".Trash") + sep)) return 4;
  if (path.startsWith(join(home, "Library") + sep)) return 3;
  if (path.startsWith(join(home, "Archivio Agenti AI") + sep)) return 2;
  if (path.startsWith(join(home, "Downloads") + sep)) return 0;
  if (path.startsWith(join(home, "Desktop") + sep)) return 0;
  return 1;
}

async function firstMatch(paths: string[], file: Dropped): Promise<string | null> {
  const unique = [...new Set(paths)].sort((a, b) => rank(a) - rank(b) || a.length - b.length);
  for (const path of unique) {
    if (await matches(path, file)) return path;
  }
  return null;
}

async function locateOne(file: Dropped): Promise<string | null> {
  if (basename(file.name) !== file.name || file.name === "." || file.name === "..") return null;
  const nearby = await firstMatch(await nearbyCandidates(file.name), file);
  return nearby ?? firstMatch(await spotlightCandidates(file.name), file);
}

export async function locateDropped(input: LocateInput): Promise<LocateOutput> {
  const found = await Promise.all(input.files.map(locateOne));
  const paths = found.filter((path): path is string => path !== null);
  return { paths: paths.length === input.files.length ? paths : null };
}
