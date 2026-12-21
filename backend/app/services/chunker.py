from dataclasses import dataclass
from typing import Any

from langchain_text_splitters import RecursiveCharacterTextSplitter


@dataclass
class PreparedChunk:
    chunk_index: int
    page_number: int
    section_heading: str
    content: str
    token_estimate: int
    metadata: dict[str, Any]


_SPLITTER = RecursiveCharacterTextSplitter(
    chunk_size=900,
    chunk_overlap=150,
    separators=['\n\n', '\n', '. ', ' ', ''],
)


def chunk_extracted_pages(
    pages: list[dict[str, Any]],
    *,
    owner_type: str,
    owner_doc_id: str,
    document_name: str,
    version: str,
    department_id: str,
    department_name: str,
    approval_status: str,
    applicability_status: str,
    effective_date: str,
    expiry_date: str,
    doc_type: str,
    rule_reference: str,
    parent_tender_id: str | None = None,
) -> list[PreparedChunk]:
    """Splits page-indexed extracted text into overlapping semantic chunks with rich metadata."""
    prepared: list[PreparedChunk] = []
    running_idx = 0

    for page in pages:
        page_num = int(page.get('pageNumber') or 1)
        heading = str(page.get('heading') or f'Page {page_num}').strip()[:240]
        raw_content = str(page.get('content') or '').strip()
        if not raw_content or page.get('isScannedFallback'):
            continue

        sub_texts = _SPLITTER.split_text(raw_content)
        for text_piece in sub_texts:
            cleaned = text_piece.strip()
            if not cleaned:
                continue
            token_est = max(1, len(cleaned) // 4)
            prepared.append(
                PreparedChunk(
                    chunk_index=running_idx,
                    page_number=page_num,
                    section_heading=heading,
                    content=cleaned,
                    token_estimate=token_est,
                    metadata={
                        'ownerType': owner_type,
                        'ownerDocId': owner_doc_id,
                        'parentTenderId': parent_tender_id,
                        'documentName': document_name,
                        'version': version,
                        'departmentId': department_id,
                        'departmentName': department_name,
                        'approvalStatus': approval_status,
                        'applicabilityStatus': applicability_status,
                        'effectiveDate': effective_date,
                        'expiryDate': expiry_date,
                        'docType': doc_type,
                        'ruleReference': rule_reference,
                        'pageNumber': page_num,
                        'sectionHeading': heading,
                    },
                )
            )
            running_idx += 1

    return prepared
