import React, { useEffect, useMemo, useRef } from 'react';

interface HighlightSpan {
  start: number;
  end: number;
  kind: 'citation' | 'search';
}

function buildCollapsedIndex(text: string): { norm: string; origIndices: number[] } {
  let norm = '';
  const origIndices: number[] = [];
  let inSpace = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (/\s/.test(ch)) {
      if (!inSpace && norm.length > 0) {
        norm += ' ';
        origIndices.push(i);
        inSpace = true;
      }
    } else {
      norm += ch.toLowerCase();
      origIndices.push(i);
      inSpace = false;
    }
  }
  return { norm, origIndices };
}

function mergeSpans(spans: HighlightSpan[]): HighlightSpan[] {
  if (spans.length === 0) return [];
  const sorted = [...spans].sort((a, b) => a.start - b.start || (a.kind === 'citation' ? -1 : 1));
  const out: HighlightSpan[] = [sorted[0]];
  for (let i = 1; i < sorted.length; i += 1) {
    const cur = sorted[i];
    const last = out[out.length - 1];
    if (cur.start < last.end) {
      if (last.kind === cur.kind) {
        last.end = Math.max(last.end, cur.end);
      } else if (cur.kind === 'citation') {
        last.end = Math.max(last.end, cur.end);
        last.kind = 'citation';
      }
    } else {
      out.push({ ...cur });
    }
  }
  return out;
}

export function findHighlightSpans(text: string, highlightSnippet?: string, searchQuery?: string): HighlightSpan[] {
  const spans: HighlightSpan[] = [];

  if (highlightSnippet && highlightSnippet.trim().length >= 8) {
    const { norm, origIndices } = buildCollapsedIndex(text);
    const sNorm = highlightSnippet.trim().replace(/\s+/g, ' ').toLowerCase();
    const directIdx = norm.indexOf(sNorm);
    if (directIdx >= 0 && origIndices.length > 0) {
      const start = origIndices[directIdx];
      const endOrigIdx = origIndices[Math.min(origIndices.length - 1, directIdx + sNorm.length - 1)];
      spans.push({ start, end: endOrigIdx + 1, kind: 'citation' });
    } else if (norm.length >= 10 && sNorm.includes(norm)) {
      spans.push({ start: 0, end: text.length, kind: 'citation' });
    } else if (sNorm.length >= 16 && origIndices.length > 0) {
      const head = sNorm.slice(0, Math.min(72, sNorm.length));
      const tail = sNorm.slice(Math.max(0, sNorm.length - 72));
      const headIdx = head.length >= 14 ? norm.indexOf(head) : -1;
      if (headIdx >= 0) {
        const tailIdx = tail.length >= 14 ? norm.indexOf(tail, headIdx) : -1;
        const endNormIdx =
          tailIdx >= headIdx
            ? tailIdx + tail.length - 1
            : Math.min(norm.length - 1, headIdx + sNorm.length - 1);
        spans.push({
          start: origIndices[headIdx],
          end: origIndices[endNormIdx] + 1,
          kind: 'citation',
        });
      } else {
        const lines = highlightSnippet
          .split(/\r?\n/)
          .map((l) => l.trim().replace(/\s+/g, ' ').toLowerCase())
          .filter((l) => l.length >= 12);
        for (const line of lines) {
          const lIdx = norm.indexOf(line);
          if (lIdx >= 0) {
            const endIdx = Math.min(origIndices.length - 1, lIdx + line.length - 1);
            spans.push({
              start: origIndices[lIdx],
              end: origIndices[endIdx] + 1,
              kind: 'citation',
            });
          }
        }
      }
    }
  }

  const q = searchQuery?.trim();
  if (q && q.length >= 2) {
    const lowerText = text.toLowerCase();
    const lowerQ = q.toLowerCase();
    let from = 0;
    while (from < lowerText.length) {
      const hit = lowerText.indexOf(lowerQ, from);
      if (hit < 0) break;
      spans.push({ start: hit, end: hit + lowerQ.length, kind: 'search' });
      from = hit + lowerQ.length;
    }
  }

  return mergeSpans(spans);
}

export const HighlightedText: React.FC<{
  text: string;
  highlightSnippet?: string;
  searchQuery?: string;
  autoScroll?: boolean;
}> = ({ text, highlightSnippet, searchQuery, autoScroll = false }) => {
  const firstCitationRef = useRef<HTMLElement | null>(null);

  const spans = useMemo(
    () => findHighlightSpans(text, highlightSnippet, searchQuery),
    [text, highlightSnippet, searchQuery],
  );

  useEffect(() => {
    if (!autoScroll) return;
    if (firstCitationRef.current) {
      const id = window.setTimeout(() => {
        firstCitationRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 120);
      return () => window.clearTimeout(id);
    }
    return undefined;
  }, [autoScroll, highlightSnippet, text, spans.length]);

  if (spans.length === 0) {
    return <>{text}</>;
  }

  const parts: React.ReactNode[] = [];
  let cursor = 0;
  let assignedCitationRef = false;

  spans.forEach((span, idx) => {
    if (span.start > cursor) {
      parts.push(<React.Fragment key={`plain-${idx}`}>{text.slice(cursor, span.start)}</React.Fragment>);
    }
    const isCitation = span.kind === 'citation';
    const attachRef = isCitation && !assignedCitationRef;
    if (attachRef) assignedCitationRef = true;

    parts.push(
      <mark
        key={`mark-${idx}`}
        ref={attachRef ? firstCitationRef : undefined}
        style={
          isCitation
            ? {
                background: 'rgba(254, 240, 138, 0.92)',
                color: '#1E293B',
                borderLeft: '4px solid #F28C28',
                padding: '2px 6px',
                borderRadius: 4,
                boxShadow: '0 0 0 1px rgba(242, 140, 40, 0.35)',
                boxDecorationBreak: 'clone',
              }
            : {
                background: '#E0F2FE',
                color: '#0C4A6E',
                padding: '1px 3px',
                borderRadius: 3,
              }
        }
      >
        {text.slice(span.start, span.end)}
      </mark>,
    );
    cursor = span.end;
  });

  if (cursor < text.length) {
    parts.push(<React.Fragment key="plain-tail">{text.slice(cursor)}</React.Fragment>);
  }

  return <>{parts}</>;
};
