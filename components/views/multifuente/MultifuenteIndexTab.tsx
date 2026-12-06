'use client';

import * as React from 'react';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  CheckCircle2,
  FileText,
  ListTree,
  Plus,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { useApp } from '@/components/providers/AppProviders';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Button } from '@/components/ui/Button';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import {
  FieldLabel,
  SelectInput,
  TextArea,
  TextInput,
} from '@/components/ui/FormControls';
import { invokeMultifuenteJsonPrompt } from '@/lib/multifuente/client-ai';
import {
  parseUserOutlineToNodes,
  readOutlineFileAsText,
  syncMasterIndexToChapters,
} from '@/lib/multifuente/processing';
import type {
  MultifuenteEditorialStyle,
  MultifuenteIndexNode,
  MultifuenteProject,
} from '@/lib/multifuente/types';
import type { AIProviderConfig } from '@/lib/types/domain';
import { cn, generateId } from '@/lib/utils';

interface RawMasterIndexJson {
  proposedTitle?: string;
  proposedSubtitle?: string;
  editorialAngle?: string;
  nodes?: Array<{
    level?: number;
    title?: string;
    editorialGoal?: string;
    sourceCodes?: string[];
  }>;
}

const EDITORIAL_STYLES: MultifuenteEditorialStyle[] = [
  'Respuesta directa y persuasivo',
  'Didáctico y paso a paso',
  'Ejecutivo y estratégico',
  'Narrativo y práctico',
];

