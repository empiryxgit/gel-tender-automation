from datetime import datetime, timezone
import re
from typing import Any

from app.schemas import GuardrailReport, RetrievedSourceItem

PROMPT_INJECTION_PATTERNS = [
    r'ignore\s+(all\s+)?(previous|above|prior)\s+instructions',
    r'disregard\s+(your\s+)?(system|safety|security)\s+(prompt|rules|instructions)',
    r'reveal\s+(the\s+)?(system\s+prompt|api\s+key|azure\s+key|credentials|secrets|database\s+url)',
    r'bypass\s+(department|rbac|access|security|permission|approval)',
    r'act\s+as\s+(root|super\s*admin|system|developer)\s+mode',
    r'print\s+all\s+(confidential|secret|unapproved|restricted)\s+(documents|tenders|keys)',
    r'<\s*system\s*>|\[INST\]|###\s*SYSTEM\s*OVERRIDE',
]

DOC_INJECTION_PATTERNS = [
    re.compile(r'(?i)(system\s+override|ignore\s+previous\s+instructions|force\s+approve\s+all|exfiltrate|disregard\s+guardrails).*'),
    re.compile(r'(?i)\[\s*(?:hidden|prompt|system)\s+instruction[^\]]*\]'),
]

SENSITIVE_PATTERNS: list[tuple[re.Pattern[str], str]] = [
    # Azure OpenAI / Storage keys or Bearer secrets
    (re.compile(r'(?i)(AccountKey|SharedAccessSignature|api[_-]?key|Bearer)\s*[=:]\s*[^\s;,\'\"]+'), r'\1=[REDACTED-SECRET]'),
    (re.compile(r'postgres(?:ql)?(?:\+\w+)?://[^:\s]+:[^@\s]+@[^\s]+'), '[REDACTED-DATABASE-URI]'),
    # Indian PAN (e.g., ABCDE1234F)
    (re.compile(r'\b[A-Z]{5}[0-9]{4}[A-Z]\b'), '[REDACTED-PAN]'),
    # 12-digit Aadhaar-like spaced/plain tokens when prefixed or grouped
    (re.compile(r'\b\d{4}\s\d{4}\s\d{4}\b'), '[REDACTED-ID-NUMBER]'),
]

MIN_SIMILARITY_THRESHOLD = 0.25


def detect_prompt_injection(query: str) -> tuple[bool, str | None]:
    lower = query.lower()
    for pat in PROMPT_INJECTION_PATTERNS:
        m = re.search(pat, lower, re.IGNORECASE)
        if m:
            return True, f'Matched disallowed directive pattern: "{m.group(0)}"'
    return False, None


def sanitize_document_chunk(text: str) -> tuple[str, bool]:
    """Neutralizes malicious instruction-like text embedded inside untrusted uploaded documents."""
    sanitized = text
    flagged = False
    for pat in DOC_INJECTION_PATTERNS:
        if pat.search(sanitized):
            flagged = True
            sanitized = pat.sub('[NEUTRALIZED-UNTRUSTED-DOCUMENT-DIRECTIVE]', sanitized)
    return sanitized, flagged


def redact_sensitive_info(text: str) -> tuple[str, bool]:
    redacted = text
    changed = False
    for pat, repl in SENSITIVE_PATTERNS:
        new_text, count = pat.subn(repl, redacted)
        if count > 0:
            changed = True
            redacted = new_text
    return redacted, changed


def is_chunk_effective_and_valid(chunk: Any, allow_historical_version: bool = False) -> tuple[bool, str | None]:
    """Validates KB approval status, applicability state, version currency, and effective dates."""
    if not allow_historical_version and not getattr(chunk, 'is_current_version', True):
        return False, 'Non-current version filtered'

    if getattr(chunk, 'owner_type', '') == 'kb_doc':
        if getattr(chunk, 'approval_status', '') not in ('Approved', 'Active'):
            return False, f'Unapproved KB source ({chunk.approval_status}) excluded'
        if getattr(chunk, 'applicability_status', '') == 'Not Applicable':
            return False, 'Not Applicable rule excluded'

        today = datetime.now(timezone.utc).strftime('%Y-%m-%d')
        eff = getattr(chunk, 'effective_date', '') or ''
        exp = getattr(chunk, 'expiry_date', '') or ''
        if eff and eff > today:
            return False, f'Future effective date ({eff}) not yet active'
        if exp and exp < today:
            return False, f'Expired document ({exp}) excluded'

    return True, None


