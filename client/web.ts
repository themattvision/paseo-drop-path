import type { PluginClientContext } from "@getpaseo/plugin/client";
import { Platform } from "react-native";
import { locateDroppedRpc } from "../shared/locate";

// Il plugin fa il typecheck senza la libreria DOM: qui si dichiara solo ciò che serve.
interface DomElement {
  parentElement: DomElement | null;
  textContent: string | null;
  closest(selector: string): DomElement | null;
  querySelector(selector: string): DomElement | null;
  focus(): void;
  dispatchEvent(event: unknown): boolean;
}

interface DomTextArea extends DomElement {
  value: string;
  selectionStart: number;
  selectionEnd: number;
  setSelectionRange(start: number, end: number): void;
}

interface DropFile {
  name: string;
  size: number;
  lastModified: number;
}

interface DropItem {
  kind: string;
  webkitGetAsEntry?: () => { isDirectory: boolean } | null;
}

interface DropEventLike {
  target: DomElement | null;
  isTrusted: boolean;
  dataTransfer: { files: ArrayLike<DropFile>; items?: ArrayLike<DropItem> } | null;
  preventDefault(): void;
  stopImmediatePropagation(): void;
}

type Locate = (
  files: { name: string; size: number; lastModified: number; directory: boolean }[],
) => Promise<string[] | null>;

declare const window: {
  paseoDesktop?: { webUtils?: { getPathForFile?: (file: unknown) => string } };
  // Il client del plugin gira una volta per ogni host collegato: qui ciascuno registra il suo daemon.
  __paseoDropPathLocators?: Set<Locate>;
  HTMLTextAreaElement: { prototype: object };
  Event: new (type: string, init: { bubbles: boolean }) => unknown;
  DragEvent: new (type: string, init: object) => unknown;
  ClipboardEvent: new (type: string, init: object) => unknown;
  DataTransfer: new () => {
    items: { add(file: unknown): unknown };
    setData(format: string, data: string): void;
  };
  setTimeout(callback: () => void, ms: number): unknown;
  addEventListener(type: "drop", listener: (event: DropEventLike) => void, capture: boolean): void;
  removeEventListener(
    type: "drop",
    listener: (event: DropEventLike) => void,
    capture: boolean,
  ): void;
};

// Il campo è un editor ProseMirror; nelle versioni di Paseo più vecchie era una textarea.
const COMPOSER_SELECTOR =
  '[data-testid="message-input-root"] [contenteditable="true"], [data-testid="message-input-root"] textarea';
// Zone che hanno già una loro gestione dei drop: non si toccano.
const EXCLUDED_SELECTOR =
  '.xterm, [data-testid^="terminal"], [data-testid="workspace-explorer-sidebar"], [data-testid="workspace-file-pane"]';

function readPaths(files: ArrayLike<unknown>): string[] | null {
  const getPath = window.paseoDesktop?.webUtils?.getPathForFile;
  if (typeof getPath !== "function") return null;
  const paths: string[] = [];
  for (let index = 0; index < files.length; index += 1) {
    try {
      const path = getPath(files[index]);
      if (typeof path !== "string" || path.length === 0) return null;
      paths.push(path);
    } catch {
      return null;
    }
  }
  return paths.length > 0 ? paths : null;
}

function formatPaths(paths: string[]): string {
  return paths.map((path) => (/\s/.test(path) ? `"${path}"` : path)).join(" ");
}

function findComposer(target: DomElement | null): DomElement | null {
  let node: DomElement | null = target;
  while (node) {
    const field = node.querySelector(COMPOSER_SELECTOR);
    if (field) return field;
    node = node.parentElement;
  }
  return null;
}

// Falso se Paseo non ha accettato il testo: in quel caso si torna al caricamento normale.
function insertAtCursor(field: DomElement, text: string): boolean {
  if ("value" in field) {
    insertInTextArea(field as DomTextArea, text);
    return true;
  }
  // L'editor inserisce da sé, nel punto del cursore, il testo di un evento "paste" e lo annulla.
  const clipboardData = new window.DataTransfer();
  clipboardData.setData("text/plain", `${/\S$/.test(field.textContent ?? "") ? " " : ""}${text} `);
  const paste = new window.ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData });
  const accepted = !field.dispatchEvent(paste);
  if (accepted) field.focus();
  return accepted;
}

