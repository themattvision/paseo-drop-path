import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";

import { locateDropped } from "./locate.ts";

test("ritrova Photo Booth, una cartella qualsiasi della home e la miniatura dello screenshot, non la copia del browser", async () => {
  const base = await realpath(await mkdtemp(join(tmpdir(), "drop-path-")));
  const saved = { HOME: process.env.HOME, TMPDIR: process.env.TMPDIR };
  process.env.HOME = join(base, "home");
  process.env.TMPDIR = join(base, "tmp");
  const drop = async (path: string) => {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, "x");
    const { size, mtimeMs } = await stat(path);
    return { name: path.split("/").pop()!, size, lastModified: Math.floor(mtimeMs), directory: false };
  };
  try {
    const photo = join(base, "home/Pictures/Libreria Photo Booth/Pictures/prova-drop-foto.jpg");
    const shot = join(base, "tmp/TemporaryItems/NSIRD_screencaptureui_x/prova-drop-schermo.png");
    const custom = join(base, "home/Le mie cose/progetto/prova-drop-video.mov");
    const files = [await drop(photo), await drop(shot), await drop(custom)];
    await drop(join(base, "tmp/a.scoped_dir.b/prova-drop-schermo.png"));
    assert.deepEqual(await locateDropped({ files }), { paths: [photo, shot, custom] });
    const missing = { ...files[0]!, name: "prova-drop-mai-esistita.jpg" };
    assert.deepEqual(await locateDropped({ files: [missing] }), { paths: null });
  } finally {
    Object.assign(process.env, saved);
    await rm(base, { recursive: true, force: true });
  }
});
