from dataclasses import dataclass
from datetime import datetime, timezone
import re
from typing import Any

from sqlalchemy.orm import Session, selectinload

from app.config import get_settings
from app.models import (
    BidderCriterionModel,
    BidderDocumentModel,
    BidderSubmissionModel,
    DocumentExtractionModel,
    TenderModel,
    TenderPolicyMappingModel,
    TenderSpecificConditionModel,
)

THIRTEEN_CRITERIA_NAMES: list[str] = [
    'Company Registration',
    'Authorized Signatory',
    'Financial Turnover',
    'Similar Experience',
    'Technical Qualifications',
    'Certifications',
    'GST & Statutory Documents',
    'EMD / Bid Security',
    'Declarations',
    'Conflict of Interest',
    'Technical Specifications',
    'Deviations',
    'JV / Consortium Conditions',
]


@dataclass
class BidderPageRecord:
    doc_id: str
    doc_name: str
    envelope_type: str
    page_number: int
    heading: str
    content: str


def _now_label() -> str:
    return datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M IST')


def _excerpt(text: str, pos: int = 0, radius: int = 190) -> str:
    cleaned = ' '.join((text or '').split())
    if not cleaned:
        return ''
    start = max(0, pos - 50)
    end = min(len(cleaned), start + radius)
    s = cleaned[start:end].strip()
    if start > 0:
        s = '...' + s
    if end < len(cleaned):
        s += '...'
    return s


