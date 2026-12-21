import React from 'react';
import { useAppState } from '../../context/AppStateContext';
import { resolveRouteTarget } from '../../services/permissionEngine';
import { KnowledgeDocumentWorkspace } from './knowledge/KnowledgeDocumentWorkspace';
import { KnowledgeLibraryPage } from './knowledge/KnowledgeLibraryPage';

export const KnowledgeBase: React.FC = () => {
  const { activeRoute } = useAppState();
  const target = resolveRouteTarget(activeRoute);

  if (target.kbDocId) {
    return <KnowledgeDocumentWorkspace docId={target.kbDocId} initialTab={target.kbTab ?? 'overview'} />;
  }

  return <KnowledgeLibraryPage />;
};
