from typing import Any, Literal

from pydantic import BaseModel, Field


class IntegrationStatusResponse(BaseModel):
    backend_version: str = '2.0.0-phase2'
    database_mode: Literal['postgresql', 'sqlite_local_dev_fallback']
    database_configured: bool
    blob_storage_mode: Literal['azure_blob', 'mock_local_fallback']
    azure_blob_configured: bool
    extraction_mode: Literal['azure_document_intelligence', 'mock_fallback_parser']
    azure_doc_intel_configured: bool
    auth_mode: str
    neon_pgvector_configured: bool = False
    azure_openai_configured: bool = False
    rag_integration_ready: bool = False
    missing_rag_credentials: list[str] = Field(default_factory=list)
    setup_notes: list[str]


class TenderRegisterPayload(BaseModel):
    referenceNo: str = Field(min_length=2)
    title: str = Field(min_length=3)
    departmentId: str
    category: str
    procurementCategory: str = 'General'
    procurementType: str = 'Goods'
    procurementMethod: str = 'Open e-Tender'
    estimatedValueCr: float = Field(gt=0)
    publicationDate: str = '2026-12-10'
    submissionDeadline: str
    locationJurisdiction: str = 'Gujarat State'
    specialConditionsText: str = ''
    assignedOfficer: str


class TenderClassificationUpdatePayload(BaseModel):
    procurementCategory: str | None = None
    procurementType: str | None = None
    procurementMethod: str | None = None
    estimatedValueCr: float | None = Field(default=None, gt=0)
    publicationDate: str | None = None
    submissionDeadline: str | None = None
    locationJurisdiction: str | None = None
    specialConditionsText: str | None = None
    classificationConfirmed: bool | None = None


class TenderMetadataUpdatePayload(BaseModel):
    category: str | None = None
    procurementCategory: str | None = None
    procurementType: str | None = None
    procurementMethod: str | None = None
    estimatedValueCr: float | None = None
    publicationDate: str | None = None
    locationJurisdiction: str | None = None
    specialConditionsText: str | None = None
    assignedOfficer: str | None = None
    submissionDeadline: str | None = None
    documentStatus: str | None = None
    analysisStatus: str | None = None


class TenderCommentPayload(BaseModel):
    message: str = Field(min_length=1)


class KnowledgeMetadataUpdatePayload(BaseModel):
    name: str | None = None
    docType: str | None = None
    policyCategory: str | None = None
    ruleReference: str | None = None
    issuingAuthority: str | None = None
    jurisdiction: str | None = None
    department: str | None = None
    effectiveDate: str | None = None
    expiryDate: str | None = None
    owner: str | None = None
    minValueCr: float | None = None
    maxValueCr: float | None = None
    supersedesPolicyRef: str | None = None
    supersededByRef: str | None = None
    procurementCategories: list[str] | None = None
    keywords: list[str] | None = None
    summary: str | None = None


class KnowledgeApplicabilityPayload(BaseModel):
    applicableEntity: str
    procurementMethod: str
    minValueCr: float | None = None
    maxValueCr: float | None = None
    applicableConditions: str
    applicabilityRules: list[dict[str, Any]] = Field(default_factory=list)
    exemptionsOrExclusions: str
    relatedRules: list[str] = Field(default_factory=list)
    supersededRules: list[str] = Field(default_factory=list)
    supersedesPolicyRef: str | None = None
    supersededByRef: str | None = None
    applicabilityStatus: Literal['Applicable', 'Not Applicable', 'Applicability Requires Review']
    department: str | None = None
    jurisdiction: str | None = None
    issuingAuthority: str | None = None
    effectiveDate: str | None = None
    expiryDate: str | None = None
    procurementCategories: list[str] | None = None


class KnowledgeReviewPayload(BaseModel):
    decision: Literal[
        'Submitted for Review',
        'Approved',
        'Active',
        'Rejected',
        'Clarification Requested',
        'Superseded',
        'Expired',
        'Archived',
        'Retired',
    ]
    comments: str = ''


class PolicyMappingDecisionPayload(BaseModel):
    applicabilityStatus: Literal['Applicable', 'Not Applicable', 'Requires Confirmation', 'Overridden / Superseded']
    reason: str = Field(min_length=3, max_length=2000)
    overrideReference: str = ''
    reviewerComments: str = ''


