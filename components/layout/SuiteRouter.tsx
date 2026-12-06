'use client';

import * as React from 'react';
import { AppShell } from '@/components/layout/AppShell';
import { useApp } from '@/components/providers/AppProviders';
import { BrandingView } from '@/components/views/BrandingView';
import { DashboardView } from '@/components/views/DashboardView';
import { ExtractorYtView } from '@/components/views/ExtractorYtView';
import { FunctionPromptsView } from '@/components/views/FunctionPromptsView';
import { GuionYtView } from '@/components/views/GuionYtView';
import { MultifuenteView } from '@/components/views/MultifuenteView';
import { PromptLibraryView } from '@/components/views/PromptLibraryView';
import { ReingenieriaView } from '@/components/views/ReingenieriaView';
import { SearchView } from '@/components/views/SearchView';
import { SettingsView } from '@/components/views/SettingsView';
import { TraducirDocumentoView } from '@/components/views/TraducirDocumentoView';
import { UploadDocumentView } from '@/components/views/UploadDocumentView';
import { UtilitiesView } from '@/components/views/UtilitiesView';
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
    if (pathname === '/traducir') {
      const rawTab = params.get('tab');
      const initialTab =
        rawTab === 'biblioteca' || rawTab === 'glosarios'
          ? rawTab
          : 'proyectos';
      const projectId = params.get('projectId') ?? '';
      const openNew = params.get('new') === '1';
      return (
        <TraducirDocumentoView
          key={`${initialTab}-${projectId}-${openNew ? '1' : '0'}`}
          initialTab={initialTab}
          initialProjectId={projectId}
          initialOpenNewProject={openNew}
        />
      );
    }
    if (pathname === '/proyectos') {
      return <TraducirDocumentoView key="proyectos" initialTab="proyectos" />;
    }
    if (pathname === '/biblioteca') {
      const projectId = params.get('projectId') ?? '';
      return (
        <TraducirDocumentoView
          key={`biblioteca-${projectId}`}
          initialTab="biblioteca"
          initialProjectId={projectId}
        />
      );
    }
    if (pathname === '/glosarios') {
      return <TraducirDocumentoView key="glosarios" initialTab="glosarios" />;
    }
    if (pathname === '/reingenieria') {
      return <ReingenieriaView />;
    }
    if (pathname === '/utilidades') {
      return <UtilitiesView />;
    }
    if (pathname === '/branding') {
      return <BrandingView />;
    }
    if (pathname === '/guion-yt') {
      return <GuionYtView />;
    }
    if (pathname === '/extractor-yt') {
      return <ExtractorYtView />;
    }
    if (pathname === '/pdf-multifuente') {
      return <MultifuenteView />;
    }
    if (pathname === '/buscador') {
      return <SearchView />;
    }
    if (pathname === '/biblioteca-prompts') {
      return <PromptLibraryView />;
    }
    if (pathname === '/prompts-activos') {
      return <FunctionPromptsView />;
    }
    if (pathname === '/actividad') {
      return <SettingsView key="actividad" initialTab="actividad" />;
    }
    if (pathname === '/configuracion') {
      const rawTab = params.get('tab');
      const initialTab =
        rawTab === 'actividad' ||
        rawTab === 'respaldo' ||
        rawTab === 'preferencias' ||
        rawTab === 'errores'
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
