'use client';

import * as React from 'react';
import {
  FilePlus2,
  FileText,
  FolderOpen,
  Search,
  Trash2,
} from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { useApp } from '@/components/providers/AppProviders';
import { AppLink } from '@/components/ui/AppLink';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { EmptyState } from '@/components/ui/EmptyState';
import { SelectInput, TextInput } from '@/components/ui/FormControls';
import { StatusBadge, type StatusTone } from '@/components/ui/StatusBadge';
import { getCachedSnapshot, getRepository } from '@/lib/repositories';
import type {
  DocumentRecord,
  DocumentStatus,
  Project,
} from '@/lib/types/domain';
import {
  formatDateShort,
  formatFileSize,
  generateId,
} from '@/lib/utils';

const statusMeta: Record<DocumentStatus, { label: string; tone: StatusTone }> = {
  uploaded: { label: 'Subido', tone: 'neutral' },
  analyzed: { label: 'Analizado', tone: 'info' },
  translating: { label: 'En traducción', tone: 'warning' },
  completed: { label: 'Completado', tone: 'success' },
  error: { label: 'Con error', tone: 'error' },
};

export function LibraryView({
  initialProjectId = '',
  embedded = false,
}: {
  initialProjectId?: string;
  embedded?: boolean;
}) {
  const { notify } = useApp();
  const initialSnap = React.useMemo(() => getCachedSnapshot(), []);
  const hasCache = Boolean(initialSnap.documents && initialSnap.projects);
  const [loading, setLoading] = React.useState(!hasCache);
  const [documents, setDocuments] = React.useState<DocumentRecord[]>(initialSnap.documents ?? []);
  const [projects, setProjects] = React.useState<Project[]>(initialSnap.projects ?? []);
  const [search, setSearch] = React.useState('');
  const [projectFilter, setProjectFilter] = React.useState(initialProjectId);
  const [statusFilter, setStatusFilter] = React.useState<string>('all');

  const [deleteTarget, setDeleteTarget] = React.useState<DocumentRecord | null>(null);
  const [deleting, setDeleting] = React.useState(false);

  const reload = React.useCallback(async () => {
    const repo = getRepository();
    const [docs, projs] = await Promise.all([
      repo.listDocuments(),
      repo.listProjects(),
    ]);
    setDocuments(docs);
    setProjects(projs);
    setLoading(false);
  }, []);

  React.useEffect(() => {
    let mounted = true;
    const repo = getRepository();
    Promise.all([repo.listDocuments(), repo.listProjects()])
      .then(([docs, projs]) => {
        if (!mounted) return;
        setDocuments(docs);
        setProjects(projs);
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

  const handleAssignProject = async (doc: DocumentRecord, projectId: string) => {
    const repo = getRepository();
    const updated: DocumentRecord = {
      ...doc,
      projectId: projectId || undefined,
      updatedAt: new Date().toISOString(),
    };
    await repo.saveDocument(updated);
    await reload();
    notify({ tone: 'success', title: 'Proyecto actualizado en el documento' });
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const repo = getRepository();
      await repo.deleteDocument(deleteTarget.id);
      await repo.addActivity({
        id: generateId(),
        action: 'upload',
        entityType: 'document',
        entityId: deleteTarget.id,
        title: `Documento eliminado: ${deleteTarget.title}`,
        createdAt: new Date().toISOString(),
      });
      setDeleteTarget(null);
      await reload();
      notify({ tone: 'success', title: 'Documento eliminado' });
    } finally {
      setDeleting(false);
    }
  };

  const projectNames = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const p of projects) map.set(p.id, p.name);
    return map;
  }, [projects]);

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return documents.filter((doc) => {
      if (projectFilter && doc.projectId !== projectFilter) return false;
      if (statusFilter !== 'all' && doc.status !== statusFilter) return false;
      if (q) {
        const matches =
          doc.title.toLowerCase().includes(q) ||
          doc.fileName.toLowerCase().includes(q);
        if (!matches) return false;
      }
      return true;
    });
  }, [documents, projectFilter, statusFilter, search]);

  return (
    <div>
      {embedded ? (
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="text-base font-medium text-[var(--text)]">
              Biblioteca de documentos
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Todos tus documentos subidos para análisis, traducción y exportación.
            </p>
          </div>
          <AppLink href="/documentos/subir">
            <Button variant="primary" size="sm">
              <FilePlus2 className="w-4 h-4" />
              <span>Subir documento</span>
            </Button>
          </AppLink>
        </div>
      ) : (
        <PageHeader
          title="Biblioteca"
          subtitle="Todos tus documentos subidos para análisis, traducción y exportación."
          breadcrumbs={[{ label: 'Inicio', href: '/' }, { label: 'Biblioteca' }]}
          actions={
            <AppLink href="/documentos/subir">
              <Button variant="primary">
                <FilePlus2 className="w-4 h-4" />
                <span>Subir documento</span>
              </Button>
            </AppLink>
          }
        />
      )}

      <div className="flex flex-col sm:flex-row gap-3 mb-5">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
          <TextInput
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por título o nombre de archivo..."
            className="pl-9"
            aria-label="Buscar documento"
          />
        </div>
        <div className="w-full sm:w-52">
          <SelectInput
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            aria-label="Filtrar por proyecto"
          >
            <option value="">Todos los proyectos</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </SelectInput>
        </div>
        <div className="w-full sm:w-44">
          <SelectInput
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filtrar por estado"
          >
            <option value="all">Todos los estados</option>
            <option value="uploaded">Subido</option>
            <option value="analyzed">Analizado</option>
            <option value="translating">En traducción</option>
            <option value="completed">Completado</option>
            <option value="error">Con error</option>
          </SelectInput>
        </div>
      </div>

      {loading ? (
        <div className="h-64 rounded-[8px] bg-[var(--surface-secondary)] animate-pulse" />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={FileText}
          title={
            documents.length === 0
              ? 'Tu biblioteca está vacía'
              : 'No hay documentos con ese filtro'
          }
          description={
            documents.length === 0
              ? 'Sube un PDF con texto, Word (.docx), ePub, TXT o Markdown para empezar a analizar y traducir.'
              : 'Prueba limpiando la búsqueda o seleccionando otro proyecto.'
          }
          action={
            documents.length === 0 ? (
              <AppLink href="/documentos/subir">
                <Button variant="primary">
                  <FilePlus2 className="w-4 h-4" />
                  <span>Subir documento</span>
                </Button>
              </AppLink>
            ) : undefined
          }
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left border-collapse">
              <thead>
                <tr className="bg-[var(--surface-secondary)] border-b border-[var(--border)] text-xs font-medium text-[var(--text-muted)]">
                  <th className="py-3 px-4">Documento</th>
                  <th className="py-3 px-4">Proyecto</th>
                  <th className="py-3 px-4">Formato</th>
                  <th className="py-3 px-4 text-right">Páginas</th>
                  <th className="py-3 px-4 text-right">Tamaño</th>
                  <th className="py-3 px-4">Estado</th>
                  <th className="py-3 px-4">Actualizado</th>
                  <th className="py-3 px-4 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {filtered.map((doc) => {
                  const st = statusMeta[doc.status];
                  return (
                    <tr
                      key={doc.id}
                      className="hover:bg-[var(--table-row-hover)] transition-colors"
                    >
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3 min-w-[200px]">
                          {doc.coverDataUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={doc.coverDataUrl}
                              alt={`Portada de ${doc.title}`}
                              className="w-9 h-12 object-cover rounded-[4px] border border-[var(--border)] shrink-0"
                            />
                          ) : (
                            <div className="w-9 h-12 rounded-[4px] bg-[var(--surface-secondary)] border border-[var(--border)] flex items-center justify-center text-[var(--text-muted)] shrink-0">
                              <FileText className="w-4 h-4" />
                            </div>
                          )}
                          <div className="min-w-0">
                            <AppLink
                              href={`/documentos/${doc.id}`}
                              className="font-medium text-[var(--text)] hover:text-[var(--primary)] truncate block"
                            >
                              {doc.title}
                            </AppLink>
                            <p className="text-xs text-[var(--text-muted)] truncate">
                              {doc.fileName}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <SelectInput
                          value={doc.projectId ?? ''}
                          onChange={(e) => handleAssignProject(doc, e.target.value)}
                          aria-label={`Proyecto para ${doc.title}`}
                          className="h-8 text-xs min-w-[140px]"
                        >
                          <option value="">Sin proyecto</option>
                          {projects.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                        </SelectInput>
                        {doc.projectId && !projectNames.has(doc.projectId) && (
                          <span className="text-[11px] text-[var(--text-muted)]">
                            Sin asignar
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono-code text-xs text-[var(--text-muted)] uppercase">
                        {doc.fileType}
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums">
                        {doc.pageCount}
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums text-[var(--text-muted)]">
                        {formatFileSize(doc.sizeBytes)}
                      </td>
                      <td className="py-3 px-4">
                        <StatusBadge tone={st.tone} label={st.label} />
                      </td>
                      <td className="py-3 px-4 text-xs text-[var(--text-muted)] tabular-nums whitespace-nowrap">
                        {formatDateShort(doc.updatedAt)}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <AppLink href={`/documentos/${doc.id}`}>
                            <Button size="sm" variant="secondary">
                              <FolderOpen className="w-3.5 h-3.5" />
                              <span>Abrir</span>
                            </Button>
                          </AppLink>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(doc)}
                            aria-label={`Eliminar ${doc.title}`}
                            className="p-2 rounded-[6px] text-[var(--text-muted)] hover:text-[var(--danger)] hover:bg-[var(--error-bg)] cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Eliminar documento"
        description={`¿Seguro que deseas eliminar "${deleteTarget?.title ?? ''}" junto con su análisis, traducciones y versiones guardadas?`}
        confirmLabel="Eliminar documento"
        danger
        loading={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
