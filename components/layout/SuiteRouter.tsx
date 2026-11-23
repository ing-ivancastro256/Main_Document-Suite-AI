'use client';

import * as React from 'react';
import { AppShell } from '@/components/layout/AppShell';
import { useApp } from '@/components/providers/AppProviders';
import { ActivityView } from '@/components/views/ActivityView';
import { BrandingView } from '@/components/views/BrandingView';
import { DashboardView } from '@/components/views/DashboardView';
import { GlossariesView } from '@/components/views/GlossariesView';
import { LibraryView } from '@/components/views/LibraryView';
import { ProjectsView } from '@/components/views/ProjectsView';
import { SettingsView } from '@/components/views/SettingsView';
import { UploadDocumentView } from '@/components/views/UploadDocumentView';
import { UtilitiesView } from '@/components/views/UtilitiesView';
import { VersionsView } from '@/components/views/VersionsView';
import { DocumentWorkspaceView } from '@/components/views/document/DocumentWorkspaceView';

export function SuiteRouter() {
  const { currentHref } = useApp();

  const { pathname, params } = React.useMemo(() => {
    const qIndex = currentHref.indexOf('?');
    const path = qIndex >= 0 ? currentHref.slice(0, qIndex) : currentHref;
    const search = qIndex >= 0 ? currentHref.slice(qIndex + 1) : '';
    return {
      pathname: path || '/',
      params: new URLSearchParams(search),
    };
  }, [currentHref]);

  const renderView = () => {
    if (pathname === '/') {
      return <DashboardView />;
    }
    if (pathname === '/proyectos') {
      return <ProjectsView />;
    }
    if (pathname === '/biblioteca') {
      const projectId = params.get('projectId') ?? '';
      return <LibraryView key={projectId} initialProjectId={projectId} />;
    }
    if (pathname === '/glosarios') {
      return <GlossariesView />;
    }
    if (pathname === '/versiones') {
      const documentId = params.get('documentId') ?? '';
      const sectionId = params.get('sectionId') ?? '';
      return (
        <VersionsView
          key={`${documentId}-${sectionId}`}
          initialDocumentId={documentId}
          initialSectionId={sectionId}
        />
      );
    }
    if (pathname === '/utilidades') {
      return <UtilitiesView />;
    }
    if (pathname === '/branding') {
      return <BrandingView />;
    }
    if (pathname === '/actividad') {
      return <ActivityView />;
    }
    if (pathname === '/configuracion') {
      const rawTab = params.get('tab');
      const initialTab =
        rawTab === 'respaldo' || rawTab === 'preferencias' || rawTab === 'errores'
          ? rawTab
          : 'proveedores';
      return <SettingsView key={initialTab} initialTab={initialTab} />;
    }
    if (pathname === '/documentos/subir') {
      return <UploadDocumentView />;
    }
    if (pathname.startsWith('/documentos/')) {
      const docId = decodeURIComponent(pathname.slice('/documentos/'.length));
      const rawTab = params.get('tab');
      const initialTab =
        rawTab === 'traducir' || rawTab === 'exportar' ? rawTab : 'analisis';
      return (
        <DocumentWorkspaceView
          key={`${docId}-${initialTab}`}
          documentId={docId}
          initialTab={initialTab}
        />
      );
    }
    return <DashboardView />;
  };

  return <AppShell>{renderView()}</AppShell>;
}