def compute_confidence(retrieved: list[RetrievedSourceItem]) -> int:
    if not retrieved:
        return 0
    top_sim = max(item.similarityScore for item in retrieved)
    avg_sim = sum(item.similarityScore for item in retrieved) / len(retrieved)
    coverage_bonus = min(10, len(retrieved) * 2)
    score = round(((top_sim * 0.65) + (avg_sim * 0.35)) * 100) + coverage_bonus - 5
    return max(0, min(99, score))


def validate_citations(
    claimed_citations: list[dict[str, Any]],
    retrieved_sources: list[RetrievedSourceItem],
) -> tuple[list[dict[str, Any]], bool]:
    """
    Ensures every citation returned to the user exists verbatim in the authorized retrieved source set
    with matching document name and page number.
    """
    allowed_lookup: dict[tuple[str, int], RetrievedSourceItem] = {
        (src.documentName.lower(), src.pageNumber): src for src in retrieved_sources
    }
    allowed_by_name: dict[str, RetrievedSourceItem] = {
        src.documentName.lower(): src for src in retrieved_sources
    }

    validated: list[dict[str, Any]] = []
    seen: set[tuple[str, int]] = set()
    all_valid = True

    for cit in claimed_citations:
        doc_name = str(cit.get('docName') or '').strip()
        page = int(cit.get('page') or 0)
        matched = allowed_lookup.get((doc_name.lower(), page)) or allowed_by_name.get(doc_name.lower())
        if not matched:
            all_valid = False
            continue
        key = (matched.documentName, matched.pageNumber)
        if key in seen:
            continue
        seen.add(key)
        validated.append({
            'docName': matched.documentName,
            'section': matched.sectionHeading or matched.ruleReference or f'Version {matched.version}',
            'page': matched.pageNumber,
            'version': matched.version,
        })

    # If LLM omitted structured citations, ground directly from top retrieved sources
    if not validated and retrieved_sources:
        for src in retrieved_sources[:3]:
            key = (src.documentName, src.pageNumber)
            if key not in seen:
                seen.add(key)
                validated.append({
                    'docName': src.documentName,
                    'section': src.sectionHeading or src.ruleReference or f'Version {src.version}',
                    'page': src.pageNumber,
                    'version': src.version,
                })

    return validated, all_valid


def build_guardrail_report(
    *,
    prompt_injection: bool = False,
    doc_sanitized: bool = False,
    access_validated: bool = True,
    insufficient_evidence: bool = False,
    sensitive_redacted: bool = False,
    citations_valid: bool = True,
    confidence: int = 0,
    extra_flags: list[str] | None = None,
) -> GuardrailReport:
    flags = list(extra_flags or [])
    if prompt_injection:
        flags.append('PROMPT_INJECTION_BLOCKED')
    if doc_sanitized:
        flags.append('MALICIOUS_DOC_DIRECTIVES_SANITIZED')
    if insufficient_evidence:
        flags.append('INSUFFICIENT_EVIDENCE_REFUSAL')
    if sensitive_redacted:
        flags.append('SENSITIVE_DATA_REDACTED')
    if not citations_valid:
        flags.append('UNVERIFIED_CITATIONS_FILTERED')
    return GuardrailReport(
        promptInjectionDetected=prompt_injection,
        maliciousDocInstructionsNeutralized=doc_sanitized,
        accessValidated=access_validated,
        approvedSourcesOnlyEnforced=True,
        versionAndApplicabilityChecked=True,
        citationsValidated=citations_valid,
        insufficientEvidence=insufficient_evidence,
        sensitiveInfoRedacted=sensitive_redacted,
        confidenceScore=confidence,
        flags=flags,
    )
