import { execFile } from "node:child_process";
import { readdir, stat } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { basename, join, sep } from "node:path";
import { promisify } from "node:util";

import type { RpcInput, RpcOutput } from "@getpaseo/plugin";
import type { locateDroppedRpc } from "../shared/locate";

type LocateInput = RpcInput<typeof locateDroppedRpc>;
type LocateOutput = RpcOutput<typeof locateDroppedRpc>;
type Dropped = LocateInput["files"][number];

const run = promisify(execFile);
const MTIME_TOLERANCE_MS = 2000;
const DEEP_FOLDERS = ["Downloads", "Desktop", "Documents", "Movies", "Videos", "Pictures", "Music"];

// Il file può stare in questa cartella o fino a `depth` livelli sotto.
async function candidatesUnder(root: string, name: string, depth: number): Promise<string[]> {
  const candidates = [join(root, name)];
  if (depth === 0) return candidates;
  const entries = await readdir(root, { withFileTypes: true }).catch(() => []);
  const nested = await Promise.all(
    entries
      // La libreria di Foto è protetta da macOS: entrarci farebbe comparire una richiesta di permesso.
      .filter((entry) => entry.isDirectory() && !entry.name.endsWith(".photoslibrary"))
      .map((entry) => candidatesUnder(join(root, entry.name), name, depth - 1)),
  );
  return candidates.concat(...nested);
}

// Copre ciò che Spotlight non trova: file appena creati, foto di Photo Booth
// (Pictures/Libreria Photo Booth/Pictures) e file temporanei, come lo screenshot
// trascinato dalla miniatura (TemporaryItems/NSIRD_screencaptureui_*).
async function nearbyCandidates(name: string): Promise<string[]> {
  const home = homedir();
  const entries = await readdir(home, { withFileTypes: true }).catch(() => []);
  // Le cartelle personali della home, senza quelle nascoste e senza Library.
  const folders = entries
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith(".") && entry.name !== "Library")
    .map((entry) => entry.name);
  const found = await Promise.all([
    candidatesUnder(home, name, 0),
    ...folders.map((folder) =>
      candidatesUnder(join(home, folder), name, DEEP_FOLDERS.includes(folder) ? 2 : 1),
    ),
    candidatesUnder(tmpdir(), name, 1),
    candidatesUnder(join(tmpdir(), "TemporaryItems"), name, 1),
  ]);
  return found.flat();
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

// Le copie (cestino, Library) hanno spesso stesso peso e stessa data: vengono per ultime.
function rank(path: string): number {
  const home = homedir();
  // Copia di passaggio del browser: sparisce quando il browser si chiude.
  if (path.includes(".scoped_dir.")) return 5;
  if (path.startsWith(join(home, ".Trash") + sep)) return 4;
  if (path.startsWith(join(home, "Library") + sep)) return 3;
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
  if (paths.length === input.files.length) return { paths };
  const missing = input.files.filter((_, index) => found[index] === null);
  console.warn("file non trovati su questo computer", JSON.stringify(missing));
  return { paths: null };
}
