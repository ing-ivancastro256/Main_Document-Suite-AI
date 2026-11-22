'use client';

import * as React from 'react';
import { FolderKanban, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { useApp } from '@/components/providers/AppProviders';
import { AppLink } from '@/components/ui/AppLink';
import { Button } from '@/components/ui/Button';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { EmptyState } from '@/components/ui/EmptyState';
import { FieldLabel, TextArea, TextInput } from '@/components/ui/FormControls';
import { getCachedSnapshot, getRepository } from '@/lib/repositories';
import type { DocumentRecord, Glossary, Project } from '@/lib/types/domain';
import { formatDateShort, generateId } from '@/lib/utils';

export function ProjectsView() {
  const { notify } = useApp();
  const initialSnap = React.useMemo(() => getCachedSnapshot(), []);
  const hasCache = Boolean(initialSnap.projects && initialSnap.documents && initialSnap.glossaries);
  const [loading, setLoading] = React.useState(!hasCache);
  const [projects, setProjects] = React.useState<Project[]>(initialSnap.projects ?? []);
  const [documents, setDocuments] = React.useState<DocumentRecord[]>(initialSnap.documents ?? []);
  const [glossaries, setGlossaries] = React.useState<Glossary[]>(initialSnap.glossaries ?? []);
  const [search, setSearch] = React.useState('');

  const [formOpen, setFormOpen] = React.useState(false);
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [name, setName] = React.useState('');
  const [description, setDescription] = React.useState('');
  const [saving, setSaving] = React.useState(false);

  const [deleteTarget, setDeleteTarget] = React.useState<Project | null>(null);
  const [deleting, setDeleting] = React.useState(false);

  const reload = React.useCallback(async () => {
    const repo = getRepository();
    const [projs, docs, glos] = await Promise.all([
      repo.listProjects(),
      repo.listDocuments(),
      repo.listGlossaries(),
    ]);
    setProjects(projs);
    setDocuments(docs);
    setGlossaries(glos);
    setLoading(false);
  }, []);

  React.useEffect(() => {
    let mounted = true;
    const repo = getRepository();
    Promise.all([repo.listProjects(), repo.listDocuments(), repo.listGlossaries()])
      .then(([projs, docs, glos]) => {
        if (!mounted) return;
        setProjects(projs);
        setDocuments(docs);
        setGlossaries(glos);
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

  const openCreate = () => {
    setEditingId(null);
    setName('');
    setDescription('');
    setFormOpen(true);
  };

  const openEdit = (project: Project) => {
    setEditingId(project.id);
    setName(project.name ?? '');
    setDescription(project.description ?? '');
    setFormOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    if (!cleanName) {
      notify({ tone: 'error', title: 'El nombre del proyecto es obligatorio.' });
      return;
    }

    setSaving(true);
    try {
      const repo = getRepository();
      const now = new Date().toISOString();
      const existing = editingId ? projects.find((p) => p.id === editingId) : undefined;
      const record: Project = {
        id: editingId ?? generateId(),
        name: cleanName,
        description: description.trim(),
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };
      await repo.saveProject(record);
      await repo.addActivity({
        id: generateId(),
        action: 'project',
        entityType: 'project',
        entityId: record.id,
        title: editingId ? `Proyecto actualizado: ${record.name}` : `Proyecto creado: ${record.name}`,
        createdAt: now,
      });
      await reload();
      setFormOpen(false);
      notify({
        tone: 'success',
        title: editingId ? 'Proyecto actualizado' : 'Proyecto creado',
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: 'No se pudo guardar el proyecto',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const repo = getRepository();
      await repo.deleteProject(deleteTarget.id);
      await repo.addActivity({
        id: generateId(),
        action: 'project',
        entityType: 'project',
        entityId: deleteTarget.id,
        title: `Proyecto eliminado: ${deleteTarget.name}`,
        createdAt: new Date().toISOString(),
      });
      await reload();
      setDeleteTarget(null);
      notify({ tone: 'success', title: 'Proyecto eliminado' });
    } catch (err) {
      notify({
        tone: 'error',
        title: 'Error al eliminar proyecto',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setDeleting(false);
    }
  };

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q)
    );
  }, [projects, search]);

  return (
    <div>
      <PageHeader
        title="Proyectos"
        subtitle="Agrupa documentos y glosarios por libro, cliente o línea temática."
        breadcrumbs={[{ label: 'Inicio', href: '/' }, { label: 'Proyectos' }]}
        actions={
          <Button variant="primary" onClick={openCreate}>
            <Plus className="w-4 h-4" />
            <span>Nuevo proyecto</span>
          </Button>
        }
      />

      {formOpen && (
        <Card className="mb-6">
          <CardHeader>
            <h2 className="text-base font-medium text-[var(--text)]">
              {editingId ? 'Editar proyecto' : 'Nuevo proyecto'}
            </h2>
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              aria-label="Cerrar formulario"
              className="p-1 text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </CardHeader>
          <CardBody>
            <form onSubmit={handleSave} className="space-y-4">
              <div>
                <FieldLabel htmlFor="proj-name" required>
                  Nombre del proyecto
                </FieldLabel>
                <TextInput
                  id="proj-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ej: Colección Ensayos Técnicos 2026"
                  required
                />
              </div>
              <div>
                <FieldLabel htmlFor="proj-desc">Descripción</FieldLabel>
                <TextArea
                  id="proj-desc"
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Notas breves sobre el alcance o estilo editorial..."
                />
              </div>
              <div className="flex items-center justify-end gap-2">
                <Button variant="secondary" onClick={() => setFormOpen(false)}>
                  Cancelar
                </Button>
                <Button type="submit" variant="primary" loading={saving}>
                  {editingId ? 'Guardar cambios' : 'Crear proyecto'}
                </Button>
              </div>
            </form>
          </CardBody>
        </Card>
      )}

      <div className="mb-4 relative max-w-sm">
        <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
        <TextInput
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar proyecto..."
          className="pl-9"
          aria-label="Buscar proyecto"
        />
      </div>

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-36 rounded-[8px] bg-[var(--surface-secondary)] animate-pulse"
            />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={FolderKanban}
          title={projects.length === 0 ? 'Sin proyectos todavía' : 'Sin resultados'}
          description={
            projects.length === 0
              ? 'Crea un proyecto para mantener tus libros, manuales y glosarios organizados.'
              : 'No se encontraron proyectos con ese término.'
          }
          action={
            projects.length === 0 ? (
              <Button variant="primary" onClick={openCreate}>
                <Plus className="w-4 h-4" />
                <span>Crear primer proyecto</span>
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((proj) => {
            const docCount = documents.filter((d) => d.projectId === proj.id).length;
            const glosCount = glossaries.filter((g) => g.projectId === proj.id).length;
            return (
              <Card key={proj.id} className="flex flex-col justify-between">
                <CardBody className="flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-base font-medium text-[var(--text)] leading-snug">
                      {proj.name}
                    </h3>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEdit(proj)}
                        aria-label={`Editar ${proj.name}`}
                        className="p-1.5 rounded-[4px] text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface-secondary)] cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(proj)}
                        aria-label={`Eliminar ${proj.name}`}
                        className="p-1.5 rounded-[4px] text-[var(--text-muted)] hover:text-[var(--danger)] hover:bg-[var(--error-bg)] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <p className="mt-2 text-sm text-[var(--text-muted)] line-clamp-3">
                    {proj.description || 'Sin descripción.'}
                  </p>
                  <div className="mt-4 pt-3 border-t border-[var(--border)] flex items-center justify-between text-xs text-[var(--text-muted)] tabular-nums">
                    <span>
                      {docCount} {docCount === 1 ? 'documento' : 'documentos'} · {glosCount}{' '}
                      {glosCount === 1 ? 'glosario' : 'glosarios'}
                    </span>
                    <AppLink
                      href={`/biblioteca?projectId=${encodeURIComponent(proj.id)}`}
                      className="text-[var(--primary)] font-medium hover:underline"
                    >
                      Ver docs
                    </AppLink>
                  </div>
                  <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                    Actualizado {formatDateShort(proj.updatedAt)}
                  </p>
                </CardBody>
              </Card>
            );
          })}
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Eliminar proyecto"
        description={`¿Seguro que deseas eliminar "${deleteTarget?.name ?? ''}"? Los documentos asociados permanecerán en la biblioteca sin proyecto asignado.`}
        confirmLabel="Eliminar"
        danger
        loading={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
