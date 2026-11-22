'use client';

import * as React from 'react';
import {
  Activity,
  BookMarked,
  FilePlus2,
  FileText,
  FolderKanban,
  ArrowRight,
  Wrench,
} from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { useApp } from '@/components/providers/AppProviders';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { AppLink } from '@/components/ui/AppLink';
import { Button } from '@/components/ui/Button';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { StatusBadge, type StatusTone } from '@/components/ui/StatusBadge';
import { getCachedSnapshot, getRepository } from '@/lib/repositories';
import type {
  ActivityLog,
  DocumentRecord,
  DocumentStatus,
  Glossary,
  Project,
  TranslationJob,
} from '@/lib/types/domain';
import {
  daysSince,
  formatDateShort,
  formatDateTime,
  formatNumber,
  formatUsd,
} from '@/lib/utils';

const docStatusMap: Record<DocumentStatus, { label: string; tone: StatusTone }> = {
  uploaded: { label: 'Subido', tone: 'neutral' },
  analyzed: { label: 'Analizado', tone: 'info' },
  translating: { label: 'En traducción', tone: 'warning' },
  completed: { label: 'Completado', tone: 'success' },
  error: { label: 'Con error', tone: 'error' },
};

export function DashboardView() {
  const { preferences } = useApp();
  const initialSnap = React.useMemo(() => getCachedSnapshot(), []);
  const hasCache = Boolean(
    initialSnap.documents && initialSnap.projects && initialSnap.glossaries && initialSnap.jobs && initialSnap.activities
  );
  const [loading, setLoading] = React.useState(!hasCache);
  const [documents, setDocuments] = React.useState<DocumentRecord[]>(initialSnap.documents ?? []);
  const [projects, setProjects] = React.useState<Project[]>(initialSnap.projects ?? []);
  const [glossaries, setGlossaries] = React.useState<Glossary[]>(initialSnap.glossaries ?? []);
  const [jobs, setJobs] = React.useState<TranslationJob[]>(initialSnap.jobs ?? []);
  const [activities, setActivities] = React.useState<ActivityLog[]>(
    initialSnap.activities ? initialSnap.activities.slice(0, 6) : []
  );
  const [referenceNow, setReferenceNow] = React.useState(() => Date.now());

  React.useEffect(() => {
    let mounted = true;
    const repo = getRepository();
    Promise.all([
      repo.listDocuments(),
      repo.listProjects(),
      repo.listGlossaries(),
      repo.listTranslationJobs(),
      repo.listActivity(6),
    ])
      .then(([docs, projs, glos, jobList, logs]) => {
        if (!mounted) return;
        setDocuments(docs);
        setProjects(projs);
        setGlossaries(glos);
        setJobs(jobList);
        setActivities(logs);
        setReferenceNow(Date.now());
        setLoading(false);
      })
      .catch(() => {
        if (!mounted) return;
        setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const totalCostUsd = React.useMemo(
    () => jobs.reduce((acc, j) => acc + (j.actualCostUsd || 0), 0),
    [jobs]
  );

  const backupDays = daysSince(preferences.lastBackupAt, referenceNow);
  const hasStoredContent =
    documents.length > 0 || projects.length > 0 || glossaries.length > 0;
  const showBackupWarning =
    hasStoredContent && (backupDays === null || backupDays >= 30);

  return (
    <div>
      <PageHeader
        title="Inicio"
        subtitle="Traduce de forma segura, eficiente y precisa."
        actions={
          <>
            <AppLink href="/utilidades">
              <Button variant="secondary">
                <Wrench className="w-4 h-4" />
                <span>Utilidades PDF</span>
              </Button>
            </AppLink>
            <AppLink href="/documentos/subir">
              <Button variant="primary">
                <FilePlus2 className="w-4 h-4" />
                <span>Subir documento</span>
              </Button>
            </AppLink>
          </>
        }
      />

      {showBackupWarning && (
        <div className="mb-6">
          <AlertBanner
            tone="warning"
            title="Respaldo recomendado"
            action={
              <AppLink href="/configuracion?tab=respaldo">
                <Button size="sm" variant="secondary">
                  Exportar respaldo
                </Button>
              </AppLink>
            }
          >
            {backupDays === null
              ? 'Tus documentos y glosarios viven en este navegador. Exporta un respaldo JSON para conservar una copia segura.'
              : `Han pasado ${backupDays} días desde tu último respaldo. Exporta una copia actualizada desde Configuración.`}
          </AlertBanner>
        </div>
      )}

      {/* KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <Card>
          <CardBody className="p-4">
            <div className="flex items-center justify-between text-xs font-medium text-[var(--text-muted)]">
              <span>Documentos</span>
              <FileText className="w-4 h-4" />
            </div>
            <p className="mt-2 text-2xl font-medium text-[var(--text)] tabular-nums">
              {loading ? '—' : formatNumber(documents.length)}
            </p>
          </CardBody>
        </Card>
        <Card>
          <CardBody className="p-4">
            <div className="flex items-center justify-between text-xs font-medium text-[var(--text-muted)]">
              <span>Proyectos</span>
              <FolderKanban className="w-4 h-4" />
            </div>
            <p className="mt-2 text-2xl font-medium text-[var(--text)] tabular-nums">
              {loading ? '—' : formatNumber(projects.length)}
            </p>
          </CardBody>
        </Card>
        <Card>
          <CardBody className="p-4">
            <div className="flex items-center justify-between text-xs font-medium text-[var(--text-muted)]">
              <span>Glosarios</span>
              <BookMarked className="w-4 h-4" />
            </div>
            <p className="mt-2 text-2xl font-medium text-[var(--text)] tabular-nums">
              {loading ? '—' : formatNumber(glossaries.length)}
            </p>
          </CardBody>
        </Card>
        <Card>
          <CardBody className="p-4">
            <div className="flex items-center justify-between text-xs font-medium text-[var(--text-muted)]">
              <span>Gasto IA acumulado</span>
              <Activity className="w-4 h-4" />
            </div>
            <p className="mt-2 text-2xl font-medium text-[var(--text)] tabular-nums">
              {loading ? '—' : formatUsd(totalCostUsd)}
            </p>
          </CardBody>
        </Card>
      </div>

      {/* Main Content Split */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="lg:col-span-2">
          <CardHeader>
            <h2 className="text-base font-medium text-[var(--text)]">
              Documentos recientes
            </h2>
            <AppLink
              href="/biblioteca"
              className="inline-flex items-center gap-1 text-xs font-medium text-[var(--primary)] hover:underline"
            >
              <span>Ver biblioteca</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </AppLink>
          </CardHeader>
          <CardBody className="p-0">
            {loading ? (
              <div className="p-5 space-y-3">
                {[1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="h-12 rounded-[6px] bg-[var(--surface-secondary)] animate-pulse"
                  />
                ))}
              </div>
            ) : documents.length === 0 ? (
              <div className="p-5">
                <EmptyState
                  icon={FileText}
                  title="Aún no has subido documentos"
                  description="Sube un PDF con texto seleccionable, un archivo Markdown o un TXT para analizar su estructura y traducirlo por bloques."
                  action={
                    <AppLink href="/documentos/subir">
                      <Button variant="primary">
                        <FilePlus2 className="w-4 h-4" />
                        <span>Subir primer documento</span>
                      </Button>
                    </AppLink>
                  }
                />
              </div>
            ) : (
              <div className="divide-y divide-[var(--border)]">
                {documents.slice(0, 6).map((doc) => {
                  const status = docStatusMap[doc.status];
                  return (
                    <AppLink
                      key={doc.id}
                      href={`/documentos/${doc.id}`}
                      className="flex items-center justify-between gap-4 px-5 py-3.5 hover:bg-[var(--table-row-hover)] transition-colors"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[var(--text)] truncate">
                          {doc.title}
                        </p>
                        <p className="text-xs text-[var(--text-muted)] mt-0.5 tabular-nums">
                          {doc.fileType.toUpperCase()} · {doc.pageCount}{' '}
                          {doc.pageCount === 1 ? 'página' : 'páginas'} · Actualizado{' '}
                          {formatDateShort(doc.updatedAt)}
                        </p>
                      </div>
                      <StatusBadge tone={status.tone} label={status.label} />
                    </AppLink>
                  );
                })}
              </div>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader>
            <h2 className="text-base font-medium text-[var(--text)]">
              Actividad reciente
            </h2>
            <AppLink
              href="/actividad"
              className="inline-flex items-center gap-1 text-xs font-medium text-[var(--primary)] hover:underline"
            >
              <span>Ver todo</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </AppLink>
          </CardHeader>
          <CardBody className="p-0">
            {loading ? (
              <div className="p-5 space-y-3">
                {[1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="h-10 rounded-[6px] bg-[var(--surface-secondary)] animate-pulse"
                  />
                ))}
              </div>
            ) : activities.length === 0 ? (
              <div className="p-6 text-center text-sm text-[var(--text-muted)]">
                Sin actividad registrada todavía.
              </div>
            ) : (
              <div className="divide-y divide-[var(--border)]">
                {activities.map((item) => (
                  <div key={item.id} className="px-5 py-3">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-medium text-[var(--text)] leading-snug">
                        {item.title}
                      </p>
                      {typeof item.costUsd === 'number' && item.costUsd > 0 && (
                        <span className="text-xs font-mono-code text-[var(--text-muted)] tabular-nums shrink-0">
                          {formatUsd(item.costUsd)}
                        </span>
                      )}
                    </div>
                    {item.detail && (
                      <p className="text-xs text-[var(--text-muted)] mt-0.5 line-clamp-2">
                        {item.detail}
                      </p>
                    )}
                    <p className="text-[11px] text-[var(--text-muted)] mt-1 tabular-nums">
                      {formatDateTime(item.createdAt)}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
