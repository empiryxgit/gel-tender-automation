import React from 'react';
import { useAppState } from '../../context/AppStateContext';
import { resolveRouteTarget } from '../../services/permissionEngine';
import { TenderListPage } from './tender/TenderListPage';
import { TenderWorkspacePage } from './tender/TenderWorkspacePage';

export const TenderManagement: React.FC = () => {
  const { activeRoute } = useAppState();
  const target = resolveRouteTarget(activeRoute);

  if (target.tenderId) {
    return <TenderWorkspacePage tenderId={target.tenderId} initialTab={target.tenderTab} />;
  }

  return <TenderListPage />;
};
