import {
  BidderCriterionStatus,
  BidderSubmission,
  ChatCitation,
  ComplianceFinding,
  Department,
  KnowledgeDocument,
  TaskAssignment,
  Tender,
} from '../types';

export interface DepartmentMetrics {
  department: Department;
  totalTenders: number;
  completedAnalyses: number;
  analysisInProgress: number;
  analysisProgressPct: number;
  bidderEvaluationPct: number;
  pendingReviews: number;
  criticalFindings: number;
  overdueTasks: number;
  overallCompletionPct: number;
}

export function computeDepartmentMetrics(
  departments: Department[],
  tenders: Tender[],
  findings: ComplianceFinding[],
  bidders: BidderSubmission[],
  tasks: TaskAssignment[] = [],
): DepartmentMetrics[] {
  const todayIso = new Date().toISOString().slice(0, 10);
  return departments.map((dept) => {
    const deptTenders = tenders.filter((t) => t.departmentId === dept.id);
    const totalTenders = deptTenders.length;
    const tenderIds = new Set(deptTenders.map((t) => t.id));

    const completedAnalyses = deptTenders.filter(
      (t) =>
        t.analysisStatus === 'Completed' ||
        t.analysisStatus === 'Approved' ||
        t.analysisStatus === 'Review In Progress',
    ).length;
    const analysisInProgress = deptTenders.filter(
      (t) => t.analysisStatus === 'Analyzing' || t.analysisStatus === 'Review In Progress',
    ).length;

    const deptFindings = findings.filter((f) => tenderIds.has(f.tenderId));
    const pendingReviews = deptFindings.filter(
      (f) =>
        f.reviewerStatus === 'Pending Review' ||
        f.reviewerStatus === 'Further Review' ||
        f.reviewerStatus === 'Clarification Requested',
    ).length;
    const criticalFindings = deptFindings.filter(
      (f) => f.severity === 'Critical' && f.reviewerStatus !== 'Rejected' && f.reviewerStatus !== 'Closed',
    ).length;

    const deptBidders = bidders.filter((b) => tenderIds.has(b.tenderId));
    const approvedBidders = deptBidders.filter((b) => b.evaluationStatus === 'Approved').length;
    const inReviewBidders = deptBidders.filter((b) => b.evaluationStatus === 'Under Human Review').length;

    const analysisProgressPct = totalTenders === 0 ? 0 : Math.round((completedAnalyses / totalTenders) * 100);
    const bidderEvaluationPct =
      deptBidders.length === 0
        ? 0
        : Math.round(((approvedBidders + inReviewBidders * 0.6) / deptBidders.length) * 100);

    const closedFindings = deptFindings.filter(
      (f) => f.reviewerStatus === 'Accepted' || f.reviewerStatus === 'Rejected' || f.reviewerStatus === 'Closed',
    ).length;
    const reviewCompletionPct =
      deptFindings.length === 0 ? analysisProgressPct : Math.round((closedFindings / deptFindings.length) * 100);

    const deptTasks = tasks.filter((tk) => tk.departmentId === dept.id);
    const overdueCount = deptTasks.filter(
      (tk) => tk.status !== 'Completed' && (tk.isOverdue || tk.status === 'Escalated' || tk.dueDate < todayIso),
    ).length;
    const doneTasks = deptTasks.filter((tk) => tk.status === 'Completed').length;
    const taskPct = deptTasks.length === 0 ? (totalTenders === 0 ? 0 : 50) : Math.round((doneTasks / deptTasks.length) * 100);

    const overallCompletionPct =
      totalTenders === 0
        ? 0
        : Math.round(analysisProgressPct * 0.35 + bidderEvaluationPct * 0.25 + reviewCompletionPct * 0.25 + taskPct * 0.15);

    return {
      department: dept,
      totalTenders,
      completedAnalyses,
      analysisInProgress,
      analysisProgressPct,
      bidderEvaluationPct: Math.min(100, bidderEvaluationPct),
      pendingReviews,
      criticalFindings,
      overdueTasks: overdueCount,
      overallCompletionPct: Math.min(100, overallCompletionPct),
    };
  });
}

