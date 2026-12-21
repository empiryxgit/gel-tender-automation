from dataclasses import dataclass, field
from io import BytesIO
import re
from typing import Any

from app.config import get_settings


class ExtractionProcessingError(Exception):
    """Raised when a document cannot be parsed or fails format validation."""


@dataclass
class ExtractedDocumentOutput:
    extraction_mode: str  # 'azure_document_intelligence' | 'mock_fallback_parser'
    is_mock_extraction: bool
    ocr_required_detected: bool
    page_count: int
    tables: list[dict[str, Any]] = field(default_factory=list)
    pages: list[dict[str, Any]] = field(default_factory=list)
    summary_text: str = ''


def _detect_boq_rows_from_lines(lines: list[str], page_num: int, table_idx: int) -> dict[str, Any] | None:
    """Heuristic fallback table/BOQ detector from text lines when Azure DI is unavailable."""
    boq_lines: list[list[str]] = []
    for line in lines:
        cleaned = line.strip()
        if not cleaned:
            continue
        # Look for lines with item codes / quantities / units / SOR markers (e.g. G6, G16, EA, INR, Nos, %)
        if re.search(r'\b(SOR[-\s]*\d+|G\d+|EA|NOS|INR|QTY|UNIT|AMOUNT|CLAUSE|SECTION)\b', cleaned, re.IGNORECASE) and (
            len(re.findall(r'\d+', cleaned)) >= 1
        ):
            parts = re.split(r'\s{2,}|\t|\|', cleaned)
            if len(parts) >= 2:
                boq_lines.append([p.strip() for p in parts[:5]])
            else:
                boq_lines.append([f'Row {len(boq_lines) + 1}', cleaned[:140]])
        if len(boq_lines) >= 12:
            break

    if not boq_lines:
        return None

    col_count = max(len(r) for r in boq_lines)
    headers = [f'Column {i + 1}' for i in range(col_count)]
    normalized_rows = [r + [''] * (col_count - len(r)) for r in boq_lines]
    return {
        'tableIndex': table_idx,
        'pageNumber': page_num,
        'title': f'Detected Schedule / BOQ Lines (Page {page_num} — Fallback Heuristic)',
        'headers': headers,
        'rows': normalized_rows,
    }


def _extract_with_azure_document_intelligence(data: bytes, file_name: str, file_format: str) -> ExtractedDocumentOutput:
    from azure.ai.documentintelligence import DocumentIntelligenceClient  # type: ignore
    from azure.core.credentials import AzureKeyCredential  # type: ignore

    settings = get_settings()
    client = DocumentIntelligenceClient(
        endpoint=settings.azure_document_intelligence_endpoint.strip(),
        credential=AzureKeyCredential(settings.azure_document_intelligence_key.strip()),
    )
    poller = client.begin_analyze_document(
        model_id='prebuilt-layout',
        body=data,
        content_type='application/octet-stream',
    )
    result = poller.result()

    pages_out: list[dict[str, Any]] = []
    ocr_detected = False
    for page in result.pages or []:
        page_num = getattr(page, 'page_number', len(pages_out) + 1)
        page_lines = [getattr(ln, 'content', '') for ln in (getattr(page, 'lines', None) or [])]
        content = '\n'.join(page_lines).strip()
        if getattr(page, 'words', None) and not content:
            content = ' '.join(getattr(w, 'content', '') for w in page.words)
        pages_out.append({
            'pageNumber': page_num,
            'heading': f'Azure DI Page {page_num} ({file_name})',
            'content': content or '[Empty page]',
            'isScannedFallback': False,
        })

    if not pages_out and getattr(result, 'content', None):
        pages_out.append({
            'pageNumber': 1,
            'heading': f'Azure DI Extracted Content ({file_name})',
            'content': result.content,
            'isScannedFallback': False,
        })

    tables_out: list[dict[str, Any]] = []
    for idx, tbl in enumerate(result.tables or [], start=1):
        row_count = tbl.row_count
        col_count = tbl.column_count
        grid = [['' for _ in range(col_count)] for _ in range(row_count)]
        for cell in tbl.cells or []:
            grid[cell.row_index][cell.column_index] = (cell.content or '').strip()
        headers = grid[0] if grid else []
        rows = grid[1:] if len(grid) > 1 else []
        page_num = tbl.bounding_regions[0].page_number if tbl.bounding_regions else None
        tables_out.append({
            'tableIndex': idx,
            'pageNumber': page_num,
            'title': f'Azure DI Table {idx}' + (f' (Page {page_num})' if page_num else ''),
            'headers': headers,
            'rows': rows,
        })

    return ExtractedDocumentOutput(
        extraction_mode='azure_document_intelligence',
        is_mock_extraction=False,
        ocr_required_detected=ocr_detected,
        page_count=len(pages_out) or 1,
        tables=tables_out,
        pages=pages_out,
        summary_text=(
            f'Extracted {len(pages_out)} page(s) and {len(tables_out)} table(s) via Azure AI Document Intelligence (prebuilt-layout).'
        ),
    )