export function MultifuenteIndexTab({
  project,
  activeProvider,
  effectiveModelId,
  onUpdateProject,
  onGoToWriter,
}: {
  project: MultifuenteProject;
  activeProvider: AIProviderConfig | null;
  effectiveModelId: string;
  onUpdateProject: (
    updater: (prev: MultifuenteProject) => MultifuenteProject
  ) => Promise<MultifuenteProject>;
  onGoToWriter: () => void;
}) {
  const { notify } = useApp();
  const outlineFileRef = React.useRef<HTMLInputElement | null>(null);
  const [generating, setGenerating] = React.useState(false);
  const [confirmRegenerateOpen, setConfirmRegenerateOpen] = React.useState(false);
  const [pendingMode, setPendingMode] = React.useState<'auto_from_sources' | 'map_user_outline'>(
    'auto_from_sources'
  );

  const analyzedSources = React.useMemo(
    () => project.sources.filter((s) => Boolean(s.analysis)),
    [project.sources]
  );

  const sourceCodes = React.useMemo(
    () => project.sources.map((s) => s.code),
    [project.sources]
  );

  const runMasterIndexWithAI = async (mode: 'auto_from_sources' | 'map_user_outline') => {
    if (!activeProvider || !effectiveModelId) {
      notify({
        tone: 'warning',
        title: 'Modelo no disponible',
        description: 'Activa y verifica un proveedor de IA en Configuración.',
      });
      return;
    }
    if (analyzedSources.length < 2) {
      notify({
        tone: 'warning',
        title: 'Faltan fuentes analizadas',
        description: 'Analiza al menos 2 fuentes en la Pestaña 1 antes de cruzarlas.',
      });
      return;
    }
    if (mode === 'map_user_outline' && !project.userOutlineDraft.trim()) {
      notify({
        tone: 'warning',
        title: 'Índice propio vacío',
        description: 'Escribe o sube tu archivo de índice (TXT, MD, PDF o DOCX) primero.',
      });
      return;
    }

    setGenerating(true);
    try {
      const compactAnalyses = analyzedSources.map((s) => ({
        code: s.code,
        title: s.analysis?.detectedTitle || s.title,
        mainTopic: s.analysis?.mainTopic,
        executiveSummary: s.analysis?.executiveSummary,
        methodology: s.analysis?.methodology,
        keyTakeaways: s.analysis?.keyTakeaways,
        internalToc: s.analysis?.internalToc,
      }));

      const res = await invokeMultifuenteJsonPrompt<RawMasterIndexJson>({
        functionId: 'multifuente-master-index',
        providerId: activeProvider.id,
        modelId: effectiveModelId,
        apiKey: activeProvider.apiKey,
        vars: {
          index_mode: mode,
          user_outline_text:
            mode === 'map_user_outline' ? project.userOutlineDraft.trim() : '(no aplica)',
          book_topic: project.topic || project.title,
          target_audience: project.targetAudience || 'Emprendedores digitales y lectores del nicho',
          target_pages: project.targetPages || '30 a 45 páginas',
          editorial_style: project.editorialStyle,
          target_language: project.targetLanguage || 'Español',
          sources_count: analyzedSources.length,
          sources_analyses_json: JSON.stringify(compactAnalyses, null, 2),
        },
        userInstructionPrefix:
          mode === 'map_user_outline'
            ? 'Normaliza el índice propio del usuario respetando estrictamente sus capítulos y orden, y mapea qué fuentes F1..FN nutren cada nodo.'
            : 'Crea un Índice Maestro único combinando estratégicamente todas las fuentes analizadas.',
      });

      const rawNodes = Array.isArray(res.data.nodes) ? res.data.nodes : [];
      const mappedNodes: MultifuenteIndexNode[] = rawNodes
        .filter((n) => n && n.title?.trim())
        .map((n, idx) => {
          const level: 1 | 2 | 3 =
            idx === 0 ? 1 : n.level === 2 ? 2 : n.level === 3 ? 3 : 1;
          const validCodes = Array.isArray(n.sourceCodes)
            ? n.sourceCodes.filter((c) => sourceCodes.includes(c))
            : [];
          return {
            id: generateId(),
            order: idx + 1,
            level,
            title: n.title!.trim(),
            editorialGoal: n.editorialGoal?.trim() || '',
            sourceCodes: validCodes.length > 0 ? validCodes : sourceCodes.slice(0, 2),
          };
        });

      if (mappedNodes.length === 0) {
        throw new Error('La IA no devolvió capítulos válidos para el Índice Maestro.');
      }

      await onUpdateProject((prev) => ({
        ...prev,
        title:
          prev.title.trim() && prev.title !== 'Nuevo libro multifuente'
            ? prev.title
            : res.data.proposedTitle?.trim() || prev.title,
        subtitle: prev.subtitle.trim()
          ? prev.subtitle
          : res.data.proposedSubtitle?.trim() || '',
        editorialAngle: res.data.editorialAngle?.trim() || prev.editorialAngle,
        indexNodes: mappedNodes,
        indexApproved: false,
      }));

      notify({
        tone: 'success',
        title:
          mode === 'map_user_outline'
            ? 'Tu índice fue mapeado con las fuentes'
            : 'Índice Maestro generado',
        description: `Se estructuraron ${mappedNodes.length} elementos. Puedes editarlos y aprobarlos antes de redactar.`,
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: 'No se pudo generar el Índice Maestro',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setGenerating(false);
    }
  };

  const handleRequestGenerate = (mode: 'auto_from_sources' | 'map_user_outline') => {
    if (project.indexNodes.length > 0) {
      setPendingMode(mode);
      setConfirmRegenerateOpen(true);
      return;
    }
    void runMasterIndexWithAI(mode);
  };

  const handleUploadUserOutline = async (file: File) => {
    try {
      const text = await readOutlineFileAsText(file);
      await onUpdateProject((prev) => ({
        ...prev,
        indexBuildMode: 'user_outline',
        userOutlineDraft: text,
        userOutlineFileName: file.name,
      }));
      notify({
        tone: 'success',
        title: 'Archivo de índice cargado',
        description: `${file.name} listo. Elige "Importar directo" o "Mapear fuentes con IA".`,
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: 'No se pudo leer el archivo de índice',
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const handleDirectImportUserOutline = async () => {
    if (!project.userOutlineDraft.trim()) {
      notify({
        tone: 'warning',
        title: 'Escribe o sube tu índice primero',
      });
      return;
    }
    const parsed = parseUserOutlineToNodes(project.userOutlineDraft, sourceCodes);
    if (parsed.length === 0) {
      notify({
        tone: 'warning',
        title: 'No se detectaron líneas válidas en tu índice',
      });
      return;
    }
    await onUpdateProject((prev) => ({
      ...prev,
      indexNodes: parsed,
      indexApproved: false,
    }));
    notify({
      tone: 'success',
      title: 'Índice propio importado al editor',
      description: `Se cargaron ${parsed.length} nodos respetando tu estructura exacta.`,
    });
  };

  const updateNode = (nodeId: string, patch: Partial<MultifuenteIndexNode>) => {
    void onUpdateProject((prev) => ({
      ...prev,
      indexApproved: false,
      indexNodes: prev.indexNodes.map((n) => (n.id === nodeId ? { ...n, ...patch } : n)),
    }));
  };

  const toggleNodeSource = (nodeId: string, code: string) => {
    void onUpdateProject((prev) => ({
      ...prev,
      indexApproved: false,
      indexNodes: prev.indexNodes.map((n) => {
        if (n.id !== nodeId) return n;
        const exists = n.sourceCodes.includes(code);
        const nextCodes = exists
          ? n.sourceCodes.filter((c) => c !== code)
          : [...n.sourceCodes, code];
        return { ...n, sourceCodes: nextCodes };
      }),
    }));
  };

  const moveNode = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= project.indexNodes.length) return;
    const copy = [...project.indexNodes];
    const [removed] = copy.splice(index, 1);
    copy.splice(target, 0, removed);
    const reordered = copy.map((n, idx) => ({ ...n, order: idx + 1 }));
    void onUpdateProject((prev) => ({
      ...prev,
      indexApproved: false,
      indexNodes: reordered,
    }));
  };

  const insertChildAfter = (index: number, level: 2 | 3) => {
    const parent = project.indexNodes[index];
    const newNode: MultifuenteIndexNode = {
      id: generateId(),
      order: index + 2,
      level,
      title: level === 2 ? 'Nuevo subtítulo' : 'Nuevo sub-subtítulo',
      editorialGoal: '',
      sourceCodes: [...(parent?.sourceCodes ?? sourceCodes.slice(0, 2))],
    };
    const copy = [...project.indexNodes];
    copy.splice(index + 1, 0, newNode);
    void onUpdateProject((prev) => ({
      ...prev,
      indexApproved: false,
      indexNodes: copy.map((n, idx) => ({ ...n, order: idx + 1 })),
    }));
  };

  const addChapterAtEnd = () => {
    const chCount = project.indexNodes.filter((n) => n.level === 1).length + 1;
    const newNode: MultifuenteIndexNode = {
      id: generateId(),
      order: project.indexNodes.length + 1,
      level: 1,
      title: `Capítulo ${chCount}: Nuevo capítulo`,
      editorialGoal: '',
      sourceCodes: sourceCodes.slice(0, 2),
    };
    void onUpdateProject((prev) => ({
      ...prev,
      indexApproved: false,
      indexNodes: [...prev.indexNodes, newNode],
    }));
  };

  const removeNode = (nodeId: string) => {
    const filtered = project.indexNodes
      .filter((n) => n.id !== nodeId)
      .map((n, idx) => ({ ...n, order: idx + 1 }));
    void onUpdateProject((prev) => ({
      ...prev,
      indexApproved: false,
      indexNodes: filtered,
    }));
  };

  const handleApproveAndGo = async () => {
    const hasChapter = project.indexNodes.some((n) => n.level === 1);
    if (!hasChapter) {
      notify({
        tone: 'warning',
        title: 'Se requiere al menos un capítulo (H1)',
      });
      return;
    }

    const syncResult = syncMasterIndexToChapters(project);
    await onUpdateProject((prev) => ({
      ...prev,
      indexApproved: true,
      indexApprovedAt: new Date().toISOString(),
      chapters: syncResult.chapters,
    }));

    if (syncResult.preservedCount > 0 || syncResult.updatedCount > 0) {
      notify({
        tone: 'success',
        title: 'Índice definitivo sincronizado',
        description: `${syncResult.preservedCount} capítulos sin cambios conservados · ${syncResult.updatedCount} marcados para actualizar · ${syncResult.addedCount} nuevos.`,
      });
    } else {
      notify({
        tone: 'success',
        title: 'Índice definitivo aprobado',
        description: 'Ya puedes redactar capítulo por capítulo en la Pestaña 3.',
      });
    }
    onGoToWriter();
  };

  const h1Count = project.indexNodes.filter((n) => n.level === 1).length;
  const h2Count = project.indexNodes.filter((n) => n.level === 2).length;
  const h3Count = project.indexNodes.filter((n) => n.level === 3).length;

  return (
    <div className="space-y-5">
      {/* Configuración editorial del libro nuevo */}
      <Card>
        <CardHeader>
          <div>
            <h2 className="text-base font-medium text-[var(--text)]">
              Identidad editorial del nuevo libro o reporte
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Define el enfoque general o deja que el Camino A proponga título y subtítulo desde tus fuentes.
            </p>
          </div>
        </CardHeader>
        <CardBody className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <FieldLabel htmlFor="mf-title">Título del libro / reporte</FieldLabel>
              <TextInput
                id="mf-title"
                value={project.title}
                onChange={(e) =>
                  void onUpdateProject((prev) => ({ ...prev, title: e.target.value }))
                }
                placeholder="Ej. El Sistema Completo de Conversión Digital"
              />
            </div>
            <div>
              <FieldLabel htmlFor="mf-subtitle">Subtítulo comercial</FieldLabel>
              <TextInput
                id="mf-subtitle"
                value={project.subtitle}
                onChange={(e) =>
                  void onUpdateProject((prev) => ({ ...prev, subtitle: e.target.value }))
                }
                placeholder="Promesa específica y audiencia"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div className="md:col-span-2">
              <FieldLabel htmlFor="mf-topic">Tema y objetivo central</FieldLabel>
              <TextInput
                id="mf-topic"
                value={project.topic}
                onChange={(e) =>
                  void onUpdateProject((prev) => ({ ...prev, topic: e.target.value }))
                }
                placeholder="Qué aprende y logra el lector al terminar este documento"
              />
            </div>
            <div>
              <FieldLabel htmlFor="mf-pages">Extensión objetivo</FieldLabel>
              <TextInput
                id="mf-pages"
                value={project.targetPages}
                onChange={(e) =>
                  void onUpdateProject((prev) => ({ ...prev, targetPages: e.target.value }))
                }
                placeholder="Ej. 30 a 45 páginas"
              />
            </div>
            <div>
              <FieldLabel htmlFor="mf-style">Estilo editorial</FieldLabel>
              <SelectInput
                id="mf-style"
                value={project.editorialStyle}
                onChange={(e) =>
                  void onUpdateProject((prev) => ({
                    ...prev,
                    editorialStyle: e.target.value as MultifuenteEditorialStyle,
                  }))
                }
              >
                {EDITORIAL_STYLES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </SelectInput>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <FieldLabel htmlFor="mf-audience">Audiencia objetivo</FieldLabel>
              <TextInput
                id="mf-audience"
                value={project.targetAudience}
                onChange={(e) =>
                  void onUpdateProject((prev) => ({
                    ...prev,
                    targetAudience: e.target.value,
                  }))
                }
                placeholder="Emprendedores, consultores, creadores..."
              />
            </div>
            <div>
              <FieldLabel htmlFor="mf-lang">Idioma del documento final</FieldLabel>
              <TextInput
                id="mf-lang"
                value={project.targetLanguage}
                onChange={(e) =>
                  void onUpdateProject((prev) => ({
                    ...prev,
                    targetLanguage: e.target.value,
                  }))
                }
                placeholder="Español latinoamericano"
              />
            </div>
          </div>
        </CardBody>
      </Card>

      {/* Selector de 2 Caminos */}
      <Card>
        <CardHeader>
          <div>
            <h2 className="text-base font-medium text-[var(--text)]">
              Construir Índice Maestro (2 caminos)
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Genera un índice nuevo combinando todas las fuentes o carga tu propio esquema en TXT, MD, PDF o texto libre.
            </p>
          </div>
          <div className="flex items-center gap-1 p-1 rounded-[6px] bg-[var(--surface-secondary)] border border-[var(--border)]">
            <button
              type="button"
              onClick={() =>
                void onUpdateProject((prev) => ({
                  ...prev,
                  indexBuildMode: 'auto_from_sources',
                }))
              }
              className={cn(
                'px-3 py-1.5 text-xs font-medium rounded-[4px] transition-colors cursor-pointer whitespace-nowrap',
                project.indexBuildMode === 'auto_from_sources'
                  ? 'bg-[var(--surface)] text-[var(--text)] shadow-sm'
                  : 'text-[var(--text-muted)] hover:text-[var(--text)]'
              )}
            >
              Camino A · Generar con IA
            </button>
            <button
              type="button"
              onClick={() =>
                void onUpdateProject((prev) => ({
                  ...prev,
                  indexBuildMode: 'user_outline',
                }))
              }
              className={cn(
                'px-3 py-1.5 text-xs font-medium rounded-[4px] transition-colors cursor-pointer whitespace-nowrap',
                project.indexBuildMode === 'user_outline'
                  ? 'bg-[var(--surface)] text-[var(--text)] shadow-sm'
                  : 'text-[var(--text-muted)] hover:text-[var(--text)]'
              )}
            >
              Camino B · Usar mi propio índice
            </button>
          </div>
        </CardHeader>

        <CardBody className="space-y-4">
          {project.indexBuildMode === 'auto_from_sources' ? (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="text-xs text-[var(--text-muted)] leading-relaxed">
                Cruza las <strong className="text-[var(--text)]">{analyzedSources.length} fuentes analizadas</strong> como editor estratégico y propone un Índice Maestro con capítulos (`H1`), subtítulos (`H2`), sub-subtítulos (`H3`) y fuentes sugeridas para cada sección.
              </div>
              <Button
                variant="primary"
                loading={generating}
                disabled={analyzedSources.length < 2 || !activeProvider || !effectiveModelId}
                onClick={() => handleRequestGenerate('auto_from_sources')}
              >
                <Sparkles className="w-4 h-4" />
                {project.indexNodes.length > 0 ? 'Regenerar índice único' : 'Crear índice único con IA'}
              </Button>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <FieldLabel htmlFor="mf-user-outline">
                  Pega o escribe tu índice (capítulos, partes, # H1, ## H2, ### H3 o lista)
                </FieldLabel>
                <div className="flex items-center gap-2">
                  <input
                    ref={outlineFileRef}
                    type="file"
                    accept=".txt,.md,.markdown,.pdf,.docx"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) {
                        void handleUploadUserOutline(f);
                        e.target.value = '';
                      }
                    }}
                  />
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => outlineFileRef.current?.click()}
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Subir TXT / MD / PDF / DOCX
                  </Button>
                </div>
              </div>

              {project.userOutlineFileName && (
                <p className="text-xs text-[var(--text-muted)] flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-[var(--primary)]" />
                  <span>Archivo cargado: {project.userOutlineFileName}</span>
                </p>
              )}

              <TextArea
                id="mf-user-outline"
                rows={7}
                value={project.userOutlineDraft}
                onChange={(e) =>
                  void onUpdateProject((prev) => ({
                    ...prev,
                    userOutlineDraft: e.target.value,
                  }))
                }
                placeholder={`Ejemplo:\n# Capítulo 1: El problema oculto\n## Por qué fallan los métodos tradicionales\n## Los 3 pilares del nuevo enfoque\n### Diagnóstico rápido\n# Capítulo 2: El sistema paso a paso`}
                className="font-mono-code text-xs"
              />

              <div className="flex flex-wrap items-center justify-end gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={!project.userOutlineDraft.trim()}
                  onClick={() => void handleDirectImportUserOutline()}
                >
                  <ListTree className="w-3.5 h-3.5" />
                  Importar directo al editor
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  loading={generating}
                  disabled={
                    !project.userOutlineDraft.trim() ||
                    analyzedSources.length < 2 ||
                    !activeProvider ||
                    !effectiveModelId
                  }
                  onClick={() => handleRequestGenerate('map_user_outline')}
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Mapear fuentes con IA (sin cambiar tu índice)
                </Button>
              </div>
            </div>
          )}

          {project.editorialAngle && (
            <div className="pt-3 border-t border-[var(--border)] text-xs text-[var(--text-muted)]">
              <strong className="text-[var(--text)]">Ángulo editorial:</strong>{' '}
              {project.editorialAngle}
            </div>
          )}
        </CardBody>
      </Card>

      {/* Editor interactivo del Índice Maestro */}
      <Card>
        <CardHeader>
          <div>
            <h2 className="text-base font-medium text-[var(--text)]">
              Editor interactivo de Índice Maestro
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5 tabular-nums">
              {h1Count} {h1Count === 1 ? 'capítulo (H1)' : 'capítulos (H1)'} · {h2Count} subtítulos (H2) · {h3Count} sub-subtítulos (H3)
            </p>
          </div>
          <Button size="sm" variant="secondary" onClick={addChapterAtEnd}>
            <Plus className="w-4 h-4" />
            Agregar capítulo (H1)
          </Button>
        </CardHeader>

        <CardBody className="space-y-2.5">
          {project.indexNodes.length === 0 ? (
            <div className="py-10 text-center text-sm text-[var(--text-muted)]">
              Genera un índice automático con IA arriba, sube o pega tu propio índice, o agrega capítulos manualmente.
            </div>
          ) : (
            project.indexNodes.map((node, idx) => (
              <div
                key={node.id}
                className={cn(
                  'rounded-[6px] border border-[var(--border)] bg-[var(--surface)] p-3 transition-colors',
                  node.level === 2 && 'ml-6 bg-[var(--surface-secondary)]/45',
                  node.level === 3 && 'ml-12 bg-[var(--surface-secondary)]/80'
                )}
              >
                <div className="flex flex-col lg:flex-row lg:items-center gap-2.5">
                  <div className="flex items-center gap-2 shrink-0">
                    <select
                      aria-label="Nivel jerárquico"
                      value={node.level}
                      onChange={(e) =>
                        updateNode(node.id, {
                          level: Number(e.target.value) as 1 | 2 | 3,
                        })
                      }
                      className="h-8 px-2 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] text-xs font-semibold text-[var(--text)]"
                    >
                      <option value={1}>H1 Capítulo</option>
                      <option value={2}>H2 Subtítulo</option>
                      <option value={3}>H3 Sub-subtítulo</option>
                    </select>
                  </div>

                  <TextInput
                    value={node.title}
                    onChange={(e) => updateNode(node.id, { title: e.target.value })}
                    className={cn(
                      'h-8 flex-1',
                      node.level === 1 && 'font-semibold text-[var(--text)]'
                    )}
                    placeholder="Título de la sección"
                  />

                  <div className="flex items-center gap-1 shrink-0 flex-wrap">
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={idx === 0}
                      title="Subir"
                      aria-label="Subir"
                      onClick={() => moveNode(idx, -1)}
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={idx === project.indexNodes.length - 1}
                      title="Bajar"
                      aria-label="Bajar"
                      onClick={() => moveNode(idx, 1)}
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </Button>
                    {node.level === 1 && (
                      <Button
                        size="sm"
                        variant="ghost"
                        title="Agregar subtítulo H2 debajo"
                        onClick={() => insertChildAfter(idx, 2)}
                      >
                        + H2
                      </Button>
                    )}
                    {node.level <= 2 && (
                      <Button
                        size="sm"
                        variant="ghost"
                        title="Agregar sub-subtítulo H3 debajo"
                        onClick={() => insertChildAfter(idx, 3)}
                      >
                        + H3
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label="Eliminar elemento"
                      onClick={() => removeNode(node.id)}
                    >
                      <Trash2 className="w-3.5 h-3.5 text-[var(--danger)]" />
                    </Button>
                  </div>
                </div>

                <div className="mt-2 flex flex-col md:flex-row md:items-center justify-between gap-2">
                  <input
                    type="text"
                    value={node.editorialGoal}
                    onChange={(e) =>
                      updateNode(node.id, { editorialGoal: e.target.value })
                    }
                    placeholder="Enfoque u objetivo editorial breve de este apartado (opcional)…"
                    className="flex-1 bg-transparent text-xs text-[var(--text-muted)] focus:text-[var(--text)] focus:outline-none border-b border-transparent focus:border-[var(--border)] py-0.5"
                  />

                  {sourceCodes.length > 0 && (
                    <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                      <span className="text-[11px] text-[var(--text-muted)]">Fuentes:</span>
                      {sourceCodes.map((code) => {
                        const selected = node.sourceCodes.includes(code);
                        return (
                          <button
                            key={code}
                            type="button"
                            onClick={() => toggleNodeSource(node.id, code)}
                            className={cn(
                              'px-2 py-0.5 rounded-[4px] text-[11px] font-medium border transition-colors cursor-pointer',
                              selected
                                ? 'border-[var(--primary)] bg-[var(--active-bg)] text-[var(--active-text)]'
                                : 'border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]'
                            )}
                          >
                            {code}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            ))
          )}

          {project.indexNodes.length > 0 && (
            <div className="pt-4 mt-3 border-t border-[var(--border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-xs text-[var(--text-muted)] flex items-center gap-1.5">
                {project.indexApproved ? (
                  <>
                    <CheckCircle2 className="w-4 h-4 text-[var(--success-text)]" />
                    <span>
                      Índice aprobado. Si realizas cambios nuevos aquí, al pulsar el botón se actualizarán solo los capítulos nuevos o modificados.
                    </span>
                  </>
                ) : (
                  <span>
                    Revisa el orden y las fuentes asignadas. Al aprobar se prepararán los capítulos para redacción.
                  </span>
                )}
              </div>

              <Button variant="brand" onClick={() => void handleApproveAndGo()}>
                <span>
                  {project.indexApproved
                    ? 'Sincronizar cambios e ir a Redacción'
                    : 'Aprobar índice definitivo y redactar'}
                </span>
                <ArrowRight className="w-4 h-4" />
              </Button>
            </div>
          )}
        </CardBody>
      </Card>

      {project.indexNodes.length === 0 && (
        <AlertBanner tone="info">
          Puedes elegir el Camino A para que la IA cruce todas tus fuentes y arme el índice, o el Camino B para subir o escribir exactamente los capítulos que ya tienes pensados.
        </AlertBanner>
      )}

      <ConfirmModal
        open={confirmRegenerateOpen}
        title="¿Reemplazar el índice actual?"
        description="Ya tienes elementos en el editor del Índice Maestro. Generar una nueva propuesta reemplazará la lista actual."
        confirmLabel="Sí, generar índice"
        onCancel={() => setConfirmRegenerateOpen(false)}
        onConfirm={() => {
          setConfirmRegenerateOpen(false);
          void runMasterIndexWithAI(pendingMode);
        }}
      />
    </div>
  );
}
