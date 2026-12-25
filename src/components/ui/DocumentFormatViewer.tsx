import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { renderAsync as renderDocxAsync } from 'docx-preview';
import * as XLSX from 'xlsx';
import {
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  FileText,
  Highlighter,
  Layers,
  Loader2,
  ScrollText,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { ExtractedPageItem, ExtractedTableItem } from '../../types';
import { HighlightedText, findHighlightSpans } from './HighlightedText';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export type DocumentViewMode = 'WORD' | 'PDF' | 'EXCEL';

export interface DocumentFormatViewerProps {
  fileName: string;
  fileFormat: string;
  referenceLabel?: string;
  authorityLabel?: string;
  versionLabel?: string;
  pages: ExtractedPageItem[];
  tables?: ExtractedTableItem[];
  originalFileBuffer?: ArrayBuffer | null;
  originalFileLoading?: boolean;
  originalFileError?: string | null;
  activePageNumber?: number;
  onChangePage?: (pageNumber: number) => void;
  focusedPageNumber?: number;
  highlightSnippet?: string;
  searchQuery?: string;
  onClearHighlight?: () => void;
  defaultContinuous?: boolean;
}

export function inferDocumentViewMode(fileFormat: string, fileName?: string): DocumentViewMode {
  const fmt = (fileFormat || '').trim().toUpperCase();
  const ext = (fileName || '').split('.').pop()?.trim().toUpperCase() ?? '';
  if (fmt === 'XLSX' || fmt === 'XLS' || ext === 'XLSX' || ext === 'XLS' || ext === 'CSV') {
    return 'EXCEL';
  }
  if (fmt === 'DOCX' || fmt === 'DOC' || ext === 'DOCX' || ext === 'DOC') {
    return 'WORD';
  }
  return 'PDF';
}

function excelColumnLetter(index: number): string {
  let n = index;
  let label = '';
  while (n >= 0) {
    label = String.fromCharCode(65 + (n % 26)) + label;
    n = Math.floor(n / 26) - 1;
  }
  return label;
}

// ---------------------------------------------------------------------------
// 1. Original PDF Renderer (pdfjs-dist canvas + highlight overlay)
// ---------------------------------------------------------------------------
interface PdfHighlightRect {
  left: number;
  top: number;
  width: number;
  height: number;
  kind: 'citation' | 'search';
}

const PdfCanvasPage: React.FC<{
  pdfDoc: pdfjsLib.PDFDocumentProxy;
  pageNumber: number;
  zoomPct: number;
  totalPages: number;
  highlightSnippet?: string;
  searchQuery?: string;
  isFocusedPage: boolean;
}> = ({ pdfDoc, pageNumber, zoomPct, totalPages, highlightSnippet, searchQuery, isFocusedPage }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const firstHitRef = useRef<HTMLDivElement | null>(null);
  const [dims, setDims] = useState<{ width: number; height: number }>({ width: 760, height: 1020 });
  const [hlRects, setHlRects] = useState<PdfHighlightRect[]>([]);
  const [rendering, setRendering] = useState(true);

  useEffect(() => {
    let cancelled = false;
    let renderTask: pdfjsLib.RenderTask | null = null;
    setRendering(true);

    (async () => {
      try {
        const page = await pdfDoc.getPage(pageNumber);
        if (cancelled) return;
        const scale = (zoomPct / 100) * 1.3;
        const viewport = page.getViewport({ scale });
        if (!cancelled) {
          setDims({ width: Math.ceil(viewport.width), height: Math.ceil(viewport.height) });
        }

        const canvas = canvasRef.current;
        if (!canvas) return;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);

        renderTask = page.render({
          canvas,
          viewport,
          transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined,
        });
        await renderTask.promise;
        if (cancelled) return;

        // Build highlight overlays directly on top of the original PDF coordinates
        const effectiveSnippet = isFocusedPage ? highlightSnippet : undefined;
        if ((effectiveSnippet && effectiveSnippet.trim().length >= 8) || (searchQuery && searchQuery.trim().length >= 2)) {
          const textContent = await page.getTextContent();
          if (cancelled) return;

          interface MappedItem {
            start: number;
            end: number;
            left: number;
            top: number;
            width: number;
            height: number;
          }
          const mapped: MappedItem[] = [];
          const chunks: string[] = [];
          let cursor = 0;

          for (const rawItem of textContent.items) {
            if (!('str' in rawItem) || !rawItem.str || rawItem.str.trim().length === 0) continue;
            const tx = pdfjsLib.Util.transform(viewport.transform, rawItem.transform);
            const fontH = Math.hypot(tx[2], tx[3]) || (rawItem.height || 10) * scale;
            const boxW = Math.max(4, (rawItem.width || 0) * scale);
            const left = tx[4];
            const top = tx[5] - fontH * 0.88;
            const height = Math.max(10, fontH * 1.18);

            if (chunks.length > 0) {
              chunks.push(' ');
              cursor += 1;
            }
            const start = cursor;
            const str = rawItem.str;
            chunks.push(str);
            cursor += str.length;
            mapped.push({ start, end: cursor, left, top, width: boxW, height });
          }

          const joined = chunks.join('');
          const spans = findHighlightSpans(joined, effectiveSnippet, searchQuery);
          const rects: PdfHighlightRect[] = [];

          for (const span of spans) {
            for (const item of mapped) {
              const overlapStart = Math.max(span.start, item.start);
              const overlapEnd = Math.min(span.end, item.end);
              if (overlapEnd <= overlapStart) continue;
              const itemLen = Math.max(1, item.end - item.start);
              const fracStart = (overlapStart - item.start) / itemLen;
              const fracEnd = (overlapEnd - item.start) / itemLen;
              rects.push({
                left: item.left + fracStart * item.width,
                top: item.top,
                width: Math.max(4, (fracEnd - fracStart) * item.width),
                height: item.height,
                kind: span.kind,
              });
            }
          }
          if (!cancelled) setHlRects(rects);
        } else if (!cancelled) {
          setHlRects([]);
        }
      } catch {
        // Ignore cancelled task errors on rapid zoom/page switch
      } finally {
        if (!cancelled) setRendering(false);
      }
    })();

    return () => {
      cancelled = true;
      try {
        renderTask?.cancel();
      } catch {
        // ignore
      }
    };
  }, [pdfDoc, pageNumber, zoomPct, highlightSnippet, searchQuery, isFocusedPage]);

  useEffect(() => {
    if (!isFocusedPage) return;
    if (firstHitRef.current) {
      const id = window.setTimeout(() => {
        firstHitRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 140);
      return () => window.clearTimeout(id);
    }
    return undefined;
  }, [hlRects, isFocusedPage]);

  let assignedFirstCitation = false;

  return (
    <div
      style={{
        margin: '0 auto',
        width: dims.width,
        maxWidth: '100%',
        background: '#FFFFFF',
        boxShadow: '0 8px 24px rgba(0, 0, 0, 0.35)',
        border: isFocusedPage && highlightSnippet ? '2px solid #F28C28' : '1px solid #334155',
        borderRadius: 3,
        overflow: 'hidden',
      }}
    >
      <div
        style={{
          padding: '4px 12px',
          background: isFocusedPage && highlightSnippet ? '#FEF9C3' : '#F8FAFC',
          borderBottom: '1px solid #CBD5E1',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          fontSize: 11.5,
          fontWeight: 600,
          color: isFocusedPage && highlightSnippet ? '#713F12' : '#475569',
        }}
      >
        <span>Original PDF · Page {pageNumber} of {totalPages}</span>
        {rendering && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><Loader2 size={12} className="spin" /> Rendering...</span>}
        {!rendering && hlRects.some((r) => r.kind === 'citation') && (
          <span style={{ color: '#9A3412', fontWeight: 700 }}>Referenced area highlighted</span>
        )}
      </div>

      <div style={{ position: 'relative', width: dims.width, height: dims.height, overflowX: 'auto' }}>
        <canvas ref={canvasRef} style={{ display: 'block', width: dims.width, height: dims.height }} />
        <div
          style={{
            position: 'absolute',
            inset: 0,
            pointerEvents: 'none',
          }}
        >
          {hlRects.map((r, idx) => {
            const attachRef = r.kind === 'citation' && !assignedFirstCitation;
            if (attachRef) assignedFirstCitation = true;
            return (
              <div
                key={idx}
                ref={attachRef ? firstHitRef : undefined}
                style={{
                  position: 'absolute',
                  left: r.left - 1,
                  top: r.top - 1,
                  width: r.width + 2,
                  height: r.height + 2,
                  background: r.kind === 'citation' ? 'rgba(250, 204, 21, 0.48)' : 'rgba(56, 189, 248, 0.35)',
                  borderBottom: r.kind === 'citation' ? '2px solid #EA580C' : '2px solid #0284C7',
                  borderRadius: 2,
                  mixBlendMode: 'multiply',
                }}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
};

const OriginalPdfViewer: React.FC<{
  buffer: ArrayBuffer;
  activePageNumber?: number;
  onChangePage?: (pageNum: number) => void;
  continuous: boolean;
  zoomPct: number;
  focusedPageNumber?: number;
  highlightSnippet?: string;
  searchQuery?: string;
  onNumPages?: (n: number) => void;
  onRenderError: (msg: string) => void;
}> = ({
  buffer,
  activePageNumber = 1,
  continuous,
  zoomPct,
  focusedPageNumber,
  highlightSnippet,
  searchQuery,
  onNumPages,
  onRenderError,
}) => {
  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const loadingTask = pdfjsLib.getDocument({ data: buffer.slice(0) });

    (async () => {
      try {
        const loadedDoc = await loadingTask.promise;
        if (cancelled) return;
        setPdfDoc(loadedDoc);
        setNumPages(loadedDoc.numPages);
        onNumPages?.(loadedDoc.numPages);
      } catch (err) {
        if (!cancelled) {
          onRenderError(err instanceof Error ? err.message : 'Unable to parse original PDF');
        }
      }
    })();

    return () => {
      cancelled = true;
      loadingTask.destroy().catch(() => undefined);
    };
  }, [buffer]);

  const pageNumbersToRender = useMemo(() => {
    if (numPages === 0) return [];
    if (continuous) return Array.from({ length: numPages }, (_, i) => i + 1);
    const safe = Math.min(numPages, Math.max(1, activePageNumber || 1));
    return [safe];
  }, [numPages, continuous, activePageNumber]);

  if (!pdfDoc) {
    return (
      <div style={{ padding: 36, textAlign: 'center', color: '#E2E8F0' }}>
        <Loader2 size={20} className="spin" style={{ margin: '0 auto 8px' }} />
        <div>Loading original PDF pages...</div>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {pageNumbersToRender.map((pn) => (
        <PdfCanvasPage
          key={pn}
          pdfDoc={pdfDoc}
          pageNumber={pn}
          zoomPct={zoomPct}
          totalPages={numPages}
          highlightSnippet={highlightSnippet}
          searchQuery={searchQuery}
          isFocusedPage={focusedPageNumber != null ? pn === focusedPageNumber : Boolean(highlightSnippet)}
        />
      ))}
    </div>
  );
};

// ---------------------------------------------------------------------------
// 2. Original Word (.docx) Renderer (docx-preview DOM + exact highlight)
// ---------------------------------------------------------------------------
function clearDomHighlights(root: HTMLElement) {
  const existing = root.querySelectorAll('mark[data-gel-hl]');
  existing.forEach((mark) => {
    const parent = mark.parentNode;
    if (!parent) return;
    while (mark.firstChild) {
      parent.insertBefore(mark.firstChild, mark);
    }
    parent.removeChild(mark);
    parent.normalize();
  });
}

function applyHighlightToDomScope(
  scope: HTMLElement,
  highlightSnippet?: string,
  searchQuery?: string,
): HTMLElement | null {
  const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parentTag = node.parentElement?.tagName;
      if (parentTag === 'STYLE' || parentTag === 'SCRIPT') return NodeFilter.FILTER_REJECT;
      if (!node.nodeValue || node.nodeValue.length === 0) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });

  interface TextSegment {
    node: Text;
    start: number;
    end: number;
  }
  const segments: TextSegment[] = [];
  const parts: string[] = [];
  let cursor = 0;

  let cur: Node | null;
  while ((cur = walker.nextNode())) {
    const textNode = cur as Text;
    const val = textNode.nodeValue ?? '';
    const start = cursor;
    parts.push(val);
    cursor += val.length;
    segments.push({ node: textNode, start, end: cursor });
  }

  const fullText = parts.join('');
  const spans = findHighlightSpans(fullText, highlightSnippet, searchQuery);
  if (spans.length === 0) return null;

  let firstCitationEl: HTMLElement | null = null;

  // Apply replacements from end to start per node to preserve character offsets
  for (let sIdx = segments.length - 1; sIdx >= 0; sIdx -= 1) {
    const seg = segments[sIdx];
    const overlapping = spans
      .filter((sp) => sp.end > seg.start && sp.start < seg.end)
      .sort((a, b) => b.start - a.start);
    if (overlapping.length === 0) continue;

    let targetNode: Text = seg.node;
    for (const sp of overlapping) {
      const localStart = Math.max(0, sp.start - seg.start);
      const localEnd = Math.min(targetNode.length, sp.end - seg.start);
      if (localEnd <= localStart) continue;

      const midNode = targetNode.splitText(localStart);
      midNode.splitText(localEnd - localStart);

      const mark = document.createElement('mark');
      mark.setAttribute('data-gel-hl', sp.kind);
      mark.style.background = sp.kind === 'citation' ? 'rgba(254, 240, 138, 0.94)' : '#BAE6FD';
      mark.style.color = '#1E293B';
      mark.style.borderBottom = sp.kind === 'citation' ? '2px solid #F28C28' : '2px solid #0284C7';
      mark.style.borderRadius = '3px';
      mark.style.padding = '1px 2px';

      midNode.parentNode?.replaceChild(mark, midNode);
      mark.appendChild(midNode);
      if (sp.kind === 'citation') {
        firstCitationEl = mark;
      }
    }
  }

  return firstCitationEl;
}

const OriginalDocxViewer: React.FC<{
  buffer: ArrayBuffer;
  zoomPct: number;
  activePageNumber?: number;
  focusedPageNumber?: number;
  highlightSnippet?: string;
  searchQuery?: string;
  onNumPages?: (n: number) => void;
  onRenderError: (msg: string) => void;
}> = ({
  buffer,
  zoomPct,
  activePageNumber,
  focusedPageNumber,
  highlightSnippet,
  searchQuery,
  onNumPages,
  onRenderError,
}) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [rendered, setRendered] = useState(false);

  useEffect(() => {
    const container = hostRef.current;
    if (!container) return;
    let cancelled = false;
    setRendered(false);
    container.innerHTML = '';

    renderDocxAsync(buffer.slice(0), container, undefined, {
      inWrapper: true,
      ignoreWidth: false,
      ignoreHeight: false,
      ignoreFonts: false,
      breakPages: true,
      renderHeaders: true,
      renderFooters: true,
      useBase64URL: true,
    })
      .then(() => {
        if (cancelled) return;
        const sections = container.querySelectorAll('section.docx');
        if (sections.length > 0) onNumPages?.(sections.length);
        setRendered(true);
      })
      .catch((err) => {
        if (!cancelled) {
          onRenderError(err instanceof Error ? err.message : 'Unable to parse original Word document');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [buffer]);

  useEffect(() => {
    const container = hostRef.current;
    if (!container || !rendered) return;

    clearDomHighlights(container);

    const sections = Array.from(container.querySelectorAll('section.docx')) as HTMLElement[];
    let firstHit: HTMLElement | null = null;

    if (highlightSnippet || (searchQuery && searchQuery.trim().length >= 2)) {
      if (focusedPageNumber && sections[focusedPageNumber - 1]) {
        firstHit = applyHighlightToDomScope(sections[focusedPageNumber - 1], highlightSnippet, searchQuery);
      }
      if (!firstHit) {
        firstHit = applyHighlightToDomScope(container, highlightSnippet, searchQuery);
      }
    }

    if (firstHit) {
      window.setTimeout(() => {
        firstHit?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 120);
    } else if (activePageNumber && sections[activePageNumber - 1]) {
      sections[activePageNumber - 1].scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [rendered, highlightSnippet, searchQuery, focusedPageNumber, activePageNumber]);

  return (
    <div style={{ position: 'relative' }}>
      {!rendered && (
        <div style={{ padding: 36, textAlign: 'center', color: '#475569' }}>
          <Loader2 size={20} className="spin" style={{ margin: '0 auto 8px' }} />
          <div>Rendering original Word (.docx) document...</div>
        </div>
      )}
      <div
        ref={hostRef}
        style={{
          zoom: zoomPct / 100,
        }}
      />
    </div>
  );
};

// ---------------------------------------------------------------------------
// 3. Original Excel (.xlsx/.xls) Workbook Renderer (SheetJS)
// ---------------------------------------------------------------------------
interface ParsedXlsxCell {
  value: string;
  formula?: string;
  rowSpan: number;
  colSpan: number;
  hidden: boolean;
}

interface ParsedXlsxSheet {
  name: string;
  colCount: number;
  grid: ParsedXlsxCell[][];
}

function parseWorkbookSheets(buffer: ArrayBuffer): ParsedXlsxSheet[] {
  const wb = XLSX.read(buffer.slice(0), { type: 'array' });
  const parsedSheets: ParsedXlsxSheet[] = [];

  for (const sheetName of wb.SheetNames) {
    const ws = wb.Sheets[sheetName];
    const ref = ws['!ref'];
    if (!ref) {
      parsedSheets.push({ name: sheetName, colCount: 1, grid: [] });
      continue;
    }
    const range = XLSX.utils.decode_range(ref);
    const maxRows = Math.min(range.e.r, range.s.r + 300);
    const maxCols = Math.min(range.e.c, range.s.c + 30);
    const rowCount = maxRows - range.s.r + 1;
    const colCount = maxCols - range.s.c + 1;

    const merges = ws['!merges'] ?? [];
    const mergeMasterMap = new Map<string, { rowSpan: number; colSpan: number }>();
    const coveredSet = new Set<string>();

    for (const m of merges) {
      const rs = m.e.r - m.s.r + 1;
      const cs = m.e.c - m.s.c + 1;
      mergeMasterMap.set(`${m.s.r},${m.s.c}`, { rowSpan: rs, colSpan: cs });
      for (let r = m.s.r; r <= m.e.r; r += 1) {
        for (let c = m.s.c; c <= m.e.c; c += 1) {
          if (r === m.s.r && c === m.s.c) continue;
          coveredSet.add(`${r},${c}`);
        }
      }
    }

    const grid: ParsedXlsxCell[][] = [];
    for (let r = range.s.r; r <= maxRows; r += 1) {
      const rowCells: ParsedXlsxCell[] = [];
      for (let c = range.s.c; c <= maxCols; c += 1) {
        const addr = XLSX.utils.encode_cell({ r, c });
        const cell = ws[addr] as XLSX.CellObject | undefined;
        const val = cell ? (cell.w ?? (cell.v != null ? String(cell.v) : '')) : '';
        const mergeInfo = mergeMasterMap.get(`${r},${c}`);
        rowCells.push({
          value: val,
          formula: cell?.f ? `=${cell.f}` : undefined,
          rowSpan: mergeInfo?.rowSpan ?? 1,
          colSpan: mergeInfo?.colSpan ?? 1,
          hidden: coveredSet.has(`${r},${c}`),
        });
      }
      grid.push(rowCells);
    }

    if (rowCount > 0) {
      parsedSheets.push({ name: sheetName, colCount: Math.max(1, colCount), grid });
    }
  }
  return parsedSheets;
}

const OriginalXlsxViewer: React.FC<{
  buffer: ArrayBuffer;
  zoomPct: number;
  highlightSnippet?: string;
  searchQuery?: string;
  onRenderError: (msg: string) => void;
}> = ({ buffer, zoomPct, highlightSnippet, searchQuery, onRenderError }) => {
  const [activeSheetIdx, setActiveSheetIdx] = useState(0);
  const [selectedCell, setSelectedCell] = useState<{ coord: string; text: string } | null>(null);

  const sheets = useMemo(() => {
    try {
      return parseWorkbookSheets(buffer);
    } catch (err) {
      onRenderError(err instanceof Error ? err.message : 'Unable to parse Excel workbook');
      return [];
    }
  }, [buffer]);

  useEffect(() => {
    if ((!highlightSnippet && !searchQuery) || sheets.length === 0) return;
    const hitIdx = sheets.findIndex((sh) =>
      sh.grid.some((row) =>
        row.some((c) => !c.hidden && findHighlightSpans(c.value, highlightSnippet, searchQuery).length > 0),
      ),
    );
    if (hitIdx >= 0) setActiveSheetIdx(hitIdx);
  }, [sheets, highlightSnippet, searchQuery]);

  const currentSheet = sheets[Math.min(activeSheetIdx, Math.max(0, sheets.length - 1))];

  if (!currentSheet) {
    return <div style={{ padding: 28, textAlign: 'center', color: 'var(--text-secondary)' }}>No worksheets found in workbook.</div>;
  }

  return (
    <div style={{ background: '#FFFFFF', display: 'flex', flexDirection: 'column' }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          padding: '6px 12px',
          background: '#F8FAFC',
          borderBottom: '1px solid #CBD5E1',
          fontSize: 12,
        }}
      >
        <span
          className="mono"
          style={{
            minWidth: 54,
            textAlign: 'center',
            padding: '2px 8px',
            background: '#FFFFFF',
            border: '1px solid #CBD5E1',
            borderRadius: 4,
            fontWeight: 700,
            color: '#217346',
          }}
        >
          {selectedCell?.coord ?? 'A1'}
        </span>
        <span style={{ fontStyle: 'italic', fontWeight: 700, color: '#217346', fontFamily: 'serif', fontSize: 14 }}>fx</span>
        <div
          style={{
            flex: 1,
            padding: '3px 10px',
            background: '#FFFFFF',
            border: '1px solid #CBD5E1',
            borderRadius: 4,
            color: '#1E293B',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          {selectedCell?.text || `${currentSheet.name} · ${currentSheet.grid.length} rows`}
        </div>
      </div>

      <div style={{ maxHeight: 580, overflow: 'auto' }}>
        <table
          style={{
            width: '100%',
            borderCollapse: 'collapse',
            fontSize: Math.round(12.5 * (zoomPct / 100)),
            fontFamily: "'Calibri', 'Segoe UI', system-ui, sans-serif",
          }}
        >
          <thead>
            <tr style={{ background: '#E5E7EB', position: 'sticky', top: 0, zIndex: 2 }}>
              <th style={{ width: 42, border: '1px solid #CBD5E1', padding: '5px 6px' }} />
              {Array.from({ length: currentSheet.colCount }, (_, cIdx) => (
                <th
                  key={cIdx}
                  style={{
                    border: '1px solid #CBD5E1',
                    padding: '5px 10px',
                    textAlign: 'center',
                    fontWeight: 700,
                    color: '#334155',
                  }}
                >
                  {excelColumnLetter(cIdx)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {currentSheet.grid.map((row, rIdx) => {
              const rowHit = row.some(
                (cell) => !cell.hidden && findHighlightSpans(cell.value, highlightSnippet, searchQuery).length > 0,
              );
              return (
                <tr key={rIdx} style={{ background: rowHit ? '#FFFBEB' : rIdx === 0 ? '#F0FDF4' : '#FFFFFF' }}>
                  <td
                    style={{
                      border: '1px solid #CBD5E1',
                      padding: '5px 6px',
                      textAlign: 'center',
                      fontSize: 11,
                      fontWeight: 600,
                      color: rowHit ? '#9A3412' : '#64748B',
                      background: rowHit ? '#FEF08A' : '#F3F4F6',
                    }}
                  >
                    {rIdx + 1}
                  </td>
                  {row.map((cell, cIdx) => {
                    if (cell.hidden) return null;
                    const coord = `${excelColumnLetter(cIdx)}${rIdx + 1}`;
                    const cellHit =
                      Boolean(highlightSnippet) &&
                      findHighlightSpans(cell.value, highlightSnippet, undefined).length > 0;
                    const isSelected = selectedCell?.coord === coord;
                    return (
                      <td
                        key={cIdx}
                        rowSpan={cell.rowSpan}
                        colSpan={cell.colSpan}
                        onClick={() => setSelectedCell({ coord, text: cell.formula ? `${cell.formula} (${cell.value})` : cell.value })}
                        style={{
                          border: isSelected ? '2px solid #217346' : '1px solid #DCE3E8',
                          padding: '6px 10px',
                          verticalAlign: 'top',
                          cursor: 'cell',
                          fontWeight: rIdx === 0 ? 700 : 400,
                          color: '#1E293B',
                        }}
                      >
                        <HighlightedText
                          text={cell.value}
                          highlightSnippet={highlightSnippet}
                          searchQuery={searchQuery}
                          autoScroll={cellHit}
                        />
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 4,
          padding: '6px 10px',
          background: '#E5E7EB',
          borderTop: '1px solid #CBD5E1',
          overflowX: 'auto',
        }}
      >
        {sheets.map((sh, idx) => {
          const active = idx === activeSheetIdx;
          return (
            <button
              key={sh.name}
              type="button"
              onClick={() => {
                setActiveSheetIdx(idx);
                setSelectedCell(null);
              }}
              style={{
                border: active ? '1px solid #CBD5E1' : '1px solid transparent',
                borderBottom: active ? '3px solid #217346' : '3px solid transparent',
                background: active ? '#FFFFFF' : '#F3F4F6',
                color: active ? '#14532D' : '#475569',
                padding: '4px 12px',
                borderRadius: '5px 5px 0 0',
                fontSize: 12,
                fontWeight: active ? 700 : 500,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              {sh.name}
            </button>
          );
        })}
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// 4. Unified Document Viewer (Renders Original Uploaded Binary; Text Fallback Only If Offline/Seeded)
// ---------------------------------------------------------------------------
export const DocumentFormatViewer: React.FC<DocumentFormatViewerProps> = ({
  fileName,
  fileFormat,
  referenceLabel = 'Gujarat Energy Limited',
  authorityLabel = 'Gujarat Energy Limited',
  versionLabel = 'v1.0',
  pages,
  tables = [],
  originalFileBuffer,
  originalFileLoading = false,
  originalFileError = null,
  activePageNumber,
  onChangePage,
  focusedPageNumber,
  highlightSnippet,
  searchQuery,
  onClearHighlight,
  defaultContinuous = false,
}) => {
  const nativeMode = inferDocumentViewMode(fileFormat, fileName);
  const [continuous, setContinuous] = useState<boolean>(defaultContinuous);
  const [zoomPct, setZoomPct] = useState<number>(100);
  const [renderFallbackReason, setRenderFallbackReason] = useState<string | null>(null);
  const [showTextExtract, setShowTextExtract] = useState<boolean>(false);
  const [binaryTotalPages, setBinaryTotalPages] = useState<number>(pages.length);

  useEffect(() => {
    setContinuous(defaultContinuous);
    setRenderFallbackReason(null);
    setShowTextExtract(false);
    setBinaryTotalPages(pages.length);
  }, [fileName, fileFormat, defaultContinuous, originalFileBuffer]);

  useEffect(() => {
    if (pages.length > 0 && binaryTotalPages === 0) {
      setBinaryTotalPages(pages.length);
    }
  }, [pages.length, binaryTotalPages]);

  const hasOriginalBinary = Boolean(originalFileBuffer && originalFileBuffer.byteLength > 0 && !renderFallbackReason);
  const displayPageCount = Math.max(binaryTotalPages, pages.length, 1);
  const currentSafePage = Math.min(displayPageCount, Math.max(1, activePageNumber ?? focusedPageNumber ?? 1));

  const ribbonColor =
    nativeMode === 'WORD' ? '#2B579A' : nativeMode === 'EXCEL' ? '#217346' : '#323639';
  const ribbonTitle =
    nativeMode === 'WORD'
      ? 'Original Word Document (.docx)'
      : nativeMode === 'EXCEL'
        ? 'Original Excel Workbook'
        : 'Original PDF Document';

  const fallbackPageObj =
    pages.find((p) => p.pageNumber === currentSafePage) ?? pages[0];
  const fallbackVisiblePages = continuous ? pages : fallbackPageObj ? [fallbackPageObj] : [];

  return (
    <div
      style={{
        border: '1px solid var(--border-strong)',
        borderRadius: 10,
        overflow: 'hidden',
        background: '#F3F4F6',
        boxShadow: '0 2px 10px rgba(15, 23, 42, 0.06)',
      }}
    >
      {/* Top Ribbon */}
      <div
        style={{
          background: ribbonColor,
          color: '#FFFFFF',
          padding: '9px 14px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 10,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
          {nativeMode === 'EXCEL' ? (
            <FileSpreadsheet size={17} />
          ) : nativeMode === 'WORD' ? (
            <FileText size={17} />
          ) : (
            <ScrollText size={17} />
          )}
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 12.5, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {hasOriginalBinary ? ribbonTitle : 'Document Preview'} — {fileName}
            </div>
            <div style={{ fontSize: 11, opacity: 0.85 }}>
              {referenceLabel} · {versionLabel} · {displayPageCount} page{displayPageCount === 1 ? '' : 's'}
            </div>
          </div>
        </div>

        {hasOriginalBinary && pages.length > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 4, background: 'rgba(0,0,0,0.22)', padding: 3, borderRadius: 7 }}>
            <button
              type="button"
              onClick={() => setShowTextExtract(false)}
              style={{
                border: 'none',
                borderRadius: 5,
                padding: '4px 10px',
                fontSize: 11.5,
                fontWeight: 600,
                cursor: 'pointer',
                background: !showTextExtract ? '#FFFFFF' : 'transparent',
                color: !showTextExtract ? ribbonColor : '#FFFFFF',
              }}
            >
              Original File
            </button>
            <button
              type="button"
              onClick={() => setShowTextExtract(true)}
              style={{
                border: 'none',
                borderRadius: 5,
                padding: '4px 10px',
                fontSize: 11.5,
                fontWeight: 600,
                cursor: 'pointer',
                background: showTextExtract ? '#FFFFFF' : 'transparent',
                color: showTextExtract ? ribbonColor : '#FFFFFF',
              }}
            >
              Extracted Text
            </button>
          </div>
        )}
      </div>

      {/* Navigation, Highlight Indicator & Zoom Bar */}
      <div
        style={{
          background: '#F8FAFC',
          borderBottom: '1px solid #CBD5E1',
          padding: '7px 14px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 10,
          fontSize: 12,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          {(nativeMode !== 'EXCEL' || showTextExtract) && displayPageCount > 0 && (
            <>
              {nativeMode !== 'WORD' && (
                <>
                  <button
                    type="button"
                    className={`btn btn-sm ${!continuous ? 'btn-primary' : 'btn-secondary'}`}
                    onClick={() => setContinuous(false)}
                  >
                    Single Page
                  </button>
                  <button
                    type="button"
                    className={`btn btn-sm ${continuous ? 'btn-primary' : 'btn-secondary'}`}
                    onClick={() => setContinuous(true)}
                  >
                    <Layers size={13} /> All Pages ({displayPageCount})
                  </button>
                </>
              )}
              {(!continuous || nativeMode === 'WORD') && onChangePage && displayPageCount > 1 && (
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4, marginLeft: 4 }}>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={currentSafePage <= 1}
                    onClick={() => onChangePage(Math.max(1, currentSafePage - 1))}
                  >
                    <ChevronLeft size={13} />
                  </button>
                  <span style={{ fontWeight: 600, padding: '0 6px' }}>
                    Page {currentSafePage} / {displayPageCount}
                  </span>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={currentSafePage >= displayPageCount}
                    onClick={() => onChangePage(Math.min(displayPageCount, currentSafePage + 1))}
                  >
                    <ChevronRight size={13} />
                  </button>
                </div>
              )}
            </>
          )}

          {highlightSnippet && (
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                background: '#FEF08A',
                color: '#713F12',
                border: '1px solid #F28C28',
                borderRadius: 6,
                padding: '3px 9px',
                fontWeight: 600,
              }}
            >
              <Highlighter size={13} />
              <span>Highlighted Reference{focusedPageNumber ? ` (Page ${focusedPageNumber})` : ''}</span>
              {onClearHighlight && (
                <button
                  type="button"
                  onClick={onClearHighlight}
                  style={{
                    border: 'none',
                    background: 'rgba(113,63,18,0.12)',
                    color: '#713F12',
                    borderRadius: 4,
                    padding: '1px 6px',
                    fontSize: 11,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Clear
                </button>
              )}
            </span>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={zoomPct <= 80}
            onClick={() => setZoomPct((z) => Math.max(80, z - 10))}
            aria-label="Zoom out"
          >
            <ZoomOut size={13} />
          </button>
          <span className="mono" style={{ fontSize: 11.5, fontWeight: 600, minWidth: 42, textAlign: 'center' }}>
            {zoomPct}%
          </span>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={zoomPct >= 130}
            onClick={() => setZoomPct((z) => Math.min(130, z + 10))}
            aria-label="Zoom in"
          >
            <ZoomIn size={13} />
          </button>
        </div>
      </div>

      {/* Content Viewport */}
      {originalFileLoading ? (
        <div style={{ padding: 48, textAlign: 'center', color: '#475569', background: '#FFFFFF' }}>
          <Loader2 size={22} className="spin" style={{ margin: '0 auto 10px' }} />
          <div style={{ fontWeight: 600 }}>Loading original uploaded file ({fileName})...</div>
        </div>
      ) : hasOriginalBinary && !showTextExtract && originalFileBuffer ? (
        nativeMode === 'PDF' ? (
          <div style={{ background: '#525659', padding: '22px 14px', maxHeight: 680, overflowY: 'auto' }}>
            <OriginalPdfViewer
              buffer={originalFileBuffer}
              activePageNumber={currentSafePage}
              onChangePage={onChangePage}
              continuous={continuous}
              zoomPct={zoomPct}
              focusedPageNumber={focusedPageNumber}
              highlightSnippet={highlightSnippet}
              searchQuery={searchQuery}
              onNumPages={setBinaryTotalPages}
              onRenderError={(msg) => setRenderFallbackReason(msg)}
            />
          </div>
        ) : nativeMode === 'WORD' ? (
          <div style={{ background: '#E5E7EB', padding: '16px 10px', maxHeight: 680, overflow: 'auto' }}>
            <OriginalDocxViewer
              buffer={originalFileBuffer}
              zoomPct={zoomPct}
              activePageNumber={currentSafePage}
              focusedPageNumber={focusedPageNumber}
              highlightSnippet={highlightSnippet}
              searchQuery={searchQuery}
              onNumPages={setBinaryTotalPages}
              onRenderError={(msg) => setRenderFallbackReason(msg)}
            />
          </div>
        ) : (
          <OriginalXlsxViewer
            buffer={originalFileBuffer}
            zoomPct={zoomPct}
            highlightSnippet={highlightSnippet}
            searchQuery={searchQuery}
            onRenderError={(msg) => setRenderFallbackReason(msg)}
          />
        )
      ) : (
        /* Fallback when seeded record has no uploaded binary yet or user clicked Extracted Text */
        <div style={{ background: '#F8FAFC', padding: '20px 16px', maxHeight: 660, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 16 }}>
          {(originalFileError || renderFallbackReason) && (
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', padding: '8px 12px', background: '#FFFFFF', border: '1px solid var(--border-color)', borderRadius: 6 }}>
              Showing indexed document pages ({renderFallbackReason || originalFileError}).
            </div>
          )}
          {fallbackVisiblePages.length === 0 ? (
            <div style={{ padding: 32, textAlign: 'center', color: 'var(--text-secondary)', background: '#FFFFFF', borderRadius: 8 }}>
              No pages available for preview.
            </div>
          ) : (
            fallbackVisiblePages.map((pg) => {
              const isFocusedPage = focusedPageNumber != null ? pg.pageNumber === focusedPageNumber : Boolean(highlightSnippet);
              return (
                <div
                  key={pg.pageNumber}
                  style={{
                    background: '#FFFFFF',
                    borderRadius: 8,
                    border: isFocusedPage && highlightSnippet ? '2px solid #F28C28' : '1px solid var(--border-color)',
                    padding: 20,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10, paddingBottom: 8, borderBottom: '1px solid var(--border-color)' }}>
                    <span style={{ fontWeight: 700, fontSize: 13.5, color: 'var(--gel-blue-dark)' }}>
                      {authorityLabel} · Page {pg.pageNumber}: {(pg.heading || '').replace(/^Azure DI\s+/i, '')}
                    </span>
                    <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{versionLabel}</span>
                  </div>
                  <pre style={{ margin: 0, whiteSpace: 'pre-wrap', fontFamily: 'inherit', fontSize: Math.round(13.5 * (zoomPct / 100)), lineHeight: 1.65 }}>
                    <HighlightedText
                      text={pg.content}
                      highlightSnippet={isFocusedPage ? highlightSnippet : undefined}
                      searchQuery={searchQuery}
                      autoScroll={isFocusedPage}
                    />
                  </pre>
                  {tables
                    .filter((t) => t.pageNumber === pg.pageNumber || (t.pageNumber == null && pg.pageNumber === pages[0]?.pageNumber))
                    .map((tbl) => (
                      <div key={tbl.tableIndex} style={{ marginTop: 14, border: '1px solid var(--border-color)', borderRadius: 6, overflow: 'hidden' }}>
                        <div style={{ padding: '6px 10px', background: 'var(--bg-subtle)', fontWeight: 700, fontSize: 12 }}>
                          {(tbl.title || '').replace(/^Azure DI\s+/i, '')}
                        </div>
                        <div className="table-wrap">
                          <table className="data-table table-compact">
                            <thead>
                              <tr>{tbl.headers.map((h, i) => <th key={i}>{h || `Column ${i + 1}`}</th>)}</tr>
                            </thead>
                            <tbody>
                              {tbl.rows.map((row, rIdx) => (
                                <tr key={rIdx}>
                                  {row.map((cell, cIdx) => (
                                    <td key={cIdx}>
                                      <HighlightedText text={cell} highlightSnippet={isFocusedPage ? highlightSnippet : undefined} searchQuery={searchQuery} />
                                    </td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    ))}
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
};
