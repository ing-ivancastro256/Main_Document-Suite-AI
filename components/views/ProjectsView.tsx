'use client';

import * as React from 'react';
import {
  Check,
  ChevronDown,
  FileCheck2,
  FileUp,
  FolderKanban,
  Pencil,
  Plus,
  Search,
  Tag,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { useApp } from '@/components/providers/AppProviders';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { AppLink } from '@/components/ui/AppLink';
import { Button } from '@/components/ui/Button';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { EmptyState } from '@/components/ui/EmptyState';
import {
  FieldLabel,
  SelectInput,
  TextArea,
  TextInput,
} from '@/components/ui/FormControls';
import { StatusBadge } from '@/components/ui/StatusBadge';
import {
  readDocumentFile,
  type ParsedDocumentPayload,
} from '@/lib/documents/file-reader';
import { recordAppError } from '@/lib/errors/error-logger';
import { getCachedSnapshot, getRepository } from '@/lib/repositories';
import type { DocumentRecord, Glossary, Project } from '@/lib/types/domain';
import {
  cn,
  formatDateShort,
  formatFileSize,
  generateId,
} from '@/lib/utils';

const CATEGORIES_STORAGE_KEY = 'docsuite_project_categories_v1';

function loadSavedCategories(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(CATEGORIES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => (typeof item === 'string' ? item.trim() : ''))
      .filter(Boolean);
  } catch {
    return [];
  }
}

function saveCategoriesToStorage(list: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(CATEGORIES_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // ignore storage limits
  }
}

function parseTagsInput(raw: string): string[] {
  return raw
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);
}

export interface ProjectsViewProps {
  embedded?: boolean;
  defaultFormOpen?: boolean;
  onOpenProjectDocs?: (projectId: string) => void;
}

