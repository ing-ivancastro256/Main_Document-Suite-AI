'use client';

import * as React from 'react';
import { ArrowLeft, FileText, GitCompare } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { AppLink } from '@/components/ui/AppLink';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { StatusBadge, type StatusTone } from '@/components/ui/StatusBadge';
import { AnalysisTab } from '@/components/views/document/AnalysisTab';
import { ExportTab } from '@/components/views/document/ExportTab';
import { TranslateTab } from '@/components/views/document/TranslateTab';
import { getRepository } from '@/lib/repositories';
import type {
  AIProviderConfig,
  DocumentAnalysis,
  DocumentRecord,
  DocumentSection,
  DocumentStatus,
  Glossary,
  TranslationBlock,
  TranslationJob,
} from '@/lib/types/domain';
import { cn, formatFileSize } from '@/lib/utils';

type WorkspaceTab = 'analisis' | 'traducir' | 'exportar';

const STATUS_META: Record<DocumentStatus, { label: string; tone: StatusTone }> = {
  uploaded: { label: 'Subido', tone: 'neutral' },
  analyzed: { label: 'Analizado', tone: 'info' },
  translating: { label: 'En traducción', tone: 'warning' },
  completed: { label: 'Completado', tone: 'success' },
  error: { label: 'Con error', tone: 'error' },
};

export function DocumentWorkspaceView({
  documentId,
  initialTab = 'analisis',
}: {
  documentId: string;
  initialTab?: WorkspaceTab;
}) {
  const [loading, setLoading] = React.useState(true);
  const [activeTab, setActiveTab] = React.useState<WorkspaceTab>(initialTab);
  const [document, setDocument] = React.useState<DocumentRecord | null>(null);
  const [analysis, setAnalysis] = React.useState<DocumentAnalysis | null>(null);
  const [sections, setSections] = React.useState<DocumentSection[]>([]);
  const [providers, setProviders] = React.useState<AIProviderConfig[]>([]);
  const [glossaries, setGlossaries] = React.useState<Glossary[]>([]);
  const [activeJob, setActiveJob] = React.useState<TranslationJob | null>(null);
  const [blocks, setBlocks] = React.useState<TranslationBlock[]>([]);

  const loadWorkspace = React.useCallback(async () => {
    const repo = getRepository();
    const doc = await repo.getDocument(documentId);
    if (!doc) {
      setDocument(null);
      setLoading(false);
      return;
    }

    const [docAnalysis, docSections, providerList, glossaryList, jobs] =
      await Promise.all([
        repo.getAnalysisByDocument(documentId),
        repo.listSections(documentId),
        repo.listProviders(),
        repo.listGlossaries(),
        repo.listTranslationJobs(documentId),
      ]);

    const latestJob = jobs[0] ?? null;
    const jobBlocks = latestJob
      ? await repo.listTranslationBlocks(latestJob.id)
      : [];

    setDocument(doc);
    setAnalysis(docAnalysis);
    setSections(docSections);
    setProviders(providerList);
    setGlossaries(glossaryList);
    setActiveJob(latestJob);
    setBlocks(jobBlocks);
    setLoading(false);
  }, [documentId]);

  React.useEffect(() => {
    let mounted = true;
    const repo = getRepository();
    repo
      .getDocument(documentId)
      .then(async (doc) => {
        if (!mounted) return;
        if (!doc) {
          setDocument(null);
          setLoading(false);
          return;
        }
        const [docAnalysis, docSections, providerList, glossaryList, jobs] =
          await Promise.all([
            repo.getAnalysisByDocument(documentId),
            repo.listSections(documentId),
            repo.listProviders(),
            repo.listGlossaries(),
            repo.listTranslationJobs(documentId),
          ]);
        const latestJob = jobs[0] ?? null;
        const jobBlocks = latestJob
          ? await repo.listTranslationBlocks(latestJob.id)
          : [];
        if (!mounted) return;
        setDocument(doc);
        setAnalysis(docAnalysis);
        setSections(docSections);
        setProviders(providerList);
        setGlossaries(glossaryList);
        setActiveJob(latestJob);
        setBlocks(jobBlocks);
        setLoading(false);
      })
      .catch(() => {
        if (!mounted) return;
        setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [documentId]);

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-16 rounded-[8px] bg-[var(--surface-secondary)] animate-pulse" />
        <div className="h-96 rounded-[8px] bg-[var(--surface-secondary)] animate-pulse" />
      </div>
    );
  }

  if (!document) {
    return (
      <EmptyState
        icon={FileText}
        title="Documento no encontrado"
        description="El documento solicitado no existe en la base de datos local de este navegador."
        action={
          <AppLink href="/biblioteca">
            <Button variant="primary">
              <ArrowLeft className="w-4 h-4" />
              <span>Volver a Biblioteca</span>
            </Button>
          </AppLink>
        }
      />
    );
  }

  const st = STATUS_META[document.status];

  return (
    <div>
      <PageHeader
        title={document.title}
        subtitle={`${document.fileType.toUpperCase()} · ${document.pageCount} ${
          document.pageCount === 1 ? 'página' : 'páginas'
        } · ${formatFileSize(document.sizeBytes)}${
          document.sourceLanguage ? ` · Origen: ${document.sourceLanguage}` : ''
        }`}
        breadcrumbs={[
          { label: 'Inicio', href: '/' },
          { label: 'Biblioteca', href: '/biblioteca' },
          { label: document.title },
        ]}
        actions={
          <>
            <StatusBadge tone={st.tone} label={st.label} />
            <AppLink href={`/versiones?documentId=${encodeURIComponent(document.id)}`}>
              <Button size="sm" variant="secondary">
                <GitCompare className="w-3.5 h-3.5" />
                <span>Versiones</span>
              </Button>
            </AppLink>
          </>
        }
      />

      <div
        role="tablist"
        aria-label="Fases del documento"
        className="flex items-center gap-1 p-1 bg-[var(--surface-secondary)] border border-[var(--border)] rounded-[8px] w-fit mb-6"
      >
        {(
          [
            ['analisis', '1. Análisis'],
            ['traducir', '2. Traducir'],
            ['exportar', '3. Exportar'],
          ] as Array<[WorkspaceTab, string]>
        ).map(([tabKey, label]) => (
          <button
            key={tabKey}
            type="button"
            role="tab"
            aria-selected={activeTab === tabKey}
            onClick={() => setActiveTab(tabKey)}
            className={cn(
              'px-4 py-2 text-xs font-medium rounded-[6px] transition-colors whitespace-nowrap cursor-pointer',
              activeTab === tabKey
                ? 'bg-[var(--surface)] text-[var(--text)] shadow-xs border border-[var(--border)]'
                : 'text-[var(--text-muted)] hover:text-[var(--text)]'
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {activeTab === 'analisis' && (
        <AnalysisTab
          document={document}
          analysis={analysis}
          sections={sections}
          providers={providers}
          onUpdated={loadWorkspace}
          onGoToTranslate={() => setActiveTab('traducir')}
        />
      )}

      {activeTab === 'traducir' && (
        <TranslateTab
          document={document}
          sections={sections}
          providers={providers}
          glossaries={glossaries}
          activeJob={activeJob}
          blocks={blocks}
          onUpdated={loadWorkspace}
          onGoToExport={() => setActiveTab('exportar')}
        />
      )}

      {activeTab === 'exportar' && (
        <ExportTab
          document={document}
          analysis={analysis}
          sections={sections}
          activeJob={activeJob}
          blocks={blocks}
        />
      )}
    </div>
  );
}