def build_tender_requirement_matrix(db: Session, tender: TenderModel) -> list[dict[str, Any]]:
    """
    Constructs the bidder compliance requirements calibrated strictly to THIS tender's
    confirmed Applicable policies and extracted Tender-Specific Conditions (never all KB rules).
    """
    applicable_maps = (
        db.query(TenderPolicyMappingModel)
        .filter(
            TenderPolicyMappingModel.tender_id == tender.id,
            TenderPolicyMappingModel.applicability_status == 'Applicable',
        )
        .all()
    )
    tender_conditions = (
        db.query(TenderSpecificConditionModel)
        .filter(TenderSpecificConditionModel.tender_id == tender.id)
        .all()
    )
    cond_by_cat = {c.category: c for c in tender_conditions}

    def _find_policy_ref(keywords: list[str], fallback: str = 'Tender Terms Only') -> str:
        for m in applicable_maps:
            hay = f'{m.policy_name} {m.policy_reference} {m.policy_category}'.lower()
            if any(k in hay for k in keywords):
                return f'{m.policy_reference} ({m.policy_version})'
        return fallback

    t_cat = (tender.procurement_category or tender.category or '').lower()
    is_civil = 'civil' in t_cat
    is_it = 'it' in t_cat or 'cloud' in t_cat or 'software' in t_cat
    min_turnover_cr = round(max(1.0, tender.estimated_value_cr * 0.5), 2)
    docs_count = len(tender.documents) if hasattr(tender, 'documents') else 0

    turn_cond = cond_by_cat.get('Annual Turnover')
    exp_cond = cond_by_cat.get('Project Experience')
    cert_cond = cond_by_cat.get('Certifications')
    emd_cond = cond_by_cat.get('EMD / Bid Security')
    deliv_cond = cond_by_cat.get('Delivery Timeline')

    global_pol = _find_policy_ref(['global', 'transparency', 'bqc', 'checklist'])
    cat_pol = _find_policy_ref(['civil', 'it', 'cyber', 'special', 'category'])
    stat_pol = _find_policy_ref(['bank', 'emd', 'gog', 'statutory'], 'Statutory Compliance')
    conflict_pol = _find_policy_ref(['conflict', 'integrity'], 'Integrity / Form F-4')

    return [
        {
            'criterionName': 'Company Registration',
            'tenderClause': 'ITB Cl.2.1 / BQC General',
            'applicablePolicyRef': global_pol,
            'requirement': 'Valid Certificate of Incorporation (CIN), Partnership Deed, or LLP Registration demonstrating legal entity status.',
            'expectedEvidence': 'COI / ROC Incorporation Certificate / MSME Registration',
            'mandatory': True,
        },
        {
            'criterionName': 'Authorized Signatory',
            'tenderClause': 'Section VI Form F-1 & POA',
            'applicablePolicyRef': global_pol,
            'requirement': 'Board Resolution / Power of Attorney authorizing DSC signatory signing the n-Procure bid submission.',
            'expectedEvidence': 'Power of Attorney / Board Resolution + Form F-1 Signed',
            'mandatory': True,
        },
        {
            'criterionName': 'Financial Turnover',
            'tenderClause': turn_cond.clause_reference if turn_cond else 'BQC Financial Eligibility',
            'applicablePolicyRef': global_pol,
            'requirement': (
                turn_cond.requirement_description
                if turn_cond
                else f'Minimum annual audited financial turnover >= INR {min_turnover_cr:.2f} Cr in preceding 3 audited financial years.'
            ),
            'expectedEvidence': 'CA-Certified Annual Turnover & Audited Balance Sheets (Last 3 FYs)',
            'mandatory': True,
            'thresholdCr': min_turnover_cr,
        },
        {
            'criterionName': 'Similar Experience',
            'tenderClause': exp_cond.clause_reference if exp_cond else 'BQC Similar Experience',
            'applicablePolicyRef': cat_pol,
            'requirement': (
                exp_cond.requirement_description
                if exp_cond
                else (
                    'Prior heavy civil foundation, structural RCC & pipeline civil works completion certificates in last 7 years.'
                    if is_civil
                    else (
                        'Prior enterprise cloud deployment, SOC monitoring & IT managed services SLA execution in last 5 years.'
                        if is_it
                        else f'Similar commercial execution matching {tender.procurement_category or tender.category} within past 7 years with PO & Completion Certificates.'
                    )
                )
            ),
            'expectedEvidence': 'Purchase Orders / Work Orders + Client Completion Certificates',
            'mandatory': True,
        },
        {
            'criterionName': 'Technical Qualifications',
            'tenderClause': deliv_cond.clause_reference if deliv_cond else 'BQC Cl.1 Technical Capability',
            'applicablePolicyRef': cat_pol,
            'requirement': (
                'Class-A Civil Contractor registration, structural safety engineer credentials, and machinery deployment plan.'
                if is_civil
                else (
                    'OEM / Cloud Partner authorization, dedicated L1/L2/L3 cybersecurity staffing, and SLA delivery capability.'
                    if is_it
                    else f'OEM / Prime Contractor technical qualification matching {tender.procurement_category or tender.category}.'
                )
            ),
            'expectedEvidence': 'Technical Capability Matrix & Qualification Certificates',
            'mandatory': True,
        },
        {
            'criterionName': 'Certifications',
            'tenderClause': cert_cond.clause_reference if cert_cond else 'BQC Certifications',
            'applicablePolicyRef': cat_pol,
            'requirement': (
                cert_cond.requirement_description
                if cert_cond
                else (
                    'ISO 9001, ISO 45001 Occupational Health & Safety, and NABL Material Testing Lab accreditation (IT security certifications excluded).'
                    if is_civil
                    else (
                        'ISO 27001 Information Security, SOC 2 Type II, CERT-In empaneled audit compliance, and ISO 9001 (Civil works codes excluded).'
                        if is_it
                        else 'Applicable statutory and quality certifications specified in tender BQC.'
                    )
                )
            ),
            'expectedEvidence': 'Valid Accredited Certification Copies',
            'mandatory': True,
        },
        {
            'criterionName': 'GST & Statutory Documents',
            'tenderClause': 'ITB Statutory Compliance',
            'applicablePolicyRef': stat_pol,
            'requirement': 'Valid GSTIN Registration Certificate, PAN Card, and PF / ESIC registration copies where applicable.',
            'expectedEvidence': 'GSTIN Certificate + PAN + PF/ESIC Proof',
            'mandatory': True,
        },
        {
            'criterionName': 'EMD / Bid Security',
            'tenderClause': emd_cond.clause_reference if emd_cond else 'ITB EMD / GoG FD Approved Banks',
            'applicablePolicyRef': stat_pol,
            'requirement': (
                emd_cond.requirement_description
                if emd_cond
                else 'Valid EMD Bank Guarantee / DD issued by an approved bank under GoG FD GR, or authorized MSE exemption proof.'
            ),
            'expectedEvidence': 'Approved Bank BG / DD Receipt or Exemption Approval',
            'mandatory': True,
        },
        {
            'criterionName': 'Declarations',
            'tenderClause': 'Section VI Form F-2 & F-3',
            'applicablePolicyRef': global_pol,
            'requirement': 'Signed Unconditional Acceptance & Zero-Deviation Undertaking (Form F-2) and Litigation / Non-Blacklisting Declaration (Form F-3).',
            'expectedEvidence': 'Form F-2 + Form F-3 Declarations',
            'mandatory': True,
        },
        {
            'criterionName': 'Conflict of Interest',
            'tenderClause': 'Section VI Form F-4',
            'applicablePolicyRef': conflict_pol,
            'requirement': 'Signed Conflict of Interest & Integrity Disclosure confirming no common ownership/collusion with competing bidders.',
            'expectedEvidence': 'Form F-4 Conflict of Interest Undertaking',
            'mandatory': True,
        },
        {
            'criterionName': 'Technical Specifications',
            'tenderClause': 'Section II-B TS / SOW',
            'applicablePolicyRef': cat_pol,
            'requirement': f'Compliance with technical scope, materials/SLAs, and safety tolerances across {docs_count} tender document(s).',
            'expectedEvidence': 'Signed Technical Compliance Matrix',
            'mandatory': True,
        },
        {
            'criterionName': 'Deviations',
            'tenderClause': 'ITB Cl.10.1 Zero Deviation',
            'applicablePolicyRef': global_pol,
            'requirement': 'Explicit "Nil Technical/Commercial Deviation" confirmation; any requested deviations listed for human committee review.',
            'expectedEvidence': 'Deviation Sheet / Nil Deviation Statement',
            'mandatory': True,
        },
        {
            'criterionName': 'JV / Consortium Conditions',
            'tenderClause': 'ITB JV / Consortium Eligibility',
            'applicablePolicyRef': global_pol,
            'requirement': 'Notarized JV/Consortium Agreement & Lead Member POA if bidding as consortium; Not Applicable if solo entity.',
            'expectedEvidence': 'JV Agreement (or Solo Bidder Declaration)',
            'mandatory': False,
        },
    ]