export function generateSimulatedFindingsForTender(tender: Tender): ComplianceFinding[] {
  const docName = tender.documents[0]?.name ?? `${tender.referenceNo}_Main.pdf`;
  const suffix = tender.id.replace('tnd-', '').toUpperCase();
  return [
    {
      id: `FND-${suffix}-01`,
      tenderId: tender.id,
      category: 'Clause Consistency',
      severity: 'Critical',
      status: 'Issue',
      documentRef: docName,
      pageNumber: 5,
      clauseNumber: 'BQC vs ITB Cl.10.1 (Zero Deviation)',
      description: `Simulated AI cross-check flagged potential scope alignment between technical BQC eligibility in ${tender.category} and Zero-Deviation ITB conditions.`,
      supportingEvidence: `Document ${docName} requires strict zero-deviation adherence while BQC conditional undertakings permit post-award regulatory clearances.`,
      suggestedCorrection: 'Add explicit carve-out wording in ITB Zero Deviation table linking conditionally permitted BQC annexures.',
      confidenceScore: 95,
      reviewerStatus: 'Pending Review',
      assignedReviewer: 'Ananya Joshi',
      isAiGenerated: true,
      comments: [],
    },
    {
      id: `FND-${suffix}-02`,
      tenderId: tender.id,
      category: 'Procurement Rule Compliance',
      severity: 'Major',
      status: 'Review',
      documentRef: docName,
      pageNumber: 12,
      clauseNumber: 'GoG FD GR 01/04/2026 & CPBG',
      description: 'Bank Guarantee / EMD instrument schedule should cross-reference GoG Finance Department Approved Bank List (effective 01/04/2026 through 31/03/2027).',
      supportingEvidence: 'STC Security Deposit / CPBG clause specifies bank instrument validity without citing GR No. FD/MSM/e-file/4/2025/2712/D.M.O.',
      suggestedCorrection: 'Attach GoG FD Approved List of Bank-2026.pdf reference and confirm physical EMD-BG delivery timeline at Gandhinagar Infocity.',
      confidenceScore: 94,
      reviewerStatus: 'Pending Review',
      assignedReviewer: 'Ananya Joshi',
      isAiGenerated: true,
      comments: [],
    },
    {
      id: `FND-${suffix}-03`,
      tenderId: tender.id,
      category: 'Formatting & Structure',
      severity: 'Minor',
      status: 'Review',
      documentRef: docName,
      pageNumber: 2,
      clauseNumber: 'n-Procure 3 MB File Split & Excel BQC',
      description: 'Verify multi-part PDF naming convention (<3 MB ceiling per Important Notification) and mandatory BQC Excel mapping workbook.',
      supportingEvidence: 'Important Notification limits single-file upload size on n-Procure to 3 MB, requiring split test dossiers alongside Excel BQC sheet.',
      suggestedCorrection: 'Include explicit PDF naming guide and downloadable Excel mapping format in tender package.',
      confidenceScore: 91,
      reviewerStatus: 'Pending Review',
      assignedReviewer: 'Ananya Joshi',
      isAiGenerated: true,
      comments: [],
    },
  ];
}

