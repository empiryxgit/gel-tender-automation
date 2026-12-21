import React from 'react';
import { AppStateProvider, useAppState } from './context/AppStateContext';
import { AppShell } from './components/layout/AppShell';
import { LoginPage } from './components/layout/LoginPage';
import { AdministrationCenter } from './components/modules/AdministrationCenter';
import { AiAssistant } from './components/modules/AiAssistant';
import { BidderEvaluation } from './components/modules/BidderEvaluation';
import { ComplianceAnalysis } from './components/modules/ComplianceAnalysis';
import { DepartmentWorkspace } from './components/modules/DepartmentWorkspace';
import { KnowledgeBase } from './components/modules/KnowledgeBase';
import { ReportsAudit } from './components/modules/ReportsAudit';
import { ReviewWorkbench } from './components/modules/ReviewWorkbench';
import { SeniorDashboard } from './components/modules/SeniorDashboard';
import { TenderManagement } from './components/modules/TenderManagement';
import { resolveRouteTarget } from './services/permissionEngine';

const PrototypeRouter: React.FC = () => {
  const { isAuthenticated, activeRoute } = useAppState();

  if (!isAuthenticated) {
    return <LoginPage />;
  }

  const target = resolveRouteTarget(activeRoute);
  const moduleId = target.module?.id;

  return (
    <AppShell>
      {moduleId === 'dashboard' && <SeniorDashboard />}
      {moduleId === 'department-workspace' && <DepartmentWorkspace />}
      {moduleId === 'tenders' && <TenderManagement />}
      {moduleId === 'compliance-analysis' && <ComplianceAnalysis />}
      {moduleId === 'bidder-evaluation' && <BidderEvaluation />}
      {moduleId === 'knowledge-base' && <KnowledgeBase />}
      {moduleId === 'ai-assistant' && <AiAssistant />}
      {moduleId === 'review-workbench' && <ReviewWorkbench />}
      {moduleId === 'reports-audit' && <ReportsAudit />}
      {moduleId === 'administration' && <AdministrationCenter />}
    </AppShell>
  );
};

export function App() {
  return (
    <AppStateProvider>
      <PrototypeRouter />
    </AppStateProvider>
  );
}

export default App;