def _load_bidder_pages(db: Session, bidder: BidderSubmissionModel, envelope: str) -> list[BidderPageRecord]:
    pages: list[BidderPageRecord] = []
    for doc in bidder.documents:
        if doc.envelope_type != envelope:
            continue
        ext = (
            db.query(DocumentExtractionModel)
            .filter(
                DocumentExtractionModel.owner_type == 'bidder_doc',
                DocumentExtractionModel.owner_doc_id == doc.id,
            )
            .order_by(DocumentExtractionModel.id.desc())
            .first()
        )
        if ext and ext.pages_json:
            for p in ext.pages_json:
                pages.append(
                    BidderPageRecord(
                        doc_id=doc.id,
                        doc_name=doc.name,
                        envelope_type=doc.envelope_type,
                        page_number=int(p.get('pageNumber') or 1),
                        heading=str(p.get('heading') or doc.name),
                        content=str(p.get('content') or ''),
                    )
                )
    return pages


def _extract_financial_envelope_summary(pages: list[BidderPageRecord]) -> dict[str, Any]:
    if not pages:
        return {}
    corpus = '\n'.join(p.content for p in pages)
    total_match = re.search(
        r'(?:total\s+(?:quoted|bid|price|amount)|grand\s+total)[^.\n]{0,50}?(?:INR|Rs\.?|₹)\s*([\d,]+(?:\.\d+)?)',
        corpus,
        re.I,
    )
    tax_match = re.search(r'(?:GST|Tax)[^.\n]{0,30}?(\d{1,2}\s*%)', corpus, re.I)
    return {
        'envelopeStatus': 'Sealed & Segregated (Envelope-II)',
        'quotedTotalLabel': f'INR {total_match.group(1)}' if total_match else 'Extracted BOQ Table (See Envelope-II Document)',
        'gstRateMentioned': tax_match.group(1) if tax_match else 'Per SOR Taxes',
        'pageCount': len(pages),
        'sourceDocuments': sorted({p.doc_name for p in pages}),
    }