export function generateSimulatedBidderSubmission(
  tender: Tender,
  bidderName: string,
  fileName: string,
  existingCount: number,
): BidderSubmission {
  const codeNum = 8500 + existingCount * 17;
  const statuses: BidderCriterionStatus[] = [
    'Pass',
    'Pass',
    'Pass',
    'Clarification Required',
    'Pass',
    'Review Required',
    'Pass',
  ];
  return {
    id: `bid-${Date.now()}`,
    tenderId: tender.id,
    bidderName,
    vendorCode: `VND-GEL-${codeNum}`,
    submittedAt: '2026-12-18 15:10',
    fileName,
    overallCompliancePct: 87,
    evaluationStatus: 'Completed (Simulated AI)',
    missingDocuments: ['BQC Excel Mapping Workbook (Annexure-4/5)'],
    technicalDeviations: ['Proposed 14-week delivery schedule aligned with Technical Query clarifications'],
    criteria: [
      {
        id: `bc-sim-${Date.now()}-1`,
        criterionName: 'OEM / ASP Authorization (Annexure-1A/1B)',
        requirement: 'Manufacturer authorization & active Indian/global manufacturing facility',
        tenderClause: 'BQC Cl.1',
        submittedInfo: `${bidderName} OEM / ASP declaration & incorporation extract detected.`,
        evidenceRef: fileName,
        pageNumber: 4,
        status: statuses[0],
        explanation: 'Simulated extraction verified OEM/ASP authorization details.',
        reviewerDecision: 'Pending',
      },
      {
        id: `bc-sim-${Date.now()}-2`,
        criterionName: 'Prior Supply Track Record (Non-PoC)',
        requirement: 'Executed utility orders within last 7 years excluding Trial/PoC supplies',
        tenderClause: 'BQC Cl.2',
        submittedInfo: 'Commercial PO and client inspection release certificates enclosed.',
        evidenceRef: fileName,
        pageNumber: 11,
        status: statuses[1],
        explanation: 'Quantities verified; PoC/Trial exclusion satisfied.',
        reviewerDecision: 'Pending',
      },
      {
        id: `bc-sim-${Date.now()}-3`,
        criterionName: 'EN Standard & MID 2014/32/EU Module B+D',
        requirement: 'Valid EN 1359 / EN 12480 & MID Directive Module B & D certificates',
        tenderClause: 'BQC Cl.3 / TS',
        submittedInfo: 'Notified Body MID Module B & D certificates extracted.',
        evidenceRef: fileName,
        pageNumber: 19,
        status: statuses[2],
        explanation: 'Certificates match applicable EN metering standard.',
        reviewerDecision: 'Pending',
      },
      {
        id: `bc-sim-${Date.now()}-4`,
        criterionName: 'Legal Metrology (W&M) Model Approval',
        requirement: 'Valid Indian Legal Metrology W&M approval or Annexure-3 application receipt',
        tenderClause: 'BQC Cl.4 / Annx-3',
        submittedInfo: 'W&M certificate enclosed for smaller sizes; Annexure-3 proof submitted for upper rating.',
        evidenceRef: fileName,
        pageNumber: 28,
        status: statuses[3],
        explanation: 'Simulated AI recommends reviewer verification of W&M conditional Annexure-3 status.',
        reviewerDecision: 'Pending',
      },
      {
        id: `bc-sim-${Date.now()}-5`,
        criterionName: 'GST & PAN Statutory Compliance',
        requirement: 'Valid GSTIN & corporate tax registration',
        tenderClause: 'ITB Compliance',
        submittedInfo: 'Active GST registration certificate enclosed.',
        evidenceRef: fileName,
        pageNumber: 25,
        status: statuses[4],
        explanation: 'GSTIN format & state registration verified in mock check.',
        reviewerDecision: 'Pending',
      },
      {
        id: `bc-sim-${Date.now()}-6`,
        criterionName: 'STC R1 & QAP / Delivery Schedule Acceptance',
        requirement: 'Unconditional acceptance of STC (CBG/PBG/CPBG) & QAP submission timeline',
        tenderClause: 'Sec V - STC',
        submittedInfo: 'Signed STC acceptance noting 14-week delivery & India TPI coordination.',
        evidenceRef: fileName,
        pageNumber: 34,
        status: statuses[5],
        explanation: 'Human Technical Committee review required on delivery alignment. AI does not disqualify.',
        reviewerDecision: 'Pending',
      },
      {
        id: `bc-sim-${Date.now()}-7`,
        criterionName: 'Bid Security / EMD (GoG FD GR 01/04/2026)',
        requirement: 'Bank Guarantee / RTGS from Approved List of Bank-2026',
        tenderClause: 'ITB / Bank GR',
        submittedInfo: 'Bank Guarantee copy from Nationalized / Approved Private Bank detected on page 3.',
        evidenceRef: fileName,
        pageNumber: 3,
        status: statuses[6],
        explanation: 'Issuing bank verified against GoG FD GR 01/04/2026 list.',
        reviewerDecision: 'Pending',
      },
    ],
  };
}