def _extract_fallback_local(data: bytes, file_name: str, file_format: str) -> ExtractedDocumentOutput:
    """
    Explicit integration fallback when Azure AI Document Intelligence credentials are unavailable.
    Performs local library parsing (`pypdf`, `python-docx`, `openpyxl`) on native text/tables,
    and flags scanned/image PDFs explicitly as requiring Azure DI OCR (never simulates scanned OCR).
    """
    if len(data) == 0:
        raise ExtractionProcessingError('Uploaded file is empty (0 bytes). Cannot extract content.')

    fmt = file_format.upper()
    if fmt == 'PDF':
        if not data.lstrip().startswith(b'%PDF-'):
            raise ExtractionProcessingError(
                'Invalid PDF binary signature (%PDF- missing). Document processing aborted.'
            )
        try:
            from pypdf import PdfReader  # type: ignore

            reader = PdfReader(BytesIO(data))
            pages_out: list[dict[str, Any]] = []
            tables_out: list[dict[str, Any]] = []
            ocr_needed = False

            for i, page in enumerate(reader.pages, start=1):
                raw_text = (page.extract_text() or '').strip()
                lines = [ln for ln in raw_text.splitlines() if ln.strip()]
                is_scanned = len(raw_text) < 25
                if is_scanned:
                    ocr_needed = True
                    content = (
                        f'[SCANNED / IMAGE-ONLY PAGE {i} DETECTED] Zero selectable text found via local PDF parser. '
                        'Real scanned PDF OCR requires Azure AI Document Intelligence credentials '
                        '(AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT & AZURE_DOCUMENT_INTELLIGENCE_KEY).'
                    )
                    heading = f'Page {i} — Scanned Page (Azure OCR Required)'
                else:
                    heading = lines[0][:90] if lines else f'Page {i} ({file_name})'
                    content = '\n'.join(lines)
                    maybe_table = _detect_boq_rows_from_lines(lines, i, len(tables_out) + 1)
                    if maybe_table:
                        tables_out.append(maybe_table)

                pages_out.append({
                    'pageNumber': i,
                    'heading': heading,
                    'content': content,
                    'isScannedFallback': is_scanned,
                })

            if not pages_out:
                raise ExtractionProcessingError('PDF contains 0 readable pages.')

            note = (
                'Scanned pages detected — configure Azure AI Document Intelligence for real OCR.'
                if ocr_needed
                else 'Native PDF text extracted via local fallback parser (`pypdf`); configure Azure AI Document Intelligence for full layout OCR.'
            )
            return ExtractedDocumentOutput(
                extraction_mode='mock_fallback_parser',
                is_mock_extraction=True,
                ocr_required_detected=ocr_needed,
                page_count=len(pages_out),
                tables=tables_out,
                pages=pages_out,
                summary_text=f'{len(pages_out)} page(s), {len(tables_out)} detected table/BOQ group(s). {note}',
            )
        except ExtractionProcessingError:
            raise
        except Exception as exc:
            raise ExtractionProcessingError(f'Corrupt or encrypted PDF failed extraction: {exc}') from exc

    if fmt in ('DOCX', 'DOC'):
        try:
            from docx import Document as DocxDocument  # type: ignore

            doc = DocxDocument(BytesIO(data))
            paragraphs = [p.text.strip() for p in doc.paragraphs if p.text and p.text.strip()]
            pages_out = []
            chunk_size = 18
            for p_idx in range(0, max(1, len(paragraphs)), chunk_size):
                chunk = paragraphs[p_idx : p_idx + chunk_size]
                page_num = (p_idx // chunk_size) + 1
                pages_out.append({
                    'pageNumber': page_num,
                    'heading': chunk[0][:90] if chunk else f'DOCX Section {page_num}',
                    'content': '\n'.join(chunk) if chunk else '[No paragraph text found in DOCX]',
                    'isScannedFallback': False,
                })

            tables_out = []
            for idx, tbl in enumerate(doc.tables, start=1):
                rows = [[cell.text.strip() for cell in row.cells] for row in tbl.rows]
                if not rows:
                    continue
                headers = rows[0]
                body = rows[1:] if len(rows) > 1 else []
                tables_out.append({
                    'tableIndex': idx,
                    'pageNumber': 1,
                    'title': f'DOCX Table {idx}',
                    'headers': headers,
                    'rows': body[:30],
                })

            return ExtractedDocumentOutput(
                extraction_mode='mock_fallback_parser',
                is_mock_extraction=True,
                ocr_required_detected=False,
                page_count=len(pages_out),
                tables=tables_out,
                pages=pages_out,
                summary_text=(
                    f'Extracted {len(paragraphs)} paragraph(s) and {len(tables_out)} table(s) via local python-docx fallback parser.'
                ),
            )
        except Exception as exc:
            raise ExtractionProcessingError(f'Failed to parse DOCX package: {exc}') from exc

    if fmt in ('XLSX', 'XLS'):
        try:
            from openpyxl import load_workbook  # type: ignore

            wb = load_workbook(BytesIO(data), data_only=True)
            pages_out = []
            tables_out = []
            for idx, sheet_name in enumerate(wb.sheetnames, start=1):
                ws = wb[sheet_name]
                rows_raw = list(ws.iter_rows(values_only=True))
                non_empty = [
                    [str(c) if c is not None else '' for c in r]
                    for r in rows_raw
                    if any(c is not None and str(c).strip() != '' for c in r)
                ]
                headers = non_empty[0] if non_empty else ['Empty Sheet']
                body = non_empty[1:40] if len(non_empty) > 1 else []
                tables_out.append({
                    'tableIndex': idx,
                    'pageNumber': idx,
                    'title': f'BOQ / Sheet: {sheet_name}',
                    'headers': headers[:10],
                    'rows': [r[:10] for r in body],
                })
                preview_lines = [' | '.join(r[:10]) for r in non_empty[:20]]
                pages_out.append({
                    'pageNumber': idx,
                    'heading': f'Worksheet: {sheet_name}',
                    'content': '\n'.join(preview_lines) or '[Empty worksheet]',
                    'isScannedFallback': False,
                })

            return ExtractedDocumentOutput(
                extraction_mode='mock_fallback_parser',
                is_mock_extraction=True,
                ocr_required_detected=False,
                page_count=len(pages_out) or 1,
                tables=tables_out,
                pages=pages_out,
                summary_text=f'Extracted {len(wb.sheetnames)} worksheet(s) / BOQ table(s) via local openpyxl fallback parser.',
            )
        except Exception as exc:
            raise ExtractionProcessingError(f'Failed to parse XLSX workbook: {exc}') from exc

    raise ExtractionProcessingError(f'Unsupported document format "{file_format}". Expected PDF, DOCX, or XLSX.')


def extract_document_content(data: bytes, file_name: str, file_format: str) -> ExtractedDocumentOutput:
    settings = get_settings()
    if settings.doc_intel_configured:
        return _extract_with_azure_document_intelligence(data, file_name, file_format)
    return _extract_fallback_local(data, file_name, file_format)