function insertInTextArea(textarea: DomTextArea, text: string): void {
  const { value, selectionStart, selectionEnd } = textarea;
  const start = Math.min(selectionStart, selectionEnd);
  const end = Math.max(selectionStart, selectionEnd);
  const before = value.slice(0, start);
  const needsLeadingSpace = before.length > 0 && !/\s$/.test(before);
  const inserted = `${needsLeadingSpace ? " " : ""}${text} `;
  const next = `${before}${inserted}${value.slice(end)}`;
  const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value")?.set;
  // Il setter nativo + evento input fa aggiornare lo stato di React Native Web.
  if (setter) setter.call(textarea, next);
  else textarea.value = next;
  textarea.dispatchEvent(new window.Event("input", { bubbles: true }));
  const caret = start + inserted.length;
  textarea.focus();
  textarea.setSelectionRange(caret, caret);
}

// Rimanda a Paseo un drop: vuoto azzera l'overlay "rilascia qui" senza caricare nulla,
// con i file fa partire il caricamento normale.
function dispatchDrop(target: DomElement, files: DropFile[]): void {
  const dataTransfer = new window.DataTransfer();
  for (const file of files) dataTransfer.items.add(file);
  const drop = new window.DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer });
  target.dispatchEvent(drop);
}

// Va letto in modo sincrono nell'evento: dopo, il DataTransfer è vuoto.
function describeFiles(dataTransfer: NonNullable<DropEventLike["dataTransfer"]>, files: DropFile[]) {
  const items = Array.from(dataTransfer.items ?? []).filter((item) => item.kind === "file");
  return files.map((file, index) => ({
    name: file.name,
    size: file.size,
    lastModified: file.lastModified,
    directory: items[index]?.webkitGetAsEntry?.()?.isDirectory === true,
  }));
}

// Chiede a tutti i daemon collegati: risponde il primo che ha davvero quei file.
function locateOnAnyHost(described: Parameters<Locate>[0]): Promise<string[] | null> {
  const locators = [...(window.__paseoDropPathLocators ?? [])];
  return new Promise((resolve) => {
    let pending = locators.length;
    if (pending === 0) return resolve(null);
    window.setTimeout(() => resolve(null), 6000);
    for (const locate of locators) {
      locate(described)
        .catch(() => null)
        .then((paths) => {
          pending -= 1;
          if (paths) resolve(paths);
          else if (pending === 0) resolve(null);
        });
    }
  });
}

export function installDropPath(client: PluginClientContext): () => void {
  if (Platform.OS !== "web") return () => {};

  const locate: Locate = (files) =>
    client.rpc(locateDroppedRpc, { files }).then((result) => result.paths);
  const locators = (window.__paseoDropPathLocators ??= new Set<Locate>());
  locators.add(locate);

  const onDrop = (event: DropEventLike): void => {
    if (!event.isTrusted) return;
    const files = event.dataTransfer?.files;
    if (!files || files.length === 0) return;
    const target = event.target;
    if (target?.closest(EXCLUDED_SELECTOR)) return;
    const field = findComposer(target);
    if (!target || !field) return;
    const desktopPaths = readPaths(files);
    if (desktopPaths) {
      if (!insertAtCursor(field, formatPaths(desktopPaths))) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      dispatchDrop(target, []);
      return;
    }

    // App desktop con percorso illeggibile: caricamento normale. Il resto è il caso browser.
    if (window.paseoDesktop || !event.dataTransfer) return;
    const dropped = Array.from(files);
    const described = describeFiles(event.dataTransfer, dropped);
    event.preventDefault();
    event.stopImmediatePropagation();
    void locateOnAnyHost(described).then((paths) => {
      const inserted = paths !== null && insertAtCursor(field, formatPaths(paths));
      dispatchDrop(target, inserted ? [] : dropped);
    });
  };

  window.addEventListener("drop", onDrop, true);
  return () => {
    locators.delete(locate);
    window.removeEventListener("drop", onDrop, true);
  };
}
