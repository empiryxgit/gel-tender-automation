import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  FileText,
  Highlighter,
  Layers,
  ScrollText,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { ExtractedPageItem, ExtractedTableItem } from '../../types';
import { HighlightedText, findHighlightSpans } from './HighlightedText';

export type DocumentViewMode = 'WORD' | 'PDF' | 'EXCEL';

export interface DocumentFormatViewerProps {
  fileName: string;
  fileFormat: string;
  referenceLabel?: string;
  authorityLabel?: string;
  versionLabel?: string;
  pages: ExtractedPageItem[];
  tables?: ExtractedTableItem[];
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

type ParsedBlock =
  | { kind: 'h1' | 'h2' | 'paragraph'; text: string }
  | { kind: 'bullet'; marker: string; text: string }
  | { kind: 'kv'; key: string; value: string; raw: string };

function parsePageContentToBlocks(content: string): ParsedBlock[] {
  const lines = content.split(/\r?\n/);
  const blocks: ParsedBlock[] = [];
  let paragraphBuf: string[] = [];

  const flushParagraph = () => {
    if (paragraphBuf.length > 0) {
      blocks.push({ kind: 'paragraph', text: paragraphBuf.join(' ') });
      paragraphBuf = [];
    }
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      flushParagraph();
      continue;
    }

    // Major numbered/clause headings (e.g. "1. Scope", "SECTION II", "CLAUSE 4.2 - ...")
    if (
      /^(?:SECTION|CLAUSE|ARTICLE|CHAPTER|ANNEXURE|APPENDIX|PART)\s+[A-Z0-9IVX.-]+/i.test(trimmed) ||
      (/^[A-Z0-9][A-Z0-9\s,&/()-]{4,75}$/.test(trimmed) && /[A-Z]{3}/.test(trimmed))
    ) {
      flushParagraph();
      blocks.push({ kind: 'h1', text: trimmed });
      continue;
    }

    // Sub-headings like "1.2 Technical Qualification:" or "2.1 Minimum Turnover"
    if (/^\d+(?:\.\d+){0,3}[.)]?\s+[A-Z][^\n]{2,95}$/.test(trimmed) && trimmed.length < 105 && !trimmed.endsWith('.')) {
      flushParagraph();
      blocks.push({ kind: 'h2', text: trimmed });
      continue;
    }

    // Bulleted or lettered list items
    const bulletMatch = trimmed.match(/^([•\-*]|\([a-z0-9ivx]+\)|[a-z0-9]+\))\s+(.+)$/i);
    if (bulletMatch) {
      flushParagraph();
      blocks.push({ kind: 'bullet', marker: bulletMatch[1], text: bulletMatch[2] });
      continue;
    }

    // Key: Value structured metadata lines
    const kvMatch = trimmed.match(/^([A-Za-z][A-Za-z0-9\s/&()-]{2,42}):\s+(.+)$/);
    if (kvMatch && !trimmed.startsWith('http')) {
      flushParagraph();
      blocks.push({ kind: 'kv', key: kvMatch[1], value: kvMatch[2], raw: trimmed });
      continue;
    }

    paragraphBuf.push(trimmed);
  }
  flushParagraph();
  return blocks;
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

interface ExcelSheetModel {
  id: string;
  title: string;
  headers: string[];
  rows: string[][];
}