export function generateSimulatedChatReply(
  prompt: string,
  tender: Tender | undefined,
  findings: ComplianceFinding[],
  bidders: BidderSubmission[],
  kbDocs: KnowledgeDocument[],
  documentContext?: string,
): { text: string; citations: ChatCitation[] } {
  const lower = prompt.toLowerCase();
  const ref = tender?.referenceNo ?? 'GEL-SCOPED-TENDER';
  const tenderFindings = tender ? findings.filter((f) => f.tenderId === tender.id) : findings;
  const tenderBidders = tender ? bidders.filter((b) => b.tenderId === tender.id) : bidders;
  const docCtxNote = documentContext && documentContext !== 'ALL' ? ` · Context: **${documentContext}**` : '';

  if (lower.includes('bank') || lower.includes('gog') || lower.includes('fd gr') || lower.includes('bg')) {
    const bankDoc = kbDocs.find((d) => d.fileName.includes('Approved List') || d.ruleReference.includes('2712'));
    return {
      text: `**Bank Guarantee & EMD Eligibility Check for ${ref}${docCtxNote} (GoG FD GR 01/04/2026):**\n\n• **Authorized Circular:** ${bankDoc ? `${bankDoc.name} (${bankDoc.ruleReference}, Effective ${bankDoc.effectiveDate})` : 'GoG Finance Dept GR FD/MSM/e-file/4/2025/2712/D.M.O.'}\n• **Public Sector / Nationalized Banks:** Permanently eligible for EMD, CBG, PBG & CPBG (e.g., SBI verified for RMG Messtechnik).\n• **Private / Co-op / Foreign Banks (43 Listed):** Valid up to **31/03/2027** (e.g., HDFC Bank for Itron India, ICICI Bank for Astra CGD).\n• **Physical & RTGS Instructions:** Credit Kotak Mahindra Bank Ltd., Current A/C \`08792560000040\`, IFSC \`KKBK0000879\`, and deliver original EMD-BG to Office No. 4 & 5, IT Tower-2, Infocity, Gandhinagar.`,
      citations: [
        { docName: 'Approved List of Bank-2026.pdf', section: 'FD/MSM/e-file/4/2025/2712/D.M.O.', page: 1 },
        { docName: 'Important Notification.pdf', section: 'EMD & Kotak A/C', page: 1 },
      ],
    };
  }

  if (lower.includes('mid') || lower.includes('en 1359') || lower.includes('en 12480') || lower.includes('w&m') || lower.includes('annexure-3')) {
    const meteringDoc = kbDocs.find((d) => d.ruleReference.includes('METERING-MID-WM'));
    return {
      text: `**Metering Regulatory Compliance Summary for ${ref}${docCtxNote}:**\n\n• **European Directives:** Both C&I Gas Meters (EN 1359 / EN 17526) and RPD Meters (EN 12480) require **MID 2014/32/EU Module B + Module D** from an EU Notified Body.\n• **Indian Legal Metrology (W&M):** BQC Cl.4 allows valid W&M Model Approval OR conditional **Annexure-3 application receipt** at bidding stage (requires Zero-Deviation harmonization under FND-373449-02).\n• **Knowledge Base Status:** ${meteringDoc ? `${meteringDoc.name} (${meteringDoc.version}, ${meteringDoc.approvalStatus})` : 'GEL/TS/I&M/METERING-MID-WM-2026'} awaits final Reviewer sign-off before v1.2 becomes active.`,
      citations: [
        { docName: tender?.documents.find((d) => d.name.includes('BQC'))?.name ?? 'Section ll-A-BQC.pdf', section: 'BQC Cl.3 & Cl.4', page: 5 },
        { docName: 'Approved List of Bank-2026.pdf', section: 'Regulatory Enclosure', page: 1 },
      ],
    };
  }

  if (lower.includes('contradict') || lower.includes('conflict') || lower.includes('clause') || lower.includes('explain')) {
    const clauseFindings = tenderFindings.filter(
      (f) => f.category === 'Clause Consistency' || f.category === 'Restrictive / Brand-Specific Specs' || f.severity === 'Critical',
    );
    const items = clauseFindings.length > 0 ? clauseFindings : tenderFindings.slice(0, 3);
    const body =
      items.length > 0
        ? items
            .map(
              (f, idx) =>
                `${idx + 1}. **${f.id} — ${f.category} (${f.severity})** [Clause ${f.clauseNumber}, p.${f.pageNumber}]:\n   • ${f.description}\n   • **Remediation:** ${f.suggestedCorrection}`,
            )
            .join('\n\n')
        : '• No clause contradictions or critical conflicts are currently flagged for this tender.';
    return {
      text: `**Clause & Contradiction Review for ${ref}${docCtxNote} (Simulated AI):**\n\n${body}`,
      citations:
        items.length > 0
          ? items.map((f) => ({ docName: f.documentRef, section: f.clauseNumber, page: f.pageNumber }))
          : [{ docName: tender?.documents[0]?.name ?? 'GEL Procurement Manual', section: 'Clause Review', page: 1 }],
    };
  }

  if (lower.includes('missing') || lower.includes('template') || lower.includes('completeness')) {
    const gapFindings = tenderFindings.filter(
      (f) => f.category === 'Missing Sections' || f.category === 'Document Completeness' || f.category === 'Formatting & Structure',
    );
    const items = gapFindings.length > 0 ? gapFindings : tenderFindings.slice(0, 2);
    const body =
      items.length > 0
        ? items
            .map((f) => `• **${f.id} (${f.severity} — ${f.clauseNumber}, p.${f.pageNumber}):** ${f.description}\n  *Action:* ${f.suggestedCorrection}`)
            .join('\n')
        : `• All standard template sections appear indexed across ${tender?.documents.length ?? 0} uploaded tender document(s).`;
    return {
      text: `**Missing Sections & Completeness Assessment for ${ref}${docCtxNote}:**\n\n${body}`,
      citations:
        items.length > 0
          ? items.map((f) => ({ docName: f.documentRef, section: f.clauseNumber, page: f.pageNumber }))
          : tender?.documents.map((d) => ({ docName: d.name, section: 'Document Index', page: 1 })) ?? [],
    };
  }

  if (lower.includes('cvc') || lower.includes('rule') || lower.includes('brand') || lower.includes('procurement rule')) {
    const activeDocs = kbDocs.filter((d) => d.approvalStatus === 'Approved' && d.applicability.applicabilityStatus !== 'Not Applicable');
    const ruleSummary = activeDocs
      .slice(0, 4)
      .map((d) => `• **${d.ruleReference}** — ${d.name} (${d.version}, Effective ${d.effectiveDate})`)
      .join('\n');
    return {
      text: `**Procurement Rule Applicability — Approved & Active Governance Sources (${activeDocs.length})${docCtxNote}:**\n\n${ruleSummary || '• No active approved rules in current department scope.'}\n\n• *Note: Draft, Under Review, Rejected, and Retired documents are automatically excluded from authoritative compliance matching.*`,
      citations: activeDocs.slice(0, 3).map((d) => ({ docName: d.name, section: d.ruleReference, page: 1 })),
    };
  }

  if (lower.includes('bidder') || lower.includes('compare') || lower.includes('emd') || lower.includes('turnover')) {
    const summaryLines =
      tenderBidders.length > 0
        ? tenderBidders
            .map(
              (b) =>
                `• **${b.bidderName}** (${b.overallCompliancePct}%): ${b.missingDocuments.length ? `Missing/Pending: ${b.missingDocuments.join(', ')}` : 'All primary docs enclosed'}; Deviations: ${b.technicalDeviations.join('; ') || 'None'}`,
            )
            .join('\n')
        : '• No bidder submissions have been uploaded for the currently selected tender yet.';
    return {
      text: `**Simulated Bidder Comparison Summary for ${ref}:**\n\n${summaryLines}\n\n*Governance Note: Simulated AI evaluation highlights evidence gaps for human Technical Evaluation Committee verification. It never automatically disqualifies any bidder.*`,
      citations: tenderBidders.map((b) => ({ docName: b.fileName, section: 'Commercial & Tech Matrix', page: 1 })),
    };
  }

  if (lower.includes('department') || lower.includes('document')) {
    const docList =
      tender?.documents.map((d) => `• **${d.name}** (${d.format}, ${d.currentVersion}, ${d.pages} pages)`).join('\n') ??
      'No documents attached.';
    return {
      text: `**Documents Indexed for ${ref}:**\n\n${docList}\n\nAll files are scoped to your authorized department access in the Stage 1 simulated workspace.`,
      citations: tender?.documents.map((d) => ({ docName: d.name, section: d.currentVersion, page: 1 })) ?? [],
    };
  }

  const crit = tenderFindings.filter((f) => f.severity === 'Critical').length;
  const maj = tenderFindings.filter((f) => f.severity === 'Major').length;
  const pending = tenderFindings.filter((f) => f.reviewerStatus === 'Pending Review').length;

  return {
    text: `**Simulated Compliance Summary for ${ref}:**\n\n• **Total Findings Flagged:** ${tenderFindings.length} (${crit} Critical, ${maj} Major)\n• **Awaiting Human Review:** ${pending} findings\n• **Priority Actions:** Reconcile clause conflicts, remove proprietary brand locks, and complete missing statutory annexures.`,
    citations: [
      { docName: tender?.documents[0]?.name ?? 'Tender_Main.pdf', section: 'Full Compliance Scan', page: 1 },
    ],
  };
}

export function triggerMockFileDownload(filename: string, content: string, mimeType = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
