import React, { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy, type RenderTask } from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export default function CrPdfPreview({ contentBase64, filename }: { contentBase64: string; filename: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const task = getDocument({ data: Uint8Array.from(atob(contentBase64), char => char.charCodeAt(0)) });
    let active = true;
    task.promise.then(document => {
      if (active) setPdf(document);
    }).catch(() => {
      if (active) setError("Could not preview this PDF. You can still download it.");
    });
    return () => {
      active = false;
      void task.destroy().catch(() => {});
    };
  }, [contentBase64]);

  useEffect(() => {
    if (!pdf) return;
    let active = true;
    let render: RenderTask | undefined;
    setReady(false);
    setError("");
    void (async () => {
      const page = await pdf.getPage(pageNumber);
      const element = canvas.current;
      if (!element || !active) return;
      const size = page.getViewport({ scale: 1 });
      const scale = Math.min(1600 / size.width, 2200 / size.height, 2);
      const viewport = page.getViewport({ scale });
      element.width = Math.ceil(viewport.width);
      element.height = Math.ceil(viewport.height);
      render = page.render({ canvas: element, viewport });
      await render.promise;
      if (active) setReady(true);
    })().catch(() => {
      if (active) setError("Could not render this page. You can still download the PDF.");
    });
    return () => {
      active = false;
      render?.cancel();
    };
  }, [pdf, pageNumber]);

  return <div className="cr-pdf-preview">
    {pdf && pdf.numPages > 1 && <nav className="cr-pdf-pagination" aria-label="PDF pages">
      <button type="button" className="cr-document-button" aria-label="Previous PDF page" disabled={pageNumber <= 1}
        onClick={() => setPageNumber(current => current - 1)}><ChevronLeft size={16} /></button>
      <span aria-live="polite">Page {pageNumber} of {pdf.numPages}</span>
      <button type="button" className="cr-document-button" aria-label="Next PDF page" disabled={pageNumber >= pdf.numPages}
        onClick={() => setPageNumber(current => current + 1)}><ChevronRight size={16} /></button>
    </nav>}
    {error ? <p role="alert">{error}</p> : !ready && <p role="status">Rendering PDF…</p>}
    <canvas ref={canvas} role="img" aria-label={`${filename}, page ${pageNumber}`} hidden={!ready} />
  </div>;
}
