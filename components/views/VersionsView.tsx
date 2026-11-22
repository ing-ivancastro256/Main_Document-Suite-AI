'use client';

import * as React from 'react';
import { GitCompare, RotateCcw, Trash2 } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { useApp } from '@/components/providers/AppProviders';
import { AppLink } from '@/components/ui/AppLink';
import { Button } from '@/components/ui/Button';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { EmptyState } from '@/components/ui/EmptyState';
import { FieldLabel, SelectInput } from '@/components/ui/FormControls';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { getCachedSnapshot, getRepository } from '@/lib/repositories';
import type {
  DocumentRecord,
  TranslationVersion,
} from '@/lib/types/domain';
import { cn, formatDateTime, formatUsd } from '@/lib/utils';

export function VersionsView({
  initialDocumentId = '',
  initialSectionId = '',
}: {
  initialDocumentId?: string;
  initialSectionId?: string;
}) {
  const { notify } = useApp();
  const initialSnap = React.useMemo(() => getCachedSnapshot(), []);
  const hasCache = Boolean(initialSnap.documents && initialSnap.versions);
  const [loading, setLoading] = React.useState(!hasCache);
  const [documents, setDocuments] = React.useState<DocumentRecord[]>(initialSnap.documents ?? []);
  const [versions, setVersions] = React.useState<TranslationVersion[]>(initialSnap.versions ?? []);

  const [selectedDocId, setSelectedDocId] = React.useState(initialDocumentId);
  const [selectedSectionId, setSelectedSectionId] = React.useState(initialSectionId);
  const [versionAId, setVersionAId] = React.useState<string>('');
  const [versionBId, setVersionBId] = React.useState<string>('');

  const [restoreTarget, setRestoreTarget] = React.useState<TranslationVersion | null>(null);
  const [deleteTarget, setDeleteTarget] = React.useState<TranslationVersion | null>(null);
  const [processing, setProcessing] = React.useState(false);

  const reload = React.useCallback(async () => {
    const repo = getRepository();
    const [docs, vers] = await Promise.all([
      repo.listDocuments(),
      repo.listVersions(),
    ]);
    setDocuments(docs);
    setVersions(vers);
    setLoading(false);
  }, []);

  React.useEffect(() => {
    let mounted = true;
    const repo = getRepository();
    Promise.all([repo.listDocuments(), repo.listVersions()])
      .then(([docs, vers]) => {
        if (!mounted) return;
        setDocuments(docs);
        setVersions(vers);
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

  const docVersions = React.useMemo(() => {
    if (!selectedDocId) return versions;
    return versions.filter((v) => v.documentId === selectedDocId);
  }, [versions, selectedDocId]);

  const sectionOptions = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const v of docVersions) {
      if (!map.has(v.sectionId)) {
        map.set(v.sectionId, v.sectionTitle);
      }
    }
    return Array.from(map.entries()).map(([id, title]) => ({ id, title }));
  }, [docVersions]);

  const filteredVersions = React.useMemo(() => {
    if (!selectedSectionId) return docVersions;
    return docVersions.filter((v) => v.sectionId === selectedSectionId);
  }, [docVersions, selectedSectionId]);

  const versionA = React.useMemo(
    () =>
      filteredVersions.find((v) => v.id === versionAId) ??
      filteredVersions[1] ??
      filteredVersions[0] ??
      null,
    [filteredVersions, versionAId]
  );

  const versionB = React.useMemo(
    () =>
      filteredVersions.find((v) => v.id === versionBId) ??
      filteredVersions[0] ??
      null,
    [filteredVersions, versionBId]
  );

  const handleRestoreVersion = async () => {
    if (!restoreTarget) return;
    setProcessing(true);
    try {
      const repo = getRepository();
      const blocks = await repo.listTranslationBlocksByDocument(restoreTarget.documentId);
      const secBlocks = blocks
        .filter((b) => b.sectionId === restoreTarget.sectionId)
        .sort((a, b) => a.blockIndex - b.blockIndex);

      if (secBlocks.length === 0) {
        notify({
          tone: 'warning',
          title: 'No hay un trabajo activo para restaurar en esta sección.',
          description: 'Inicia la traducción en el documento para generar sus bloques.',
        });
        setRestoreTarget(null);
        setProcessing(false);
        return;
      }

      let cursor = 0;
      const now = new Date().toISOString();
      for (const blk of secBlocks) {
        const count = blk.sourceParagraphs.length;
        const slice = restoreTarget.paragraphs
          .slice(cursor, cursor + count)
          .map((p) => p.translated);
        cursor += count;
        await repo.saveTranslationBlock({
          ...blk,
          translatedParagraphs:
            slice.length === count ? slice : blk.translatedParagraphs,
          status: 'completed',
          updatedAt: now,
        });
      }

      setRestoreTarget(null);
      notify({
        tone: 'success',
        title: `Versión ${restoreTarget.versionNumber} restaurada en la sección`,
      });
    } finally {
      setProcessing(false);
    }
  };

  const handleDeleteVersion = async () => {
    if (!deleteTarget) return;
    setProcessing(true);
    try {
      await getRepository().deleteVersion(deleteTarget.id);
      setDeleteTarget(null);
      await reload();
      notify({ tone: 'success', title: 'Versión eliminada' });
    } finally {
      setProcessing(false);
    }
  };

  const docNames = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const d of documents) map.set(d.id, d.title);
    return map;
  }, [documents]);

  return (
    <div>
      <PageHeader
        title="Versiones de traducción"
        subtitle="Historial por sección para comparar iteraciones y restaurar versiones anteriores."
        breadcrumbs={[{ label: 'Inicio', href: '/' }, { label: 'Versiones' }]}
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-6 max-w-2xl">
        <div>
          <FieldLabel htmlFor="ver-doc">Documento</FieldLabel>
          <SelectInput
            id="ver-doc"
            value={selectedDocId}
            onChange={(e) => {
              setSelectedDocId(e.target.value);
              setSelectedSectionId('');
            }}
          >
            <option value="">Todos los documentos</option>
            {documents.map((d) => (
              <option key={d.id} value={d.id}>
                {d.title}
              </option>
            ))}
          </SelectInput>
        </div>
        <div>
          <FieldLabel htmlFor="ver-sec">Sección</FieldLabel>
          <SelectInput
            id="ver-sec"
            value={selectedSectionId}
            onChange={(e) => setSelectedSectionId(e.target.value)}
          >
            <option value="">Todas las secciones</option>
            {sectionOptions.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title}
              </option>
            ))}
          </SelectInput>
        </div>
      </div>

      {loading ? (
        <div className="h-64 rounded-[8px] bg-[var(--surface-secondary)] animate-pulse" />
      ) : filteredVersions.length === 0 ? (
        <EmptyState
          icon={GitCompare}
          title="Sin versiones guardadas todavía"
          description="Cuando completes la traducción de una sección o guardes una versión manualmente desde el traductor, aparecerá aquí."
          action={
            <AppLink href="/biblioteca">
              <Button variant="primary">Ir a Biblioteca</Button>
            </AppLink>
          }
        />
      ) : (
        <div className="space-y-6">
          {/* Versions History Table */}
          <Card className="overflow-hidden">
            <CardHeader>
              <h2 className="text-base font-medium text-[var(--text)]">
                Historial ({filteredVersions.length})
              </h2>
            </CardHeader>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left border-collapse">
                <thead>
                  <tr className="bg-[var(--surface-secondary)] border-b border-[var(--border)] text-xs font-medium text-[var(--text-muted)]">
                    <th className="py-2.5 px-4">Versión</th>
                    <th className="py-2.5 px-4">Documento / Sección</th>
                    <th className="py-2.5 px-4">Modelo / Idioma</th>
                    <th className="py-2.5 px-4 text-right">Costo</th>
                    <th className="py-2.5 px-4">Fecha</th>
                    <th className="py-2.5 px-4 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {filteredVersions.map((ver) => (
                    <tr
                      key={ver.id}
                      className="hover:bg-[var(--table-row-hover)] transition-colors"
                    >
                      <td className="py-2.5 px-4">
                        <StatusBadge
                          tone="info"
                          label={`v${ver.versionNumber}`}
                        />
                      </td>
                      <td className="py-2.5 px-4">
                        <p className="font-medium text-[var(--text)]">
                          {ver.sectionTitle}
                        </p>
                        <p className="text-xs text-[var(--text-muted)]">
                          {docNames.get(ver.documentId) ?? 'Documento'}
                          {ver.note ? ` · ${ver.note}` : ''}
                        </p>
                      </td>
                      <td className="py-2.5 px-4 text-xs text-[var(--text-muted)]">
                        <span className="font-mono-code text-[var(--text)]">
                          {ver.modelId}
                        </span>{' '}
                        · {ver.targetLanguage}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono-code text-xs tabular-nums">
                        {formatUsd(ver.costUsd)}
                      </td>
                      <td className="py-2.5 px-4 text-xs text-[var(--text-muted)] tabular-nums whitespace-nowrap">
                        {formatDateTime(ver.createdAt)}
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => setRestoreTarget(ver)}
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>Restaurar</span>
                          </Button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(ver)}
                            aria-label={`Eliminar v${ver.versionNumber}`}
                            className="p-1.5 rounded text-[var(--text-muted)] hover:text-[var(--danger)] cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          {/* Side-by-side comparison */}
          {versionA && versionB && (
            <Card>
              <CardHeader className="flex-wrap">
                <h2 className="text-base font-medium text-[var(--text)]">
                  Comparación lado a lado
                </h2>
                <div className="flex items-center gap-3 flex-wrap">
                  <SelectInput
                    value={versionA.id}
                    onChange={(e) => setVersionAId(e.target.value)}
                    aria-label="Versión A"
                    className="h-9 text-xs w-52"
                  >
                    {filteredVersions.map((v) => (
                      <option key={v.id} value={v.id}>
                        A: v{v.versionNumber} · {v.sectionTitle}
                      </option>
                    ))}
                  </SelectInput>
                  <SelectInput
                    value={versionB.id}
                    onChange={(e) => setVersionBId(e.target.value)}
                    aria-label="Versión B"
                    className="h-9 text-xs w-52"
                  >
                    {filteredVersions.map((v) => (
                      <option key={v.id} value={v.id}>
                        B: v{v.versionNumber} · {v.sectionTitle}
                      </option>
                    ))}
                  </SelectInput>
                </div>
              </CardHeader>
              <CardBody className="space-y-3">
                {Array.from({
                  length: Math.max(
                    versionA.paragraphs.length,
                    versionB.paragraphs.length
                  ),
                }).map((_, idx) => {
                  const pA = versionA.paragraphs[idx];
                  const pB = versionB.paragraphs[idx];
                  const changed =
                    pA && pB && pA.translated.trim() !== pB.translated.trim();
                  return (
                    <div
                      key={idx}
                      className={cn(
                        'grid grid-cols-1 md:grid-cols-2 gap-4 p-3 rounded-[6px] border text-sm leading-relaxed',
                        changed
                          ? 'bg-[var(--warning-bg)] border-transparent'
                          : 'bg-[var(--surface-secondary)] border-[var(--border)]'
                      )}
                    >
                      <div>
                        <span className="text-[11px] font-medium text-[var(--text-muted)] block mb-1">
                          Versión A (v{versionA.versionNumber})
                        </span>
                        <p className="whitespace-pre-wrap text-[var(--text)]">
                          {pA?.translated || '—'}
                        </p>
                      </div>
                      <div>
                        <span className="text-[11px] font-medium text-[var(--text-muted)] block mb-1">
                          Versión B (v{versionB.versionNumber})
                        </span>
                        <p className="whitespace-pre-wrap text-[var(--text)]">
                          {pB?.translated || '—'}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </CardBody>
            </Card>
          )}
        </div>
      )}

      <ConfirmModal
        open={Boolean(restoreTarget)}
        title="Restaurar versión"
        description={`¿Deseas restaurar la versión v${restoreTarget?.versionNumber ?? ''} en "${restoreTarget?.sectionTitle ?? ''}"? Esto actualizará los párrafos activos de la sección para su exportación.`}
        confirmLabel="Restaurar versión"
        loading={processing}
        onConfirm={handleRestoreVersion}
        onCancel={() => setRestoreTarget(null)}
      />

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Eliminar versión"
        description={`¿Eliminar la versión v${deleteTarget?.versionNumber ?? ''} de "${deleteTarget?.sectionTitle ?? ''}"?`}
        confirmLabel="Eliminar"
        danger
        loading={processing}
        onConfirm={handleDeleteVersion}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