export function ProjectsView({
  embedded = false,
  defaultFormOpen = false,
  onOpenProjectDocs,
}: ProjectsViewProps = {}) {
  const { notify, navigate } = useApp();
  const initialSnap = React.useMemo(() => getCachedSnapshot(), []);
  const hasCache = Boolean(
    initialSnap.projects && initialSnap.documents && initialSnap.glossaries
  );
  const [loading, setLoading] = React.useState(!hasCache);
  const [projects, setProjects] = React.useState<Project[]>(
    initialSnap.projects ?? []
  );
  const [documents, setDocuments] = React.useState<DocumentRecord[]>(
    initialSnap.documents ?? []
  );
  const [glossaries, setGlossaries] = React.useState<Glossary[]>(
    initialSnap.glossaries ?? []
  );

  // Search & multi-criteria filters
  const [search, setSearch] = React.useState('');
  const [categoryFilter, setCategoryFilter] = React.useState('');
  const [tagFilter, setTagFilter] = React.useState('');

  // Custom categories persisted in localStorage + custom combobox state
  const [customCategories, setCustomCategories] = React.useState<string[]>(() =>
    loadSavedCategories()
  );
  const [categoryDropdownOpen, setCategoryDropdownOpen] = React.useState(false);
  const [newCategoryInput, setNewCategoryInput] = React.useState('');
  const [quickCatOpen, setQuickCatOpen] = React.useState(false);
  const [quickCatInput, setQuickCatInput] = React.useState('');
  const categoryBoxRef = React.useRef<HTMLDivElement | null>(null);

  // Create / Edit project state
  const [formOpen, setFormOpen] = React.useState(defaultFormOpen);
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [name, setName] = React.useState('');
  const [description, setDescription] = React.useState('');
  const [category, setCategory] = React.useState('');
  const [tags, setTags] = React.useState<string[]>([]);
  const [tagInput, setTagInput] = React.useState('');
  const [saving, setSaving] = React.useState(false);

  // Direct document dropzone inside Create Project
  const [draggingFile, setDraggingFile] = React.useState(false);
  const [parsingFile, setParsingFile] = React.useState(false);
  const [parsedDoc, setParsedDoc] = React.useState<ParsedDocumentPayload | null>(
    null
  );
  const [fileError, setFileError] = React.useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = React.useState<Project | null>(null);
  const [deleting, setDeleting] = React.useState(false);

  React.useEffect(() => {
    if (!categoryDropdownOpen) return;
    const handleOutside = (ev: MouseEvent) => {
      if (
        categoryBoxRef.current &&
        !categoryBoxRef.current.contains(ev.target as Node)
      ) {
        setCategoryDropdownOpen(false);
      }
    };
    const handleKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setCategoryDropdownOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [categoryDropdownOpen]);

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

  const resetAttachedFile = () => {
    setParsedDoc(null);
    setFileError(null);
    setDraggingFile(false);
    setParsingFile(false);
  };

  const openCreate = () => {
    setEditingId(null);
    setName('');
    setDescription('');
    setCategory('');
    setNewCategoryInput('');
    setCategoryDropdownOpen(false);
    setTags([]);
    setTagInput('');
    resetAttachedFile();
    setFormOpen(true);
  };

  const openEdit = (project: Project) => {
    setEditingId(project.id);
    setName(project.name ?? '');
    setDescription(project.description ?? '');
    setCategory(project.category ?? '');
    setNewCategoryInput('');
    setCategoryDropdownOpen(false);
    setTags(Array.isArray(project.tags) ? project.tags : []);
    setTagInput('');
    resetAttachedFile();
    setFormOpen(true);
  };

  const registerCategory = React.useCallback((rawName: string): string | null => {
    const clean = rawName.trim();
    if (!clean) return null;
    setCustomCategories((prev) => {
      if (prev.some((c) => c.toLowerCase() === clean.toLowerCase())) {
        return prev;
      }
      const next = [...prev, clean].sort((a, b) => a.localeCompare(b, 'es'));
      saveCategoriesToStorage(next);
      return next;
    });
    return clean;
  }, []);

  const handleRemoveCustomCategory = (catName: string) => {
    setCustomCategories((prev) => {
      const next = prev.filter((c) => c.toLowerCase() !== catName.toLowerCase());
      saveCategoriesToStorage(next);
      return next;
    });
    if (category.toLowerCase() === catName.toLowerCase()) {
      setCategory('');
    }
    if (categoryFilter.toLowerCase() === catName.toLowerCase()) {
      setCategoryFilter('');
    }
  };

  const commitPendingTagInput = (currentTags: string[], rawInput: string): string[] => {
    const additions = parseTagsInput(rawInput);
    if (additions.length === 0) return currentTags;
    const seen = new Set(currentTags.map((t) => t.toLowerCase()));
    const next = [...currentTags];
    for (const item of additions) {
      if (!seen.has(item.toLowerCase())) {
        seen.add(item.toLowerCase());
        next.push(item);
      }
    }
    return next;
  };

  const handleAddTag = () => {
    if (!tagInput.trim()) return;
    setTags((prev) => commitPendingTagInput(prev, tagInput));
    setTagInput('');
  };

  const processProjectFile = async (file: File) => {
    setFileError(null);
    setParsingFile(true);
    try {
      const payload = await readDocumentFile(file);
      setParsedDoc(payload);
      if (!name.trim()) {
        setName(payload.title);
      }
      notify({
        tone: 'success',
        title: 'Archivo adjuntado al proyecto',
        description: `${payload.fileName} (${payload.pageCount} ${payload.pageCount === 1 ? 'página' : 'páginas'})`,
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'No se pudo leer el archivo seleccionado.';
      setParsedDoc(null);
      setFileError(msg);
      const entry = await recordAppError({
        module: 'Proyectos',
        action: 'Lectura de archivo adjunto',
        error: err,
      });
      notify({
        tone: 'error',
        title: `Error al leer archivo (${entry.code})`,
        description: msg,
      });
    } finally {
      setParsingFile(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    if (!cleanName) {
      notify({ tone: 'error', title: 'El nombre del proyecto es obligatorio.' });
      return;
    }

    const finalTags = commitPendingTagInput(tags, tagInput);
    const cleanCategory = category.trim() || undefined;
    if (cleanCategory) {
      registerCategory(cleanCategory);
    }

    setSaving(true);
    try {
      const repo = getRepository();
      const now = new Date().toISOString();
      const existing = editingId ? projects.find((p) => p.id === editingId) : undefined;
      const projectId = editingId ?? generateId();
      const record: Project = {
        id: projectId,
        name: cleanName,
        description: description.trim(),
        category: cleanCategory,
        tags: finalTags.length > 0 ? finalTags : undefined,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };
      await repo.saveProject(record);
      await repo.addActivity({
        id: generateId(),
        action: 'project',
        entityType: 'project',
        entityId: record.id,
        title: editingId
          ? `Proyecto actualizado: ${record.name}`
          : `Proyecto creado: ${record.name}`,
        detail: [cleanCategory, finalTags.join(', ')].filter(Boolean).join(' · ') || undefined,
        createdAt: now,
      });

      if (!editingId && parsedDoc) {
        const docId = generateId();
        const docRecord: DocumentRecord = {
          id: docId,
          projectId: record.id,
          title: parsedDoc.title || cleanName,
          fileName: parsedDoc.fileName,
          fileType: parsedDoc.fileType,
          sizeBytes: parsedDoc.sizeBytes,
          pageCount: parsedDoc.pageCount,
          pages: parsedDoc.pages,
          coverDataUrl: parsedDoc.coverDataUrl,
          status: 'uploaded',
          createdAt: now,
          updatedAt: now,
        };
        await repo.saveDocument(docRecord);
        await repo.addActivity({
          id: generateId(),
          action: 'upload',
          entityType: 'document',
          entityId: docId,
          title: `Documento subido en proyecto ${record.name}: ${docRecord.title}`,
          detail: `${docRecord.fileType.toUpperCase()} · ${docRecord.pageCount} páginas · ${formatFileSize(docRecord.sizeBytes)}`,
          createdAt: now,
        });

        setFormOpen(false);
        resetAttachedFile();
        notify({
          tone: 'success',
          title: 'Proyecto y documento listos',
          description: 'Abriendo espacio de trabajo (Análisis, Traducir y Exportar)...',
        });
        navigate(`/documentos/${docId}`);
        return;
      }

      await reload();
      setFormOpen(false);
      resetAttachedFile();
      notify({
        tone: 'success',
        title: editingId ? 'Proyecto actualizado' : 'Proyecto creado',
      });
    } catch (err) {
      const entry = await recordAppError({
        module: 'Proyectos',
        action: editingId ? 'Actualizar proyecto' : 'Crear proyecto',
        error: err,
      });
      notify({
        tone: 'error',
        title: `No se pudo guardar el proyecto (${entry.code})`,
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
      const entry = await recordAppError({
        module: 'Proyectos',
        action: 'Eliminar proyecto',
        error: err,
      });
      notify({
        tone: 'error',
        title: `Error al eliminar proyecto (${entry.code})`,
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setDeleting(false);
    }
  };

  const availableCategories = React.useMemo(() => {
    const byLower = new Map<string, string>();
    for (const c of customCategories) {
      const clean = c.trim();
      if (clean && !byLower.has(clean.toLowerCase())) {
        byLower.set(clean.toLowerCase(), clean);
      }
    }
    for (const p of projects) {
      const clean = p.category?.trim();
      if (clean && !byLower.has(clean.toLowerCase())) {
        byLower.set(clean.toLowerCase(), clean);
      }
    }
    return Array.from(byLower.values()).sort((a, b) => a.localeCompare(b, 'es'));
  }, [projects, customCategories]);

  const availableTags = React.useMemo(() => {
    const set = new Set<string>();
    for (const p of projects) {
      for (const t of p.tags ?? []) {
        if (t.trim()) set.add(t.trim());
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'es'));
  }, [projects]);

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return projects.filter((p) => {
      if (categoryFilter && (p.category ?? '').trim() !== categoryFilter) {
        return false;
      }
      if (
        tagFilter &&
        !(p.tags ?? []).some((t) => t.toLowerCase() === tagFilter.toLowerCase())
      ) {
        return false;
      }
      if (!q) return true;
      const inName = p.name.toLowerCase().includes(q);
      const inDesc = p.description.toLowerCase().includes(q);
      const inCat = (p.category ?? '').toLowerCase().includes(q);
      const inTags = (p.tags ?? []).some((t) => t.toLowerCase().includes(q));
      return inName || inDesc || inCat || inTags;
    });
  }, [projects, search, categoryFilter, tagFilter]);

  const hasActiveFilters = Boolean(search.trim() || categoryFilter || tagFilter);

  return (
    <div>
      {embedded ? (
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="text-base font-medium text-[var(--text)]">
              Proyectos de traducción
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Agrupa documentos y glosarios por libro, categoría, etiquetas o cliente.
            </p>
          </div>
          <Button variant="primary" size="sm" onClick={openCreate}>
            <Plus className="w-4 h-4" />
            <span>Nuevo proyecto</span>
          </Button>
        </div>
      ) : (
        <PageHeader
          title="Proyectos"
          subtitle="Agrupa documentos y glosarios por libro, categoría, etiquetas o cliente."
          breadcrumbs={[{ label: 'Inicio', href: '/' }, { label: 'Proyectos' }]}
          actions={
            <Button variant="primary" onClick={openCreate}>
              <Plus className="w-4 h-4" />
              <span>Nuevo proyecto</span>
            </Button>
          }
        />
      )}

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
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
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
                <div ref={categoryBoxRef} className="relative">
                  <FieldLabel htmlFor="proj-category-trigger">Categoría</FieldLabel>
                  <button
                    id="proj-category-trigger"
                    type="button"
                    aria-haspopup="listbox"
                    aria-expanded={categoryDropdownOpen}
                    onClick={() => setCategoryDropdownOpen((v) => !v)}
                    className={cn(
                      'w-full h-10 px-3 text-sm rounded-[6px] bg-[var(--surface)] border border-[var(--border)] flex items-center justify-between gap-2 text-left transition-colors cursor-pointer focus:outline-none focus:border-[var(--primary)] focus:ring-1 focus:ring-[var(--primary)]',
                      category ? 'text-[var(--text)]' : 'text-[var(--text-muted)]'
                    )}
                  >
                    <span className="truncate">
                      {category || 'Seleccionar o crear categoría...'}
                    </span>
                    <ChevronDown
                      className={cn(
                        'w-4 h-4 shrink-0 text-[var(--text-muted)] transition-transform',
                        categoryDropdownOpen && 'rotate-180'
                      )}
                    />
                  </button>

                  {categoryDropdownOpen && (
                    <div
                      role="listbox"
                      aria-label="Categorías de proyecto"
                      className="absolute z-30 mt-1.5 w-full rounded-[8px] border border-[var(--border)] bg-[var(--surface)] shadow-lg p-2 space-y-2"
                    >
                      <div className="flex items-center gap-1.5">
                        <TextInput
                          value={newCategoryInput}
                          onChange={(e) => setNewCategoryInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              const created = registerCategory(newCategoryInput);
                              if (created) {
                                setCategory(created);
                                setNewCategoryInput('');
                                setCategoryDropdownOpen(false);
                              }
                            }
                          }}
                          placeholder="Nueva categoría..."
                          className="h-9 text-xs"
                          aria-label="Nombre de nueva categoría"
                        />
                        <Button
                          type="button"
                          size="sm"
                          variant="primary"
                          onClick={() => {
                            const created = registerCategory(newCategoryInput);
                            if (created) {
                              setCategory(created);
                              setNewCategoryInput('');
                              setCategoryDropdownOpen(false);
                              notify({
                                tone: 'success',
                                title: `Categoría "${created}" agregada`,
                              });
                            }
                          }}
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Agregar</span>
                        </Button>
                      </div>

                      <div className="max-h-48 overflow-y-auto divide-y divide-[var(--border)]/60">
                        <button
                          type="button"
                          onClick={() => {
                            setCategory('');
                            setCategoryDropdownOpen(false);
                          }}
                          className={cn(
                            'w-full px-2.5 py-2 text-left text-xs rounded-[4px] flex items-center justify-between cursor-pointer',
                            !category
                              ? 'bg-[var(--active-bg)] text-[var(--active-text)] font-medium'
                              : 'text-[var(--text-muted)] hover:bg-[var(--surface-secondary)] hover:text-[var(--text)]'
                          )}
                        >
                          <span>Sin categoría</span>
                          {!category && <Check className="w-3.5 h-3.5" />}
                        </button>

                        {availableCategories.length === 0 ? (
                          <p className="px-2.5 py-2 text-xs text-[var(--text-muted)]">
                            Aún no hay categorías creadas. Escribe una arriba y pulsa
                            &ldquo;Agregar&rdquo;.
                          </p>
                        ) : (
                          availableCategories.map((cat) => {
                            const selected =
                              category.toLowerCase() === cat.toLowerCase();
                            const usedInProject = projects.some(
                              (p) =>
                                (p.category ?? '').trim().toLowerCase() ===
                                cat.toLowerCase()
                            );
                            return (
                              <div
                                key={cat}
                                className="flex items-center justify-between gap-1"
                              >
                                <button
                                  type="button"
                                  onClick={() => {
                                    setCategory(cat);
                                    setCategoryDropdownOpen(false);
                                  }}
                                  className={cn(
                                    'flex-1 px-2.5 py-2 text-left text-xs rounded-[4px] flex items-center justify-between cursor-pointer',
                                    selected
                                      ? 'bg-[var(--active-bg)] text-[var(--active-text)] font-medium'
                                      : 'text-[var(--text)] hover:bg-[var(--surface-secondary)]'
                                  )}
                                >
                                  <span className="truncate">{cat}</span>
                                  {selected && <Check className="w-3.5 h-3.5 shrink-0" />}
                                </button>
                                {!usedInProject && (
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveCustomCategory(cat)}
                                    aria-label={`Quitar categoría ${cat}`}
                                    className="p-1.5 text-[var(--text-muted)] hover:text-[var(--danger)] cursor-pointer"
                                  >
                                    <X className="w-3 h-3" />
                                  </button>
                                )}
                              </div>
                            );
                          })
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div>
                <FieldLabel htmlFor="proj-desc">Descripción</FieldLabel>
                <TextArea
                  id="proj-desc"
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Notas breves sobre el alcance o estilo editorial..."
                />
              </div>

              <div>
                <FieldLabel htmlFor="proj-tags">Etiquetas</FieldLabel>
                <div className="flex items-center gap-2">
                  <TextInput
                    id="proj-tags"
                    value={tagInput}
                    onChange={(e) => setTagInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ',') {
                        e.preventDefault();
                        handleAddTag();
                      }
                    }}
                    placeholder="Escribe una o varias separadas por coma y pulsa Enter (ej: finanzas, urgente)"
                  />
                  <Button type="button" variant="secondary" onClick={handleAddTag}>
                    Agregar
                  </Button>
                </div>
                {tags.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {tags.map((t) => (
                      <span
                        key={t}
                        className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-[4px] bg-[var(--active-bg)] text-[var(--active-text)] border border-[var(--border)] text-xs font-medium"
                      >
                        <Tag className="w-3 h-3" />
                        <span>{t}</span>
                        <button
                          type="button"
                          onClick={() =>
                            setTags((prev) => prev.filter((item) => item !== t))
                          }
                          aria-label={`Quitar etiqueta ${t}`}
                          className="ml-0.5 hover:text-[var(--danger)] cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
                {availableTags.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 mt-2">
                    <span className="text-[11px] text-[var(--text-muted)]">
                      Etiquetas de tus proyectos:
                    </span>
                    {availableTags
                      .filter(
                        (t) => !tags.some((x) => x.toLowerCase() === t.toLowerCase())
                      )
                      .map((t) => (
                        <button
                          key={t}
                          type="button"
                          onClick={() =>
                            setTags((prev) => commitPendingTagInput(prev, t))
                          }
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface-secondary)] text-[11px] text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
                        >
                          <Plus className="w-2.5 h-2.5" />
                          <span>{t}</span>
                        </button>
                      ))}
                  </div>
                )}
                <p className="text-[11px] text-[var(--text-muted)] mt-1">
                  Las etiquetas son libres y dinámicas: se crean conforme las agregas en tus
                  proyectos.
                </p>
              </div>

              {!editingId && (
                <div className="pt-1">
                  <FieldLabel>
                    Documento inicial del proyecto (PDF, Word .docx, ePub, Markdown o TXT)
                  </FieldLabel>
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDraggingFile(true);
                    }}
                    onDragLeave={() => setDraggingFile(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDraggingFile(false);
                      const dropped = e.dataTransfer.files?.[0];
                      if (dropped) void processProjectFile(dropped);
                    }}
                    className={cn(
                      'border-2 border-dashed rounded-[8px] transition-colors',
                      parsedDoc
                        ? 'p-4'
                        : 'min-h-[168px] py-8 px-6 flex flex-col items-center justify-center text-center',
                      draggingFile
                        ? 'border-[var(--primary)] bg-[var(--active-bg)]'
                        : 'border-[var(--border)] bg-[var(--surface-secondary)]'
                    )}
                  >
                    {parsedDoc ? (
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-9 h-9 rounded-[6px] bg-[var(--surface)] border border-[var(--border)] flex items-center justify-center text-[var(--success-text)] shrink-0">
                            <FileCheck2 className="w-5 h-5" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-[var(--text)] truncate">
                              {parsedDoc.fileName}
                            </p>
                            <p className="text-xs text-[var(--text-muted)] tabular-nums">
                              {parsedDoc.fileType.toUpperCase()} · {parsedDoc.pageCount}{' '}
                              {parsedDoc.pageCount === 1 ? 'página' : 'páginas'} ·{' '}
                              {formatFileSize(parsedDoc.sizeBytes)}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <label className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-secondary)] text-xs font-medium cursor-pointer">
                            <Upload className="w-3.5 h-3.5" />
                            <span>Cambiar archivo</span>
                            <input
                              type="file"
                              accept=".pdf,.docx,.epub,.txt,.md,.markdown,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/epub+zip,text/plain,text/markdown"
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                e.target.value = '';
                                if (f) void processProjectFile(f);
                              }}
                              disabled={parsingFile}
                              className="hidden"
                            />
                          </label>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={resetAttachedFile}
                          >
                            Quitar
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-col items-center justify-center gap-3 max-w-lg">
                        <div className="w-11 h-11 rounded-[8px] bg-[var(--surface)] border border-[var(--border)] flex items-center justify-center text-[var(--primary)]">
                          <FileUp className="w-5 h-5" />
                        </div>
                        <div className="space-y-1">
                          <p className="text-sm font-medium text-[var(--text)]">
                            Arrastra y suelta tu archivo aquí
                          </p>
                          <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                            PDF, Word (.docx), ePub (.epub), Markdown (.md) o TXT (.txt). Al
                            crear el proyecto abrirá directo en Análisis / Traducir / Exportar.
                          </p>
                        </div>
                        <label className="inline-flex items-center gap-1.5 h-9 px-4 rounded-[6px] bg-[var(--surface)] border border-[var(--border)] hover:bg-[var(--surface-secondary)] text-xs font-medium cursor-pointer">
                          <Upload className="w-3.5 h-3.5" />
                          <span>
                            {parsingFile ? 'Leyendo...' : 'Seleccionar archivo'}
                          </span>
                          <input
                            type="file"
                            accept=".pdf,.docx,.epub,.txt,.md,.markdown,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/epub+zip,text/plain,text/markdown"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              e.target.value = '';
                              if (f) void processProjectFile(f);
                            }}
                            disabled={parsingFile}
                            className="hidden"
                          />
                        </label>
                      </div>
                    )}
                  </div>
                  <p className="text-[11px] text-[var(--text-muted)] mt-1.5">
                    Recomendado: sube el documento ahora para empezar al instante. También
                    puedes dejarlo vacío y crear solo el proyecto.
                  </p>
                  {fileError && (
                    <div className="mt-2">
                      <AlertBanner tone="error" title="No se pudo leer el archivo">
                        {fileError}
                      </AlertBanner>
                    </div>
                  )}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border)]">
                <Button variant="secondary" onClick={() => setFormOpen(false)}>
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  loading={saving}
                  disabled={parsingFile}
                >
                  {editingId
                    ? 'Guardar cambios'
                    : parsedDoc
                      ? 'Crear proyecto y abrir documento'
                      : 'Crear proyecto'}
                </Button>
              </div>
            </form>
          </CardBody>
        </Card>
      )}

      {/* Search + Category & Tag filters */}
      <div className="mb-4 space-y-2.5">
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <TextInput
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por nombre, categoría, etiqueta o descripción..."
              className="pl-9"
              aria-label="Buscar proyecto"
            />
          </div>
          <div className="w-full sm:w-56">
            <SelectInput
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              aria-label="Filtrar por categoría"
            >
              <option value="">Todas las categorías</option>
              {availableCategories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </SelectInput>
          </div>
          <Button
            type="button"
            variant="secondary"
            onClick={() => setQuickCatOpen((v) => !v)}
          >
            <Plus className="w-4 h-4" />
            <span>Nueva categoría</span>
          </Button>
          {hasActiveFilters && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setSearch('');
                setCategoryFilter('');
                setTagFilter('');
              }}
            >
              <X className="w-3.5 h-3.5" />
              <span>Limpiar filtros</span>
            </Button>
          )}
        </div>

        {quickCatOpen && (
          <div className="flex flex-wrap items-center gap-2 p-3 rounded-[6px] border border-[var(--border)] bg-[var(--surface-secondary)] max-w-md">
            <TextInput
              value={quickCatInput}
              onChange={(e) => setQuickCatInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  const created = registerCategory(quickCatInput);
                  if (created) {
                    setQuickCatInput('');
                    setQuickCatOpen(false);
                    notify({ tone: 'success', title: `Categoría "${created}" agregada` });
                  }
                }
              }}
              placeholder="Nombre de la nueva categoría..."
              className="flex-1 h-9 text-xs"
            />
            <Button
              type="button"
              size="sm"
              variant="primary"
              onClick={() => {
                const created = registerCategory(quickCatInput);
                if (created) {
                  setQuickCatInput('');
                  setQuickCatOpen(false);
                  notify({ tone: 'success', title: `Categoría "${created}" agregada` });
                }
              }}
            >
              Agregar
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setQuickCatOpen(false)}
            >
              Cerrar
            </Button>
          </div>
        )}

        {availableTags.length > 0 && (
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-xs text-[var(--text-muted)] mr-1">Etiquetas:</span>
            {availableTags.map((t) => {
              const active = tagFilter.toLowerCase() === t.toLowerCase();
              return (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTagFilter(active ? '' : t)}
                  className={cn(
                    'inline-flex items-center gap-1 px-2 py-0.5 rounded-[4px] border text-xs font-medium transition-colors cursor-pointer',
                    active
                      ? 'bg-[var(--active-bg)] border-[var(--primary)] text-[var(--active-text)]'
                      : 'bg-[var(--surface-secondary)] border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]'
                  )}
                >
                  <Tag className="w-3 h-3" />
                  <span>{t}</span>
                </button>
              );
            })}
          </div>
        )}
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
              : 'No se encontraron proyectos con los filtros o búsqueda aplicados.'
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
            const projTags = proj.tags ?? [];
            return (
              <Card key={proj.id} className="flex flex-col justify-between">
                <CardBody className="flex-1 flex flex-col">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="text-base font-medium text-[var(--text)] leading-snug">
                        {proj.name}
                      </h3>
                      {proj.category && (
                        <div className="mt-1">
                          <StatusBadge tone="info" label={proj.category} />
                        </div>
                      )}
                    </div>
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
                  <p className="mt-2 text-sm text-[var(--text-muted)] line-clamp-3 flex-1">
                    {proj.description || 'Sin descripción.'}
                  </p>
                  {projTags.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-1">
                      {projTags.map((t) => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => setTagFilter(t)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[4px] bg-[var(--surface-secondary)] border border-[var(--border)] text-[11px] text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
                        >
                          <Tag className="w-2.5 h-2.5" />
                          <span>{t}</span>
                        </button>
                      ))}
                    </div>
                  )}
                  <div className="mt-4 pt-3 border-t border-[var(--border)] flex items-center justify-between text-xs text-[var(--text-muted)] tabular-nums">
                    <span>
                      {docCount} {docCount === 1 ? 'documento' : 'documentos'} · {glosCount}{' '}
                      {glosCount === 1 ? 'glosario' : 'glosarios'}
                    </span>
                    {onOpenProjectDocs ? (
                      <button
                        type="button"
                        onClick={() => onOpenProjectDocs(proj.id)}
                        className="text-[var(--primary)] font-medium hover:underline cursor-pointer"
                      >
                        Ver docs
                      </button>
                    ) : (
                      <AppLink
                        href={`/traducir?tab=biblioteca&projectId=${encodeURIComponent(proj.id)}`}
                        className="text-[var(--primary)] font-medium hover:underline"
                      >
                        Ver docs
                      </AppLink>
                    )}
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