class TenderSpecificConditionCreatePayload(BaseModel):
    requirementDescription: str = Field(min_length=3)
    clauseReference: str = Field(min_length=1)
    pageNumber: int = Field(default=1, ge=1)
    category: str = 'Technical Qualification'
    extractedValue: str = ''
    evidence: str = ''
    sourceDocName: str = ''


class TenderSpecificConditionUpdatePayload(BaseModel):
    verificationStatus: Literal['Extracted (Pending Verify)', 'Verified', 'Clarification Required', 'Exception Flagged'] | None = None
    reviewerComments: str | None = None
    extractedValue: str | None = None


class PolicyConflictDecisionPayload(BaseModel):
    status: Literal[
        'Requires Review',
        'Assigned',
        'Resolved - Policy Enforced',
        'Resolved - Authorized Exception',
        'Escalated',
    ]
    assignedReviewer: str | None = None
    resolutionJustification: str = ''


class ExtractedPageItem(BaseModel):
    pageNumber: int
    heading: str
    content: str
    isScannedFallback: bool = False


class ExtractedTableItem(BaseModel):
    tableIndex: int
    pageNumber: int | None = None
    title: str
    headers: list[str]
    rows: list[list[str]]


class DocumentExtractionResponse(BaseModel):
    ownerType: str
    ownerDocId: str
    version: str
    fileName: str
    fileFormat: str
    status: str
    storageMode: str
    extractionMode: str
    isMockExtraction: bool
    ocrRequiredDetected: bool
    pageCount: int
    tableCount: int
    summaryText: str
    pages: list[ExtractedPageItem]
    tables: list[ExtractedTableItem]
    errorMessage: str | None = None
    blobUri: str = ''


class ApiActionResult(BaseModel):
    ok: bool = True
    message: str
    data: dict[str, Any] = Field(default_factory=dict)


class RagChatRequest(BaseModel):
    query: str = Field(min_length=1, max_length=4000)
    tenderId: str | None = None
    documentContext: str = 'ALL'
    versionFilter: str | None = None  # None = current approved/active versions only
    docTypeFilter: str | None = None
    ruleReferenceFilter: str | None = None
    topK: int = Field(default=5, ge=1, le=12)
    sessionId: str | None = None


class RetrievedSourceItem(BaseModel):
    chunkId: str
    ownerType: str
    ownerDocId: str
    documentName: str
    version: str
    pageNumber: int
    sectionHeading: str
    ruleReference: str
    departmentName: str
    approvalStatus: str
    applicabilityStatus: str
    similarityScore: float
    excerpt: str
    wasSanitized: bool = False
    tenderId: str | None = None
    tenderRef: str = ''
    tenderTitle: str = ''
    bidderName: str = ''
    sourceCategory: str = 'Knowledge Library'


class ReferencedTenderItem(BaseModel):
    tenderId: str
    tenderRef: str
    tenderTitle: str
    departmentName: str = ''


class GuardrailReport(BaseModel):
    promptInjectionDetected: bool = False
    maliciousDocInstructionsNeutralized: bool = False
    accessValidated: bool = True
    approvedSourcesOnlyEnforced: bool = True
    versionAndApplicabilityChecked: bool = True
    citationsValidated: bool = True
    insufficientEvidence: bool = False
    sensitiveInfoRedacted: bool = False
    confidenceScore: int = 0
    flags: list[str] = Field(default_factory=list)


class LatencyMetrics(BaseModel):
    retrievalMs: int = 0
    generationMs: int = 0
    totalMs: int = 0


class RagChatResponse(BaseModel):
    status: Literal['ok', 'blocked_guardrail', 'insufficient_evidence', 'unconfigured']
    answer: str
    sessionId: str | None = None
    citations: list[dict[str, Any]] = Field(default_factory=list)
    retrievedSources: list[RetrievedSourceItem] = Field(default_factory=list)
    referencedTenders: list[ReferencedTenderItem] = Field(default_factory=list)
    guardrails: GuardrailReport
    latency: LatencyMetrics
    missingCredentials: list[str] = Field(default_factory=list)


class RunAnalysisPayload(BaseModel):
    selectedDocIds: list[str] = Field(default_factory=list)
    selectedCategories: list[str] = Field(default_factory=list)
    reanalyzeNote: str = ''


