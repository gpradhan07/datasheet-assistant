"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { EventBus, PDFViewer } from "pdfjs-dist/web/pdf_viewer.mjs";
import { placeOf, type Box, type Piece } from "@/lib/highlight";
import "pdfjs-dist/web/pdf_viewer.css";

/** Where the viewer should go, and the text to mark there. A new object moves the viewer again. */
export type Target = { page: number; texts: string[] };
type Mark = { page: number; boxes: Box[] }; // as parts of the page, from 0 to 1
type Viewer = { doc: PDFDocumentProxy; view: PDFViewer; bus: EventBus };

const FILES = "/pdfjs/";

async function piecesOf(doc: PDFDocumentProxy, number: number): Promise<{ pieces: Piece[]; width: number; height: number }> {
  const { Util } = await import("pdfjs-dist");
  const page = await doc.getPage(number);
  const { transform, width, height } = page.getViewport({ scale: 1 });
  const pieces: Piece[] = [];
  for (const item of (await page.getTextContent()).items) {
    if (!("str" in item) || !item.str) continue;
    const at = Util.transform(transform, item.transform) as number[];
    const h = Math.hypot(at[2], at[3]);
    if (Math.abs(at[1]) < 0.01) pieces.push({ text: item.str, x: at[4], y: at[5] - h * 0.85, w: item.width, h });
  }
  return { pieces, width, height };
}

