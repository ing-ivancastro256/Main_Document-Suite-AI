'use client';

import * as React from 'react';
import {
  BookText,
  Copy,
  Edit3,
  History,
  LayoutGrid,
  List,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { useApp } from '@/components/providers/AppProviders';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { AppLink } from '@/components/ui/AppLink';
import { Button } from '@/components/ui/Button';
import { Card, CardBody } from '@/components/ui/Card';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { EmptyState } from '@/components/ui/EmptyState';
import {
  FieldLabel,
  SelectInput,
  TextArea,
  TextInput,
} from '@/components/ui/FormControls';
import { countWords } from '@/lib/guion-yt/processing';
import {
  createPrompt,
  deletePrompt,
  duplicatePrompt,
  ensurePromptLibrarySeeded,
  listPrompts,
  restoreBuiltInPromptFromFactory,
  restorePromptVersion,
  updatePrompt,
} from '@/lib/prompts-library/storage';
import {
  ALL_BUILT_IN_PROMPT_SLUGS,
  type PromptLibraryRecord,
  type PromptVersionSnapshot,
} from '@/lib/prompts-library/types';
import { cn, formatDateTime } from '@/lib/utils';

type ViewMode = 'table' | 'cards';

export function PromptLibraryView() {
  const { notify, navigate } = useApp();

  const [prompts, setPrompts] = React.useState<PromptLibraryRecord[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [search, setSearch] = React.useState('');
  const [categoryFilter, setCategoryFilter] = React.useState('todas');
  const [originFilter, setOriginFilter] = React.useState('todos');
  const [viewMode, setViewMode] = React.useState<ViewMode>('table');

  // Create / Edit modal state
  const [editorOpen, setEditorOpen] = React.useState(false);
  const [editingPrompt, setEditingPrompt] =
    React.useState<PromptLibraryRecord | null>(null);
  const [formName, setFormName] = React.useState('');
  const [formDescription, setFormDescription] = React.useState('');
  const [formCategory, setFormCategory] = React.useState('Guión YT a PDF');
  const [formOrigin, setFormOrigin] = React.useState('');
  const [formVersionLabel, setFormVersionLabel] = React.useState('1.0');
  const [formVersionNote, setFormVersionNote] = React.useState('');
  const [formContent, setFormContent] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  const mdInputRef = React.useRef<HTMLInputElement | null>(null);

  // Version history modal state
  const [historyPrompt, setHistoryPrompt] =
    React.useState<PromptLibraryRecord | null>(null);
  const [selectedSnapshot, setSelectedSnapshot] =
    React.useState<PromptVersionSnapshot | null>(null);
  const [restoringVersion, setRestoringVersion] = React.useState(false);

  // Delete confirmation
  const [deleteTarget, setDeleteTarget] =
    React.useState<PromptLibraryRecord | null>(null);
  const [deleting, setDeleting] = React.useState(false);

  const loadLibrary = React.useCallback(async (showSpinner = false) => {
    if (showSpinner) setLoading(true);
    try {
      const data = await listPrompts();
      setPrompts(data);
    } catch (err) {
      notify({
        tone: 'error',
        title: 'Error al cargar prompts',
        description:
          err instanceof Error
            ? err.message
            : 'No se pudo leer la biblioteca local de prompts.',
      });
    } finally {
      setLoading(false);
    }
  }, [notify]);

  React.useEffect(() => {
    let active = true;
    listPrompts()
      .then((data) => {
        if (active) {
          setPrompts(data);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (active) {
          setLoading(false);
          notify({
            tone: 'error',
            title: 'Error al cargar prompts',
            description:
              err instanceof Error
                ? err.message
                : 'No se pudo leer la biblioteca local de prompts.',
          });
        }
      });
    return () => {
      active = false;
    };
  }, [notify]);

  const categories = React.useMemo(() => {
    const set = new Set<string>();
    for (const p of prompts) {
      if (p.category.trim()) set.add(p.category.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [prompts]);

  const origins = React.useMemo(() => {
    const set = new Set<string>();
    for (const p of prompts) {
      if (p.origin.trim()) set.add(p.origin.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [prompts]);

  const filteredPrompts = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return prompts.filter((p) => {
      if (categoryFilter !== 'todas' && p.category !== categoryFilter) {
        return false;
      }
      if (originFilter !== 'todos' && p.origin !== originFilter) {
        return false;
      }
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        p.origin.toLowerCase().includes(q) ||
        p.content.toLowerCase().includes(q)
      );
    });
  }, [prompts, search, categoryFilter, originFilter]);

  const missingBasePrompts = React.useMemo(() => {
    const slugs = new Set(prompts.map((p) => p.slug));
    return ALL_BUILT_IN_PROMPT_SLUGS.some((slug) => !slugs.has(slug));
  }, [prompts]);

  const openCreateModal = () => {
    setEditingPrompt(null);
    setFormName('');
    setFormDescription('');
    setFormCategory('Personalizado');
    setFormOrigin('Creado manualmente en Biblioteca de prompts');
    setFormVersionLabel('1.0');
    setFormVersionNote('');
    setFormContent('');
    setEditorOpen(true);
  };

  const openEditModal = (item: PromptLibraryRecord) => {
    setEditingPrompt(item);
    setFormName(item.name);
    setFormDescription(item.description);
    setFormCategory(item.category);
    setFormOrigin(item.origin);
    setFormVersionLabel(item.versionLabel);
    setFormVersionNote('');
    setFormContent(item.content);
    setEditorOpen(true);
  };

  const handleSavePrompt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formName.trim() || !formContent.trim()) {
      notify({
        tone: 'warning',
        title: 'Campos obligatorios',
        description: 'El nombre y el texto del prompt son obligatorios.',
      });
      return;
    }

    setSaving(true);
    try {
      if (editingPrompt) {
        await updatePrompt(editingPrompt.id, {
          name: formName,
          description: formDescription,
          category: formCategory,
          origin: formOrigin,
          versionLabel: formVersionLabel,
          versionNote: formVersionNote,
          content: formContent,
        });
        notify({
          tone: 'success',
          title: 'Prompt actualizado',
          description:
            formContent.trim() !== editingPrompt.content
              ? 'Se guardó una nueva versión en el historial.'
              : 'Se actualizaron los metadatos del prompt.',
        });
      } else {
        await createPrompt({
          name: formName,
          description: formDescription,
          category: formCategory,
          origin: formOrigin,
          versionLabel: formVersionLabel,
          content: formContent,
        });
        notify({
          tone: 'success',
          title: 'Prompt creado',
          description: 'El prompt quedó disponible en tu biblioteca.',
        });
      }
      setEditorOpen(false);
      await loadLibrary();
    } catch (err) {
      notify({
        tone: 'error',
        title: 'Error al guardar prompt',
        description: err instanceof Error ? err.message : 'Intenta nuevamente.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDuplicate = async (item: PromptLibraryRecord) => {
    try {
      const copy = await duplicatePrompt(item.id);
      await loadLibrary();
      notify({
        tone: 'success',
        title: 'Prompt duplicado',
        description: `Se creó "${copy.name}".`,
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: 'No se pudo duplicar',
        description: err instanceof Error ? err.message : 'Error inesperado.',
      });
    }
  };

  const handleRestoreBasePrompts = async () => {
    try {
      await ensurePromptLibrarySeeded(true);
      await loadLibrary();
      notify({
        tone: 'success',
        title: 'Prompts base restaurados',
        description:
          'Se recuperaron los prompts predeterminados desde los archivos originales.',
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: 'No se pudieron restaurar',
        description: err instanceof Error ? err.message : 'Error inesperado.',
      });
    }
  };

  const handleRestoreFactorySingle = async (item: PromptLibraryRecord) => {
    setRestoringVersion(true);
    try {
      const updated = await restoreBuiltInPromptFromFactory(item.id);
      setHistoryPrompt(updated);
      setSelectedSnapshot(updated.versions[0] ?? null);
      if (editingPrompt?.id === item.id) {
        setFormContent(updated.content);
        setFormVersionLabel(updated.versionLabel);
      }
      await loadLibrary();
      notify({
        tone: 'success',
        title: 'Prompt original restaurado',
        description: `"${updated.name}" volvió al texto exacto del archivo base.`,
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: 'Error al restaurar',
        description: err instanceof Error ? err.message : 'Error inesperado.',
      });
    } finally {
      setRestoringVersion(false);
    }
  };

  const handleRestoreSnapshot = async () => {
    if (!historyPrompt || !selectedSnapshot) return;
    setRestoringVersion(true);
    try {
      const updated = await restorePromptVersion(
        historyPrompt.id,
        selectedSnapshot.versionNumber
      );
      setHistoryPrompt(updated);
      setSelectedSnapshot(updated.versions[0] ?? null);
      await loadLibrary();
      notify({
        tone: 'success',
        title: 'Versión restaurada',
        description: `Se activó la versión ${selectedSnapshot.versionLabel} como versión actual.`,
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: 'Error al restaurar versión',
        description: err instanceof Error ? err.message : 'Error inesperado.',
      });
    } finally {
      setRestoringVersion(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deletePrompt(deleteTarget.id);
      setDeleteTarget(null);
      await loadLibrary();
      notify({
        tone: 'info',
        title: 'Prompt eliminado',
        description: `"${deleteTarget.name}" fue eliminado de la biblioteca.`,
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: 'No se pudo eliminar',
        description: err instanceof Error ? err.message : 'Error inesperado.',
      });
    } finally {
      setDeleting(false);
    }
  };

  const handleCopyContent = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      notify({
        tone: 'success',
        title: 'Copiado al portapapeles',
        description: label,
      });
    } catch {
      notify({
        tone: 'error',
        title: 'No se pudo copiar',
        description: 'Tu navegador bloqueó el acceso al portapapeles.',
      });
    }
  };

  const handleLoadPromptFile = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      if (!text.trim()) {
        notify({
          tone: 'warning',
          title: 'Archivo vacío',
          description: `"${file.name}" no contiene texto utilizable.`,
        });
        return;
      }
      setFormContent(text);
      if (!formName.trim()) {
        setFormName(file.name.replace(/\.(md|markdown|txt)$/i, ''));
      }
      notify({
        tone: 'success',
        title: 'Archivo cargado',
        description: `Se cargó "${file.name}" en el editor del prompt.`,
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: 'No se pudo leer el archivo',
        description: err instanceof Error ? err.message : 'Error inesperado.',
      });
    }
  };

  return (
    <div>
      <PageHeader
        title="Biblioteca de prompts"
        subtitle="Almacén central de prompts con categoría, origen, historial de versiones, duplicación y edición directa."
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            {missingBasePrompts && (
              <Button variant="secondary" onClick={handleRestoreBasePrompts}>
                <RotateCcw className="w-4 h-4" />
                Restaurar prompts base
              </Button>
            )}
            <Button
              variant="secondary"
              onClick={() => navigate('/prompts-activos')}
            >
              <SlidersHorizontal className="w-4 h-4" />
              Prompts por función
            </Button>
            <Button variant="brand" onClick={openCreateModal}>
              <Plus className="w-4 h-4" />
              Nuevo prompt
            </Button>
          </div>
        }
      />

      <AlertBanner tone="info" className="mb-5">
        Aquí se centralizan todos los prompts del sistema:{' '}
        <strong>Reingeniería persuasiva</strong>, <strong>Script YouTube</strong>,{' '}
        <strong>PDF multifuentes</strong>, <strong>Buscador</strong>,{' '}
        <strong>Extractor de Branding</strong> y{' '}
        <strong>Análisis y Traducción</strong>. Cada cambio o carga de archivo{' '}
        <code>.md</code> guarda una nueva versión en el historial, y en{' '}
        <AppLink
          href="/prompts-activos"
          className="font-medium underline underline-offset-2"
        >
          Prompts por función
        </AppLink>{' '}
        puedes elegir qué prompt y qué versión exacta opera en cada módulo o pieza.
      </AlertBanner>

      {/* Toolbar: Search, Category, Origin & View Switcher */}
      <Card className="mb-5">
        <CardBody className="p-4">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
            <div className="md:col-span-5">
              <FieldLabel htmlFor="prompt-search">Buscar prompt</FieldLabel>
              <div className="relative">
                <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <TextInput
                  id="prompt-search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Nombre, descripción, origen o texto..."
                  className="pl-9"
                />
              </div>
            </div>

            <div className="md:col-span-3">
              <FieldLabel htmlFor="prompt-cat">Categoría</FieldLabel>
              <SelectInput
                id="prompt-cat"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
              >
                <option value="todas">Todas las categorías</option>
                {categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </SelectInput>
            </div>

            <div className="md:col-span-2">
              <FieldLabel htmlFor="prompt-origin">Origen</FieldLabel>
              <SelectInput
                id="prompt-origin"
                value={originFilter}
                onChange={(e) => setOriginFilter(e.target.value)}
              >
                <option value="todos">Todos los orígenes</option>
                {origins.map((org) => (
                  <option key={org} value={org}>
                    {org}
                  </option>
                ))}
              </SelectInput>
            </div>

            <div className="md:col-span-2 flex items-center justify-end">
              <div
                role="group"
                aria-label="Modo de visualización"
                className="inline-flex rounded-[6px] border border-[var(--border)] bg-[var(--surface-secondary)] p-0.5 w-full"
              >
                <button
                  type="button"
                  onClick={() => setViewMode('table')}
                  className={cn(
                    'flex-1 h-9 px-2.5 rounded-[5px] text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer',
                    viewMode === 'table'
                      ? 'bg-[var(--surface)] text-[var(--text)] shadow-xs'
                      : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                  )}
                >
                  <List className="w-3.5 h-3.5" />
                  Registros
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('cards')}
                  className={cn(
                    'flex-1 h-9 px-2.5 rounded-[5px] text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer',
                    viewMode === 'cards'
                      ? 'bg-[var(--surface)] text-[var(--text)] shadow-xs'
                      : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                  )}
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                  Tarjetas
                </button>
              </div>
            </div>
          </div>
        </CardBody>
      </Card>

      {loading ? (
        <Card>
          <CardBody className="py-12 text-center text-sm text-[var(--text-muted)]">
            Cargando biblioteca de prompts…
          </CardBody>
        </Card>
      ) : filteredPrompts.length === 0 ? (
        <EmptyState
          icon={BookText}
          title="No hay prompts que coincidan"
          description="Ajusta la búsqueda o crea un nuevo prompt para empezar a versionar y organizar tus instrucciones."
          action={
            <Button variant="brand" onClick={openCreateModal}>
              <Plus className="w-4 h-4" />
              Crear primer prompt
            </Button>
          }
        />
      ) : viewMode === 'table' ? (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--border)] bg-[var(--surface-secondary)] text-xs font-medium text-[var(--text-muted)]">
                  <th className="py-3 px-4">Nombre y descripción</th>
                  <th className="py-3 px-4 whitespace-nowrap">Categoría</th>
                  <th className="py-3 px-4">Origen</th>
                  <th className="py-3 px-4 whitespace-nowrap text-right">
                    Versión
                  </th>
                  <th className="py-3 px-4 whitespace-nowrap text-right">
                    Palabras
                  </th>
                  <th className="py-3 px-4 whitespace-nowrap text-right">
                    Acciones
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)] text-sm">
                {filteredPrompts.map((item) => (
                  <tr
                    key={item.id}
                    className="hover:bg-[var(--surface-secondary)]/60 transition-colors"
                  >
                    <td className="py-3.5 px-4 max-w-md">
                      <div className="font-medium text-[var(--text)] flex items-center gap-2">
                        <span>{item.name}</span>
                        {item.isBuiltIn && (
                          <span className="text-[11px] font-medium text-[var(--primary)]">
                            · Activo en {item.category}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[var(--text-muted)] mt-0.5 line-clamp-2">
                        {item.description || 'Sin descripción'}
                      </p>
                    </td>
                    <td className="py-3.5 px-4 text-xs text-[var(--text)] whitespace-nowrap">
                      {item.category}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-[var(--text-muted)] max-w-[220px] truncate">
                      {item.origin}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-right tabular-nums whitespace-nowrap text-[var(--text)]">
                      {item.versionLabel} (#{item.versionNumber})
                    </td>
                    <td className="py-3.5 px-4 text-xs text-right tabular-nums whitespace-nowrap text-[var(--text-muted)]">
                      {countWords(item.content).toLocaleString()}
                    </td>
                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => openEditModal(item)}
                          title="Editar prompt"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          Editar
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setHistoryPrompt(item);
                            setSelectedSnapshot(item.versions[0] ?? null);
                          }}
                          title="Ver historial de versiones"
                        >
                          <History className="w-3.5 h-3.5" />
                          Versiones ({item.versions.length})
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => handleDuplicate(item)}
                          title="Duplicar prompt"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setDeleteTarget(item)}
                          title="Eliminar prompt"
                          className="text-[var(--danger)] hover:text-[var(--danger)]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredPrompts.map((item) => (
            <Card key={item.id} className="flex flex-col">
              <CardBody className="p-5 flex-1 flex flex-col justify-between gap-4">
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="text-base font-medium text-[var(--text)]">
                        {item.name}
                      </h3>
                      <p className="text-xs text-[var(--text-muted)] mt-1 tabular-nums">
                        {item.category} · Versión {item.versionLabel} (#
                        {item.versionNumber}) ·{' '}
                        {countWords(item.content).toLocaleString()} palabras
                      </p>
                    </div>
                    {item.isBuiltIn && (
                      <span className="text-xs font-medium text-[var(--primary)] shrink-0">
                        Activo
                      </span>
                    )}
                  </div>

                  <p className="mt-2.5 text-sm text-[var(--text-muted)] leading-relaxed">
                    {item.description || 'Sin descripción.'}
                  </p>

                  <p className="mt-2 text-xs text-[var(--text-muted)]">
                    Origen: <span className="text-[var(--text)]">{item.origin}</span>
                  </p>

                  <pre className="mt-3 p-3 rounded-[6px] bg-[var(--surface-secondary)] border border-[var(--border)] text-xs text-[var(--text-muted)] max-h-28 overflow-hidden whitespace-pre-wrap font-mono-code">
                    {item.content.slice(0, 320)}
                    {item.content.length > 320 ? '…' : ''}
                  </pre>
                </div>

                <div className="pt-3 border-t border-[var(--border)] flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-xs text-[var(--text-muted)] tabular-nums">
                    Actualizado: {formatDateTime(item.updatedAt)}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => openEditModal(item)}
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      Editar
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setHistoryPrompt(item);
                        setSelectedSnapshot(item.versions[0] ?? null);
                      }}
                    >
                      <History className="w-3.5 h-3.5" />
                      {item.versions.length}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => handleDuplicate(item)}
                      title="Duplicar"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setDeleteTarget(item)}
                      title="Eliminar"
                      className="text-[var(--danger)]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </div>
              </CardBody>
            </Card>
          ))}
        </div>
      )}

      {/* Modal Crear / Editar Prompt */}
      {editorOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-4xl max-h-[92vh] flex flex-col rounded-[8px] bg-[var(--surface)] border border-[var(--border)] shadow-xl">
            <div className="px-5 py-4 border-b border-[var(--border)] flex items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-medium text-[var(--text)]">
                  {editingPrompt ? `Editar prompt: ${editingPrompt.name}` : 'Nuevo prompt'}
                </h2>
                {editingPrompt && (
                  <p className="text-xs text-[var(--text-muted)] mt-0.5 tabular-nums">
                    Versión actual: {editingPrompt.versionLabel} (#
                    {editingPrompt.versionNumber}) · Si modificas el texto se
                    creará una nueva versión en el historial.
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="p-1.5 rounded-[6px] text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface-secondary)] cursor-pointer"
                aria-label="Cerrar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={handleSavePrompt}
              className="flex-1 overflow-y-auto p-5 space-y-4"
            >
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <FieldLabel htmlFor="edit-name" required>
                    Nombre del prompt
                  </FieldLabel>
                  <TextInput
                    id="edit-name"
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <FieldLabel htmlFor="edit-cat" required>
                    Categoría
                  </FieldLabel>
                  <TextInput
                    id="edit-cat"
                    value={formCategory}
                    onChange={(e) => setFormCategory(e.target.value)}
                    placeholder="Ej: Reingeniería persuasiva, Script YouTube, Copywriting..."
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="md:col-span-2">
                  <FieldLabel htmlFor="edit-origin">
                    Origen (de dónde salió)
                  </FieldLabel>
                  <TextInput
                    id="edit-origin"
                    value={formOrigin}
                    onChange={(e) => setFormOrigin(e.target.value)}
                    placeholder="Módulo o archivo de procedencia"
                  />
                </div>
                <div>
                  <FieldLabel htmlFor="edit-ver">Etiqueta de versión</FieldLabel>
                  <TextInput
                    id="edit-ver"
                    value={formVersionLabel}
                    onChange={(e) => setFormVersionLabel(e.target.value)}
                    placeholder="2.0"
                  />
                </div>
              </div>

              <div>
                <FieldLabel htmlFor="edit-desc">
                  Descripción (qué hace este prompt)
                </FieldLabel>
                <TextArea
                  id="edit-desc"
                  rows={2}
                  value={formDescription}
                  onChange={(e) => setFormDescription(e.target.value)}
                />
              </div>

              {editingPrompt && (
                <div>
                  <FieldLabel htmlFor="edit-vnote">
                    Nota del cambio de versión (opcional)
                  </FieldLabel>
                  <TextInput
                    id="edit-vnote"
                    value={formVersionNote}
                    onChange={(e) => setFormVersionNote(e.target.value)}
                    placeholder="Ej: Ajuste en regla de encabezados..."
                  />
                </div>
              )}

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <FieldLabel htmlFor="edit-content" required>
                    Contenido completo del prompt
                  </FieldLabel>
                  <div className="flex items-center gap-3 text-xs text-[var(--text-muted)] tabular-nums flex-wrap">
                    <span>
                      {countWords(formContent).toLocaleString()} palabras ·{' '}
                      {formContent.length.toLocaleString()} caracteres
                    </span>
                    <input
                      ref={mdInputRef}
                      type="file"
                      accept=".md,.markdown,.txt"
                      className="hidden"
                      onChange={handleLoadPromptFile}
                    />
                    <button
                      type="button"
                      onClick={() => mdInputRef.current?.click()}
                      className="text-[var(--primary)] hover:underline cursor-pointer inline-flex items-center gap-1"
                    >
                      <Upload className="w-3 h-3" />
                      Cargar .md / .txt
                    </button>
                    {editingPrompt?.isBuiltIn && (
                      <button
                        type="button"
                        onClick={() => handleRestoreFactorySingle(editingPrompt)}
                        className="text-[var(--primary)] hover:underline cursor-pointer inline-flex items-center gap-1"
                      >
                        <RotateCcw className="w-3 h-3" />
                        Restaurar original de fábrica
                      </button>
                    )}
                  </div>
                </div>
                <TextArea
                  id="edit-content"
                  rows={14}
                  value={formContent}
                  onChange={(e) => setFormContent(e.target.value)}
                  className="font-mono-code text-xs leading-relaxed"
                  required
                />
              </div>

              <div className="pt-3 border-t border-[var(--border)] flex items-center justify-between gap-3">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() =>
                    handleCopyContent(formContent, formName || 'Prompt')
                  }
                >
                  <Copy className="w-4 h-4" />
                  Copiar texto
                </Button>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => setEditorOpen(false)}
                    disabled={saving}
                  >
                    Cancelar
                  </Button>
                  <Button type="submit" variant="primary" loading={saving}>
                    {editingPrompt ? 'Guardar cambios' : 'Crear prompt'}
                  </Button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Historial de versiones */}
      {historyPrompt && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-4xl max-h-[90vh] flex flex-col rounded-[8px] bg-[var(--surface)] border border-[var(--border)] shadow-xl">
            <div className="px-5 py-4 border-b border-[var(--border)] flex items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-medium text-[var(--text)]">
                  Historial de versiones — {historyPrompt.name}
                </h2>
                <p className="text-xs text-[var(--text-muted)] mt-0.5 tabular-nums">
                  {historyPrompt.versions.length} versiones registradas
                </p>
              </div>
              <div className="flex items-center gap-2">
                {historyPrompt.isBuiltIn && (
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={restoringVersion}
                    onClick={() => handleRestoreFactorySingle(historyPrompt)}
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Restaurar original de fábrica
                  </Button>
                )}
                <button
                  type="button"
                  onClick={() => setHistoryPrompt(null)}
                  className="p-1.5 rounded-[6px] text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface-secondary)] cursor-pointer"
                  aria-label="Cerrar"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-hidden grid grid-cols-1 md:grid-cols-12">
              <div className="md:col-span-4 border-r border-[var(--border)] overflow-y-auto p-3 space-y-1.5">
                {historyPrompt.versions.map((ver) => {
                  const active =
                    selectedSnapshot?.versionNumber === ver.versionNumber;
                  return (
                    <button
                      key={`${ver.versionNumber}-${ver.savedAt}`}
                      type="button"
                      onClick={() => setSelectedSnapshot(ver)}
                      className={cn(
                        'w-full text-left p-3 rounded-[6px] border transition-colors cursor-pointer',
                        active
                          ? 'bg-[var(--active-bg)] border-[var(--primary)] text-[var(--active-text)]'
                          : 'bg-[var(--surface)] border-[var(--border)] hover:bg-[var(--surface-secondary)]'
                      )}
                    >
                      <div className="flex items-center justify-between text-xs font-medium tabular-nums">
                        <span>
                          {ver.versionLabel} (#{ver.versionNumber})
                        </span>
                        {ver.versionNumber === historyPrompt.versionNumber && (
                          <span className="text-[11px]">Actual</span>
                        )}
                      </div>
                      <p className="text-[11px] opacity-85 mt-1">
                        {formatDateTime(ver.savedAt)}
                      </p>
                      {ver.note && (
                        <p className="text-xs opacity-90 mt-1 line-clamp-2">
                          {ver.note}
                        </p>
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="md:col-span-8 flex flex-col overflow-hidden p-4">
                {selectedSnapshot ? (
                  <>
                    <div className="flex items-center justify-between gap-3 pb-3 border-b border-[var(--border)]">
                      <div className="text-xs text-[var(--text-muted)] tabular-nums">
                        Versión {selectedSnapshot.versionLabel} (#
                        {selectedSnapshot.versionNumber}) ·{' '}
                        {countWords(selectedSnapshot.content).toLocaleString()}{' '}
                        palabras
                      </div>
                      <div className="flex items-center gap-2">
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            handleCopyContent(
                              selectedSnapshot.content,
                              `${historyPrompt.name} v${selectedSnapshot.versionNumber}`
                            )
                          }
                        >
                          <Copy className="w-3.5 h-3.5" />
                          Copiar
                        </Button>
                        {selectedSnapshot.versionNumber !==
                          historyPrompt.versionNumber && (
                          <Button
                            size="sm"
                            variant="primary"
                            loading={restoringVersion}
                            onClick={handleRestoreSnapshot}
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            Restaurar esta versión
                          </Button>
                        )}
                      </div>
                    </div>
                    <pre className="flex-1 overflow-y-auto mt-3 p-3 rounded-[6px] bg-[var(--surface-secondary)] border border-[var(--border)] text-xs font-mono-code whitespace-pre-wrap leading-relaxed text-[var(--text)]">
                      {selectedSnapshot.content}
                    </pre>
                  </>
                ) : (
                  <p className="text-sm text-[var(--text-muted)]">
                    Selecciona una versión para inspeccionar su contenido.
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Eliminar prompt"
        description={
          deleteTarget?.isBuiltIn
            ? `"${deleteTarget.name}" es un prompt utilizado por ${deleteTarget.category}. Si lo eliminas, el módulo usará su respaldo interno o podrás recuperarlo aquí con "Restaurar prompts base".`
            : `¿Seguro que deseas eliminar "${deleteTarget?.name ?? ''}" y todo su historial de versiones?`
        }
        confirmLabel="Eliminar"
        danger
        loading={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
