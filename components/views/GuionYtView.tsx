'use client';

import * as React from 'react';
import {
  ArrowLeft,
  BookText,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  Database,
  Download,
  Eye,
  FilePenLine,
  FileText,
  History,
  Loader2,
  Pencil,
  Play,
  RotateCcw,
  Sparkles,
  Square,
  Terminal,
  Trash2,
  Upload,
} from 'lucide-react';
import { MarkdownDocumentPreview } from '@/components/guion-yt/MarkdownDocumentPreview';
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
import {
  flattenReadyModels,
  getReadyTextProviders,
} from '@/lib/ai/provider-filters';
import {
  DEFAULT_GUION_YT_MODULE_TITLE,
  getChunkBudgetForModel,
  loadGuionYtModuleTitle,
  saveGuionYtModuleTitle,
} from '@/lib/guion-yt/config';
import {
  buildGuionYtFileName,
  downloadBlobFile,
  downloadTextFile,
  exportMarkdownToPdf,
  markdownToCleanPlainText,
} from '@/lib/guion-yt/export';
import {
  buildFormatterUserMessage,
  buildPersuaderUserMessage,
  buildRefinerUserMessage,
  countChars,
  countWords,
  detectTimestamps,
  readTranscriptUploadFile,
  rebuildUnifiedTocForMultiBlock,
  splitOnDocumentEnd,
  splitOnObservations,
  splitTranscriptIntoNaturalBlocks,
  validatePersuaderOutput,
} from '@/lib/guion-yt/processing';
import {
  deleteGuionYtDocument,
  listGuionYtDocuments,
  saveGuionYtDocument,
} from '@/lib/guion-yt/storage';
import type {
  GuionYtDocumentRecord,
  GuionYtParameters,
  InterventionLevel,
  PersuaderValidationReport,
  PreserveStructureMode,
  RefinementIntensity,
  SubrayadoMode,
  TargetLanguageOption,
  TimestampsMode,
} from '@/lib/guion-yt/types';
import { resolvePromptForFunction } from '@/lib/prompts-library/function-bindings';
import { getCachedSnapshot, getRepository } from '@/lib/repositories';
import type { AIProviderConfig, ProviderId } from '@/lib/types/domain';
import {
  cn,
  formatDateTime,
  generateId,
  parseJsonResponseSafely,
} from '@/lib/utils';

type ActiveTab = 'formatter' | 'persuader' | 'documentos';

const DEFAULT_PARAMS: GuionYtParameters = {
  interventionLevel: 2,
  timestampsMode: 'conservar',
  refineAfter: true,
  refinementIntensity: 'suave',
  preserveStructure: 'automatico',
  targetLanguage: 'Español latinoamericano',
  customLanguage: '',
  subrayado: 'no',
};

const INTERVENTION_HINTS: Record<InterventionLevel, string> = {
  1: 'Mínima: corrige errores evidentes y signos manteniendo el fraseo original.',
  2: 'Predeterminado: limpia muletillas, ordena párrafos y añade encabezados claros.',
  3: 'Mayor organización editorial conservando intactas todas las ideas y datos.',
};

interface AiStepResponse {
  text: string;
  finishReason: string;
  truncated: boolean;
  tokensIn: number;
  tokensOut: number;
  requestedModelId: string;
  usedModelId: string;
  fallbackTriggered: boolean;
  fallbackReason?: string;
}

interface FailedChunkState {
  stage: 'formatter' | 'refiner' | 'persuader';
  blocks: string[];
  failedIndex: number;
  completedBodies: string[];
  completedNotes: string[];
  errorMessage: string;
  formatterBaseBody?: string;
  formatterBaseNote?: string;
}

