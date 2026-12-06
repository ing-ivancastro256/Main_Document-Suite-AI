'use client';

import * as React from 'react';
import {
  CopyPlus,
  Download,
  FileText,
  FolderOpen,
  Image as ImageIcon,
  Search,
  Trash2,
} from 'lucide-react';
import { useApp } from '@/components/providers/AppProviders';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Button } from '@/components/ui/Button';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { TextInput } from '@/components/ui/FormControls';
import {
  buildMultifuenteFileName,
  downloadBlobFile,
  downloadTextFile,
  exportMultifuenteMarkdownToDocx,
  exportMultifuenteMarkdownToPdf,
  markdownToCleanPlainText,
} from '@/lib/multifuente/export';
import {
  buildUnifiedBookMarkdown,
  buildUnifiedVisualBankText,
  getEffectiveChapterMarkdown,
} from '@/lib/multifuente/processing';
import type { MultifuenteChapterDraft, MultifuenteProject } from '@/lib/multifuente/types';
import { formatDateTime, formatNumber } from '@/lib/utils';

export function MultifuenteExportTab({
  project,
  allProjects,
  onSelectProject,
  onDuplicateProject,
  onDeleteProject,
}: {
  project: MultifuenteProject;
  allProjects: MultifuenteProject[];
  onSelectProject: (projectId: string) => void;
  onDuplicateProject: (project: MultifuenteProject) => Promise<void>;
  onDeleteProject: (projectId: string) => Promise<void>;
}) {
  const { notify } = useApp();
  const [busyKey, setBusyKey] = React.useState<string | null>(null);
  const [historySearch, setHistorySearch] = React.useState('');
  const [deleteTarget, setDeleteTarget] = React.useState<MultifuenteProject | null>(null);

  const completedChapters = React.useMemo(
    () =>
      [...project.chapters]
        .sort((a, b) => a.order - b.order)
        .filter((c) => Boolean(getEffectiveChapterMarkdown(c))),
    [project.chapters]
  );

  const unifiedMarkdown = React.useMemo(
    () => buildUnifiedBookMarkdown(project),
    [project]
  );

  const visualBankText = React.useMemo(
    () => buildUnifiedVisualBankText(project),
    [project]
  );

  const hasVisualPrompts = React.useMemo(
    () =>
      Boolean(project.coverPrompt) ||
      project.chapters.some((c) => c.imagePrompts.length > 0),
    [project]
  );

  const handleDownloadFull = async (ext: 'docx' | 'pdf' | 'md' | 'txt') => {
    if (completedChapters.length === 0) {
      notify({
        tone: 'warning',
        title: 'No hay capítulos redactados todavía',
      });
      return;
    }

    setBusyKey(`full-${ext}`);
    try {
      const fileName = buildMultifuenteFileName(project.title, 'completo', ext);
      if (ext === 'md') {
        downloadTextFile(unifiedMarkdown, fileName, 'text/markdown;charset=utf-8');
      } else if (ext === 'txt') {
        downloadTextFile(
          markdownToCleanPlainText(unifiedMarkdown),
          fileName,
          'text/plain;charset=utf-8'
        );
      } else if (ext === 'pdf') {
        const blob = await exportMultifuenteMarkdownToPdf(project.title, unifiedMarkdown);
        downloadBlobFile(blob, fileName);
      } else {
        const blob = await exportMultifuenteMarkdownToDocx(project.title, unifiedMarkdown, {
          subtitle: project.subtitle,
          includeCoverPage: true,
        });
        downloadBlobFile(blob, fileName);
      }
      notify({
        tone: 'success',
        title: `Libro exportado en ${ext.toUpperCase()}`,
        description: fileName,
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: `Error al exportar en ${ext.toUpperCase()}`,
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleDownloadChapter = async (
    ch: MultifuenteChapterDraft,
    ext: 'docx' | 'pdf' | 'md' | 'txt'
  ) => {
    const md = getEffectiveChapterMarkdown(ch);
    if (!md) return;

    setBusyKey(`${ch.chapterNodeId}-${ext}`);
    try {
      const fileName = buildMultifuenteFileName(
        project.title,
        `cap-${ch.order}`,
        ext
      );
      if (ext === 'md') {
        downloadTextFile(md, fileName, 'text/markdown;charset=utf-8');
      } else if (ext === 'txt') {
        downloadTextFile(
          markdownToCleanPlainText(md),
          fileName,
          'text/plain;charset=utf-8'
        );
      } else if (ext === 'pdf') {
        const blob = await exportMultifuenteMarkdownToPdf(ch.title, md);
        downloadBlobFile(blob, fileName);
      } else {
        const blob = await exportMultifuenteMarkdownToDocx(ch.title, md);
        downloadBlobFile(blob, fileName);
      }
      notify({
        tone: 'success',
        title: `Capítulo ${ch.order} descargado (${ext.toUpperCase()})`,
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: 'Error al exportar capítulo',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleDownloadVisualBank = (ext: 'md' | 'txt') => {
    const fileName = buildMultifuenteFileName(project.title, 'prompts-imagenes', ext);
    downloadTextFile(
      visualBankText,
      fileName,
      ext === 'md' ? 'text/markdown;charset=utf-8' : 'text/plain;charset=utf-8'
    );
    notify({
      tone: 'success',
      title: 'Banco de prompts visuales descargado',
      description: fileName,
    });
  };

  const filteredHistory = React.useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    if (!q) return allProjects;
    return allProjects.filter(
      (p) =>
        p.title.toLowerCase().includes(q) ||
        p.topic.toLowerCase().includes(q) ||
        p.subtitle.toLowerCase().includes(q)
    );
  }, [allProjects, historySearch]);

  return (
    <div className="space-y-6">
      {/* Exportación libro completo y banco visual */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <Card className="lg:col-span-7">
          <CardHeader>
            <div>
              <h2 className="text-base font-medium text-[var(--text)]">
                Exportar libro completo unificado
              </h2>
              <p className="text-xs text-[var(--text-muted)] mt-0.5 tabular-nums">
                {completedChapters.length} capítulos redactados · Títulos H1 tamaño 18 · Marcadores [Imagen N] limpios sin prompts incrustados
              </p>
            </div>
          </CardHeader>
          <CardBody className="space-y-4">
            {completedChapters.length === 0 ? (
              <AlertBanner tone="info">
                Redacta al menos un capítulo en la Pestaña 3 para habilitar la descarga completa del libro.
              </AlertBanner>
            ) : (
              <div className="flex flex-wrap items-center gap-2.5">
                <Button
                  variant="brand"
                  loading={busyKey === 'full-docx'}
                  disabled={Boolean(busyKey)}
                  onClick={() => void handleDownloadFull('docx')}
                >
                  <Download className="w-4 h-4" />
                  Descargar Word (.docx)
                </Button>
                <Button
                  variant="primary"
                  loading={busyKey === 'full-pdf'}
                  disabled={Boolean(busyKey)}
                  onClick={() => void handleDownloadFull('pdf')}
                >
                  <Download className="w-4 h-4" />
                  Descargar PDF (.pdf)
                </Button>
                <Button
                  variant="secondary"
                  disabled={Boolean(busyKey)}
                  onClick={() => void handleDownloadFull('md')}
                >
                  Markdown (.md)
                </Button>
                <Button
                  variant="secondary"
                  disabled={Boolean(busyKey)}
                  onClick={() => void handleDownloadFull('txt')}
                >
                  Texto (.txt)
                </Button>
              </div>
            )}
          </CardBody>
        </Card>

        <Card className="lg:col-span-5">
          <CardHeader>
            <div>
              <h2 className="text-base font-medium text-[var(--text)]">
                Banco de Prompts Visuales
              </h2>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                Descarga aparte el prompt de portada y todos los prompts de [Imagen 1..N].
              </p>
            </div>
          </CardHeader>
          <CardBody className="space-y-3">
            {!hasVisualPrompts ? (
              <p className="text-xs text-[var(--text-muted)]">
                Se poblará al redactar capítulos o generar el prompt de portada.
              </p>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => handleDownloadVisualBank('md')}
                >
                  <ImageIcon className="w-4 h-4" />
                  Descargar Banco (.md)
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => handleDownloadVisualBank('txt')}
                >
                  <FileText className="w-4 h-4" />
                  Descargar Banco (.txt)
                </Button>
              </div>
            )}
          </CardBody>
        </Card>
      </div>

      {/* Exportación por capítulo individual */}
      {completedChapters.length > 0 && (
        <Card>
          <CardHeader>
            <div>
              <h2 className="text-base font-medium text-[var(--text)]">
                Exportar capítulos individuales
              </h2>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                Descarga cualquier capítulo por separado para revisión o maquetación parcial.
              </p>
            </div>
          </CardHeader>
          <CardBody className="divide-y divide-[var(--border)] p-0">
            {completedChapters.map((ch) => (
              <div
                key={ch.chapterNodeId}
                className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[var(--text)] truncate">
                    {ch.order}. {ch.title}
                  </p>
                  <p className="text-xs text-[var(--text-muted)] tabular-nums mt-0.5">
                    {formatNumber(ch.wordCount)} palabras · {formatNumber(ch.charCount)} car. ·{' '}
                    {ch.imagePrompts.length} prompts de imagen
                  </p>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={busyKey === `${ch.chapterNodeId}-docx`}
                    onClick={() => void handleDownloadChapter(ch, 'docx')}
                  >
                    DOCX
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={busyKey === `${ch.chapterNodeId}-pdf`}
                    onClick={() => void handleDownloadChapter(ch, 'pdf')}
                  >
                    PDF
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => void handleDownloadChapter(ch, 'md')}
                  >
                    MD
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => void handleDownloadChapter(ch, 'txt')}
                  >
                    TXT
                  </Button>
                </div>
              </div>
            ))}
          </CardBody>
        </Card>
      )}

      {/* Historial de proyectos guardados */}
      <Card>
        <CardHeader>
          <div>
            <h2 className="text-base font-medium text-[var(--text)]">
              Historial de proyectos PDF multifuente ({allProjects.length})
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Todos tus proyectos se guardan localmente en IndexedDB para retomarlos, editarlos o duplicarlos cuando quieras.
            </p>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <TextInput
              value={historySearch}
              onChange={(e) => setHistorySearch(e.target.value)}
              placeholder="Buscar proyecto…"
              className="pl-9 h-9 text-xs"
            />
          </div>
        </CardHeader>
        <CardBody className="divide-y divide-[var(--border)] p-0">
          {filteredHistory.map((item) => {
            const isCurrent = item.id === project.id;
            const draftedCount = item.chapters.filter((c) =>
              Boolean(getEffectiveChapterMarkdown(c))
            ).length;
            const words = item.chapters.reduce((s, c) => s + c.wordCount, 0);

            return (
              <div
                key={item.id}
                className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-medium text-[var(--text)] truncate">
                      {item.title || 'Proyecto sin título'}
                    </h3>
                    {isCurrent && (
                      <span className="text-xs font-medium text-[var(--primary)]">
                        · Activo
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[var(--text-muted)] tabular-nums mt-0.5">
                    {item.sources.length} fuentes · {draftedCount}/{item.chapters.length} capítulos ·{' '}
                    {formatNumber(words)} palabras · Actualizado: {formatDateTime(item.updatedAt)}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {!isCurrent && (
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => onSelectProject(item.id)}
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      Abrir
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => void onDuplicateProject(item)}
                  >
                    <CopyPlus className="w-3.5 h-3.5" />
                    Duplicar
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label="Eliminar proyecto"
                    onClick={() => setDeleteTarget(item)}
                  >
                    <Trash2 className="w-4 h-4 text-[var(--danger)]" />
                  </Button>
                </div>
              </div>
            );
          })}
        </CardBody>
      </Card>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="¿Eliminar proyecto multifuente?"
        description={`Se eliminará "${deleteTarget?.title ?? ''}" junto con sus fuentes analizadas, índice y capítulos redactados.`}
        confirmLabel="Eliminar proyecto"
        danger
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          const target = deleteTarget;
          setDeleteTarget(null);
          if (target) void onDeleteProject(target.id);
        }}
      />
    </div>
  );
}
