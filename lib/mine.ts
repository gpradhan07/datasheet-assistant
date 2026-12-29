/** The PDFs of a visitor. They stay in the visitor's browser (IndexedDB): the file, its passages and the private mark. */

import type { AskResult, Datasheet, Passage } from "./types";

/** ready: every page was read. Until then a question waits. */
export type Mine = { sheet: Datasheet; isPrivate: boolean; added: number; ready: boolean };
type Content = { id: string; file: Blob; passages: Passage[] };

function done<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((ok, no) => { request.onsuccess = () => ok(request.result); request.onerror = () => no(request.error); });
}

let opened: Promise<IDBDatabase> | undefined;
function open(): Promise<IDBDatabase> {
  opened ??= (async () => {
    const request = indexedDB.open("datasheets", 2);
    request.onupgradeneeded = ({ oldVersion }) => {
      if (oldVersion < 1) {
        request.result.createObjectStore("sheets", { keyPath: "sheet.id" });
        request.result.createObjectStore("contents", { keyPath: "id" });
      }
      request.result.createObjectStore("answers");
    };
    const db = await done(request);
    db.onclose = db.onversionchange = () => { db.close(); opened = undefined; };
    return db;
  })();
  opened.catch(() => (opened = undefined));
  return opened;
}

/** Sheets and contents change together or not at all. */
async function change(work: (sheets: IDBObjectStore, contents: IDBObjectStore, answers: IDBObjectStore) => void): Promise<void> {
  const step = (await open()).transaction(["sheets", "contents", "answers"], "readwrite");
  return new Promise((ok, no) => {
    step.oncomplete = () => ok();
    step.onabort = step.onerror = () => no(step.error);
    work(step.objectStore("sheets"), step.objectStore("contents"), step.objectStore("answers"));
  });
}
const from = async (store: string) => (await open()).transaction(store).objectStore(store);

export const keepMine = (mine: Mine, file: Blob) =>
  change((sheets, contents) => { sheets.put(mine); contents.put({ id: mine.sheet.id, file, passages: [] } satisfies Content); });
/** Does nothing when the PDF was deleted in the meantime. */
export const finishMine = (id: string, passages: Passage[]) => change((sheets, contents) => {
  sheets.get(id).onsuccess = (e) => { const mine = (e.target as IDBRequest<Mine>).result; if (mine) sheets.put({ ...mine, ready: true }); };
  contents.get(id).onsuccess = (e) => { const content = (e.target as IDBRequest<Content>).result; if (content) contents.put({ ...content, passages }); };
});
export const removeMine = (id: string) => change((sheets, contents, answers) => { sheets.delete(id); contents.delete(id); answers.delete(IDBKeyRange.bound(`${id} `, `${id} \uffff`)); });
export const markMine = (id: string, isPrivate: boolean) => change((sheets) => {
  sheets.get(id).onsuccess = (e) => { const mine = (e.target as IDBRequest<Mine>).result; if (mine) sheets.put({ ...mine, isPrivate }); };
});

export const getMine = async (id: string): Promise<Mine | undefined> => done((await from("sheets")).get(id));
export const contentOf = async (id: string): Promise<Content | undefined> => done((await from("contents")).get(id));
export const allMine = async (): Promise<Mine[]> => (await done<Mine[]>((await from("sheets")).getAll())).sort((a, b) => b.added - a.added);

/** Answers are kept with the PDF, so the same question does not need Gemini again. */
export const savedAnswer = async (id: string, key: string): Promise<AskResult | undefined> => done((await from("answers")).get(`${id} ${key}`));
export const saveAnswer = (id: string, key: string, result: AskResult) => change((_, __, answers) => void answers.put(result, `${id} ${key}`));