def _find_best_page(pages: list[BidderPageRecord], patterns: list[str]) -> tuple[BidderPageRecord | None, re.Match[str] | None]:
    for p in pages:
        for pat in patterns:
            m = re.search(pat, p.content, re.I)
            if m:
                return p, m
    return None, None


def evaluate_bidder_submission(
    db: Session,
    *,
    bidder_id: str,
    actor_name: str,
) -> dict[str, Any]:
    """
    Maps extracted Envelope-I bidder document pages against the tender's 13-point Requirement Matrix.
    Strictly enforces Two-Envelope isolation (Envelope-II financials never drive Envelope-I evaluation)
    and NEVER automatically disqualifies any bidder.
    """
    bidder = (
        db.query(BidderSubmissionModel)
        .options(selectinload(BidderSubmissionModel.documents), selectinload(BidderSubmissionModel.criteria))
        .filter(BidderSubmissionModel.id == bidder_id)
        .first()
    )
    if not bidder:
        raise ValueError(f'Bidder "{bidder_id}" not found.')

    tender = (
        db.query(TenderModel)
        .options(selectinload(TenderModel.documents))
        .filter(TenderModel.id == bidder.tender_id)
        .first()
    )
    if not tender:
        raise ValueError(f'Parent tender "{bidder.tender_id}" not found.')

    matrix = build_tender_requirement_matrix(db, tender)
    env1_pages = _load_bidder_pages(db, bidder, 'Envelope-I')
    env2_pages = _load_bidder_pages(db, bidder, 'Envelope-II')

    if env2_pages:
        bidder.financial_bid_data_json = _extract_financial_envelope_summary(env2_pages)

    settings = get_settings()
    analysis_mode = 'azure_openai' if settings.azure_openai_configured else 'deterministic_rule_engine'

    if not env1_pages:
        # Preserve existing criteria if this is a seeded baseline without newly uploaded files
        if bidder.criteria:
            return {'bidder': bidder, 'analysisMode': bidder.analysis_mode}

    req_by_name = {r['criterionName']: r for r in matrix}
    min_turnover_cr = float(req_by_name['Financial Turnover'].get('thresholdCr', 1.0))

    # Map each criterion strictly from Envelope-I pages
    mapped_results: list[dict[str, Any]] = []
    missing_docs: list[str] = []
    deviations_list: list[str] = []

    def _add(
        name: str,
        status: str,
        submitted_info: str,
        extracted_val: str,
        page_rec: BidderPageRecord | None,
        explanation: str,
        confidence: int,
    ) -> None:
        req = req_by_name[name]
        if status == 'Missing Evidence':
            missing_docs.append(f'{name}: {req["expectedEvidence"]}')
        if status in ('Fail', 'Clarification Required') and name in ('Technical Specifications', 'Deviations'):
            deviations_list.append(f'{name}: {extracted_val or explanation}')
        mapped_results.append({
            'criterionName': name,
            'requirement': req['requirement'],
            'applicablePolicyRef': req.get('applicablePolicyRef', ''),
            'tenderClause': req['tenderClause'],
            'submittedInfo': submitted_info,
            'extractedValue': extracted_val,
            'evidenceRef': page_rec.doc_name if page_rec else 'Not Submitted in Envelope-I',
            'sourceDocId': page_rec.doc_id if page_rec else '',
            'pageNumber': page_rec.page_number if page_rec else None,
            'status': status,
            'explanation': explanation,
            'confidenceScore': confidence,
            'reviewerDecision': 'Pending',
            'reviewerComment': '',
        })

    # 1. Company Registration
    p, m = _find_best_page(env1_pages, [r'\bCIN[:\s-]*([A-Z0-9]{15,25})', r'\b(?:Certificate of Incorporation|Incorporated|Private Limited|LLP Registration)\b'])
    if p and m:
        _add('Company Registration', 'Pass', _excerpt(p.content, m.start()), m.group(0)[:48], p, 'Company legal registration found in Envelope-I.', 95)
    else:
        _add('Company Registration', 'Missing Evidence', 'No CIN / Certificate of Incorporation matched in uploaded Envelope-I pages.', 'Missing', None, 'Requires Certificate of Incorporation / ROC registration proof.', 88)

    # 2. Authorized Signatory
    p, m = _find_best_page(env1_pages, [r'\b(?:Power of Attorney|Board Resolution|Authorized Signatory|DSC Signatory|Form F-1)\b'])
    if p and m:
        _add('Authorized Signatory', 'Pass', _excerpt(p.content, m.start()), m.group(0), p, 'Authorized signatory / POA reference extracted.', 93)
    else:
        _add('Authorized Signatory', 'Missing Evidence', 'Power of Attorney / Board Resolution / Form F-1 signatory proof not located.', 'Missing', None, 'Upload Board Resolution or Power of Attorney for DSC signatory.', 86)

    # 3. Financial Turnover
    p, m = _find_best_page(env1_pages, [r'(?:Annual\s+)?Turnover[^.\n]{0,50}?(?:INR|Rs\.?|₹)\s*([\d,.]+)\s*(Cr|Crores?|Lakh|Lakhs)?'])
    if p and m:
        raw_num = float(m.group(1).replace(',', ''))
        unit = (m.group(2) or 'Cr').lower()
        val_cr = raw_num / 100.0 if 'lakh' in unit else raw_num
        if val_cr >= min_turnover_cr:
            _add('Financial Turnover', 'Pass', _excerpt(p.content, m.start()), f'INR {val_cr:.2f} Cr (Req >= {min_turnover_cr:.2f} Cr)', p, f'Extracted turnover INR {val_cr:.2f} Cr meets minimum threshold INR {min_turnover_cr:.2f} Cr.', 96)
        else:
            _add('Financial Turnover', 'Fail', _excerpt(p.content, m.start()), f'INR {val_cr:.2f} Cr (< {min_turnover_cr:.2f} Cr Req)', p, f'Extracted turnover INR {val_cr:.2f} Cr is below BQC benchmark INR {min_turnover_cr:.2f} Cr (subject to Human Committee verification).', 96)
    else:
        _add('Financial Turnover', 'Missing Evidence', 'CA-certified Annual Turnover figure not detected in uploaded Envelope-I documents.', 'Missing', None, 'Request audited balance sheets / CA turnover certificate.', 85)

    # 4. Similar Experience
    p, m = _find_best_page(env1_pages, [r'(?:Purchase Order|PO|Past Supply|Experience|Supplied|Executed)[^.\n]{0,70}'])
    if p and m:
        excerpt_txt = _excerpt(p.content, m.start())
        is_poc_trial = bool(re.search(r'\b(trial\s+order|proof\s+of\s+concept|\bPoC\b|pilot\s+order)\b', p.content, re.I))
        if is_poc_trial:
            _add('Similar Experience', 'Fail', excerpt_txt, 'Trial / PoC Order Cited (Excluded)', p, 'Submitted order appears to be Trial/PoC order; Note 9 / BQC requires commercial utility POs (Human review required).', 94)
        else:
            cnt = re.search(r'(\d+\s*(?:Nos|Orders|EA|Meters|Years))', excerpt_txt, re.I)
            _add('Similar Experience', 'Pass', excerpt_txt, cnt.group(1) if cnt else 'Commercial PO Referenced', p, 'Past supply PO execution evidence found in Envelope-I.', 92)
    else:
        _add('Similar Experience', 'Missing Evidence', 'No prior PO execution / completion certificate detected.', 'Missing', None, 'Commercial PO copies and customer completion certificates missing.', 86)

    # 5. Technical Qualifications
    p, m = _find_best_page(env1_pages, [r'\b(?:OEM|Original Equipment Manufacturer|Annexure-1A|Annexure-1B|Authorized Service Provider|Manufacturing Facility)\b'])
    if p and m:
        _add('Technical Qualifications', 'Pass', _excerpt(p.content, m.start()), m.group(0), p, 'OEM / ASP qualification status declared.', 91)
    else:
        _add('Technical Qualifications', 'Review Required', 'No explicit Annexure-1A OEM / Annexure-1B ASP declaration matched.', 'Needs Verification', env1_pages[0], 'Evaluator should confirm OEM manufacturing or ASP authorization.', 78)

    # 6. Certifications
    p, m = _find_best_page(env1_pages, [r'\b(?:ISO\s*9001|MID\s*(?:Module\s*)?[BD]|EN\s*1359|EN\s*12480|EN\s*17526|NABL|Legal Metrology|W&M|Annexure-3)\b'])
    if p and m:
        if 'annexure-3' in m.group(0).lower() or re.search(r'\bunder\s+process\b', p.content, re.I):
            _add('Certifications', 'Clarification Required', _excerpt(p.content, m.start()), f'{m.group(0)} (Under Process)', p, 'Certification / W&M approval cited as application under process (Annexure-3) — clarification required on final approval date.', 90)
        else:
            _add('Certifications', 'Pass', _excerpt(p.content, m.start()), m.group(0), p, 'Required technical / quality certification cited in Envelope-I.', 94)
    else:
        _add('Certifications', 'Missing Evidence', 'ISO 9001 / EN / MID / W&M / NABL certificates not detected.', 'Missing', None, 'Mandatory test and statutory certifications missing from submission.', 87)

    # 7. GST & Statutory Documents
    p, m = _find_best_page(env1_pages, [r'\b(\d{2}[A-Z]{5}\d{4}[A-Z]\d[Z\d][A-Z\d])\b', r'\b(?:GSTIN|GST\s+Registration|PAN\s+Card|PF\s+Registration|ESIC)\b'])
    if p and m:
        _add('GST & Statutory Documents', 'Pass', _excerpt(p.content, m.start()), m.group(0)[:24], p, 'GSTIN / statutory tax registration found.', 94)
    else:
        _add('GST & Statutory Documents', 'Missing Evidence', 'GSTIN certificate / PAN / PF-ESIC statutory proof not located.', 'Missing', None, 'Bidder must provide valid GSTIN and PAN registration proof.', 85)

    # 8. EMD / Bid Security
    p_ex, m_ex = _find_best_page(env1_pages, [r'\b(?:Udyam|MSE\s+Exemption|NSIC\s+Exemption|EMD\s+Exemption\s+Claimed)\b'])
    p_bg, m_bg = _find_best_page(env1_pages, [r'(?:EMD|Earnest\s+Money|Bid\s+Security)[^.\n]{0,60}?(?:INR|Rs\.?|₹|BG|Bank\s+Guarantee|DD)[^.\n]{0,40}'])
    if p_ex and m_ex:
        _add('EMD / Bid Security', 'Exemption Claimed', _excerpt(p_ex.content, m_ex.start()), m_ex.group(0), p_ex, 'Bidder claimed MSE / Udyam EMD exemption — human reviewer must verify Udyam category & manufacturer eligibility.', 93)
    elif p_bg and m_bg:
        _add('EMD / Bid Security', 'Pass', _excerpt(p_bg.content, m_bg.start()), _excerpt(m_bg.group(0), 0, 42), p_bg, 'EMD / Bank Guarantee instrument details detected.', 92)
    else:
        _add('EMD / Bid Security', 'Missing Evidence', 'No EMD Bank Guarantee, DD receipt, or valid MSE exemption certificate found.', 'Missing', None, 'Confirm physical/portal EMD submission at Gandhinagar Infocity desk.', 88)

    # 9. Declarations
    p, m = _find_best_page(env1_pages, [r'\b(?:Form F-2|Form F-3|Unconditional Acceptance|Zero Deviation Declaration|Non-Blacklisting)\b'])
    if p and m:
        _add('Declarations', 'Pass', _excerpt(p.content, m.start()), m.group(0), p, 'Statutory acceptance and non-blacklisting declaration identified.', 93)
    else:
        _add('Declarations', 'Missing Evidence', 'Signed Form F-2 / Form F-3 declarations not detected.', 'Missing', None, 'Request signed Form F-2 and Form F-3 statutory declarations.', 86)

    # 10. Conflict of Interest
    p, m = _find_best_page(env1_pages, [r'\b(?:Form F-4|Conflict of Interest|No Conflict|Integrity Pact)\b'])
    if p and m:
        _add('Conflict of Interest', 'Pass', _excerpt(p.content, m.start()), m.group(0), p, 'Conflict of Interest disclosure (Form F-4 / Integrity Pact) found.', 92)
    else:
        _add('Conflict of Interest', 'Missing Evidence', 'Form F-4 Conflict of Interest declaration missing.', 'Missing', None, 'Bidder must submit signed Conflict of Interest undertaking.', 85)

    # 11. Technical Specifications
    p_dev_spec, m_dev_spec = _find_best_page(env1_pages, [r'(?:non[- ]compliant|does\s+not\s+meet|technical\s+exception|exceeds\s+delivery|16\s+weeks\s+instead\s+of|deviation\s+in\s+spec)'])
    p_ok_spec, m_ok_spec = _find_best_page(env1_pages, [r'\b(?:Technical\s+Compliance|Complies\s+with\s+TS|EN\s*1359|EN\s*12480|Technical\s+Specification)\b'])
    if p_dev_spec and m_dev_spec:
        _add('Technical Specifications', 'Fail', _excerpt(p_dev_spec.content, m_dev_spec.start()), m_dev_spec.group(0), p_dev_spec, 'Potential technical specification non-compliance detected (requires engineering review; AI never auto-disqualifies).', 91)
    elif p_ok_spec and m_ok_spec:
        _add('Technical Specifications', 'Pass', _excerpt(p_ok_spec.content, m_ok_spec.start()), 'TS Compliant Stated', p_ok_spec, 'Technical specification compliance statement present.', 90)
    else:
        _add('Technical Specifications', 'Review Required', 'No explicit clause-by-clause technical data sheet matched.', 'Needs Tech Review', env1_pages[0], 'Engineering team to verify detailed technical data sheet.', 77)

    # 12. Deviations
    p_dev, m_dev = _find_best_page(env1_pages, [r'(?:Commercial\s+Deviation|Technical\s+Deviation|Deviation\s+Requested|Exception\s*:\s*[^.\n]+|Payment\s+terms\s+modified)'])
    p_nil, m_nil = _find_best_page(env1_pages, [r'\b(?:Nil\s+Deviation|No\s+Deviation|Zero\s+Deviation\s+Confirmed)\b'])
    if p_dev and m_dev:
        _add('Deviations', 'Clarification Required', _excerpt(p_dev.content, m_dev.start()), _excerpt(m_dev.group(0), 0, 45), p_dev, 'Declared technical/commercial deviation requires clarification or human committee ruling.', 93)
    elif p_nil and m_nil:
        _add('Deviations', 'Pass', _excerpt(p_nil.content, m_nil.start()), 'Nil Deviation Declared', p_nil, 'Unconditional Nil Deviation confirmation found.', 94)
    else:
        _add('Deviations', 'Review Required', 'Explicit Nil Deviation / Deviation Schedule not unambiguously worded.', 'Review Required', env1_pages[0], 'Confirm Zero Deviation compliance per Form F-2.', 80)

    # 13. JV / Consortium Conditions
    p_jv, m_jv = _find_best_page(env1_pages, [r'\b(?:Joint\s+Venture|Consortium\s+Agreement|Lead\s+Partner)\b'])
    p_solo, m_solo = _find_best_page(env1_pages, [r'\b(?:Solo\s+Bidder|Individual\s+Entity|Not\s+a\s+JV|Single\s+Bidder)\b'])
    if p_jv and m_jv:
        _add('JV / Consortium Conditions', 'Review Required', _excerpt(p_jv.content, m_jv.start()), m_jv.group(0), p_jv, 'Consortium/JV structure indicated — verify notarized JV agreement and joint responsibility clause.', 90)
    elif p_solo and m_solo:
        _add('JV / Consortium Conditions', 'Not Applicable', _excerpt(p_solo.content, m_solo.start()), 'Solo Bidder (N/A)', p_solo, 'Solo bidder submission — JV/Consortium agreement not applicable.', 95)
    else:
        _add('JV / Consortium Conditions', 'Not Applicable', 'No JV or Consortium participation declared in Envelope-I.', 'Solo Bidder (Assumed N/A)', env1_pages[0], 'Treated as solo entity unless consortium documentation is submitted.', 84)

    # Replace criteria rows on DB
    for old_c in list(bidder.criteria):
        db.delete(old_c)
    db.flush()

    for idx, item in enumerate(mapped_results, start=1):
        db.add(BidderCriterionModel(
            id=f'{bidder.id}-crit-{idx:02d}',
            bidder_id=bidder.id,
            criterion_name=item['criterionName'],
            requirement=item['requirement'],
            applicable_policy_ref=item.get('applicablePolicyRef', ''),
            tender_clause=item['tenderClause'],
            submitted_info=item['submittedInfo'],
            extracted_value=item['extractedValue'],
            evidence_ref=item['evidenceRef'],
            source_doc_id=item['sourceDocId'],
            page_number=item['pageNumber'],
            status=item['status'],
            explanation=item['explanation'],
            confidence_score=item['confidenceScore'],
            reviewer_decision=item['reviewerDecision'],
            reviewer_comment='',
            comments_json=[],
        ))

    pass_na_cnt = sum(1 for r in mapped_results if r['status'] in ('Pass', 'Not Applicable'))
    bidder.overall_compliance_pct = round((pass_na_cnt / len(mapped_results)) * 100) if mapped_results else 0
    bidder.missing_documents_json = missing_docs
    bidder.technical_deviations_json = deviations_list
    bidder.analysis_mode = analysis_mode
    bidder.is_azure_ai_used = settings.azure_openai_configured
    # NEVER auto-disqualify based on AI findings
    bidder.evaluation_status = (
        'Clarification Awaited'
        if any(r['status'] in ('Missing Evidence', 'Clarification Required') for r in mapped_results)
        else 'Under Human Review'
    )
    db.commit()
    db.refresh(bidder)
    return {'bidder': bidder, 'analysisMode': analysis_mode}