class FindingReviewUpdatePayload(BaseModel):
    reviewerStatus: Literal[
        'Pending Review',
        'Accepted',
        'Rejected',
        'Further Review',
        'Clarification Requested',
        'Closed',
    ] | None = None
    reviewerRemarks: str | None = None
    assignedReviewer: str | None = None
    description: str | None = None
    suggestedCorrection: str | None = None


class FindingCommentPayload(BaseModel):
    text: str = Field(min_length=1, max_length=2000)


class AnalysisDimensionCheck(BaseModel):
    category: str
    status: Literal['Pass', 'Review', 'Issue']
    totalFindings: int
    criticalCount: int
    majorCount: int
    minorCount: int
    suggestionCount: int


class ComplianceFindingResponse(BaseModel):
    id: str
    tenderId: str
    runId: str | None = None
    documentId: str = ''
    category: str
    severity: Literal['Critical', 'Major', 'Minor', 'Suggestion']
    status: Literal['Pass', 'Review', 'Issue']
    documentRef: str
    pageNumber: int
    clauseNumber: str
    description: str
    explanation: str = ''
    supportingEvidence: str
    applicableRuleRef: str = ''
    applicablePolicyVersion: str = ''
    applicableKbId: str | None = None
    suggestedCorrection: str
    confidenceScore: int
    reviewerStatus: str
    assignedReviewer: str
    reviewerRemarks: str = ''
    isAiGenerated: bool = True
    analysisSource: str = 'deterministic_rule_engine'
    comments: list[dict[str, Any]] = Field(default_factory=list)


class AnalysisRunResponse(BaseModel):
    id: str
    tenderId: str
    version: str
    initiatedBy: str
    startedAt: str
    completedAt: str
    status: str
    analysisMode: str = 'deterministic_rule_engine'
    isAzureAiUsed: bool = False
    scopeType: str = 'full_tender'
    selectedSections: list[str] = Field(default_factory=list)
    findingsCount: int
    criticalCount: int
    passCount: int = 0
    reviewCount: int = 0
    issueCount: int = 0
    summary: str
    dimensionSummary: list[AnalysisDimensionCheck] = Field(default_factory=list)
    isLatest: bool = True


class RunAnalysisResultResponse(BaseModel):
    tenderId: str
    tenderReferenceNo: str
    analysisStatus: str
    analysisMode: str
    isAzureAiUsed: bool
    advisoryDisclaimer: str
    run: AnalysisRunResponse
    findings: list[ComplianceFindingResponse]
    dimensionSummary: list[AnalysisDimensionCheck]
    policyPendingCount: int = 0
    pendingPolicyNames: list[str] = Field(default_factory=list)
    excludedPolicyNames: list[str] = Field(default_factory=list)


class BidderCriterionUpdatePayload(BaseModel):
    reviewerDecision: Literal[
        'Pending',
        'Verified Pass',
        'Clarification Sent',
        'Flagged for Committee',
        'Accepted Exemption',
    ] | None = None
    status: Literal[
        'Pass',
        'Fail',
        'Review Required',
        'Clarification Required',
        'Missing Evidence',
        'Exemption Claimed',
        'Not Applicable',
    ] | None = None
    reviewerComment: str | None = None


class BidderHumanDecisionPayload(BaseModel):
    evaluationStatus: Literal[
        'Under Human Review',
        'Clarification Awaited',
        'Approved',
    ]
    committeeNotes: str = ''


class TaskCreatePayload(BaseModel):
    departmentId: str
    tenderId: str
    title: str = Field(min_length=3, max_length=500)
    assignee: str = Field(min_length=2, max_length=120)
    dueDate: str
    priority: Literal['Normal', 'High', 'Urgent'] = 'High'


class TaskStatusUpdatePayload(BaseModel):
    status: Literal['Pending', 'In Progress', 'Escalated', 'Completed']


class TaskReassignPayload(BaseModel):
    newAssignee: str = Field(min_length=2, max_length=120)
    reason: str = ''


class TaskRemarkPayload(BaseModel):
    text: str = Field(min_length=1, max_length=2000)


class DepartmentEscalatePayload(BaseModel):
    reason: str = Field(min_length=3, max_length=1000)
    tenderId: str | None = None


class TenderAssignDepartmentPayload(BaseModel):
    departmentId: str
    assignedOfficer: str | None = None
    note: str = ''


class AuditExportPayload(BaseModel):
    reportName: str
    tenderRef: str
    departmentId: str = 'dept-proc'