export function GuionYtView() {
  const { notify, geminiEnvConfigured } = useApp();

  // Editable module name
  const [moduleTitle, setModuleTitle] = React.useState(
    DEFAULT_GUION_YT_MODULE_TITLE
  );
  const [editingModuleTitle, setEditingModuleTitle] = React.useState(false);
  const [moduleTitleDraft, setModuleTitleDraft] = React.useState(
    DEFAULT_GUION_YT_MODULE_TITLE
  );

  // Navigation tabs
  const [activeTab, setActiveTab] = React.useState<ActiveTab>('formatter');

  // Providers / verified active models
  const [providers, setProviders] = React.useState<AIProviderConfig[]>(
    () => getCachedSnapshot().providers ?? []
  );
  const [selectedProviderId, setSelectedProviderId] = React.useState<
    ProviderId | ''
  >('');
  const [selectedModelId, setSelectedModelId] = React.useState<string>('');

  // Active document state
  const [activeDocId, setActiveDocId] = React.useState<string | null>(null);
  const [docTitle, setDocTitle] = React.useState('');
  const [sourceFileName, setSourceFileName] = React.useState<string | undefined>(
    undefined
  );
  const [sourceFileType, setSourceFileType] = React.useState<
    GuionYtDocumentRecord['sourceFileType']
  >('pasted');
  const [loadStatusText, setLoadStatusText] = React.useState<string | null>(
    null
  );
  const [rawTranscript, setRawTranscript] = React.useState('');

  // Parameters
  const [params, setParams] = React.useState<GuionYtParameters>(DEFAULT_PARAMS);

  // Outputs Tab 1
  const [formatterOutput, setFormatterOutput] = React.useState('');
  const [formatterNote, setFormatterNote] = React.useState('');
  const [formatterRawOutput, setFormatterRawOutput] = React.useState('');
  const [refinerOutput, setRefinerOutput] = React.useState('');
  const [refinerNote, setRefinerNote] = React.useState('');
  const [refinerRawOutput, setRefinerRawOutput] = React.useState('');
  const [tab1ViewStage, setTab1ViewStage] = React.useState<'setup' | 'result'>(
    'setup'
  );
  const [tab1ViewingStep, setTab1ViewingStep] = React.useState<
    'final' | 'formatter' | 'raw'
  >('final');
  const [tab1PreviewMode, setTab1PreviewMode] = React.useState<
    'rendered' | 'edit'
  >('rendered');
  const [showFormatterNote, setShowFormatterNote] = React.useState(true);
  const [showRefinerNote, setShowRefinerNote] = React.useState(true);
  const [tab1Warnings, setTab1Warnings] = React.useState<string[]>([]);

  // Outputs Tab 2 (Persuader)
  const [persuaderInput, setPersuaderInput] = React.useState('');
  const [persuaderOutput, setPersuaderOutput] = React.useState('');
  const [persuaderObservations, setPersuaderObservations] = React.useState('');
  const [tab2ViewingVersion, setTab2ViewingVersion] = React.useState<
    'persuasive' | 'editorial'
  >('persuasive');
  const [tab2PreviewMode, setTab2PreviewMode] = React.useState<
    'rendered' | 'edit'
  >('rendered');
  const [showPersuaderObs, setShowPersuaderObs] = React.useState(false);
  const [tab2Warnings, setTab2Warnings] = React.useState<string[]>([]);
  const [persuaderValidation, setPersuaderValidation] =
    React.useState<PersuaderValidationReport | null>(null);

  // Processing state
  const [isRunning, setIsRunning] = React.useState(false);
  const [progressLabel, setProgressLabel] = React.useState('');
  const [errorBanner, setErrorBanner] = React.useState<string | null>(null);
  const [canRetryStep2Only, setCanRetryStep2Only] = React.useState(false);
  const [failedChunk, setFailedChunk] = React.useState<FailedChunkState | null>(
    null
  );
  const [exportingPdf, setExportingPdf] = React.useState(false);

  // Drag & drop state
  const [isDraggingTab1, setIsDraggingTab1] = React.useState(false);
  const [isDraggingTab2, setIsDraggingTab2] = React.useState(false);
  const fileInputRef1 = React.useRef<HTMLInputElement | null>(null);
  const fileInputRef2 = React.useRef<HTMLInputElement | null>(null);
  const abortControllerRef = React.useRef<AbortController | null>(null);

  // History (Tab 3)
  const [savedDocs, setSavedDocs] = React.useState<GuionYtDocumentRecord[]>([]);
  const [deleteTarget, setDeleteTarget] =
    React.useState<GuionYtDocumentRecord | null>(null);
  const [deletingDoc, setDeletingDoc] = React.useState(false);

  const refreshSavedDocs = React.useCallback(async () => {
    try {
      const list = await listGuionYtDocuments();
      setSavedDocs(list);
    } catch {
      // ignore initial read error
    }
  }, []);

  React.useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (!active) return;
      const loadedTitle = loadGuionYtModuleTitle();
      setModuleTitle(loadedTitle);
      setModuleTitleDraft(loadedTitle);
    });

    listGuionYtDocuments()
      .then((list) => {
        if (active) setSavedDocs(list);
      })
      .catch(() => {});

    getRepository()
      .listProviders()
      .then((list) => {
        if (active) setProviders(list);
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, []);

  const readyProviders = React.useMemo(
    () => getReadyTextProviders(providers),
    [providers]
  );

  const readyModelEntries = React.useMemo(
    () => flattenReadyModels(providers),
    [providers]
  );

  const effectiveSelection = React.useMemo(() => {
    if (readyModelEntries.length === 0) {
      return { providerId: '' as ProviderId | '', modelId: '' };
    }
    const valid = readyModelEntries.find(
      (e) =>
        e.provider.id === selectedProviderId && e.model.id === selectedModelId
    );
    if (valid) {
      return { providerId: valid.provider.id, modelId: valid.model.id };
    }
    const first = readyModelEntries[0];
    return { providerId: first.provider.id, modelId: first.model.id };
  }, [readyModelEntries, selectedProviderId, selectedModelId]);

  const effectiveProviderId = effectiveSelection.providerId;
  const effectiveModelId = effectiveSelection.modelId;

  const activeProvider = React.useMemo(
    () => readyProviders.find((p) => p.id === effectiveProviderId),
    [readyProviders, effectiveProviderId]
  );

  const activeProviderModels = React.useMemo(
    () =>
      activeProvider
        ? activeProvider.models.filter((m) => m.enabled !== false)
        : [],
    [activeProvider]
  );

  const hasSelectedModelKey = React.useMemo(() => {
    if (!activeProvider || !effectiveModelId) return false;
    if (activeProvider.id === 'gemini') {
      return Boolean(activeProvider.apiKey?.trim() || geminiEnvConfigured);
    }
    return Boolean(activeProvider.apiKey?.trim());
  }, [activeProvider, effectiveModelId, geminiEnvConfigured]);

  const modelReadyToRun = Boolean(
    activeProvider && effectiveModelId && hasSelectedModelKey
  );

  const rawWordCount = React.useMemo(
    () => countWords(rawTranscript),
    [rawTranscript]
  );
  const rawCharCount = React.useMemo(
    () => countChars(rawTranscript),
    [rawTranscript]
  );
  const rawHasTimestamps = React.useMemo(
    () => detectTimestamps(rawTranscript),
    [rawTranscript]
  );

  const chunkBudget = React.useMemo(
    () => getChunkBudgetForModel(effectiveProviderId, effectiveModelId),
    [effectiveProviderId, effectiveModelId]
  );

  const plannedTab1BlocksCount = React.useMemo(() => {
    if (!rawTranscript.trim()) return 0;
    return splitTranscriptIntoNaturalBlocks(
      rawTranscript,
      chunkBudget.safeMaxWords,
      chunkBudget.safeMaxChars
    ).length;
  }, [rawTranscript, chunkBudget]);

  const plannedTab2BlocksCount = React.useMemo(() => {
    if (!persuaderInput.trim()) return 0;
    return splitTranscriptIntoNaturalBlocks(
      persuaderInput,
      chunkBudget.safeMaxWords,
      chunkBudget.safeMaxChars
    ).length;
  }, [persuaderInput, chunkBudget]);

  const effectiveEditorialBody = React.useMemo(() => {
    if (refinerOutput.trim()) return refinerOutput;
    return formatterOutput;
  }, [refinerOutput, formatterOutput]);

  const tab1DisplayedBody =
    tab1ViewingStep === 'formatter' && formatterOutput.trim()
      ? formatterOutput
      : effectiveEditorialBody;

  const setTab1DisplayedBody = (nextVal: string) => {
    if (tab1ViewingStep === 'formatter' || !refinerOutput.trim()) {
      setFormatterOutput(nextVal);
    } else {
      setRefinerOutput(nextVal);
    }
  };

  const persistCurrentRecord = React.useCallback(
    async (override?: Partial<GuionYtDocumentRecord>) => {
      const now = new Date().toISOString();
      const id = override?.id ?? activeDocId ?? generateId();
      const existing = savedDocs.find((d) => d.id === id);

      const record: GuionYtDocumentRecord = {
        id,
        title:
          (override?.title ?? docTitle).trim() ||
          sourceFileName?.replace(/\.[^.]+$/, '') ||
          `Guión ${new Date().toLocaleDateString('es-ES')}`,
        sourceFileName: override?.sourceFileName ?? sourceFileName,
        sourceFileType: override?.sourceFileType ?? sourceFileType,
        hasTimestamps: override?.hasTimestamps ?? rawHasTimestamps,
        providerId:
          override?.providerId ??
          (effectiveProviderId ? effectiveProviderId : undefined),
        modelId: override?.modelId ?? (effectiveModelId || undefined),
        parameters: override?.parameters ?? params,
        rawTranscript: override?.rawTranscript ?? rawTranscript,
        formatterOutput: override?.formatterOutput ?? formatterOutput,
        formatterNote: override?.formatterNote ?? formatterNote,
        formatterRawOutput:
          override?.formatterRawOutput ?? (formatterRawOutput || existing?.formatterRawOutput),
        refinerOutput: override?.refinerOutput ?? refinerOutput,
        refinerNote: override?.refinerNote ?? refinerNote,
        refinerRawOutput:
          override?.refinerRawOutput ?? (refinerRawOutput || existing?.refinerRawOutput),
        persuaderInput: override?.persuaderInput ?? persuaderInput,
        persuaderOutput: override?.persuaderOutput ?? persuaderOutput,
        persuaderObservations:
          override?.persuaderObservations ?? persuaderObservations,
        persuaderRawOutput:
          override?.persuaderRawOutput ?? existing?.persuaderRawOutput,
        executionStatus: override?.executionStatus ?? existing?.executionStatus ?? 'completed',
        lastRunPromptName: override?.lastRunPromptName ?? existing?.lastRunPromptName,
        lastRunSummary: override?.lastRunSummary ?? existing?.lastRunSummary,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };

      const saved = await saveGuionYtDocument(record);
      setActiveDocId(saved.id);
      await refreshSavedDocs();
      return saved;
    },
    [
      activeDocId,
      savedDocs,
      docTitle,
      sourceFileName,
      sourceFileType,
      rawHasTimestamps,
      effectiveProviderId,
      effectiveModelId,
      params,
      rawTranscript,
      formatterOutput,
      formatterNote,
      formatterRawOutput,
      refinerOutput,
      refinerNote,
      refinerRawOutput,
      persuaderInput,
      persuaderOutput,
      persuaderObservations,
      refreshSavedDocs,
    ]
  );

  const logPromptActivity = React.useCallback(
    async (promptTitle: string, detail: string, entityId?: string) => {
      try {
        await getRepository().addActivity({
          id: generateId(),
          action: 'prompt',
          entityType: 'guion_yt',
          entityId,
          title: promptTitle,
          detail,
          createdAt: new Date().toISOString(),
        });
      } catch {
        // non-blocking activity log
      }
    },
    []
  );

  const handleSaveModuleTitle = () => {
    const saved = saveGuionYtModuleTitle(moduleTitleDraft);
    setModuleTitle(saved);
    setModuleTitleDraft(saved);
    setEditingModuleTitle(false);
    notify({
      tone: 'success',
      title: 'Nombre actualizado',
      description: `El módulo ahora se muestra como "${saved}".`,
    });
  };

  const handleUploadTranscript = async (file: File) => {
    setErrorBanner(null);
    try {
      const loaded = await readTranscriptUploadFile(file);
      setRawTranscript(loaded.text);
      setDocTitle(loaded.title);
      setSourceFileName(loaded.fileName);
      setSourceFileType(loaded.fileType);
      setLoadStatusText(
        `Cargado: ${loaded.fileName} (${loaded.fileType.toUpperCase()}) · ${loaded.wordCount} palabras · ${
          loaded.hasTimestamps ? 'con timestamps' : 'sin timestamps'
        }`
      );
      notify({
        tone: 'success',
        title: 'Archivo cargado',
        description: `${loaded.fileName} (${loaded.wordCount.toLocaleString()} palabras).`,
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'No se pudo leer el archivo.';
      setErrorBanner(msg);
      notify({
        tone: 'error',
        title: 'Error al cargar archivo',
        description: msg,
      });
    }
  };

  const handleUploadPersuaderFile = async (file: File) => {
    const lower = file.name.toLowerCase();
    if (
      !lower.endsWith('.md') &&
      !lower.endsWith('.markdown') &&
      !lower.endsWith('.txt')
    ) {
      notify({
        tone: 'warning',
        title: 'Formato no admitido en Persuader',
        description:
          'En esta pestaña puedes subir archivos Markdown (.md) o texto (.txt), o pegar texto directamente.',
      });
      return;
    }
    try {
      const text = (await file.text()).replace(/\r\n/g, '\n').trim();
      if (!text) {
        throw new Error('El archivo está vacío.');
      }
      setPersuaderInput(text);
      if (!docTitle.trim()) {
        setDocTitle(file.name.replace(/\.[^.]+$/, ''));
      }
      notify({
        tone: 'success',
        title: 'Texto cargado en Persuader',
        description: `${file.name} (${countWords(text).toLocaleString()} palabras).`,
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: 'Error al cargar texto',
        description: err instanceof Error ? err.message : 'Archivo inválido.',
      });
    }
  };

  const callGuionYtApi = async (
    systemInstruction: string,
    userMessage: string,
    signal: AbortSignal,
    onWordsReceived?: (words: number) => void
  ): Promise<AiStepResponse> => {
    if (!activeProvider || !effectiveModelId) {
      throw new Error('No hay ningún modelo activo y verificado seleccionado.');
    }

    const res = await fetch('/api/ai/guion-yt', {
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        providerId: activeProvider.id,
        modelId: effectiveModelId,
        apiKey: activeProvider.apiKey,
        systemInstruction,
        userMessage,
      }),
    });

    const contentType = (res.headers.get('content-type') ?? '').toLowerCase();

    if (!contentType.includes('application/x-ndjson') || !res.body) {
      const data = await parseJsonResponseSafely<
        Partial<AiStepResponse> & { error?: string }
      >(res);

      if (!res.ok) {
        throw new Error(data.error || `Error del servidor (${res.status})`);
      }
      if (!data.text) {
        throw new Error('El modelo devolvió una respuesta vacía.');
      }
      return data as AiStepResponse;
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let accumulatedText = '';
    let lastWordReport = 0;
    let doneMeta: {
      finishReason?: string;
      truncated?: boolean;
      tokensIn?: number;
      tokensOut?: number;
      requestedModelId?: string;
      usedModelId?: string;
      fallbackTriggered?: boolean;
      fallbackReason?: string;
    } | null = null;

    const processLine = (rawLine: string) => {
      const line = rawLine.trim();
      if (!line) return;
      let evt: Record<string, unknown>;
      try {
        evt = JSON.parse(line) as Record<string, unknown>;
      } catch {
        return;
      }

      if (evt.type === 'delta' && typeof evt.text === 'string') {
        accumulatedText += evt.text;
        if (onWordsReceived) {
          const wordsNow = countWords(accumulatedText);
          if (wordsNow - lastWordReport >= 25) {
            lastWordReport = wordsNow;
            onWordsReceived(wordsNow);
          }
        }
      } else if (evt.type === 'error') {
        throw new Error(
          typeof evt.error === 'string' && evt.error
            ? evt.error
            : 'Error al procesar el bloque con el modelo.'
        );
      } else if (evt.type === 'done') {
        doneMeta = {
          finishReason:
            typeof evt.finishReason === 'string' ? evt.finishReason : 'STOP',
          truncated: Boolean(evt.truncated),
          tokensIn: typeof evt.tokensIn === 'number' ? evt.tokensIn : 0,
          tokensOut: typeof evt.tokensOut === 'number' ? evt.tokensOut : 0,
          requestedModelId:
            typeof evt.requestedModelId === 'string'
              ? evt.requestedModelId
              : effectiveModelId,
          usedModelId:
            typeof evt.usedModelId === 'string'
              ? evt.usedModelId
              : effectiveModelId,
          fallbackTriggered: Boolean(evt.fallbackTriggered),
          fallbackReason:
            typeof evt.fallbackReason === 'string'
              ? evt.fallbackReason
              : undefined,
        };
      }
    };

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const l of lines) {
        processLine(l);
      }
    }

    if (buffer.trim()) {
      processLine(buffer);
    }

    const finalText = accumulatedText.trim();
    if (!doneMeta) {
      throw new Error(
        finalText
          ? 'La transmisión se interrumpió antes de completarse. Usa el botón de reintentar para continuar sin perder los bloques ya procesados.'
          : 'El servidor cerró la conexión sin completar la respuesta.'
      );
    }
    if (!finalText) {
      throw new Error('El modelo devolvió una respuesta vacía.');
    }

    const meta = doneMeta as {
      finishReason?: string;
      truncated?: boolean;
      tokensIn?: number;
      tokensOut?: number;
      requestedModelId?: string;
      usedModelId?: string;
      fallbackTriggered?: boolean;
      fallbackReason?: string;
    };

    return {
      text: finalText,
      finishReason: meta.finishReason ?? 'STOP',
      truncated: Boolean(meta.truncated),
      tokensIn: meta.tokensIn ?? Math.ceil(userMessage.length / 4),
      tokensOut: meta.tokensOut ?? Math.ceil(finalText.length / 4),
      requestedModelId: meta.requestedModelId ?? effectiveModelId,
      usedModelId: meta.usedModelId ?? effectiveModelId,
      fallbackTriggered: Boolean(meta.fallbackTriggered),
      fallbackReason: meta.fallbackReason,
    };
  };

  const runChunkedFormatter = async (
    blocks: string[],
    startIdx: number,
    initialBodies: string[],
    initialNotes: string[],
    signal: AbortSignal
  ) => {
    const promptRecord = await resolvePromptForFunction('guion-yt-formatter');
    if (!promptRecord) {
      throw new Error(
        'No se encontró el Prompt 2 (Script Formatter) en la Biblioteca de prompts. Ve a Biblioteca de prompts y restaura los prompts base.'
      );
    }

    const bodies = [...initialBodies];
    const notes = [...initialNotes];
    const rawResponses: string[] = [];
    const warnings: string[] = [];

    for (let i = startIdx; i < blocks.length; i += 1) {
      if (signal.aborted) throw new DOMException('AbortError', 'AbortError');
      const baseLabel =
        blocks.length > 1
          ? `Paso 1${params.refineAfter ? ' de 2' : ''}: formateando bloque ${i + 1} de ${blocks.length}`
          : `Paso 1${params.refineAfter ? ' de 2' : ''}: formateando transcripción con Prompt 2`;
      setProgressLabel(`${baseLabel}…`);

      const userMessage = buildFormatterUserMessage({
        title: docTitle,
        interventionLevel: params.interventionLevel,
        timestampsMode: params.timestampsMode,
        transcript: blocks[i],
        blockIndex: i,
        totalBlocks: blocks.length,
      });

      try {
        const res = await callGuionYtApi(
          promptRecord.content,
          userMessage,
          signal,
          (words) =>
            setProgressLabel(
              `${baseLabel}… (${words.toLocaleString()} palabras recibidas)`
            )
        );
        rawResponses.push(
          blocks.length > 1
            ? `--- Bloque ${i + 1} de ${blocks.length} ---\n\n${res.text}`
            : res.text
        );
        if (res.fallbackTriggered && res.fallbackReason) {
          warnings.push(res.fallbackReason);
        }
        if (res.truncated) {
          warnings.push(
            `Atención (Formatter${blocks.length > 1 ? ` bloque ${i + 1}` : ''}): la respuesta alcanzó el límite de salida (${res.finishReason}) y podría haberse cortado.`
          );
        }
        const split = splitOnDocumentEnd(res.text);
        if (!split.foundSeparator) {
          warnings.push(
            `Formatter${blocks.length > 1 ? ` (bloque ${i + 1})` : ''}: no se encontró el separador "=== FIN DEL DOCUMENTO ==="; se usó todo el texto como documento.`
          );
        }
        bodies.push(split.documentBody);
        if (split.note) {
          notes.push(
            blocks.length > 1 ? `Bloque ${i + 1}: ${split.note}` : split.note
          );
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') throw err;
        const msg =
          err instanceof Error ? err.message : 'Error al ejecutar Formatter.';
        setFailedChunk({
          stage: 'formatter',
          blocks,
          failedIndex: i,
          completedBodies: bodies,
          completedNotes: notes,
          errorMessage: msg,
        });
        throw err;
      }
    }

    const combinedBody =
      blocks.length > 1
        ? rebuildUnifiedTocForMultiBlock(bodies.join('\n\n'))
        : bodies.join('\n\n');

    return {
      body: combinedBody,
      note: notes.join('\n\n'),
      rawText: rawResponses.join('\n\n'),
      promptName: promptRecord.prompt.name,
      warnings,
    };
  };

  const runChunkedRefiner = async (
    blocks: string[],
    startIdx: number,
    initialBodies: string[],
    initialNotes: string[],
    signal: AbortSignal,
    formatterBaseBody: string,
    formatterBaseNote: string
  ) => {
    const promptRecord = await resolvePromptForFunction('guion-yt-refiner');
    if (!promptRecord) {
      throw new Error(
        'No se encontró el Prompt 2.1 (Script Refiner) en la Biblioteca de prompts. Ve a Biblioteca de prompts y restaura los prompts base.'
      );
    }

    const resolvedLanguage =
      params.targetLanguage === 'Otro'
        ? params.customLanguage.trim() || 'Español latinoamericano'
        : params.targetLanguage;

    const bodies = [...initialBodies];
    const notes = [...initialNotes];
    const rawResponses: string[] = [];
    const warnings: string[] = [];

    for (let i = startIdx; i < blocks.length; i += 1) {
      if (signal.aborted) throw new DOMException('AbortError', 'AbortError');
      const baseLabel =
        blocks.length > 1
          ? `Paso 2 de 2: refinando bloque ${i + 1} de ${blocks.length}`
          : 'Paso 2 de 2: refinando documento con Prompt 2.1';
      setProgressLabel(`${baseLabel}…`);

      const userMessage = buildRefinerUserMessage({
        intensity: params.refinementIntensity,
        preserveStructure: params.preserveStructure,
        targetLanguage: resolvedLanguage,
        documentText: blocks[i],
        blockIndex: i,
        totalBlocks: blocks.length,
      });

      try {
        const res = await callGuionYtApi(
          promptRecord.content,
          userMessage,
          signal,
          (words) =>
            setProgressLabel(
              `${baseLabel}… (${words.toLocaleString()} palabras recibidas)`
            )
        );
        rawResponses.push(
          blocks.length > 1
            ? `--- Bloque ${i + 1} de ${blocks.length} ---\n\n${res.text}`
            : res.text
        );
        if (res.fallbackTriggered && res.fallbackReason) {
          warnings.push(res.fallbackReason);
        }
        if (res.truncated) {
          warnings.push(
            `Atención (Refiner${blocks.length > 1 ? ` bloque ${i + 1}` : ''}): la respuesta alcanzó el límite de salida (${res.finishReason}) y podría haberse cortado.`
          );
        }
        const split = splitOnDocumentEnd(res.text);
        if (!split.foundSeparator) {
          warnings.push(
            `Refiner${blocks.length > 1 ? ` (bloque ${i + 1})` : ''}: no se encontró el separador "=== FIN DEL DOCUMENTO ==="; se usó todo el texto como documento.`
          );
        }
        bodies.push(split.documentBody);
        if (split.note) {
          notes.push(
            blocks.length > 1 ? `Bloque ${i + 1}: ${split.note}` : split.note
          );
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') throw err;
        const msg =
          err instanceof Error ? err.message : 'Error al ejecutar Refiner.';
        setCanRetryStep2Only(true);
        setFailedChunk({
          stage: 'refiner',
          blocks,
          failedIndex: i,
          completedBodies: bodies,
          completedNotes: notes,
          errorMessage: msg,
          formatterBaseBody,
          formatterBaseNote,
        });
        throw err;
      }
    }

    const combinedBody =
      blocks.length > 1
        ? rebuildUnifiedTocForMultiBlock(bodies.join('\n\n'))
        : bodies.join('\n\n');

    return {
      body: combinedBody,
      note: notes.join('\n\n'),
      rawText: rawResponses.join('\n\n'),
      promptName: promptRecord.prompt.name,
      warnings,
    };
  };

  const handleRunTab1Pipeline = async () => {
    if (!rawTranscript.trim()) {
      notify({
        tone: 'warning',
        title: 'Transcripción vacía',
        description:
          'Sube un archivo o pega la transcripción en bruto antes de procesar.',
      });
      return;
    }
    if (!modelReadyToRun) {
      notify({
        tone: 'warning',
        title: 'Modelo no disponible',
        description:
          'Activa y verifica un proveedor de IA en Configuración antes de ejecutar.',
      });
      return;
    }

    setIsRunning(true);
    setErrorBanner(null);
    setCanRetryStep2Only(false);
    setFailedChunk(null);
    setTab1Warnings([]);

    const controller = new AbortController();
    abortControllerRef.current = controller;
    const targetDocId = activeDocId ?? generateId();
    setActiveDocId(targetDocId);

    try {
      await persistCurrentRecord({
        id: targetDocId,
        executionStatus: 'running_formatter',
        lastRunPromptName: 'Prompt 2 (Script Formatter)',
        lastRunSummary: 'Formateando transcripción en IndexedDB…',
      });

      const blocks = splitTranscriptIntoNaturalBlocks(
        rawTranscript,
        chunkBudget.safeMaxWords,
        chunkBudget.safeMaxChars
      );

      const fmtRes = await runChunkedFormatter(
        blocks,
        0,
        [],
        [],
        controller.signal
      );

      setFormatterOutput(fmtRes.body);
      setFormatterNote(fmtRes.note);
      setFormatterRawOutput(fmtRes.rawText);
      const allWarnings = [...fmtRes.warnings];

      if (!params.refineAfter) {
        setRefinerOutput('');
        setRefinerNote('');
        setRefinerRawOutput('');
        setShowFormatterNote(true);
        setTab1ViewingStep('formatter');
        setTab1ViewStage('result');
        setTab1Warnings(Array.from(new Set(allWarnings)));
        const saved = await persistCurrentRecord({
          id: targetDocId,
          formatterOutput: fmtRes.body,
          formatterNote: fmtRes.note,
          formatterRawOutput: fmtRes.rawText,
          refinerOutput: '',
          refinerNote: '',
          refinerRawOutput: '',
          executionStatus: 'completed',
          lastRunPromptName: fmtRes.promptName || 'Prompt 2 (Script Formatter)',
          lastRunSummary: `${countWords(fmtRes.body).toLocaleString()} palabras formateadas`,
        });
        await logPromptActivity(
          `Guión YT · ${fmtRes.promptName || 'Prompt 2 (Formatter)'}`,
          `Documento: ${saved.title} · Modelo: ${effectiveModelId} · ${countWords(fmtRes.body).toLocaleString()} palabras`,
          saved.id
        );
        window.scrollTo({ top: 0, behavior: 'smooth' });
        notify({
          tone: 'success',
          title: 'Formateo completado (Prompt 2)',
          description: 'El documento editorial quedó listo y guardado en IndexedDB.',
        });
        return;
      }

      await persistCurrentRecord({
        id: targetDocId,
        formatterOutput: fmtRes.body,
        formatterNote: fmtRes.note,
        formatterRawOutput: fmtRes.rawText,
        executionStatus: 'running_refiner',
        lastRunPromptName: 'Prompt 2.1 (Script Refiner)',
        lastRunSummary: 'Paso 1 listo; refinando documento con Prompt 2.1…',
      });

      const refinerBlocks = splitTranscriptIntoNaturalBlocks(
        fmtRes.body,
        chunkBudget.safeMaxWords,
        chunkBudget.safeMaxChars
      );
      const refRes = await runChunkedRefiner(
        refinerBlocks,
        0,
        [],
        [],
        controller.signal,
        fmtRes.body,
        fmtRes.note
      );

      setRefinerOutput(refRes.body);
      setRefinerNote(refRes.note);
      setRefinerRawOutput(refRes.rawText);
      setShowFormatterNote(true);
      setShowRefinerNote(true);
      setTab1ViewingStep('final');
      setTab1ViewStage('result');
      setTab1Warnings(Array.from(new Set([...allWarnings, ...refRes.warnings])));

      const saved = await persistCurrentRecord({
        id: targetDocId,
        formatterOutput: fmtRes.body,
        formatterNote: fmtRes.note,
        formatterRawOutput: fmtRes.rawText,
        refinerOutput: refRes.body,
        refinerNote: refRes.note,
        refinerRawOutput: refRes.rawText,
        executionStatus: 'completed',
        lastRunPromptName: 'Prompt 2 → 2.1 (Formatter + Refiner)',
        lastRunSummary: `${countWords(refRes.body).toLocaleString()} palabras refinadas`,
      });
      await logPromptActivity(
        'Guión YT · Prompt 2 → 2.1 (Formatter y Refiner)',
        `Documento: ${saved.title} · Modelo: ${effectiveModelId} · ${countWords(refRes.body).toLocaleString()} palabras`,
        saved.id
      );

      window.scrollTo({ top: 0, behavior: 'smooth' });
      notify({
        tone: 'success',
        title: 'Documento formateado y refinado',
        description: 'Pasos 2 y 2.1 completados y guardados en IndexedDB.',
      });
    } catch (err) {
      const errMsg =
        err instanceof DOMException && err.name === 'AbortError'
          ? 'Procesamiento cancelado por el usuario.'
          : err instanceof Error
            ? err.message
            : 'No se pudo completar el procesamiento.';
      setErrorBanner(errMsg);
      await persistCurrentRecord({
        id: targetDocId,
        executionStatus: 'error',
        lastRunSummary: errMsg,
      }).catch(() => {});
    } finally {
      setIsRunning(false);
      setProgressLabel('');
      abortControllerRef.current = null;
    }
  };

  const handleRetryStep2Only = async () => {
    const baseDoc = formatterOutput.trim();
    if (!baseDoc || !modelReadyToRun) return;

    setIsRunning(true);
    setErrorBanner(null);
    setFailedChunk(null);
    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      await persistCurrentRecord({
        executionStatus: 'running_refiner',
        lastRunPromptName: 'Prompt 2.1 (Script Refiner)',
        lastRunSummary: 'Reintentando Paso 2 (Refiner)…',
      });
      const refinerBlocks = splitTranscriptIntoNaturalBlocks(
        baseDoc,
        chunkBudget.safeMaxWords,
        chunkBudget.safeMaxChars
      );
      const refRes = await runChunkedRefiner(
        refinerBlocks,
        0,
        [],
        [],
        controller.signal,
        baseDoc,
        formatterNote
      );

      setRefinerOutput(refRes.body);
      setRefinerNote(refRes.note);
      setRefinerRawOutput(refRes.rawText);
      setShowRefinerNote(true);
      setCanRetryStep2Only(false);
      setTab1ViewingStep('final');
      setTab1ViewStage('result');
      setTab1Warnings((prev) => Array.from(new Set([...prev, ...refRes.warnings])));

      const saved = await persistCurrentRecord({
        refinerOutput: refRes.body,
        refinerNote: refRes.note,
        refinerRawOutput: refRes.rawText,
        executionStatus: 'completed',
        lastRunPromptName: 'Prompt 2.1 (Refiner)',
        lastRunSummary: `${countWords(refRes.body).toLocaleString()} palabras refinadas`,
      });
      await logPromptActivity(
        'Guión YT · Prompt 2.1 (Refiner)',
        `Documento: ${saved.title} · Modelo: ${effectiveModelId} · ${countWords(refRes.body).toLocaleString()} palabras`,
        saved.id
      );
      window.scrollTo({ top: 0, behavior: 'smooth' });
      notify({
        tone: 'success',
        title: 'Paso 2 (Refiner) completado',
        description: 'El documento refinado se actualizó y guardó en IndexedDB.',
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setErrorBanner('Reintento cancelado por el usuario.');
      } else {
        setErrorBanner(
          err instanceof Error
            ? err.message
            : 'Error al reintentar el Paso 2.'
        );
      }
    } finally {
      setIsRunning(false);
      setProgressLabel('');
      abortControllerRef.current = null;
    }
  };

  const handleRetryFailedChunk = async () => {
    if (!failedChunk || !modelReadyToRun) return;

    const snapshot = failedChunk;
    setIsRunning(true);
    setErrorBanner(null);
    setFailedChunk(null);
    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      if (snapshot.stage === 'formatter') {
        const fmtRes = await runChunkedFormatter(
          snapshot.blocks,
          snapshot.failedIndex,
          snapshot.completedBodies,
          snapshot.completedNotes,
          controller.signal
        );
        setFormatterOutput(fmtRes.body);
        setFormatterNote(fmtRes.note);
        setFormatterRawOutput(fmtRes.rawText);

        if (params.refineAfter) {
          const refinerBlocks = splitTranscriptIntoNaturalBlocks(
            fmtRes.body,
            chunkBudget.safeMaxWords,
            chunkBudget.safeMaxChars
          );
          const refRes = await runChunkedRefiner(
            refinerBlocks,
            0,
            [],
            [],
            controller.signal,
            fmtRes.body,
            fmtRes.note
          );
          setRefinerOutput(refRes.body);
          setRefinerNote(refRes.note);
          setRefinerRawOutput(refRes.rawText);
          setShowFormatterNote(true);
          setShowRefinerNote(true);
          setTab1ViewingStep('final');
          setTab1ViewStage('result');
          await persistCurrentRecord({
            formatterOutput: fmtRes.body,
            formatterNote: fmtRes.note,
            formatterRawOutput: fmtRes.rawText,
            refinerOutput: refRes.body,
            refinerNote: refRes.note,
            refinerRawOutput: refRes.rawText,
            executionStatus: 'completed',
            lastRunPromptName: 'Prompt 2 → 2.1 (Formatter + Refiner)',
          });
        } else {
          setShowFormatterNote(true);
          setTab1ViewingStep('formatter');
          setTab1ViewStage('result');
          await persistCurrentRecord({
            formatterOutput: fmtRes.body,
            formatterNote: fmtRes.note,
            formatterRawOutput: fmtRes.rawText,
            executionStatus: 'completed',
            lastRunPromptName: 'Prompt 2 (Formatter)',
          });
        }
      } else if (snapshot.stage === 'refiner') {
        const refRes = await runChunkedRefiner(
          snapshot.blocks,
          snapshot.failedIndex,
          snapshot.completedBodies,
          snapshot.completedNotes,
          controller.signal,
          snapshot.formatterBaseBody ?? formatterOutput,
          snapshot.formatterBaseNote ?? formatterNote
        );
        setRefinerOutput(refRes.body);
        setRefinerNote(refRes.note);
        setRefinerRawOutput(refRes.rawText);
        setShowRefinerNote(true);
        setCanRetryStep2Only(false);
        setTab1ViewingStep('final');
        setTab1ViewStage('result');
        await persistCurrentRecord({
          refinerOutput: refRes.body,
          refinerNote: refRes.note,
          refinerRawOutput: refRes.rawText,
          executionStatus: 'completed',
          lastRunPromptName: 'Prompt 2.1 (Refiner)',
        });
      } else {
        await runPersuaderSequence(
          snapshot.blocks,
          snapshot.failedIndex,
          snapshot.completedBodies,
          snapshot.completedNotes,
          controller.signal
        );
      }

      window.scrollTo({ top: 0, behavior: 'smooth' });
      notify({
        tone: 'success',
        title: 'Bloques completados',
        description: 'El procesamiento continuó y finalizó correctamente.',
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setErrorBanner('Procesamiento cancelado por el usuario.');
      } else {
        setErrorBanner(
          err instanceof Error
            ? err.message
            : 'No se pudo completar el reintento del bloque.'
        );
      }
    } finally {
      setIsRunning(false);
      setProgressLabel('');
      abortControllerRef.current = null;
    }
  };

  const runPersuaderSequence = async (
    blocks: string[],
    startIdx: number,
    initialBodies: string[],
    initialObs: string[],
    signal: AbortSignal
  ) => {
    const promptRecord = await resolvePromptForFunction('guion-yt-persuader');
    if (!promptRecord) {
      throw new Error(
        'No se encontró el Prompt 2.2 (Script Persuader) en la Biblioteca de prompts. Ve a Biblioteca de prompts y restaura los prompts base.'
      );
    }

    const bodies = [...initialBodies];
    const obsList = [...initialObs];
    const warnings: string[] = [];

    for (let i = startIdx; i < blocks.length; i += 1) {
      if (signal.aborted) throw new DOMException('AbortError', 'AbortError');
      const baseLabel =
        blocks.length > 1
          ? `Persuader (2.2): procesando bloque ${i + 1} de ${blocks.length}`
          : 'Puliendo texto con Prompt 2.2 (Script Persuader)';
      setProgressLabel(`${baseLabel}…`);

      const userMessage = buildPersuaderUserMessage({
        subrayado: params.subrayado,
        text: blocks[i],
        blockIndex: i,
        totalBlocks: blocks.length,
      });

      try {
        const res = await callGuionYtApi(
          promptRecord.content,
          userMessage,
          signal,
          (words) =>
            setProgressLabel(
              `${baseLabel}… (${words.toLocaleString()} palabras recibidas)`
            )
        );
        if (res.fallbackTriggered && res.fallbackReason) {
          warnings.push(res.fallbackReason);
        }
        if (res.truncated) {
          warnings.push(
            `Atención (Persuader${blocks.length > 1 ? ` bloque ${i + 1}` : ''}): la respuesta alcanzó el límite de salida (${res.finishReason}) y podría haberse cortado.`
          );
        }
        const split = splitOnObservations(res.text);
        if (!split.foundSeparator) {
          warnings.push(
            `Persuader${blocks.length > 1 ? ` (bloque ${i + 1})` : ''}: no se encontró el separador "=== OBSERVACIONES ==="; se mostró todo el texto recibido.`
          );
        }
        bodies.push(split.body);
        if (split.observations) {
          obsList.push(
            blocks.length > 1
              ? `Bloque ${i + 1}:\n${split.observations}`
              : split.observations
          );
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') throw err;
        const msg =
          err instanceof Error ? err.message : 'Error al ejecutar Persuader.';
        setFailedChunk({
          stage: 'persuader',
          blocks,
          failedIndex: i,
          completedBodies: bodies,
          completedNotes: obsList,
          errorMessage: msg,
        });
        throw err;
      }
    }

    const finalBody =
      blocks.length > 1
        ? rebuildUnifiedTocForMultiBlock(bodies.join('\n\n'))
        : bodies.join('\n\n');
    const finalObs = obsList.join('\n\n');

    setPersuaderOutput(finalBody);
    setPersuaderObservations(finalObs);
    setTab2ViewingVersion('persuasive');
    setTab2Warnings(Array.from(new Set(warnings)));
    setPersuaderValidation(validatePersuaderOutput(persuaderInput, finalBody));

    const saved = await persistCurrentRecord({
      persuaderInput,
      persuaderOutput: finalBody,
      persuaderObservations: finalObs,
      executionStatus: 'completed',
      lastRunPromptName: 'Prompt 2.2 (Script Persuader)',
      lastRunSummary: `${countWords(finalBody).toLocaleString()} palabras en versión persuasiva`,
    });
    await logPromptActivity(
      'Guión YT · Prompt 2.2 (Script Persuader)',
      `Documento: ${saved.title} · Modelo: ${effectiveModelId} · ${countWords(finalBody).toLocaleString()} palabras`,
      saved.id
    );
  };

  const handleRunPersuader = async () => {
    if (!persuaderInput.trim()) {
      notify({
        tone: 'warning',
        title: 'Texto vacío',
        description:
          'Pega un texto limpio, sube un archivo .md/.txt o envíalo desde el Formatter y Refiner.',
      });
      return;
    }
    if (!modelReadyToRun) {
      notify({
        tone: 'warning',
        title: 'Modelo no disponible',
        description:
          'Configura y verifica al menos un proveedor de IA en Configuración.',
      });
      return;
    }

    setIsRunning(true);
    setErrorBanner(null);
    setFailedChunk(null);
    setTab2Warnings([]);
    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const blocks = splitTranscriptIntoNaturalBlocks(
        persuaderInput,
        chunkBudget.safeMaxWords,
        chunkBudget.safeMaxChars
      );
      await runPersuaderSequence(blocks, 0, [], [], controller.signal);
      notify({
        tone: 'success',
        title: 'Versión persuasiva lista',
        description: 'Prompt 2.2 ejecutado y guardado en Documentos.',
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setErrorBanner('Procesamiento cancelado por el usuario.');
      } else {
        setErrorBanner(
          err instanceof Error
            ? err.message
            : 'No se pudo completar la versión persuasiva.'
        );
      }
    } finally {
      setIsRunning(false);
      setProgressLabel('');
      abortControllerRef.current = null;
    }
  };

  const handleCancelRun = () => {
    abortControllerRef.current?.abort();
  };

  const handleSendToPersuader = () => {
    const currentEditorial = tab1DisplayedBody.trim();
    if (!currentEditorial) return;
    setPersuaderInput(currentEditorial);
    setTab2ViewingVersion('persuasive');
    setActiveTab('persuader');
    notify({
      tone: 'info',
      title: 'Texto enviado a Persuader (2.2)',
      description:
        'Se cargó el documento editorial editado (sin notas). Revisa el parámetro Subrayado y ejecuta cuando quieras.',
    });
  };

  const handleDownloadDocument = async (
    markdownBody: string,
    titleForFile: string,
    variant: 'editorial' | 'persuasivo',
    format: 'pdf' | 'md' | 'txt'
  ) => {
    if (!markdownBody.trim()) return;
    const fileName = buildGuionYtFileName(titleForFile || 'documento', variant, format);

    try {
      if (format === 'md') {
        downloadTextFile(markdownBody, fileName, 'text/markdown;charset=utf-8');
      } else if (format === 'txt') {
        downloadTextFile(
          markdownToCleanPlainText(markdownBody),
          fileName,
          'text/plain;charset=utf-8'
        );
      } else {
        setExportingPdf(true);
        const blob = await exportMarkdownToPdf(
          titleForFile || 'Documento editorial',
          markdownBody
        );
        downloadBlobFile(blob, fileName);
      }
      notify({
        tone: 'success',
        title: 'Descarga generada',
        description: fileName,
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: 'Error al exportar',
        description:
          err instanceof Error ? err.message : 'No se pudo generar el archivo.',
      });
    } finally {
      setExportingPdf(false);
    }
  };

  const handleCopyText = async (text: string, label: string) => {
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

  const handleOpenSavedDoc = (doc: GuionYtDocumentRecord) => {
    setActiveDocId(doc.id);
    setDocTitle(doc.title);
    setSourceFileName(doc.sourceFileName);
    setSourceFileType(doc.sourceFileType ?? 'pasted');
    setRawTranscript(doc.rawTranscript);
    setParams(doc.parameters ?? DEFAULT_PARAMS);
    setFormatterOutput(doc.formatterOutput);
    setFormatterNote(doc.formatterNote);
    setFormatterRawOutput(doc.formatterRawOutput ?? '');
    setRefinerOutput(doc.refinerOutput);
    setRefinerNote(doc.refinerNote);
    setRefinerRawOutput(doc.refinerRawOutput ?? '');
    setPersuaderInput(doc.persuaderInput);
    setPersuaderOutput(doc.persuaderOutput);
    setPersuaderObservations(doc.persuaderObservations);
    setShowFormatterNote(true);
    setShowRefinerNote(true);
    setErrorBanner(null);
    setTab1Warnings([]);
    setTab2Warnings([]);
    setCanRetryStep2Only(false);
    setFailedChunk(null);
    setLoadStatusText(
      doc.sourceFileName
        ? `Abierto desde IndexedDB: ${doc.sourceFileName} · ${countWords(doc.rawTranscript)} palabras · ${
            doc.hasTimestamps ? 'con timestamps' : 'sin timestamps'
          }`
        : `Abierto desde IndexedDB · ${countWords(doc.rawTranscript)} palabras`
    );

    if (doc.persuaderOutput && doc.persuaderInput) {
      setPersuaderValidation(
        validatePersuaderOutput(doc.persuaderInput, doc.persuaderOutput)
      );
    } else {
      setPersuaderValidation(null);
    }

    const hasTab1Output = Boolean(doc.refinerOutput.trim() || doc.formatterOutput.trim());
    setTab1ViewingStep(doc.refinerOutput ? 'final' : 'formatter');
    if (doc.persuaderOutput && !hasTab1Output) {
      setActiveTab('persuader');
    } else {
      setActiveTab('formatter');
      setTab1ViewStage(hasTab1Output ? 'result' : 'setup');
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
    notify({
      tone: 'info',
      title: 'Resultado cargado desde IndexedDB',
      description: `"${doc.title}" listo para consultar sin repetir el trabajo.`,
    });
  };

  const handleDeleteSavedDoc = async () => {
    if (!deleteTarget) return;
    setDeletingDoc(true);
    try {
      await deleteGuionYtDocument(deleteTarget.id);
      if (activeDocId === deleteTarget.id) {
        setActiveDocId(null);
      }
      setDeleteTarget(null);
      await refreshSavedDocs();
      notify({
        tone: 'info',
        title: 'Documento eliminado',
        description: `"${deleteTarget.title}" fue eliminado del historial.`,
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: 'Error al eliminar',
        description: err instanceof Error ? err.message : 'Intenta nuevamente.',
      });
    } finally {
      setDeletingDoc(false);
    }
  };

  const handleNewBlankDocument = () => {
    setActiveDocId(null);
    setDocTitle('');
    setSourceFileName(undefined);
    setSourceFileType('pasted');
    setLoadStatusText(null);
    setRawTranscript('');
    setFormatterOutput('');
    setFormatterNote('');
    setFormatterRawOutput('');
    setRefinerOutput('');
    setRefinerNote('');
    setRefinerRawOutput('');
    setPersuaderInput('');
    setPersuaderOutput('');
    setPersuaderObservations('');
    setPersuaderValidation(null);
    setTab1ViewStage('setup');
    setTab1Warnings([]);
    setTab2Warnings([]);
    setErrorBanner(null);
    setCanRetryStep2Only(false);
    setFailedChunk(null);
  };

  const tab2DisplayedBody =
    tab2ViewingVersion === 'editorial' && (persuaderInput.trim() || effectiveEditorialBody.trim())
      ? persuaderInput.trim() || effectiveEditorialBody
      : persuaderOutput;

  const setTab2DisplayedBody = (nextVal: string) => {
    if (tab2ViewingVersion === 'editorial') {
      setPersuaderInput(nextVal);
    } else {
      setPersuaderOutput(nextVal);
      if (persuaderInput.trim()) {
        setPersuaderValidation(validatePersuaderOutput(persuaderInput, nextVal));
      }
    }
  };

  return (
    <div>
      {/* Header con título fácilmente editable */}
      <div className="mb-6 pb-4 border-b border-[var(--border)] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="min-w-0">
          {editingModuleTitle ? (
            <div className="flex items-center gap-2 flex-wrap">
              <TextInput
                value={moduleTitleDraft}
                onChange={(e) => setModuleTitleDraft(e.target.value)}
                className="w-64 h-9 text-base font-medium"
                aria-label="Nombre del módulo"
              />
              <Button size="sm" variant="primary" onClick={handleSaveModuleTitle}>
                Guardar
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setEditingModuleTitle(false);
                  setModuleTitleDraft(moduleTitle);
                }}
              >
                Cancelar
              </Button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <h1 className="text-[22px] sm:text-[26px] font-medium text-[var(--text)] tracking-tight leading-tight">
                {moduleTitle}
              </h1>
              <button
                type="button"
                onClick={() => {
                  setModuleTitleDraft(moduleTitle);
                  setEditingModuleTitle(true);
                }}
                title="Cambiar nombre del módulo"
                aria-label="Cambiar nombre del módulo"
                className="p-1.5 rounded-[6px] text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface-secondary)] cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          <p className="mt-1 text-sm text-[var(--text-muted)] leading-relaxed">
            Convierte transcripciones en documentos editoriales limpios (Prompt
            2), refínalos (Prompt 2.1) y púlelos en versión persuasiva (Prompt
            2.2).
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap shrink-0">
          <AppLink
            href="/biblioteca-prompts"
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-secondary)] text-xs font-medium text-[var(--text)] whitespace-nowrap"
          >
            <BookText className="w-3.5 h-3.5" />
            Biblioteca de prompts
          </AppLink>
          <Button size="sm" variant="secondary" onClick={handleNewBlankDocument}>
            Nuevo guión
          </Button>
        </div>
      </div>

      {/* 3 Pestañas superiores */}
      <div
        role="tablist"
        aria-label="Flujo de Script YouTube"
        className="inline-flex items-center gap-1 p-1 rounded-[8px] border border-[var(--border)] bg-[var(--surface-secondary)] mb-5 flex-wrap"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'formatter'}
          onClick={() => setActiveTab('formatter')}
          className={cn(
            'h-9 px-3.5 rounded-[6px] text-sm font-medium inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap',
            activeTab === 'formatter'
              ? 'bg-[var(--surface)] text-[var(--active-text)] shadow-xs border border-[var(--border)]'
              : 'text-[var(--text-muted)] hover:text-[var(--text)]'
          )}
        >
          <FileText className="w-4 h-4" />
          Formatter y Refiner (2 / 2.1)
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'persuader'}
          onClick={() => setActiveTab('persuader')}
          className={cn(
            'h-9 px-3.5 rounded-[6px] text-sm font-medium inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap',
            activeTab === 'persuader'
              ? 'bg-[var(--surface)] text-[var(--active-text)] shadow-xs border border-[var(--border)]'
              : 'text-[var(--text-muted)] hover:text-[var(--text)]'
          )}
        >
          <Sparkles className="w-4 h-4" />
          Persuader (2.2)
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'documentos'}
          onClick={() => setActiveTab('documentos')}
          className={cn(
            'h-9 px-3.5 rounded-[6px] text-sm font-medium inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap tabular-nums',
            activeTab === 'documentos'
              ? 'bg-[var(--surface)] text-[var(--active-text)] shadow-xs border border-[var(--border)]'
              : 'text-[var(--text-muted)] hover:text-[var(--text)]'
          )}
        >
          <History className="w-4 h-4" />
          Documentos ({savedDocs.length})
        </button>
      </div>

      {/* Progreso / Error global cuando está activo */}
      {isRunning && (
        <AlertBanner
          tone="info"
          className="mb-5"
          action={
            <Button size="sm" variant="danger" onClick={handleCancelRun}>
              <Square className="w-3.5 h-3.5" />
              Cancelar
            </Button>
          }
        >
          {progressLabel || 'Procesando solicitud…'}
        </AlertBanner>
      )}

      {errorBanner && !isRunning && (
        <AlertBanner
          tone="error"
          title="No se pudo completar el paso"
          className="mb-5"
          action={
            <div className="flex items-center gap-2 flex-wrap">
              {canRetryStep2Only && formatterOutput.trim() && (
                <Button
                  size="sm"
                  variant="primary"
                  onClick={handleRetryStep2Only}
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reintentar solo Paso 2 (Refiner)
                </Button>
              )}
              {failedChunk && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={handleRetryFailedChunk}
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reintentar desde bloque {failedChunk.failedIndex + 1}
                </Button>
              )}
            </div>
          }
        >
          {errorBanner}
        </AlertBanner>
      )}

      {/* ==================== TAB 1: FORMATTER Y REFINER ==================== */}
      {activeTab === 'formatter' && (
        <div className="space-y-6">
          {tab1ViewStage === 'setup' && (
            <Card>
              <CardBody className="p-5 space-y-5">
                {(formatterOutput.trim() || refinerOutput.trim()) && (
                  <AlertBanner
                    tone="success"
                    title="Resultado disponible para este documento"
                    action={
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={() => setTab1ViewStage('result')}
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Ver resultado completo
                      </Button>
                    }
                  >
                    Ya existe una salida generada ({countWords(effectiveEditorialBody).toLocaleString()} palabras). Puedes volver al resultado sin volver a ejecutar el prompt.
                  </AlertBanner>
                )}
              {/* Dropzone única (sin URL de YouTube) */}
              <div>
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDraggingTab1(true);
                  }}
                  onDragLeave={() => setIsDraggingTab1(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDraggingTab1(false);
                    const f = e.dataTransfer.files?.[0];
                    if (f) void handleUploadTranscript(f);
                  }}
                  onClick={() => fileInputRef1.current?.click()}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      fileInputRef1.current?.click();
                    }
                  }}
                  className={cn(
                    'border border-dashed rounded-[8px] px-5 py-5 flex items-center gap-4 transition-colors cursor-pointer',
                    isDraggingTab1
                      ? 'border-[var(--primary)] bg-[var(--active-bg)]/40'
                      : 'border-[var(--border-hover)] bg-[var(--surface-secondary)]/50 hover:bg-[var(--surface-secondary)]'
                  )}
                >
                  <div className="w-10 h-10 rounded-[8px] bg-[var(--active-bg)] text-[var(--active-text)] flex items-center justify-center shrink-0">
                    <Upload className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[var(--text)]">
                      Arrastra o selecciona archivo de transcripción
                    </p>
                    <p className="text-xs text-[var(--text-muted)] mt-0.5">
                      TXT, MD, SRT o PDF (máx. 15 MB) — todo el procesamiento se
                      realiza directamente sobre este texto
                    </p>
                  </div>
                </div>
                <input
                  ref={fileInputRef1}
                  type="file"
                  accept=".txt,.md,.markdown,.srt,.pdf"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleUploadTranscript(f);
                    e.target.value = '';
                  }}
                />

                {loadStatusText && (
                  <p className="mt-2.5 text-xs font-medium text-[var(--success-text)] tabular-nums">
                    {loadStatusText}
                  </p>
                )}
              </div>

              {/* Título del documento */}
              <div>
                <FieldLabel htmlFor="doc-title-input">
                  Título del documento (opcional)
                </FieldLabel>
                <TextInput
                  id="doc-title-input"
                  value={docTitle}
                  onChange={(e) => setDocTitle(e.target.value)}
                  placeholder="Nombre del video, clase o documento…"
                />
              </div>

              {/* Transcripción en bruto */}
              <div>
                <div className="flex items-center justify-between gap-3 mb-1.5">
                  <FieldLabel htmlFor="raw-transcript-area">
                    Transcripción en bruto
                  </FieldLabel>
                  <span className="text-xs text-[var(--text-muted)] tabular-nums">
                    {rawWordCount.toLocaleString()} palabras ·{' '}
                    {rawCharCount.toLocaleString()} caracteres
                  </span>
                </div>
                <TextArea
                  id="raw-transcript-area"
                  rows={10}
                  value={rawTranscript}
                  onChange={(e) => setRawTranscript(e.target.value)}
                  placeholder="Pega aquí la transcripción en bruto (de YouTube, podcast, webinar, clase o entrevista)…"
                  className="leading-relaxed"
                />

                {plannedTab1BlocksCount > 1 && (
                  <AlertBanner tone="info" className="mt-3">
                    Transcripción extensa ({rawWordCount.toLocaleString()}{' '}
                    palabras). Para evitar cortes con{' '}
                    <strong>{chunkBudget.label}</strong>, se dividirá
                    automáticamente en{' '}
                    <strong>{plannedTab1BlocksCount} bloques naturales</strong>{' '}
                    respetando subtítulos, párrafos y oraciones.
                  </AlertBanner>
                )}
              </div>

              {/* Fila 1 de parámetros (3 columnas) */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 pt-2 border-t border-[var(--border)]">
                {/* Nivel de intervención */}
                <div>
                  <FieldLabel>Nivel de intervención (Prompt 2)</FieldLabel>
                  <div className="grid grid-cols-3 rounded-[6px] border border-[var(--border)] bg-[var(--surface-secondary)] p-0.5">
                    {([1, 2, 3] as InterventionLevel[]).map((lvl) => (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() =>
                          setParams((p) => ({ ...p, interventionLevel: lvl }))
                        }
                        className={cn(
                          'h-9 text-xs font-medium rounded-[5px] transition-colors cursor-pointer',
                          params.interventionLevel === lvl
                            ? 'bg-[var(--surface)] text-[var(--active-text)] shadow-xs'
                            : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                        )}
                      >
                        Nivel {lvl}
                      </button>
                    ))}
                  </div>
                  <p className="mt-1.5 text-xs text-[var(--text-muted)] leading-relaxed">
                    {INTERVENTION_HINTS[params.interventionLevel]}
                  </p>
                </div>

                {/* Timestamps */}
                <div>
                  <FieldLabel>Timestamps en el Formatter (Prompt 2)</FieldLabel>
                  <div className="grid grid-cols-2 rounded-[6px] border border-[var(--border)] bg-[var(--surface-secondary)] p-0.5">
                    {(
                      [
                        { id: 'conservar', label: 'Conservar' },
                        { id: 'retirar', label: 'Retirar' },
                      ] as Array<{ id: TimestampsMode; label: string }>
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          setParams((p) => ({ ...p, timestampsMode: opt.id }))
                        }
                        className={cn(
                          'h-9 text-xs font-medium rounded-[5px] transition-colors cursor-pointer',
                          params.timestampsMode === opt.id
                            ? 'bg-[var(--surface)] text-[var(--active-text)] shadow-xs'
                            : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                        )}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  <p className="mt-1.5 text-xs text-[var(--text-muted)] leading-relaxed">
                    El paso de Refinado (2.1) siempre entrega la lectura limpia,
                    sin timestamps.
                  </p>
                </div>

                {/* Refinar después */}
                <div>
                  <FieldLabel>Refinar después con el Prompt 2.1</FieldLabel>
                  <div className="grid grid-cols-2 rounded-[6px] border border-[var(--border)] bg-[var(--surface-secondary)] p-0.5">
                    <button
                      type="button"
                      onClick={() =>
                        setParams((p) => ({ ...p, refineAfter: true }))
                      }
                      className={cn(
                        'h-9 text-xs font-medium rounded-[5px] transition-colors cursor-pointer',
                        params.refineAfter
                          ? 'bg-[var(--surface)] text-[var(--active-text)] shadow-xs'
                          : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                      )}
                    >
                      Sí (2 → 2.1)
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setParams((p) => ({ ...p, refineAfter: false }))
                      }
                      className={cn(
                        'h-9 text-xs font-medium rounded-[5px] transition-colors cursor-pointer',
                        !params.refineAfter
                          ? 'bg-[var(--surface)] text-[var(--active-text)] shadow-xs'
                          : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                      )}
                    >
                      No (solo 2)
                    </button>
                  </div>
                  <p className="mt-1.5 text-xs text-[var(--text-muted)] leading-relaxed">
                    {params.refineAfter
                      ? 'Encadena automáticamente el Prompt 2.1 pasando solo el documento limpio.'
                      : 'Ejecuta únicamente la limpieza y organización inicial del Prompt 2.'}
                  </p>
                </div>
              </div>

              {/* Fila 2 de parámetros (solo cuando Refinar = Sí) */}
              {params.refineAfter && (
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                  <div>
                    <FieldLabel htmlFor="ref-intensity">
                      Intensidad de refinamiento (2.1)
                    </FieldLabel>
                    <SelectInput
                      id="ref-intensity"
                      value={params.refinementIntensity}
                      onChange={(e) =>
                        setParams((p) => ({
                          ...p,
                          refinementIntensity: e.target
                            .value as RefinementIntensity,
                        }))
                      }
                    >
                      <option value="suave">Suave (predeterminada)</option>
                      <option value="intermedia">Intermedia</option>
                    </SelectInput>
                  </div>

                  <div>
                    <FieldLabel htmlFor="preserve-structure">
                      Conservar párrafos y oraciones (2.1)
                    </FieldLabel>
                    <SelectInput
                      id="preserve-structure"
                      value={params.preserveStructure}
                      onChange={(e) =>
                        setParams((p) => ({
                          ...p,
                          preserveStructure: e.target
                            .value as PreserveStructureMode,
                        }))
                      }
                    >
                      <option value="automatico">Automático</option>
                      <option value="si">Sí</option>
                      <option value="no">No</option>
                    </SelectInput>
                  </div>

                  <div>
                    <FieldLabel htmlFor="target-lang">
                      Idioma de destino (2.1)
                    </FieldLabel>
                    <SelectInput
                      id="target-lang"
                      value={params.targetLanguage}
                      onChange={(e) =>
                        setParams((p) => ({
                          ...p,
                          targetLanguage: e.target
                            .value as TargetLanguageOption,
                        }))
                      }
                    >
                      <option value="Español latinoamericano">
                        Español latinoamericano
                      </option>
                      <option value="Inglés">Inglés</option>
                      <option value="Portugués">Portugués</option>
                      <option value="Francés">Francés</option>
                      <option value="Otro">Otro</option>
                    </SelectInput>

                    {params.targetLanguage === 'Otro' && (
                      <TextInput
                        value={params.customLanguage}
                        onChange={(e) =>
                          setParams((p) => ({
                            ...p,
                            customLanguage: e.target.value,
                          }))
                        }
                        placeholder="Escribe el idioma de destino…"
                        className="mt-2"
                      />
                    )}
                  </div>
                </div>
              )}

              {/* Selector de modelo + Botón principal */}
              <div className="pt-4 border-t border-[var(--border)] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <span className="text-xs font-medium text-[var(--text-muted)]">
                    Modelo:
                  </span>
                  {readyProviders.length > 0 ? (
                    <>
                      <SelectInput
                        aria-label="Proveedor de IA"
                        value={effectiveProviderId}
                        onChange={(e) => {
                          const nextProvId = e.target.value as ProviderId;
                          setSelectedProviderId(nextProvId);
                          const prov = readyProviders.find(
                            (p) => p.id === nextProvId
                          );
                          const firstModel = prov?.models.find(
                            (m) => m.enabled !== false
                          );
                          setSelectedModelId(firstModel?.id ?? '');
                        }}
                        className="w-44 h-9"
                      >
                        {readyProviders.map((prov) => (
                          <option key={prov.id} value={prov.id}>
                            {prov.name}
                          </option>
                        ))}
                      </SelectInput>

                      <SelectInput
                        aria-label="Modelo de IA"
                        value={effectiveModelId}
                        onChange={(e) => setSelectedModelId(e.target.value)}
                        className="w-60 h-9"
                      >
                        {activeProviderModels.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.label} ({m.id})
                          </option>
                        ))}
                      </SelectInput>

                      {!hasSelectedModelKey && (
                        <span className="text-xs font-medium text-[var(--warning-text)]">
                          Falta la llave API para este proveedor.
                        </span>
                      )}
                    </>
                  ) : (
                    <span className="text-xs text-[var(--warning-text)] font-medium">
                      No hay modelos activos y verificados.{' '}
                      <AppLink
                        href="/configuracion"
                        className="underline text-[var(--primary)]"
                      >
                        Configurar en Proveedores de IA
                      </AppLink>
                    </span>
                  )}
                </div>

                <Button
                  variant="primary"
                  size="lg"
                  loading={isRunning}
                  disabled={!modelReadyToRun || !rawTranscript.trim()}
                  onClick={handleRunTab1Pipeline}
                >
                  <Play className="w-4 h-4" />
                  {params.refineAfter
                    ? 'Formatear y Refinar (Prompt 2 → 2.1)'
                    : 'Formatear (Prompt 2)'}
                </Button>
              </div>
            </CardBody>
          </Card>
          )}

          {/* Resultado Tab 1 (Panel principal de resultado) */}
          {tab1ViewStage === 'result' &&
            (formatterOutput.trim() || refinerOutput.trim()) && (
            <Card>
              <CardHeader className="flex-wrap gap-3">
                <div className="flex items-center gap-3 flex-wrap">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => setTab1ViewStage('setup')}
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    Volver a Formatear y Refinar
                  </Button>
                  <div>
                    <h2 className="text-base font-medium text-[var(--text)]">
                      {docTitle.trim() || 'Resultado del documento editorial'}
                    </h2>
                    <span className="text-xs text-[var(--text-muted)] tabular-nums">
                      {countWords(tab1DisplayedBody).toLocaleString()} palabras ·{' '}
                      {countChars(tab1DisplayedBody).toLocaleString()} caracteres
                    </span>
                  </div>
                  <div className="inline-flex rounded-[6px] border border-[var(--border)] bg-[var(--surface-secondary)] p-0.5">
                    {refinerOutput.trim() && (
                      <button
                        type="button"
                        onClick={() => setTab1ViewingStep('final')}
                        className={cn(
                          'h-8 px-2.5 text-xs font-medium rounded-[4px] cursor-pointer',
                          tab1ViewingStep === 'final'
                            ? 'bg-[var(--surface)] text-[var(--active-text)] shadow-xs'
                            : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                        )}
                      >
                        Refiner (2.1)
                      </button>
                    )}
                    {formatterOutput.trim() && (
                      <button
                        type="button"
                        onClick={() => setTab1ViewingStep('formatter')}
                        className={cn(
                          'h-8 px-2.5 text-xs font-medium rounded-[4px] cursor-pointer',
                          tab1ViewingStep === 'formatter'
                            ? 'bg-[var(--surface)] text-[var(--active-text)] shadow-xs'
                            : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                        )}
                      >
                        Formatter (2)
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setTab1ViewingStep('raw')}
                      className={cn(
                        'h-8 px-2.5 text-xs font-medium rounded-[4px] inline-flex items-center gap-1 cursor-pointer',
                        tab1ViewingStep === 'raw'
                          ? 'bg-[var(--surface)] text-[var(--active-text)] shadow-xs'
                          : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                      )}
                    >
                      <Terminal className="w-3 h-3" />
                      Todo lo del prompt
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  {tab1ViewingStep !== 'raw' && (
                    <div className="inline-flex rounded-[6px] border border-[var(--border)] bg-[var(--surface-secondary)] p-0.5">
                      <button
                        type="button"
                        onClick={() => setTab1PreviewMode('rendered')}
                        className={cn(
                          'h-8 px-2.5 text-xs font-medium rounded-[4px] inline-flex items-center gap-1 cursor-pointer',
                          tab1PreviewMode === 'rendered'
                            ? 'bg-[var(--surface)] text-[var(--text)] shadow-xs'
                            : 'text-[var(--text-muted)]'
                        )}
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Vista previa
                      </button>
                      <button
                        type="button"
                        onClick={() => setTab1PreviewMode('edit')}
                        className={cn(
                          'h-8 px-2.5 text-xs font-medium rounded-[4px] inline-flex items-center gap-1 cursor-pointer',
                          tab1PreviewMode === 'edit'
                            ? 'bg-[var(--surface)] text-[var(--text)] shadow-xs'
                            : 'text-[var(--text-muted)]'
                        )}
                      >
                        <FilePenLine className="w-3.5 h-3.5" />
                        Editar
                      </button>
                    </div>
                  )}

                  <Button
                    size="sm"
                    variant="secondary"
                    loading={exportingPdf}
                    onClick={() =>
                      handleDownloadDocument(
                        tab1DisplayedBody,
                        docTitle || 'documento',
                        'editorial',
                        'pdf'
                      )
                    }
                  >
                    <Download className="w-3.5 h-3.5" />
                    PDF
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      handleDownloadDocument(
                        tab1DisplayedBody,
                        docTitle || 'documento',
                        'editorial',
                        'md'
                      )
                    }
                  >
                    .MD
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      handleDownloadDocument(
                        tab1DisplayedBody,
                        docTitle || 'documento',
                        'editorial',
                        'txt'
                      )
                    }
                  >
                    .TXT
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      handleCopyText(
                        tab1DisplayedBody,
                        'Documento editorial copiado'
                      )
                    }
                  >
                    <Copy className="w-3.5 h-3.5" />
                    Copiar
                  </Button>
                  <Button
                    size="sm"
                    variant="brand"
                    onClick={handleSendToPersuader}
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    Convertir a versión persuasiva
                  </Button>
                </div>
              </CardHeader>

              <CardBody className="p-5 space-y-4">
                {tab1Warnings.length > 0 && (
                  <AlertBanner tone="warning">
                    <ul className="list-disc pl-4 space-y-1 text-xs">
                      {tab1Warnings.map((w, i) => (
                        <li key={i}>{w}</li>
                      ))}
                    </ul>
                  </AlertBanner>
                )}

                {tab1ViewingStep === 'raw' ? (
                  <div className="space-y-4">
                    {(refinerRawOutput.trim() || refinerOutput.trim()) && (
                      <div className="rounded-[6px] border border-[var(--border)] bg-[var(--surface-secondary)] p-4 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[var(--text)]">
                            Respuesta completa — Prompt 2.1 (Script Refiner)
                          </span>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              handleCopyText(
                                refinerRawOutput ||
                                  `${refinerOutput}${refinerNote ? `\n\n=== FIN DEL DOCUMENTO ===\n\n${refinerNote}` : ''}`,
                                'Respuesta completa de Refiner copiada'
                              )
                            }
                          >
                            <Copy className="w-3.5 h-3.5" />
                            Copiar
                          </Button>
                        </div>
                        <pre className="text-xs font-mono-code whitespace-pre-wrap break-words text-[var(--text)] max-h-[420px] overflow-y-auto leading-relaxed bg-[var(--surface)] p-3.5 rounded-[6px] border border-[var(--border)]">
                          {refinerRawOutput ||
                            `${refinerOutput}${refinerNote ? `\n\n=== FIN DEL DOCUMENTO ===\n\n${refinerNote}` : ''}`}
                        </pre>
                      </div>
                    )}

                    {(formatterRawOutput.trim() || formatterOutput.trim()) && (
                      <div className="rounded-[6px] border border-[var(--border)] bg-[var(--surface-secondary)] p-4 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[var(--text)]">
                            Respuesta completa — Prompt 2 (Script Formatter)
                          </span>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              handleCopyText(
                                formatterRawOutput ||
                                  `${formatterOutput}${formatterNote ? `\n\n=== FIN DEL DOCUMENTO ===\n\n${formatterNote}` : ''}`,
                                'Respuesta completa de Formatter copiada'
                              )
                            }
                          >
                            <Copy className="w-3.5 h-3.5" />
                            Copiar
                          </Button>
                        </div>
                        <pre className="text-xs font-mono-code whitespace-pre-wrap break-words text-[var(--text)] max-h-[420px] overflow-y-auto leading-relaxed bg-[var(--surface)] p-3.5 rounded-[6px] border border-[var(--border)]">
                          {formatterRawOutput ||
                            `${formatterOutput}${formatterNote ? `\n\n=== FIN DEL DOCUMENTO ===\n\n${formatterNote}` : ''}`}
                        </pre>
                      </div>
                    )}
                  </div>
                ) : tab1PreviewMode === 'edit' ? (
                  <TextArea
                    rows={18}
                    value={tab1DisplayedBody}
                    onChange={(e) => setTab1DisplayedBody(e.target.value)}
                    className="font-mono-code text-xs leading-relaxed"
                  />
                ) : (
                  <div className="p-5 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] max-h-[620px] overflow-y-auto">
                    <MarkdownDocumentPreview content={tab1DisplayedBody} />
                  </div>
                )}

                {/* Notas y detalles devueltos por cada prompt (visibles por defecto) */}
                {tab1ViewingStep !== 'raw' &&
                  (formatterNote.trim() || refinerNote.trim()) && (
                  <div className="space-y-2 pt-2">
                    {refinerNote.trim() && (
                      <div className="rounded-[6px] border border-[var(--border)] bg-[var(--surface-secondary)]">
                        <button
                          type="button"
                          onClick={() => setShowRefinerNote((v) => !v)}
                          className="w-full px-4 py-2.5 flex items-center justify-between text-xs font-medium text-[var(--text)] cursor-pointer"
                        >
                          <span>Nota / comentarios del Refiner (Prompt 2.1)</span>
                          {showRefinerNote ? (
                            <ChevronDown className="w-4 h-4" />
                          ) : (
                            <ChevronRight className="w-4 h-4" />
                          )}
                        </button>
                        {showRefinerNote && (
                          <div className="px-4 pb-3 pt-2 text-xs text-[var(--text)] whitespace-pre-wrap leading-relaxed border-t border-[var(--border)]">
                            {refinerNote}
                          </div>
                        )}
                      </div>
                    )}

                    {formatterNote.trim() && (
                      <div className="rounded-[6px] border border-[var(--border)] bg-[var(--surface-secondary)]">
                        <button
                          type="button"
                          onClick={() => setShowFormatterNote((v) => !v)}
                          className="w-full px-4 py-2.5 flex items-center justify-between text-xs font-medium text-[var(--text)] cursor-pointer"
                        >
                          <span>Nota / comentarios del Formatter (Prompt 2)</span>
                          {showFormatterNote ? (
                            <ChevronDown className="w-4 h-4" />
                          ) : (
                            <ChevronRight className="w-4 h-4" />
                          )}
                        </button>
                        {showFormatterNote && (
                          <div className="px-4 pb-3 pt-2 text-xs text-[var(--text)] whitespace-pre-wrap leading-relaxed border-t border-[var(--border)]">
                            {formatterNote}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </CardBody>
            </Card>
          )}
        </div>
      )}

      {/* ==================== TAB 2: PERSUADER (2.2) ==================== */}
      {activeTab === 'persuader' && (
        <div className="space-y-6">
          <Card>
            <CardBody className="p-5 space-y-5">
              {/* Subida rápida standalone en Tab 2 */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDraggingTab2(true);
                }}
                onDragLeave={() => setIsDraggingTab2(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDraggingTab2(false);
                  const f = e.dataTransfer.files?.[0];
                  if (f) void handleUploadPersuaderFile(f);
                }}
                onClick={() => fileInputRef2.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    fileInputRef2.current?.click();
                  }
                }}
                className={cn(
                  'border border-dashed rounded-[8px] px-4 py-3.5 flex items-center justify-between gap-4 transition-colors cursor-pointer',
                  isDraggingTab2
                    ? 'border-[var(--primary)] bg-[var(--active-bg)]/40'
                    : 'border-[var(--border-hover)] bg-[var(--surface-secondary)]/50 hover:bg-[var(--surface-secondary)]'
                )}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Upload className="w-4 h-4 text-[var(--primary)] shrink-0" />
                  <p className="text-xs sm:text-sm text-[var(--text)] truncate">
                    Sube un archivo <strong>.md</strong> o{' '}
                    <strong>.txt</strong> o pega abajo el texto editorial limpio
                  </p>
                </div>
                <span className="text-xs font-medium text-[var(--primary)] shrink-0">
                  Seleccionar archivo
                </span>
              </div>
              <input
                ref={fileInputRef2}
                type="file"
                accept=".md,.markdown,.txt"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleUploadPersuaderFile(f);
                  e.target.value = '';
                }}
              />

              <div>
                <div className="flex items-center justify-between gap-3 mb-1.5">
                  <FieldLabel htmlFor="persuader-input">
                    Texto editorial de entrada (sin notas)
                  </FieldLabel>
                  <div className="flex items-center gap-3 text-xs text-[var(--text-muted)] tabular-nums">
                    {effectiveEditorialBody.trim() &&
                      persuaderInput !== effectiveEditorialBody && (
                        <button
                          type="button"
                          onClick={() =>
                            setPersuaderInput(effectiveEditorialBody)
                          }
                          className="text-[var(--primary)] hover:underline cursor-pointer"
                        >
                          Cargar resultado actual de Tab 1
                        </button>
                      )}
                    <span>
                      {countWords(persuaderInput).toLocaleString()} palabras ·{' '}
                      {countChars(persuaderInput).toLocaleString()} caracteres
                    </span>
                  </div>
                </div>
                <TextArea
                  id="persuader-input"
                  rows={10}
                  value={persuaderInput}
                  onChange={(e) => setPersuaderInput(e.target.value)}
                  placeholder="Pega aquí el documento editorial limpio (resultado del Prompt 2.1 o texto propio en Markdown/TXT)…"
                  className="leading-relaxed"
                />
                {plannedTab2BlocksCount > 1 && (
                  <AlertBanner tone="info" className="mt-3">
                    El texto supera el límite por bloque de{' '}
                    <strong>{chunkBudget.label}</strong> y se procesará
                    automáticamente en{' '}
                    <strong>{plannedTab2BlocksCount} bloques naturales</strong>.
                  </AlertBanner>
                )}
              </div>

              <div className="pt-3 border-t border-[var(--border)] flex flex-col lg:flex-row lg:items-end justify-between gap-4">
                <div className="flex flex-wrap items-end gap-5">
                  <div className="w-52">
                    <FieldLabel>Subrayado (&lt;u&gt;texto&lt;/u&gt;)</FieldLabel>
                    <div className="grid grid-cols-2 rounded-[6px] border border-[var(--border)] bg-[var(--surface-secondary)] p-0.5">
                      {(
                        [
                          { id: 'no', label: 'No (predet.)' },
                          { id: 'si', label: 'Sí' },
                        ] as Array<{ id: SubrayadoMode; label: string }>
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() =>
                            setParams((p) => ({ ...p, subrayado: opt.id }))
                          }
                          className={cn(
                            'h-9 text-xs font-medium rounded-[5px] transition-colors cursor-pointer',
                            params.subrayado === opt.id
                              ? 'bg-[var(--surface)] text-[var(--active-text)] shadow-xs'
                              : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                          )}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-medium text-[var(--text-muted)]">
                      Modelo:
                    </span>
                    {readyProviders.length > 0 ? (
                      <>
                        <SelectInput
                          aria-label="Proveedor de IA Persuader"
                          value={effectiveProviderId}
                          onChange={(e) => {
                            const nextProvId = e.target.value as ProviderId;
                            setSelectedProviderId(nextProvId);
                            const prov = readyProviders.find(
                              (p) => p.id === nextProvId
                            );
                            const firstModel = prov?.models.find(
                              (m) => m.enabled !== false
                            );
                            setSelectedModelId(firstModel?.id ?? '');
                          }}
                          className="w-40 h-9"
                        >
                          {readyProviders.map((prov) => (
                            <option key={prov.id} value={prov.id}>
                              {prov.name}
                            </option>
                          ))}
                        </SelectInput>
                        <SelectInput
                          aria-label="Modelo de IA Persuader"
                          value={effectiveModelId}
                          onChange={(e) => setSelectedModelId(e.target.value)}
                          className="w-56 h-9"
                        >
                          {activeProviderModels.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.label} ({m.id})
                            </option>
                          ))}
                        </SelectInput>
                      </>
                    ) : (
                      <span className="text-xs text-[var(--warning-text)] font-medium">
                        Sin modelos activos y verificados.
                      </span>
                    )}
                  </div>
                </div>

                <Button
                  variant="primary"
                  size="lg"
                  loading={isRunning}
                  disabled={!modelReadyToRun || !persuaderInput.trim()}
                  onClick={handleRunPersuader}
                >
                  <Sparkles className="w-4 h-4" />
                  Convertir a versión persuasiva
                </Button>
              </div>
            </CardBody>
          </Card>

          {/* Resultado Tab 2 */}
          {persuaderOutput.trim() && (
            <Card>
              <CardHeader className="flex-wrap">
                <div className="flex items-center gap-3 flex-wrap">
                  <h2 className="text-base font-medium text-[var(--text)]">
                    Resultado persuasivo
                  </h2>

                  <div className="inline-flex rounded-[6px] border border-[var(--border)] bg-[var(--surface-secondary)] p-0.5">
                    <button
                      type="button"
                      onClick={() => setTab2ViewingVersion('persuasive')}
                      className={cn(
                        'h-8 px-2.5 text-xs font-medium rounded-[4px] cursor-pointer',
                        tab2ViewingVersion === 'persuasive'
                          ? 'bg-[var(--surface)] text-[var(--active-text)] shadow-xs'
                          : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                      )}
                    >
                      Versión persuasiva
                    </button>
                    <button
                      type="button"
                      onClick={() => setTab2ViewingVersion('editorial')}
                      className={cn(
                        'h-8 px-2.5 text-xs font-medium rounded-[4px] cursor-pointer',
                        tab2ViewingVersion === 'editorial'
                          ? 'bg-[var(--surface)] text-[var(--active-text)] shadow-xs'
                          : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                      )}
                    >
                      Versión editorial (entrada)
                    </button>
                  </div>

                  <span className="text-xs text-[var(--text-muted)] tabular-nums">
                    {countWords(tab2DisplayedBody).toLocaleString()} palabras
                  </span>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <div className="inline-flex rounded-[6px] border border-[var(--border)] bg-[var(--surface-secondary)] p-0.5">
                    <button
                      type="button"
                      onClick={() => setTab2PreviewMode('rendered')}
                      className={cn(
                        'h-8 px-2.5 text-xs font-medium rounded-[4px] inline-flex items-center gap-1 cursor-pointer',
                        tab2PreviewMode === 'rendered'
                          ? 'bg-[var(--surface)] text-[var(--text)] shadow-xs'
                          : 'text-[var(--text-muted)]'
                      )}
                    >
                      <Eye className="w-3.5 h-3.5" />
                      Vista previa
                    </button>
                    <button
                      type="button"
                      onClick={() => setTab2PreviewMode('edit')}
                      className={cn(
                        'h-8 px-2.5 text-xs font-medium rounded-[4px] inline-flex items-center gap-1 cursor-pointer',
                        tab2PreviewMode === 'edit'
                          ? 'bg-[var(--surface)] text-[var(--text)] shadow-xs'
                          : 'text-[var(--text-muted)]'
                      )}
                    >
                      <FilePenLine className="w-3.5 h-3.5" />
                      Editar
                    </button>
                  </div>

                  <Button
                    size="sm"
                    variant="secondary"
                    loading={exportingPdf}
                    onClick={() =>
                      handleDownloadDocument(
                        tab2DisplayedBody,
                        docTitle || 'documento',
                        tab2ViewingVersion === 'editorial'
                          ? 'editorial'
                          : 'persuasivo',
                        'pdf'
                      )
                    }
                  >
                    <Download className="w-3.5 h-3.5" />
                    PDF
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      handleDownloadDocument(
                        tab2DisplayedBody,
                        docTitle || 'documento',
                        tab2ViewingVersion === 'editorial'
                          ? 'editorial'
                          : 'persuasivo',
                        'md'
                      )
                    }
                  >
                    .MD
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      handleDownloadDocument(
                        tab2DisplayedBody,
                        docTitle || 'documento',
                        tab2ViewingVersion === 'editorial'
                          ? 'editorial'
                          : 'persuasivo',
                        'txt'
                      )
                    }
                  >
                    .TXT
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      handleCopyText(
                        tab2DisplayedBody,
                        'Texto persuasivo copiado'
                      )
                    }
                  >
                    <Copy className="w-3.5 h-3.5" />
                    Copiar
                  </Button>
                  {persuaderObservations.trim() && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        handleCopyText(
                          persuaderObservations,
                          'Observaciones copiadas'
                        )
                      }
                    >
                      <Copy className="w-3.5 h-3.5" />
                      Copiar observaciones
                    </Button>
                  )}
                </div>
              </CardHeader>

              <CardBody className="p-5 space-y-4">
                {/* Avisos de separador o truncamiento */}
                {tab2Warnings.length > 0 && (
                  <AlertBanner tone="warning">
                    <ul className="list-disc pl-4 space-y-1 text-xs">
                      {tab2Warnings.map((w, i) => (
                        <li key={i}>{w}</li>
                      ))}
                    </ul>
                  </AlertBanner>
                )}

                {/* Validaciones automáticas no bloqueantes */}
                {persuaderValidation &&
                  (persuaderValidation.missingNumbers.length > 0 ||
                    persuaderValidation.addedNumbers.length > 0 ||
                    persuaderValidation.wordCountWarning ||
                    persuaderValidation.headingsChanged) && (
                    <AlertBanner
                      tone="warning"
                      title="Revisión automática de fidelidad (no bloqueante)"
                    >
                      <ul className="list-disc pl-4 space-y-1 text-xs mt-1">
                        {persuaderValidation.missingNumbers.length > 0 && (
                          <li>
                            <strong>Cifras omitidas en salida:</strong>{' '}
                            {persuaderValidation.missingNumbers.join(', ')}
                          </li>
                        )}
                        {persuaderValidation.addedNumbers.length > 0 && (
                          <li>
                            <strong>Cifras nuevas no presentes en entrada:</strong>{' '}
                            {persuaderValidation.addedNumbers.join(', ')}
                          </li>
                        )}
                        {persuaderValidation.wordCountWarning && (
                          <li>
                            <strong>Variación de extensión:</strong>{' '}
                            {persuaderValidation.inputWords.toLocaleString()}{' '}
                            palabras en entrada →{' '}
                            {persuaderValidation.outputWords.toLocaleString()}{' '}
                            palabras en salida (
                            {Math.round(persuaderValidation.wordRatio * 100)}%,
                            rango esperado 95%–125%).
                          </li>
                        )}
                        {persuaderValidation.headingsChanged && (
                          <li>
                            <strong>Cantidad de títulos cambiada:</strong>{' '}
                            {persuaderValidation.inputHeadingsCount} títulos
                            (#/##/###) en entrada vs{' '}
                            {persuaderValidation.outputHeadingsCount} en salida.
                          </li>
                        )}
                      </ul>
                    </AlertBanner>
                  )}

                {tab2PreviewMode === 'edit' ? (
                  <TextArea
                    rows={18}
                    value={tab2DisplayedBody}
                    onChange={(e) => setTab2DisplayedBody(e.target.value)}
                    className="font-mono-code text-xs leading-relaxed"
                  />
                ) : (
                  <div className="p-5 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] max-h-[620px] overflow-y-auto">
                    <MarkdownDocumentPreview content={tab2DisplayedBody} />
                  </div>
                )}

                {persuaderObservations.trim() && (
                  <div className="rounded-[6px] border border-[var(--border)] bg-[var(--surface-secondary)]">
                    <button
                      type="button"
                      onClick={() => setShowPersuaderObs((v) => !v)}
                      className="w-full px-4 py-2.5 flex items-center justify-between text-xs font-medium text-[var(--text)] cursor-pointer"
                    >
                      <span>Observaciones del Persuader (Prompt 2.2)</span>
                      {showPersuaderObs ? (
                        <ChevronDown className="w-4 h-4" />
                      ) : (
                        <ChevronRight className="w-4 h-4" />
                      )}
                    </button>
                    {showPersuaderObs && (
                      <div className="px-4 pb-3 pt-1 text-xs text-[var(--text-muted)] whitespace-pre-wrap leading-relaxed border-t border-[var(--border)]">
                        {persuaderObservations}
                      </div>
                    )}
                  </div>
                )}
              </CardBody>
            </Card>
          )}
        </div>
      )}

      {/* ==================== TAB 3: DOCUMENTOS (HISTORIAL) ==================== */}
      {activeTab === 'documentos' && (
        <div>
          {savedDocs.length === 0 ? (
            <EmptyState
              icon={History}
              title="Aún no hay documentos guardados"
              description="Cuando ejecutes el Formatter, Refiner o Persuader, tus documentos y todas sus versiones quedarán guardados aquí automáticamente."
              action={
                <Button
                  variant="primary"
                  onClick={() => setActiveTab('formatter')}
                >
                  Ir a Formatter y Refiner
                </Button>
              }
            />
          ) : (
            <Card>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[var(--border)] bg-[var(--surface-secondary)] text-xs font-medium text-[var(--text-muted)]">
                      <th className="py-3 px-4">Título</th>
                      <th className="py-3 px-4">Pasos realizados</th>
                      <th className="py-3 px-4 text-right">Palabras</th>
                      <th className="py-3 px-4 whitespace-nowrap">Fecha</th>
                      <th className="py-3 px-4 text-right">Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)] text-sm">
                    {savedDocs.map((doc) => {
                      const steps: string[] = [];
                      if (doc.formatterOutput) steps.push('Formatter (2)');
                      if (doc.refinerOutput) steps.push('Refiner (2.1)');
                      if (doc.persuaderOutput) steps.push('Persuader (2.2)');

                      const mainText =
                        doc.persuaderOutput ||
                        doc.refinerOutput ||
                        doc.formatterOutput ||
                        doc.rawTranscript;
                      const variant: 'editorial' | 'persuasivo' =
                        doc.persuaderOutput ? 'persuasivo' : 'editorial';

                      return (
                        <tr
                          key={doc.id}
                          className="hover:bg-[var(--surface-secondary)]/60 transition-colors"
                        >
                          <td className="py-3.5 px-4 max-w-sm">
                            <p className="font-medium text-[var(--text)] truncate">
                              {doc.title}
                            </p>
                            {doc.sourceFileName && (
                              <p className="text-xs text-[var(--text-muted)] truncate">
                                Archivo: {doc.sourceFileName}
                              </p>
                            )}
                          </td>
                          <td className="py-3.5 px-4 text-xs text-[var(--text-muted)]">
                            {steps.length > 0 ? steps.join(' · ') : 'Solo entrada'}
                          </td>
                          <td className="py-3.5 px-4 text-xs text-right tabular-nums text-[var(--text)]">
                            {countWords(mainText).toLocaleString()}
                          </td>
                          <td className="py-3.5 px-4 text-xs text-[var(--text-muted)] tabular-nums whitespace-nowrap">
                            {formatDateTime(doc.updatedAt)}
                          </td>
                          <td className="py-3.5 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => handleOpenSavedDoc(doc)}
                              >
                                Abrir
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() =>
                                  handleDownloadDocument(
                                    mainText,
                                    doc.title,
                                    variant,
                                    'pdf'
                                  )
                                }
                                title="Descargar PDF"
                              >
                                <Download className="w-3.5 h-3.5" />
                                PDF
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() =>
                                  handleDownloadDocument(
                                    mainText,
                                    doc.title,
                                    variant,
                                    'md'
                                  )
                                }
                                title="Descargar Markdown"
                              >
                                .MD
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() =>
                                  handleDownloadDocument(
                                    mainText,
                                    doc.title,
                                    variant,
                                    'txt'
                                  )
                                }
                                title="Descargar TXT"
                              >
                                .TXT
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => setDeleteTarget(doc)}
                                title="Eliminar"
                                className="text-[var(--danger)]"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </Button>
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
        </div>
      )}

      {/* Registro permanente abajo de todo (IndexedDB: trabajos chicos y grandes) */}
      {activeTab !== 'documentos' && (
        <Card className="mt-6">
          <CardHeader className="flex-wrap">
            <div className="flex items-center gap-2.5">
              <Database className="w-4 h-4 text-[var(--primary)] shrink-0" />
              <div>
                <h2 className="text-base font-medium text-[var(--text)]">
                  Registro de prompts y resultados ({savedDocs.length})
                </h2>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  Todos los trabajos (chicos y grandes) se guardan en IndexedDB. Haz clic en cualquiera para ver su resultado sin volver a ejecutar el prompt.
                </p>
              </div>
            </div>
            {isRunning && progressLabel && (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--active-text)]">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                {progressLabel}
              </span>
            )}
          </CardHeader>
          <CardBody className="p-0">
            {savedDocs.length === 0 ? (
              <div className="p-6 text-center text-xs text-[var(--text-muted)]">
                Cuando ejecutes Formatear, Refinar o Persuader, cada trabajo quedará registrado aquí y guardado en IndexedDB.
              </div>
            ) : (
              <div className="divide-y divide-[var(--border)]">
                {savedDocs.map((doc) => {
                  const isActiveRunning =
                    isRunning && activeDocId === doc.id;
                  const steps: string[] = [];
                  if (doc.formatterOutput) steps.push('Prompt 2 (Formatter)');
                  if (doc.refinerOutput) steps.push('Prompt 2.1 (Refiner)');
                  if (doc.persuaderOutput) steps.push('Prompt 2.2 (Persuader)');

                  const mainText =
                    doc.persuaderOutput ||
                    doc.refinerOutput ||
                    doc.formatterOutput ||
                    doc.rawTranscript;
                  const totalBytes =
                    (doc.rawTranscript?.length ?? 0) +
                    (doc.formatterOutput?.length ?? 0) +
                    (doc.refinerOutput?.length ?? 0) +
                    (doc.persuaderOutput?.length ?? 0);
                  const sizeLabel =
                    totalBytes >= 1024 * 1024
                      ? `${(totalBytes / (1024 * 1024)).toFixed(1)} MB`
                      : `${Math.max(1, Math.round(totalBytes / 1024))} KB`;

                  return (
                    <div
                      key={doc.id}
                      onClick={() => handleOpenSavedDoc(doc)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handleOpenSavedDoc(doc);
                        }
                      }}
                      className={cn(
                        'px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer transition-colors hover:bg-[var(--surface-secondary)]/70',
                        activeDocId === doc.id && 'bg-[var(--active-bg)]/30'
                      )}
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          {isActiveRunning ||
                          doc.executionStatus?.startsWith('running_') ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--primary)] shrink-0" />
                          ) : doc.executionStatus === 'error' ? (
                            <Clock className="w-3.5 h-3.5 text-[var(--danger)] shrink-0" />
                          ) : (
                            <CheckCircle2 className="w-3.5 h-3.5 text-[var(--success-text)] shrink-0" />
                          )}
                          <p className="text-sm font-medium text-[var(--text)] truncate">
                            {doc.title}
                          </p>
                          <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                            · {sizeLabel} en IndexedDB
                          </span>
                        </div>
                        <p className="text-xs text-[var(--text-muted)] tabular-nums">
                          {isActiveRunning
                            ? progressLabel || doc.lastRunSummary || 'Procesando…'
                            : doc.lastRunPromptName ||
                              (steps.length > 0
                                ? steps.join(' · ')
                                : 'Solo transcripción')}{' '}
                          · {countWords(mainText).toLocaleString()} palabras
                          {doc.modelId ? ` · ${doc.modelId}` : ''} ·{' '}
                          {formatDateTime(doc.updatedAt)}
                        </p>
                      </div>

                      <div
                        className="flex items-center gap-1.5 shrink-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => handleOpenSavedDoc(doc)}
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Ver</span>
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setDeleteTarget(doc)}
                          aria-label={`Eliminar ${doc.title}`}
                          className="text-[var(--danger)]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardBody>
        </Card>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Eliminar documento guardado"
        description={`¿Seguro que deseas eliminar "${deleteTarget?.title ?? ''}" y todas sus versiones del historial local?`}
        confirmLabel="Eliminar"
        danger
        loading={deletingDoc}
        onConfirm={handleDeleteSavedDoc}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
