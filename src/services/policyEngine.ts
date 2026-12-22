import {
  Department,
  KnowledgeDocument,
  PolicyApplicabilityStatus,
  PolicyConflict,
  Tender,
  TenderPolicyMapping,
} from '../types';

function safeDate(v?: string): string {
  const s = (v ?? '').trim().slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '';
}

function matchesCategory(tenderCat: string, policyCats: string[]): boolean {
  if (!policyCats || policyCats.length === 0) return true;
  const tLow = (tenderCat || '').toLowerCase();
  return policyCats.some((pc) => {
    const pLow = pc.toLowerCase().trim();
    return (
      pLow === 'all' ||
      pLow === 'all categories' ||
      pLow === 'global' ||
      pLow === 'general' ||
      pLow === tLow ||
      pLow.includes(tLow) ||
      tLow.includes(pLow)
    );
  });
}

/**
 * Pure client-side mirror of backend Policy Applicability Engine so offline prototype mode
 * and interactive recalculations behave identically.
 */
export function evaluatePolicyForTenderClient(
  tender: Tender,
  deptName: string,
  policy: KnowledgeDocument,
): Omit<TenderPolicyMapping, 'id' | 'tenderId'> {
  const pubDate = safeDate(tender.publicationDate) || '2026-12-10';
  const effFrom = safeDate(policy.effectiveDate);
  const effTo = safeDate(policy.expiryDate);
  const tenderCat = tender.procurementCategory || tender.category;
  const specialLow = (tender.specialConditionsText ?? '').toLowerCase();
  const polCategory = policy.policyCategory || policy.docType;
  const polTextLow = `${policy.name} ${policy.ruleReference} ${policy.summary} ${policy.applicability?.applicableConditions ?? ''}`.toLowerCase();

  const matched: string[] = [];
  const failed: string[] = [];

  if (['Superseded', 'Retired', 'Archived'].includes(policy.approvalStatus) || policy.supersededByRef) {
    const sup = policy.supersededByRef || policy.applicability?.supersededRules?.join(', ') || 'Newer Policy Version';
    failed.push(`Lifecycle: ${policy.approvalStatus} (Superseded by ${sup})`);
    return {
      policyId: policy.id,
      policyName: policy.name,
      policyCategory: polCategory,
      policyReference: policy.ruleReference,
      policyVersion: policy.version,
      applicabilityStatus: 'Overridden / Superseded',
      systemSuggestedStatus: 'Overridden / Superseded',
      reason: `Policy version ${policy.version} is ${policy.approvalStatus}; superseded by ${sup}.`,
      matchedConditions: matched,
      failedConditions: failed,
      overrideReference: sup,
    };
  }

  if (policy.approvalStatus === 'Expired' || (effTo && effTo < pubDate)) {
    failed.push(`Expired on ${effTo || policy.expiryDate} prior to tender publication (${pubDate})`);
    return {
      policyId: policy.id,
      policyName: policy.name,
      policyCategory: polCategory,
      policyReference: policy.ruleReference,
      policyVersion: policy.version,
      applicabilityStatus: 'Overridden / Superseded',
      systemSuggestedStatus: 'Overridden / Superseded',
      reason: `Policy expired on ${effTo || policy.expiryDate} prior to tender publication (${pubDate}).`,
      matchedConditions: matched,
      failedConditions: failed,
      overrideReference: 'Effective Window Expired',
    };
  }

  if (!['Approved', 'Active'].includes(policy.approvalStatus)) {
    failed.push(`Status "${policy.approvalStatus}" (only Approved/Active policies apply)`);
    return {
      policyId: policy.id,
      policyName: policy.name,
      policyCategory: polCategory,
      policyReference: policy.ruleReference,
      policyVersion: policy.version,
      applicabilityStatus: 'Not Applicable',
      systemSuggestedStatus: 'Not Applicable',
      reason: `Excluded: Policy is currently "${policy.approvalStatus}" and not yet Approved & Active.`,
      matchedConditions: matched,
      failedConditions: failed,
    };
  }

  if (effFrom && effFrom > pubDate) {
    failed.push(`Effective From Date (${effFrom}) is after tender publication (${pubDate})`);
    return {
      policyId: policy.id,
      policyName: policy.name,
      policyCategory: polCategory,
      policyReference: policy.ruleReference,
      policyVersion: policy.version,
      applicabilityStatus: 'Not Applicable',
      systemSuggestedStatus: 'Not Applicable',
      reason: `Excluded: Effective from ${effFrom}, after tender publication ${pubDate}.`,
      matchedConditions: matched,
      failedConditions: failed,
    };
  }
  matched.push(`Effective Window (${effFrom || 'Active'} to ${policy.expiryDate || 'Ongoing'})`);

  if (!matchesCategory(tenderCat, policy.procurementCategories ?? [])) {
    failed.push(`Category mismatch (${(policy.procurementCategories ?? []).join(', ')} vs ${tenderCat})`);
    return {
      policyId: policy.id,
      policyName: policy.name,
      policyCategory: polCategory,
      policyReference: policy.ruleReference,
      policyVersion: policy.version,
      applicabilityStatus: 'Not Applicable',
      systemSuggestedStatus: 'Not Applicable',
      reason: `Excluded: Policy applies only to ${(policy.procurementCategories ?? []).join(', ')}, whereas tender is "${tenderCat}".`,
      matchedConditions: matched,
      failedConditions: failed,
    };
  }
  matched.push(`Category: ${tenderCat}`);

  const pDept = (policy.department || 'All Departments').trim();
  const deptTokens = pDept
    .split(',')
    .map((d) => d.trim().toLowerCase())
    .filter(Boolean);
  if (
    !['all departments', 'all', ''].includes(pDept.toLowerCase()) &&
    !deptTokens.includes(deptName.toLowerCase()) &&
    pDept.toLowerCase() !== deptName.toLowerCase()
  ) {
    failed.push(`Department mismatch (${pDept} vs ${deptName})`);
    return {
      policyId: policy.id,
      policyName: policy.name,
      policyCategory: polCategory,
      policyReference: policy.ruleReference,
      policyVersion: policy.version,
      applicabilityStatus: 'Not Applicable',
      systemSuggestedStatus: 'Not Applicable',
      reason: `Excluded: Department-specific policy applies to ${pDept}, not ${deptName}.`,
      matchedConditions: matched,
      failedConditions: failed,
    };
  }
  matched.push(`Department: ${pDept}`);

  const minV = policy.minValueCr ?? policy.applicability?.minValueCr;
  const maxV = policy.maxValueCr ?? policy.applicability?.maxValueCr;
  if (minV != null && tender.estimatedValueCr < minV) {
    failed.push(`Below min value INR ${minV} Cr`);
    return {
      policyId: policy.id,
      policyName: policy.name,
      policyCategory: polCategory,
      policyReference: policy.ruleReference,
      policyVersion: policy.version,
      applicabilityStatus: 'Not Applicable',
      systemSuggestedStatus: 'Not Applicable',
      reason: `Excluded: Tender value INR ${tender.estimatedValueCr.toFixed(2)} Cr is below minimum INR ${minV.toFixed(2)} Cr.`,
      matchedConditions: matched,
      failedConditions: failed,
    };
  }
  if (maxV != null && tender.estimatedValueCr > maxV) {
    failed.push(`Exceeds max value INR ${maxV} Cr`);
    return {
      policyId: policy.id,
      policyName: policy.name,
      policyCategory: polCategory,
      policyReference: policy.ruleReference,
      policyVersion: policy.version,
      applicabilityStatus: 'Not Applicable',
      systemSuggestedStatus: 'Not Applicable',
      reason: `Excluded: Tender value INR ${tender.estimatedValueCr.toFixed(2)} Cr exceeds cap INR ${maxV.toFixed(2)} Cr.`,
      matchedConditions: matched,
      failedConditions: failed,
    };
  }

  const pMethod = policy.applicability?.procurementMethod || 'All Methods';
  const tMethod = tender.procurementMethod || 'Open e-Tender';
  let status: PolicyApplicabilityStatus = 'Applicable';
  const confirmReasons: string[] = [];

  if (!['all methods', 'all', ''].includes(pMethod.toLowerCase()) && !pMethod.toLowerCase().includes(tMethod.toLowerCase())) {
    if (tMethod.toLowerCase().includes('single') || tenderCat.toLowerCase().includes('special')) {
      status = 'Requires Confirmation';
      confirmReasons.push(`Procurement method "${tMethod}" differs from "${pMethod}"`);
    } else {
      failed.push(`Method mismatch (${pMethod} vs ${tMethod})`);
      return {
        policyId: policy.id,
        policyName: policy.name,
        policyCategory: polCategory,
        policyReference: policy.ruleReference,
        policyVersion: policy.version,
        applicabilityStatus: 'Not Applicable',
        systemSuggestedStatus: 'Not Applicable',
        reason: `Excluded: Policy restricted to ${pMethod}, whereas tender uses ${tMethod}.`,
        matchedConditions: matched,
        failedConditions: failed,
      };
    }
  }

  if (
    specialLow &&
    ['waiver', 'exempt', 'single-source', 'single source', 'relaxation', 'hybrid'].some((w) => specialLow.includes(w)) &&
    ['emd', 'bank', 'exempt', 'single', 'open', 'cyber', 'integrity'].some((k) => polTextLow.includes(k))
  ) {
    status = 'Requires Confirmation';
    confirmReasons.push(`Special tender conditions require human confirmation against ${policy.ruleReference}`);
  }

  return {
    policyId: policy.id,
    policyName: policy.name,
    policyCategory: polCategory,
    policyReference: policy.ruleReference,
    policyVersion: policy.version,
    applicabilityStatus: status,
    systemSuggestedStatus: status,
    reason:
      status === 'Requires Confirmation'
        ? confirmReasons.join('; ')
        : `Applicable: Matches ${tenderCat}, ${tMethod}, INR ${tender.estimatedValueCr.toFixed(2)} Cr, and effective window.`,
    matchedConditions: matched,
    failedConditions: failed,
  };
}