/** cards: only the small pages have room. A click on one asks for the PDF back. */
export function PdfView({ url, target, cards, onOpen }: { url: string; target: Target | null; cards: boolean; onOpen: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const mark = useRef<Mark | null>(null);
  const [viewer, setViewer] = useState<Viewer | null>(null);
  const [problem, setProblem] = useState("");
  const [page, setPage] = useState(1);
  const [typed, setTyped] = useState<string | null>(null);
  const [zoom, setZoom] = useState(100);
  const [thumbs, setThumbs] = useState(false);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{ current: number; total: number } | null>(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => setThumbs(innerWidth >= 1280), []);

  useEffect(() => {
    let stopped = false;
    let clean = () => {};
    void (async () => {
      const pdfjs = await import("pdfjs-dist"); // the viewer below needs this one to be loaded first
      const web = await import("pdfjs-dist/web/pdf_viewer.mjs");
      if (stopped || !box.current) return;
      pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
      const loading = pdfjs.getDocument({
        url, cMapUrl: `${FILES}cmaps/`, standardFontDataUrl: `${FILES}standard_fonts/`, wasmUrl: `${FILES}wasm/`, iccUrl: `${FILES}iccs/`,
      });
      const container = box.current;
      const bus = new web.EventBus();
      const linkService = new web.PDFLinkService({ eventBus: bus, externalLinkTarget: web.LinkTarget.BLANK });
      const findController = new web.PDFFindController({ eventBus: bus, linkService });
      const stop = new AbortController();
      const view = new web.PDFViewer({ container, eventBus: bus, linkService, findController, abortSignal: stop.signal } as ConstructorParameters<typeof web.PDFViewer>[0]);
      linkService.setViewer(view);
      // Keep the page as wide as the space it has, until the reader picks another size.
      const resize = new ResizeObserver(() => {
        // Leaving the page also changes the size, to nothing.
        if (container.offsetParent && view.currentScaleValue === "page-width") view.currentScaleValue = "page-width";
      });
      clean = () => {
        stop.abort();
        resize.disconnect();
        view.setDocument(null as unknown as PDFDocumentProxy);
        linkService.setDocument(null);
        void loading.destroy();
      };
      bus.on("pagesinit", () => { view.currentScaleValue = "page-width"; resize.observe(container); });
      bus.on("pagechanging", (e: { pageNumber: number }) => { setPage(e.pageNumber); setTyped(null); });
      bus.on("scalechanging", (e: { scale: number }) => setZoom(Math.round(e.scale * 100)));
      bus.on("pagerendered", (e: { pageNumber: number }) => { if (e.pageNumber === mark.current?.page) draw(view, mark.current); });
      bus.on("updatefindmatchescount", (e: { matchesCount: { current: number; total: number } }) => setFound(e.matchesCount));
      bus.on("updatefindcontrolstate", (e: { state: number; matchesCount: { current: number; total: number } }) => {
        setMissing(e.state === web.FindState.NOT_FOUND);
        setFound(e.matchesCount);
      });
      try {
        const doc = await loading.promise;
        if (stopped) return;
        view.setDocument(doc);
        linkService.setDocument(doc);
        await view.firstPagePromise;
        if (!stopped) setViewer({ doc, view, bus });
      } catch (error) {
        if (stopped) return;
        console.error(error);
        setProblem("The PDF could not be shown here. You can still ask questions about it.");
      }
    })();
    return () => {
      stopped = true;
      clean();
      setViewer(null);
    };
  }, [url]);

  // Go to the page an answer comes from, and mark the row or line.
  useEffect(() => {
    if (!viewer || !target) return;
    let old = false;
    const { doc, view } = viewer;
    if (target.page > doc.numPages) return;
    void piecesOf(doc, target.page).then(({ pieces, width, height }) => {
      if (old) return;
      const boxes = target.texts.map((t) => placeOf(pieces, t)).filter((b) => b !== null)
        .map((b) => ({ x: (b.x - 3) / width, y: (b.y - 2) / height, w: (b.w + 6) / width, h: (b.h + 4) / height }));
      mark.current = { page: target.page, boxes };
      const sheet = draw(view, mark.current);
      const area = box.current;
      if (!sheet || !area) return;
      const first = boxes.length ? boxes[0].y * sheet.clientHeight - area.clientHeight * 0.3 : 0;
      // Stop at the end of the page, so the next page does not fill the view.
      const top = sheet.offsetTop + Math.max(0, Math.min(first, sheet.clientHeight - area.clientHeight));
      // Sideways only when the page is wider than its space.
      const left = sheet.clientWidth <= area.clientWidth ? 0 : boxes.length ? Math.max(0, sheet.offsetLeft + boxes[0].x * sheet.clientWidth - 40) : area.scrollLeft;
      if (matchMedia("(prefers-reduced-motion: reduce)").matches) return area.scrollTo({ top, left });
      // Glide in. From far away, jump close first, so the pages between do not rush by.
      const far = area.clientHeight * 0.6;
      if (Math.abs(top - area.scrollTop) > far * 2) area.scrollTop = top + (top > area.scrollTop ? -far : far);
      area.scrollTo({ top, left, behavior: "smooth" });
    }).catch(console.error);
    return () => void (old = true);
  }, [viewer, target]);

  const pages = viewer?.doc.numPages ?? 0;
  const go = (n: number) => { if (viewer && n >= 1 && n <= pages) viewer.view.currentPageNumber = n; };
  const scale = (by: number) => { if (viewer) viewer.view.currentScale = Math.min(5, Math.max(0.25, Math.round(viewer.view.currentScale * by * 20) / 20)); };
  const fit = (how: string) => { if (viewer) viewer.view.currentScaleValue = how; };
  const search = (text: string, type = "", back = false) => {
    setFound(null);
    setMissing(false);
    viewer?.bus.dispatch("find", { source: viewer, type, query: text, caseSensitive: false, entireWord: false, highlightAll: true, findPrevious: back, matchDiacritics: false });
  };
  const jump = (event: FormEvent) => { event.preventDefault(); go(Number(typed)); setTyped(null); };

  return (
    <section className="pdf" aria-label="The PDF">
      <div className="tools" role="toolbar" aria-label="PDF tools">
        <button type="button" className="open-pdf" onClick={onOpen}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 3.5h14v13H3zM8 3.5v13M11 7.5l2.5 2.5-2.5 2.5" /></svg>Show PDF
        </button>
        <button type="button" aria-pressed={thumbs} aria-label="Page thumbnails" title="Page thumbnails" onClick={() => setThumbs(!thumbs)} className="cards-switch">
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 3.5h14v13H3zM8 3.5v13M4.8 6.5h1.4M4.8 9.5h1.4M4.8 12.5h1.4" /></svg>
        </button>
        <div className="group">
          <button type="button" aria-label="Previous page" title="Previous page" disabled={page <= 1} onClick={() => go(page - 1)}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 12.5l5-5 5 5" /></svg></button>
          <button type="button" aria-label="Next page" title="Next page" disabled={page >= pages} onClick={() => go(page + 1)}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 7.5l5 5 5-5" /></svg></button>
          <form onSubmit={jump}>
            <input aria-label="Page number" inputMode="numeric" value={typed ?? String(page)} disabled={!viewer} onChange={(e) => setTyped(e.target.value.replace(/\D/g, ""))} onFocus={(e) => e.target.select()} onBlur={() => setTyped(null)} />
          </form>
          <span className="count">of {pages ? pages.toLocaleString("en") : "…"}</span>
        </div>
        <div className="group">
          <button type="button" aria-label="Zoom out" title="Zoom out" disabled={!viewer} onClick={() => scale(1 / 1.2)}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4.5 10h11" /></svg></button>
          <span className="zoom">{zoom}%</span>
          <button type="button" aria-label="Zoom in" title="Zoom in" disabled={!viewer} onClick={() => scale(1.2)}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4.5 10h11M10 4.5v11" /></svg></button>
          <button type="button" aria-label="Fit width" title="Fit width" disabled={!viewer} onClick={() => fit("page-width")} className="only-wide"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 4v12M17 4v12M5.5 10h9M8 7.5L5.5 10 8 12.5M12 7.5l2.5 2.5-2.5 2.5" /></svg></button>
          <button type="button" aria-label="Fit whole page" title="Fit whole page" disabled={!viewer} onClick={() => fit("page-fit")} className="only-wide"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 2.5h10v15H5zM10 5.5v9M8 7.5l2-2 2 2M8 12.5l2 2 2-2" /></svg></button>
        </div>
        <form className="find" role="search" onSubmit={(e) => { e.preventDefault(); if (query) search(query, "again"); }}>
          <input type="search" aria-label="Find in this PDF" placeholder="Find in this PDF" value={query} disabled={!viewer}
            onChange={(e) => { setQuery(e.target.value); search(e.target.value); }}
            onKeyDown={(e) => { if (e.key === "Enter" && e.shiftKey) { e.preventDefault(); search(query, "again", true); } }} />
          {query && <span role="status">{missing ? "None" : found?.total ? `${found.current} of ${found.total}` : ""}</span>}
        </form>
      </div>
      <div className="desk">
        {(thumbs || cards) && viewer && <Thumbnails doc={viewer.doc} page={page} onGo={(n) => { go(n); onOpen(); }} />}
        <div className="paper">
          <div ref={box} className="scroller" tabIndex={0}><div className="pdfViewer" /></div>
          {!viewer && <p className="wait" role="status">{problem || "Opening the PDF"}</p>}
        </div>
      </div>
    </section>
  );
}

/** Lays the marks over a page. Returns the page. */
function draw(view: PDFViewer, mark: Mark): HTMLElement | undefined {
  for (const old of document.querySelectorAll(".pdfViewer .spot")) old.remove();
  const sheet = (view.getPageView(mark.page - 1) as { div?: HTMLElement } | undefined)?.div;
  for (const { x, y, w, h } of mark.boxes) {
    const spot = document.createElement("div");
    spot.className = "spot";
    Object.assign(spot.style, { left: `${x * 100}%`, top: `${y * 100}%`, width: `${w * 100}%`, height: `${h * 100}%` });
    sheet?.append(spot);
  }
  return sheet;
}

/** Small pictures of the pages. Each is drawn when it scrolls into view, so 1,000 pages are no problem. */
function Thumbnails({ doc, page, onGo }: { doc: PDFDocumentProxy; page: number; onGo: (n: number) => void }) {
  const list = useRef<HTMLOListElement>(null);
  const [shape, setShape] = useState(1.414);

  useEffect(() => {
    let stopped = false;
    void doc.getPage(1).then((p) => { const { width, height } = p.getViewport({ scale: 1 }); if (!stopped) setShape(height / width); });
    const wanted = new Set<HTMLCanvasElement>();
    let busy = false;
    const next = async () => {
      if (busy) return;
      busy = true;
      try {
        while (wanted.size && !stopped) {
          const canvas = [...wanted][0];
          wanted.delete(canvas);
          canvas.dataset.drawn = "yes";
          const sheet = await doc.getPage(Number(canvas.dataset.page));
          const viewport = sheet.getViewport({ scale: 1 });
          const drawn = sheet.getViewport({ scale: (96 * Math.min(devicePixelRatio, 2)) / viewport.width });
          canvas.width = drawn.width;
          canvas.height = drawn.height;
          await sheet.render({ canvas, viewport: drawn }).promise;
        }
      } finally {
        busy = false;
      }
    };
    const watch = new IntersectionObserver((seen) => {
      for (const { target, isIntersecting } of seen) {
        const canvas = target as HTMLCanvasElement;
        if (isIntersecting && !canvas.dataset.drawn) wanted.add(canvas);
        else wanted.delete(canvas); // scrolled past before its turn
      }
      void next().catch(() => {}); // the PDF was closed while drawing
    }, { root: list.current, rootMargin: "300px 0px" });
    for (const canvas of list.current!.querySelectorAll("canvas")) watch.observe(canvas);
    return () => {
      stopped = true;
      watch.disconnect();
    };
  }, [doc]);

  useEffect(() => {
    const row = list.current?.children[page - 1] as HTMLElement | undefined;
    const area = list.current;
    if (row && area && (row.offsetTop < area.scrollTop || row.offsetTop + row.offsetHeight > area.scrollTop + area.clientHeight)) area.scrollTop = row.offsetTop - area.clientHeight / 3;
  }, [page]);

  return (
    <ol className="thumbs" ref={list} aria-label="Pages">
      {Array.from({ length: doc.numPages }, (_, i) => (
        <li key={i}>
          <button type="button" aria-label={`Page ${i + 1}`} aria-current={page === i + 1 ? "page" : undefined} onClick={() => onGo(i + 1)}>
            <canvas data-page={i + 1} style={{ aspectRatio: `1 / ${shape}` }} />
            <span>{i + 1}</span>
          </button>
        </li>
      ))}
    </ol>
  );
}