export const DocumentFormatViewer: React.FC<DocumentFormatViewerProps> = ({
  fileName,
  fileFormat,
  referenceLabel = 'Gujarat Energy Limited',
  authorityLabel = 'Gujarat Energy Limited',
  versionLabel = 'v1.0',
  pages,
  tables = [],
  activePageNumber,
  onChangePage,
  focusedPageNumber,
  highlightSnippet,
  searchQuery,
  onClearHighlight,
  defaultContinuous = false,
}) => {
  const [viewMode, setViewMode] = useState<DocumentViewMode>(() => inferDocumentViewMode(fileFormat, fileName));
  const [continuous, setContinuous] = useState<boolean>(defaultContinuous);
  const [zoomPct, setZoomPct] = useState<number>(100);
  const [activeSheetIdx, setActiveSheetIdx] = useState<number>(0);
  const [selectedCellCoord, setSelectedCellCoord] = useState<{ coord: string; text: string } | null>(null);

  useEffect(() => {
    setViewMode(inferDocumentViewMode(fileFormat, fileName));
    setContinuous(defaultContinuous);
    setActiveSheetIdx(0);
    setSelectedCellCoord(null);
  }, [fileName, fileFormat, defaultContinuous]);

  const currentPageIdx = useMemo(() => {
    if (pages.length === 0) return 0;
    if (activePageNumber != null) {
      const hit = pages.findIndex((p) => p.pageNumber === activePageNumber);
      if (hit >= 0) return hit;
    }
    return 0;
  }, [pages, activePageNumber]);

  const visiblePages = useMemo(() => {
    if (pages.length === 0) return [];
    if (continuous) return pages;
    return [pages[currentPageIdx] ?? pages[0]];
  }, [pages, continuous, currentPageIdx]);

  // Build Excel sheets from extracted tables + page content lines
  const excelSheets = useMemo<ExcelSheetModel[]>(() => {
    const sheets: ExcelSheetModel[] = [];
    tables.forEach((tbl, idx) => {
      sheets.push({
        id: `tbl-${tbl.tableIndex ?? idx}`,
        title: tbl.title || `Sheet ${idx + 1}`,
        headers: tbl.headers.length > 0 ? tbl.headers : ['Column A', 'Column B', 'Column C'],
        rows: tbl.rows,
      });
    });

    const lineRows: string[][] = [];
    pages.forEach((p) => {
      const lines = p.content.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      if (lines.length === 0) {
        lineRows.push([`Page ${p.pageNumber}`, p.heading, '']);
      } else {
        lines.forEach((ln) => {
          if (ln.includes('|')) {
            const parts = ln.split('|').map((s) => s.trim()).filter(Boolean);
            lineRows.push([`Page ${p.pageNumber}`, parts[0] ?? p.heading, parts.slice(1).join(' · ')]);
          } else if (ln.includes('\t')) {
            const parts = ln.split('\t').map((s) => s.trim());
            lineRows.push([`Page ${p.pageNumber}`, parts[0] ?? p.heading, parts.slice(1).join(' · ')]);
          } else {
            const kv = ln.match(/^([^:]{2,42}):\s+(.+)$/);
            if (kv && !ln.startsWith('http')) {
              lineRows.push([`Page ${p.pageNumber}`, kv[1].trim(), kv[2].trim()]);
            } else {
              lineRows.push([`Page ${p.pageNumber}`, p.heading, ln]);
            }
          }
        });
      }
    });

    sheets.push({
      id: 'doc-rows',
      title: tables.length > 0 ? 'Document Clauses & Notes' : 'Sheet1 (Document Data)',
      headers: ['Page', 'Section / Attribute', 'Extracted Value / Clause Text'],
      rows: lineRows,
    });
    return sheets;
  }, [tables, pages]);

  // Auto-select sheet containing highlighted text when in Excel view
  useEffect(() => {
    if (viewMode !== 'EXCEL' || (!highlightSnippet && !searchQuery)) return;
    const hitSheetIdx = excelSheets.findIndex((sh) =>
      sh.rows.some((r) =>
        r.some((cell) => findHighlightSpans(cell, highlightSnippet, searchQuery).length > 0),
      ),
    );
    if (hitSheetIdx >= 0) {
      setActiveSheetIdx(hitSheetIdx);
    }
  }, [viewMode, highlightSnippet, searchQuery, excelSheets]);

  const currentSheet = excelSheets[Math.min(activeSheetIdx, Math.max(0, excelSheets.length - 1))];

  const ribbonColor =
    viewMode === 'WORD' ? '#2B579A' : viewMode === 'EXCEL' ? '#217346' : '#323639';
  const ribbonAccentLabel =
    viewMode === 'WORD' ? 'Word Environment' : viewMode === 'EXCEL' ? 'Excel Workbook' : 'PDF Document Reader';

  const handleStepPage = (delta: number) => {
    if (pages.length === 0 || !onChangePage) return;
    const nextIdx = Math.min(pages.length - 1, Math.max(0, currentPageIdx + delta));
    onChangePage(pages[nextIdx].pageNumber);
  };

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
      {/* Top Application Ribbon Bar */}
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
          {viewMode === 'EXCEL' ? (
            <FileSpreadsheet size={17} />
          ) : viewMode === 'WORD' ? (
            <FileText size={17} />
          ) : (
            <ScrollText size={17} />
          )}
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 12.5, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {ribbonAccentLabel} — {fileName}
            </div>
            <div style={{ fontSize: 11, opacity: 0.85 }}>
              {referenceLabel} · {versionLabel} · {pages.length} page{pages.length === 1 ? '' : 's'}
            </div>
          </div>
        </div>

        {/* View Mode Switcher: Word / PDF / Excel */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 4, background: 'rgba(0,0,0,0.22)', padding: 3, borderRadius: 7 }}>
          {(
            [
              { id: 'WORD', label: 'Word View', icon: FileText },
              { id: 'PDF', label: 'PDF View', icon: ScrollText },
              { id: 'EXCEL', label: 'Excel View', icon: FileSpreadsheet },
            ] as const
          ).map((opt) => {
            const Icon = opt.icon;
            const active = viewMode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setViewMode(opt.id)}
                style={{
                  border: 'none',
                  borderRadius: 5,
                  padding: '4px 10px',
                  fontSize: 11.5,
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  background: active ? '#FFFFFF' : 'transparent',
                  color: active ? ribbonColor : '#FFFFFF',
                }}
              >
                <Icon size={13} /> {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Secondary Formatting / Navigation Bar */}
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
          {viewMode !== 'EXCEL' && pages.length > 0 && (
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
                <Layers size={13} /> All Pages ({pages.length})
              </button>
              {!continuous && onChangePage && pages.length > 1 && (
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4, marginLeft: 4 }}>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={currentPageIdx <= 0}
                    onClick={() => handleStepPage(-1)}
                  >
                    <ChevronLeft size={13} />
                  </button>
                  <span style={{ fontWeight: 600, padding: '0 6px' }}>
                    Page {pages[currentPageIdx]?.pageNumber ?? 1} / {pages.length}
                  </span>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={currentPageIdx >= pages.length - 1}
                    onClick={() => handleStepPage(1)}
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

      {/* WORD OR PDF VIEWPORT */}
      {viewMode !== 'EXCEL' ? (
        <div
          style={{
            background: viewMode === 'PDF' ? '#525659' : '#E5E7EB',
            padding: '24px 16px',
            maxHeight: 680,
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: 20,
          }}
        >
          {visiblePages.length === 0 ? (
            <div style={{ background: '#FFFFFF', padding: 32, borderRadius: 8, textAlign: 'center', color: 'var(--text-secondary)' }}>
              No pages available for preview.
            </div>
          ) : (
            visiblePages.map((pg) => {
              const isFocusedPage = focusedPageNumber != null ? pg.pageNumber === focusedPageNumber : Boolean(highlightSnippet);
              const snippetForPage = isFocusedPage ? highlightSnippet : undefined;
              const parsedBlocks = parsePageContentToBlocks(pg.content);
              const pageTables = tables.filter(
                (t) => t.pageNumber === pg.pageNumber || (t.pageNumber == null && pg.pageNumber === pages[0]?.pageNumber),
              );
              const baseFontSize = Math.round((viewMode === 'WORD' ? 14 : 13.5) * (zoomPct / 100));

              return (
                <div
                  key={pg.pageNumber}
                  style={{
                    width: '100%',
                    maxWidth: Math.round(820 * (zoomPct / 100)),
                    margin: '0 auto',
                    background: '#FFFFFF',
                    borderRadius: viewMode === 'PDF' ? 2 : 4,
                    border: isFocusedPage && highlightSnippet ? '2px solid #F28C28' : '1px solid #CBD5E1',
                    boxShadow:
                      viewMode === 'PDF'
                        ? '0 8px 22px rgba(0, 0, 0, 0.35)'
                        : '0 4px 16px rgba(15, 23, 42, 0.12)',
                    padding: viewMode === 'WORD' ? '40px 48px 34px' : '34px 42px 28px',
                    fontFamily:
                      viewMode === 'WORD'
                        ? "'Calibri', 'Segoe UI', system-ui, -apple-system, sans-serif"
                        : "'Georgia', 'Times New Roman', serif",
                    color: '#1E293B',
                  }}
                >
                  {/* Page Running Header */}
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: 8,
                      paddingBottom: 10,
                      marginBottom: 18,
                      borderBottom: viewMode === 'WORD' ? '2px solid #2B579A' : '1.5px solid #334155',
                      fontFamily: "'Segoe UI', system-ui, sans-serif",
                    }}
                  >
                    <div>
                      <div
                        style={{
                          fontSize: 10.5,
                          fontWeight: 700,
                          letterSpacing: '0.04em',
                          textTransform: 'uppercase',
                          color: viewMode === 'WORD' ? '#2B579A' : '#475569',
                        }}
                      >
                        {authorityLabel} · {referenceLabel}
                      </div>
                      <div style={{ fontSize: Math.max(15, baseFontSize + 2), fontWeight: 700, color: '#0F172A', marginTop: 2 }}>
                        {pg.heading}
                      </div>
                    </div>
                    <div
                      style={{
                        fontSize: 11.5,
                        fontWeight: 700,
                        padding: '3px 10px',
                        borderRadius: 4,
                        background: isFocusedPage && highlightSnippet ? '#FEF08A' : '#F1F5F9',
                        color: isFocusedPage && highlightSnippet ? '#713F12' : '#475569',
                        border: isFocusedPage && highlightSnippet ? '1px solid #F28C28' : '1px solid #E2E8F0',
                      }}
                    >
                      Page {pg.pageNumber} of {pages.length}
                    </div>
                  </div>

                  {/* Structured Word / PDF Document Body */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: baseFontSize, lineHeight: 1.72 }}>
                    {parsedBlocks.map((blk, bIdx) => {
                      const hasCitationHit =
                        Boolean(snippetForPage) &&
                        findHighlightSpans(
                          blk.kind === 'kv' ? blk.raw : blk.text,
                          snippetForPage,
                          undefined,
                        ).length > 0;

                      if (blk.kind === 'h1') {
                        return (
                          <h3
                            key={bIdx}
                            style={{
                              margin: '10px 0 4px',
                              paddingBottom: 4,
                              borderBottom: viewMode === 'WORD' ? '1px solid #DCE6F2' : '1px solid #E2E8F0',
                              fontSize: baseFontSize + 2,
                              fontWeight: 700,
                              color: viewMode === 'WORD' ? '#1F4E79' : '#0F172A',
                              fontFamily: "'Segoe UI', system-ui, sans-serif",
                            }}
                          >
                            <HighlightedText
                              text={blk.text}
                              highlightSnippet={snippetForPage}
                              searchQuery={searchQuery}
                              autoScroll={hasCitationHit}
                            />
                          </h3>
                        );
                      }

                      if (blk.kind === 'h2') {
                        return (
                          <h4
                            key={bIdx}
                            style={{
                              margin: '8px 0 2px',
                              fontSize: baseFontSize + 1,
                              fontWeight: 700,
                              color: viewMode === 'WORD' ? '#2B579A' : '#1E293B',
                              fontFamily: "'Segoe UI', system-ui, sans-serif",
                            }}
                          >
                            <HighlightedText
                              text={blk.text}
                              highlightSnippet={snippetForPage}
                              searchQuery={searchQuery}
                              autoScroll={hasCitationHit}
                            />
                          </h4>
                        );
                      }

                      if (blk.kind === 'bullet') {
                        return (
                          <div key={bIdx} style={{ display: 'flex', gap: 10, paddingLeft: 14, alignItems: 'flex-start' }}>
                            <span style={{ fontWeight: 700, color: viewMode === 'WORD' ? '#2B579A' : '#334155', minWidth: 20 }}>
                              {blk.marker}
                            </span>
                            <div style={{ flex: 1 }}>
                              <HighlightedText
                                text={blk.text}
                                highlightSnippet={snippetForPage}
                                searchQuery={searchQuery}
                                autoScroll={hasCitationHit}
                              />
                            </div>
                          </div>
                        );
                      }

                      if (blk.kind === 'kv') {
                        return (
                          <div
                            key={bIdx}
                            style={{
                              display: 'grid',
                              gridTemplateColumns: 'minmax(160px, 230px) 1fr',
                              gap: 10,
                              padding: '5px 10px',
                              background: '#F8FAFC',
                              borderLeft: `3px solid ${viewMode === 'WORD' ? '#2B579A' : '#64748B'}`,
                              borderRadius: 3,
                            }}
                          >
                            <span style={{ fontWeight: 700, color: '#334155' }}>
                              <HighlightedText
                                text={blk.key}
                                highlightSnippet={snippetForPage}
                                searchQuery={searchQuery}
                                autoScroll={false}
                              />
                            </span>
                            <span>
                              <HighlightedText
                                text={blk.value}
                                highlightSnippet={snippetForPage}
                                searchQuery={searchQuery}
                                autoScroll={hasCitationHit}
                              />
                            </span>
                          </div>
                        );
                      }

                      return (
                        <p key={bIdx} style={{ margin: '2px 0', textAlign: viewMode === 'WORD' ? 'left' : 'justify' }}>
                          <HighlightedText
                            text={blk.text}
                            highlightSnippet={snippetForPage}
                            searchQuery={searchQuery}
                            autoScroll={hasCitationHit}
                          />
                        </p>
                      );
                    })}
                  </div>

                  {/* Inline Word / PDF Tables for this page */}
                  {pageTables.length > 0 && (
                    <div style={{ marginTop: 22, display: 'flex', flexDirection: 'column', gap: 14, fontFamily: "'Segoe UI', system-ui, sans-serif" }}>
                      {pageTables.map((tbl) => (
                        <div key={tbl.tableIndex} style={{ border: '1px solid #94A3B8', borderRadius: 4, overflow: 'hidden' }}>
                          <div
                            style={{
                              padding: '7px 12px',
                              background: viewMode === 'WORD' ? '#D9E1F2' : '#E2E8F0',
                              color: '#0F172A',
                              fontWeight: 700,
                              fontSize: 12.5,
                              borderBottom: '1px solid #94A3B8',
                            }}
                          >
                            {tbl.title} {tbl.pageNumber ? `(Page ${tbl.pageNumber})` : ''}
                          </div>
                          <div className="table-wrap">
                            <table className="data-table table-compact">
                              <thead>
                                <tr>
                                  {tbl.headers.map((h, i) => (
                                    <th
                                      key={i}
                                      style={{
                                        background: viewMode === 'WORD' ? '#1F4E79' : '#334155',
                                        color: '#FFFFFF',
                                      }}
                                    >
                                      {h || `Column ${i + 1}`}
                                    </th>
                                  ))}
                                </tr>
                              </thead>
                              <tbody>
                                {tbl.rows.map((row, rIdx) => (
                                  <tr key={rIdx} style={{ background: rIdx % 2 === 1 ? '#F8FAFC' : '#FFFFFF' }}>
                                    {row.map((cell, cIdx) => (
                                      <td key={cIdx}>
                                        <HighlightedText
                                          text={cell}
                                          highlightSnippet={snippetForPage}
                                          searchQuery={searchQuery}
                                          autoScroll={false}
                                        />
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
                  )}

                  {/* Page Running Footer */}
                  <div
                    style={{
                      marginTop: 28,
                      paddingTop: 10,
                      borderTop: '1px solid #E2E8F0',
                      display: 'flex',
                      justifyContent: 'space-between',
                      fontSize: 11,
                      color: '#64748B',
                      fontFamily: "'Segoe UI', system-ui, sans-serif",
                    }}
                  >
                    <span>Gujarat Energy Limited · {fileName}</span>
                    <span>Page {pg.pageNumber} of {pages.length}</span>
                  </div>
                </div>
              );
            })
          )}
        </div>
      ) : (
        /* EXCEL WORKBOOK VIEWPORT */
        <div style={{ background: '#FFFFFF', display: 'flex', flexDirection: 'column' }}>
          {/* Formula Bar */}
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
              {selectedCellCoord?.coord ?? 'A1'}
            </span>
            <span style={{ fontStyle: 'italic', fontWeight: 700, color: '#217346', fontFamily: 'serif', fontSize: 14 }}>
              fx
            </span>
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
              {selectedCellCoord?.text || `${currentSheet?.title ?? 'Sheet1'} — ${currentSheet?.rows.length ?? 0} rows`}
            </div>
          </div>

          {/* Grid */}
          <div style={{ maxHeight: 540, overflow: 'auto', background: '#FFFFFF' }}>
            {currentSheet ? (
              <table
                style={{
                  width: '100%',
                  borderCollapse: 'collapse',
                  fontSize: Math.round(12.5 * (zoomPct / 100)),
                  fontFamily: "'Calibri', 'Segoe UI', system-ui, sans-serif",
                }}
              >
                <thead>
                  <tr style={{ background: '#F3F4F6', position: 'sticky', top: 0, zIndex: 2 }}>
                    <th
                      style={{
                        width: 44,
                        border: '1px solid #CBD5E1',
                        padding: '5px 6px',
                        textAlign: 'center',
                        color: '#64748B',
                        background: '#E5E7EB',
                      }}
                    />
                    {currentSheet.headers.map((_h, colIdx) => (
                      <th
                        key={colIdx}
                        style={{
                          border: '1px solid #CBD5E1',
                          padding: '5px 10px',
                          textAlign: 'center',
                          fontWeight: 700,
                          color: '#334155',
                          background: '#E5E7EB',
                        }}
                      >
                        {excelColumnLetter(colIdx)}
                      </th>
                    ))}
                  </tr>
                  <tr style={{ background: '#E6F4EA' }}>
                    <th
                      style={{
                        border: '1px solid #CBD5E1',
                        padding: '6px',
                        textAlign: 'center',
                        fontSize: 11,
                        color: '#217346',
                        background: '#F3F4F6',
                      }}
                    >
                      1
                    </th>
                    {currentSheet.headers.map((hdr, colIdx) => (
                      <th
                        key={colIdx}
                        style={{
                          border: '1px solid #CBD5E1',
                          padding: '7px 10px',
                          textAlign: 'left',
                          fontWeight: 700,
                          color: '#14532D',
                        }}
                      >
                        {hdr || `Column ${colIdx + 1}`}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {currentSheet.rows.map((row, rIdx) => {
                    const rowHit = row.some(
                      (cell) => findHighlightSpans(cell, highlightSnippet, searchQuery).length > 0,
                    );
                    return (
                      <tr key={rIdx} style={{ background: rowHit ? '#FFFBEB' : rIdx % 2 === 1 ? '#FAFAFA' : '#FFFFFF' }}>
                        <td
                          style={{
                            border: '1px solid #CBD5E1',
                            padding: '6px',
                            textAlign: 'center',
                            fontSize: 11,
                            fontWeight: 600,
                            color: rowHit ? '#9A3412' : '#64748B',
                            background: rowHit ? '#FEF08A' : '#F3F4F6',
                          }}
                        >
                          {rIdx + 2}
                        </td>
                        {currentSheet.headers.map((_h, cIdx) => {
                          const cellVal = row[cIdx] ?? '';
                          const coord = `${excelColumnLetter(cIdx)}${rIdx + 2}`;
                          const isCellSelected = selectedCellCoord?.coord === coord;
                          const cellHit =
                            Boolean(highlightSnippet) &&
                            findHighlightSpans(cellVal, highlightSnippet, undefined).length > 0;
                          return (
                            <td
                              key={cIdx}
                              onClick={() => setSelectedCellCoord({ coord, text: cellVal })}
                              style={{
                                border: isCellSelected ? '2px solid #217346' : '1px solid #DCE3E8',
                                padding: '6px 10px',
                                verticalAlign: 'top',
                                cursor: 'cell',
                                color: '#1E293B',
                              }}
                            >
                              <HighlightedText
                                text={cellVal}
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
            ) : (
              <div style={{ padding: 28, textAlign: 'center', color: 'var(--text-secondary)' }}>
                No spreadsheet rows available.
              </div>
            )}
          </div>

          {/* Bottom Sheet Tabs */}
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
            {excelSheets.map((sh, idx) => {
              const active = idx === activeSheetIdx;
              return (
                <button
                  key={sh.id}
                  type="button"
                  onClick={() => {
                    setActiveSheetIdx(idx);
                    setSelectedCellCoord(null);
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
                  {sh.title}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