export function evaluatePoliciesForTenderLocal(
  tender: Tender,
  departments: Department[],
  policies: KnowledgeDocument[],
  preserveManualOverrides = true,
): { mappings: TenderPolicyMapping[]; conflicts: PolicyConflict[] } {
  const deptName = departments.find((d) => d.id === tender.departmentId)?.name ?? tender.departmentId;
  const existingMap = new Map((tender.policyMappings ?? []).map((m) => [m.policyId, m]));
  const mappings: TenderPolicyMapping[] = policies.map((pol) => {
    const res = evaluatePolicyForTenderClient(tender, deptName, pol);
    const prev = existingMap.get(pol.id);
    if (prev && preserveManualOverrides && prev.lastReviewedBy) {
      return { ...prev, policyVersion: pol.version, systemSuggestedStatus: res.systemSuggestedStatus };
    }
    return {
      id: prev?.id ?? `tpm-${tender.id}-${pol.id}`,
      tenderId: tender.id,
      ...res,
    };
  });

  const existingConflicts = new Map((tender.policyConflicts ?? []).map((c) => [c.id, c]));
  const conflicts: PolicyConflict[] = [];
  const specialLow = (tender.specialConditionsText ?? '').toLowerCase();

  for (const m of mappings) {
    const pol = policies.find((p) => p.id === m.policyId);
    if (!pol) continue;
    const pLow = `${pol.name} ${pol.ruleReference} ${pol.summary}`.toLowerCase();
    if ((specialLow.includes('emd waiver') || specialLow.includes('waive emd')) && (pLow.includes('bank') || pLow.includes('emd'))) {
      const cid = `cnf-${tender.id}-emd-statutory`;
      conflicts.push(
        existingConflicts.get(cid) ?? {
          id: cid,
          tenderId: tender.id,
          conflictType: 'Tender Exemption vs Mandatory Statutory Rule',
          policyId: pol.id,
          policyName: pol.name,
          policyReference: pol.ruleReference,
          policySourceRef: `${pol.fileName} (${pol.version})`,
          tenderClauseRef: 'Special Tender Conditions / EMD Waiver',
          tenderSourceRef: tender.referenceNo,
          description: `Tender requests EMD/BG waiver conflicting with statutory rule ${pol.ruleReference}.`,
          severity: 'Critical',
          status: 'Requires Review',
          assignedReviewer: 'Ananya Joshi',
        },
      );
    }
  }

  return { mappings, conflicts };
}
