'use client';

import * as React from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  ClipboardPaste,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileCode2,
  FileText,
  FlaskConical,
  Globe,
  Layers,
  Play,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Square,
  Target,
  Trash2,
  Upload,
  Users,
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
import { StatusBadge, type StatusTone } from '@/components/ui/StatusBadge';
import { flattenReadyModels, resolveProviderModelLabel } from '@/lib/ai/provider-filters';
import { readDocumentFile } from '@/lib/documents/file-reader';
import { recordAppError } from '@/lib/errors/error-logger';
import { resolveReengineeringPromptForPiece } from '@/lib/prompts-library/function-bindings';
import {
  exportReengineeringToDocx,
  exportReengineeringToMarkdown,
  exportReengineeringToPdf,
} from '@/lib/reingenieria/export';
import {
  extractCopyFromHtmlClient,
  parseReengineeringOutput,
  unwrapOuterMarkdownFence,
} from '@/lib/reingenieria/parser';
import {
  deleteReengineeringRecord,
  listReengineeringRecords,
  saveReengineeringRecord,
} from '@/lib/reingenieria/storage';
import {
  getDisplayReengineeringName,
  REENGINEERING_PIECE_LABELS,
  REENGINEERING_PIECE_OPTIONS,
  type ReengineeringPieceType,
  type ReengineeringRecord,
  type ReengineeringSourceMode,
  type ReengineeringStatus,
} from '@/lib/reingenieria/types';
import { getCachedSnapshot, getRepository } from '@/lib/repositories';
import type { AIProviderConfig, ProviderId } from '@/lib/types/domain';
import {
  cn,
  formatDateTime,
  formatFileSize,
  formatNumber,
  generateId,
  parseJsonResponseSafely,
} from '@/lib/utils';

type PipelineStage = 'idle' | 'extracting' | 'analyzing' | 'done' | 'error';
type ResultTab = 'tablero' | 'matriz' | 'markdown';

const STATUS_BADGE_MAP: Record<
  ReengineeringStatus,
  { label: string; tone: StatusTone }
> = {
  ok: { label: 'Completado', tone: 'success' },
  parcial: { label: 'Parcial', tone: 'warning' },
  error: { label: 'Error', tone: 'error' },
};

const SOURCE_MODE_TABS: Array<{
  id: ReengineeringSourceMode;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'url', label: 'URL web', icon: Globe },
  { id: 'file', label: 'Archivo (HTML, PDF, Word, MD, TXT)', icon: Upload },
  { id: 'text', label: 'Copiar y pegar texto', icon: ClipboardPaste },
];

function encodeReadySelection(providerId: ProviderId, modelId: string): string {
  return `${providerId}::${modelId}`;
}

function countWordsSimple(text: string): number {
  const clean = text.trim();
  if (!clean) return 0;
  return clean.split(/\s+/).length;
}

function renderInlineMarkdown(text: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const tokenRe = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*\n]+\*)/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  let k = 0;

  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > lastIdx) {
      nodes.push(text.slice(lastIdx, match.index));
    }
    const tok = match[0];
    if (tok.startsWith('`') && tok.endsWith('`')) {
      nodes.push(
        <code
          key={`c-${k++}`}
          className="px-1.5 py-0.5 rounded-[4px] bg-[var(--surface-secondary)] border border-[var(--border)] text-[12px] font-mono-code"
        >
          {tok.slice(1, -1)}
        </code>
      );
    } else if (tok.startsWith('**') && tok.endsWith('**')) {
      nodes.push(
        <strong key={`b-${k++}`} className="font-semibold text-[var(--text)]">
          {tok.slice(2, -2)}
        </strong>
      );
    } else if (tok.startsWith('*') && tok.endsWith('*')) {
      nodes.push(
        <em key={`i-${k++}`} className="italic">
          {tok.slice(1, -1)}
        </em>
      );
    }
    lastIdx = match.index + tok.length;
  }

  if (lastIdx < text.length) {
    nodes.push(text.slice(lastIdx));
  }
  return nodes;
}

const ReengineeringMarkdownView = React.memo(function ReengineeringMarkdownView({
  markdown,
}: {
  markdown: string;
}) {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const elements: React.ReactNode[] = [];
  let i = 0;
  let keyCounter = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (line.trim().startsWith('```')) {
      const lang = line.trim().slice(3).trim();
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      elements.push(
        <div
          key={`code-${keyCounter++}`}
          className="my-3 rounded-[6px] border border-[var(--border)] bg-[var(--surface-secondary)] overflow-hidden"
        >
          {lang && (
            <div className="px-3 py-1.5 border-b border-[var(--border)] text-[11px] font-medium uppercase tracking-wide text-[var(--text-muted)]">
              {lang}
            </div>
          )}
          <pre className="p-3 text-xs font-mono-code overflow-x-auto leading-relaxed text-[var(--text)] whitespace-pre-wrap">
            {codeLines.join('\n')}
          </pre>
        </div>
      );
      continue;
    }

    if (
      line.trim().startsWith('|') &&
      i + 1 < lines.length &&
      /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1])
    ) {
      const parseRow = (r: string) =>
        r
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((cell) => cell.trim());

      const headers = parseRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        rows.push(parseRow(lines[i]));
        i += 1;
      }
      elements.push(
        <div
          key={`tbl-${keyCounter++}`}
          className="my-3 overflow-x-auto rounded-[6px] border border-[var(--border)]"
        >
          <table className="w-full text-left border-collapse text-xs">
            <thead className="bg-[var(--surface-secondary)] border-b border-[var(--border)]">
              <tr>
                {headers.map((h, idx) => (
                  <th
                    key={idx}
                    className="px-3 py-2 font-medium text-[var(--text)] whitespace-nowrap"
                  >
                    {renderInlineMarkdown(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {rows.map((row, rIdx) => (
                <tr key={rIdx} className="hover:bg-[var(--surface-secondary)]/50">
                  {headers.map((_, cIdx) => (
                    <td key={cIdx} className="px-3 py-2 text-[var(--text)] align-top">
                      {renderInlineMarkdown(row[cIdx] ?? '')}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    const headingMatch = /^(#{1,4})\s+(.*)$/.exec(line);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const content = renderInlineMarkdown(headingMatch[2]);
      const cls =
        level === 1
          ? 'text-xl font-semibold text-[var(--text)] mt-4 mb-2 pb-2 border-b border-[var(--border)]'
          : level === 2
            ? 'text-base font-semibold text-[var(--text)] mt-5 mb-2'
            : level === 3
              ? 'text-sm font-semibold text-[var(--text)] mt-4 mb-1.5'
              : 'text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)] mt-3 mb-1';
      elements.push(
        <div key={`h-${keyCounter++}`} className={cls}>
          {content}
        </div>
      );
      i += 1;
      continue;
    }

    if (/^\s*---+\s*$/.test(line)) {
      elements.push(
        <hr key={`hr-${keyCounter++}`} className="my-4 border-[var(--border)]" />
      );
      i += 1;
      continue;
    }

    if (line.trim().startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i += 1;
      }
      elements.push(
        <blockquote
          key={`bq-${keyCounter++}`}
          className="my-2.5 pl-3 border-l border-[var(--border-hover)] text-sm text-[var(--text-muted)] space-y-1"
        >
          {quoteLines.map((ql, idx) => (
            <p key={idx}>{renderInlineMarkdown(ql)}</p>
          ))}
        </blockquote>
      );
      continue;
    }

    if (/^\s*(?:[-*•]|\d+\.)\s+/.test(line)) {
      const isOrdered = /^\s*\d+\.\s+/.test(line);
      const items: string[] = [];
      while (
        i < lines.length &&
        /^\s*(?:[-*•]|\d+\.)\s+/.test(lines[i])
      ) {
        items.push(lines[i].replace(/^\s*(?:[-*•]|\d+\.)\s+/, ''));
        i += 1;
      }
      const ListTag = isOrdered ? 'ol' : 'ul';
      elements.push(
        <ListTag
          key={`list-${keyCounter++}`}
          className={cn(
            'my-2 pl-5 space-y-1 text-sm text-[var(--text)]',
            isOrdered ? 'list-decimal' : 'list-disc'
          )}
        >
          {items.map((item, idx) => (
            <li key={idx} className="leading-relaxed">
              {renderInlineMarkdown(item)}
            </li>
          ))}
        </ListTag>
      );
      continue;
    }

    if (!line.trim()) {
      i += 1;
      continue;
    }

    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !lines[i].trim().startsWith('#') &&
      !lines[i].trim().startsWith('```') &&
      !lines[i].trim().startsWith('|') &&
      !lines[i].trim().startsWith('>') &&
      !/^\s*(?:[-*•]|\d+\.)\s+/.test(lines[i]) &&
      !/^\s*---+\s*$/.test(lines[i])
    ) {
      paraLines.push(lines[i].trim());
      i += 1;
    }
    elements.push(
      <p
        key={`p-${keyCounter++}`}
        className="my-2 text-sm text-[var(--text)] leading-relaxed"
      >
        {renderInlineMarkdown(paraLines.join(' '))}
      </p>
    );
  }

  return <div className="space-y-0.5">{elements}</div>;
});

function formatStreamErrorForUser(raw: string): string {
  const lower = raw.toLowerCase();
  if (
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('network')
  ) {
    return 'Sin conexión o el servidor local no respondió. Verifica tu conexión e inténtalo de nuevo.';
  }
  if (lower.includes('429') || lower.includes('quota') || lower.includes('resource_exhausted')) {
    return 'Se alcanzó el límite temporal o de cuota del modelo. Espera unos segundos o selecciona otro modelo.';
  }
  if (lower.includes('llave api') || lower.includes('api key') || lower.includes('401') || lower.includes('403')) {
    return 'Clave de API no disponible o rechazada. Revisa la configuración en Configuración > Proveedores de IA.';
  }
  return raw;
}

export function ReingenieriaView() {
  const { notify } = useApp();
  const initialSnap = React.useMemo(() => getCachedSnapshot(), []);

  // AI providers & models
  const [providers, setProviders] = React.useState<AIProviderConfig[]>(
    () => initialSnap.providers ?? []
  );
  const readyModels = React.useMemo(
    () => flattenReadyModels(providers),
    [providers]
  );
  const [selectedChoiceKey, setSelectedChoiceKey] = React.useState('');

  const activeChoice = React.useMemo(() => {
    if (readyModels.length === 0) return null;
    if (selectedChoiceKey) {
      const match = readyModels.find(
        (item) =>
          encodeReadySelection(item.provider.id, item.model.id) === selectedChoiceKey
      );
      if (match) return match;
    }
    for (const item of readyModels) {
      if (item.model.id === item.provider.defaultModelId) {
        return item;
      }
    }
    return readyModels[0];
  }, [readyModels, selectedChoiceKey]);

  const activeChoiceValue = activeChoice
    ? encodeReadySelection(activeChoice.provider.id, activeChoice.model.id)
    : '';

  // Form inputs (exact order: Name -> Content Input -> Copy Piece Type -> Model & Run)
  const [pieceName, setPieceName] = React.useState('');
  const [sourceMode, setSourceMode] = React.useState<ReengineeringSourceMode>('url');
  const [urlInput, setUrlInput] = React.useState('');
  const [pastedText, setPastedText] = React.useState('');
  const [uploadedFileName, setUploadedFileName] = React.useState('');
  const [uploadedFileSize, setUploadedFileSize] = React.useState(0);
  const [uploadedFileText, setUploadedFileText] = React.useState('');
  const [readingFile, setReadingFile] = React.useState(false);
  const [isDragging, setIsDragging] = React.useState(false);
  const [pieceType, setPieceType] =
    React.useState<ReengineeringPieceType>('sales-letter');

  // Resolved active prompt metadata for current pieceType
  const [activePromptMeta, setActivePromptMeta] = React.useState<{
    id: string;
    name: string;
    versionLabel: string;
    versionNumber: number;
    sourceScope: 'piece' | 'master';
    content: string;
  } | null>(null);

  // Pipeline & active dashboard result
  const [stage, setStage] = React.useState<PipelineStage>('idle');
  const [stageError, setStageError] = React.useState<string | null>(null);
  const [urlWarning, setUrlWarning] = React.useState<string | null>(null);
  const [streamingText, setStreamingText] = React.useState('');
  const [activeRecord, setActiveRecord] =
    React.useState<ReengineeringRecord | null>(null);
  const [resultTab, setResultTab] = React.useState<ResultTab>('tablero');
  const [rawMarkdownToggle, setRawMarkdownToggle] = React.useState(false);
  const [copiedId, setCopiedId] = React.useState<string | null>(null);
  const [exportingFormat, setExportingFormat] = React.useState<
    'pdf' | 'docx' | null
  >(null);

  // History table state
  const [historyList, setHistoryList] = React.useState<ReengineeringRecord[]>([]);
  const [historySearch, setHistorySearch] = React.useState('');
  const [historyPieceFilter, setHistoryPieceFilter] = React.useState<
    'todas' | ReengineeringPieceType
  >('todas');
  const [deleteTarget, setDeleteTarget] =
    React.useState<ReengineeringRecord | null>(null);

  const fileInputRef = React.useRef<HTMLInputElement | null>(null);
  const abortControllerRef = React.useRef<AbortController | null>(null);
  const latestStreamRef = React.useRef('');
  const dashboardRef = React.useRef<HTMLDivElement | null>(null);

  const isRunning = stage === 'extracting' || stage === 'analyzing';

  const refreshHistory = React.useCallback(async () => {
    try {
      const rows = await listReengineeringRecords();
      setHistoryList(rows);
    } catch {
      // Ignore initial indexedDB unavailable warnings
    }
  }, []);

  React.useEffect(() => {
    let active = true;
    getRepository()
      .listProviders()
      .then((list) => {
        if (active) setProviders(list);
      })
      .catch(() => {});
    listReengineeringRecords()
      .then((rows) => {
        if (active) setHistoryList(rows);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  React.useEffect(() => {
    let active = true;
    resolveReengineeringPromptForPiece(pieceType)
      .then((resolved) => {
        if (!active || !resolved) return;
        setActivePromptMeta({
          id: resolved.prompt.id,
          name: resolved.prompt.name,
          versionLabel: resolved.versionLabel,
          versionNumber: resolved.versionNumber,
          sourceScope: resolved.sourceScope,
          content: resolved.content,
        });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [pieceType]);

  const handleFilePicked = async (file: File | null) => {
    if (!file) return;
    setStageError(null);
    setReadingFile(true);
    try {
      const lower = file.name.toLowerCase();
      let extractedText = '';
      if (lower.endsWith('.html') || lower.endsWith('.htm')) {
        const rawHtml = await file.text();
        const parsed = extractCopyFromHtmlClient(rawHtml);
        extractedText = parsed.text;
        if (!pieceName.trim() && parsed.title) {
          setPieceName(parsed.title.slice(0, 90));
        }
      } else if (
        lower.endsWith('.pdf') ||
        lower.endsWith('.docx') ||
        lower.endsWith('.md') ||
        lower.endsWith('.markdown') ||
        lower.endsWith('.txt')
      ) {
        const parsed = await readDocumentFile(file);
        extractedText = parsed.pages.map((p) => p.text).join('\n\n').trim();
        if (!pieceName.trim() && parsed.title) {
          setPieceName(parsed.title.slice(0, 90));
        }
      } else {
        throw new Error(
          `Formato no compatible ("${file.name}"). Sube HTML (.html/.htm), PDF (.pdf), Word (.docx), Markdown (.md) o TXT (.txt).`
        );
      }

      if (!extractedText || countWordsSimple(extractedText) < 5) {
        throw new Error(
          `No se encontró texto legible en "${file.name}". Verifica que el archivo contenga copy seleccionable.`
        );
      }

      setUploadedFileName(file.name);
      setUploadedFileSize(file.size);
      setUploadedFileText(extractedText);
      notify({
        tone: 'success',
        title: 'Archivo cargado',
        description: `${file.name} (${formatNumber(countWordsSimple(extractedText))} palabras extraídas).`,
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'No se pudo leer el archivo.';
      setStageError(msg);
      setUploadedFileName('');
      setUploadedFileSize(0);
      setUploadedFileText('');
    } finally {
      setReadingFile(false);
    }
  };

  const handleCopyText = async (
    text: string,
    id: string,
    successTitle = 'Copiado al portapapeles'
  ) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
      notify({ tone: 'success', title: successTitle });
    } catch {
      notify({
        tone: 'error',
        title: 'No se pudo copiar',
        description: 'Tu navegador bloqueó el acceso al portapapeles.',
      });
    }
  };

  const executeReengineeringStream = async (params: {
    record: ReengineeringRecord;
    urlForContext?: string;
    useUrlContext: boolean;
    partialMarkdown?: string;
    signal: AbortSignal;
  }): Promise<{
    rawText: string;
    truncated: boolean;
    requestedModelId: string;
    usedModelId: string;
    fallbackTriggered: boolean;
    fallbackReason?: string;
  }> => {
    let accumulated = params.partialMarkdown ?? '';
    latestStreamRef.current = accumulated;
    setStreamingText(accumulated);

    let lastFlushMs = 0;
    let flushTimer: ReturnType<typeof setTimeout> | null = null;
    const flushStream = (force = false) => {
      latestStreamRef.current = accumulated;
      const now =
        typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (force || now - lastFlushMs >= 140) {
        if (flushTimer) {
          clearTimeout(flushTimer);
          flushTimer = null;
        }
        lastFlushMs = now;
        setStreamingText(accumulated);
        return;
      }
      if (!flushTimer) {
        flushTimer = setTimeout(() => {
          flushTimer = null;
          lastFlushMs =
            typeof performance !== 'undefined' ? performance.now() : Date.now();
          setStreamingText(latestStreamRef.current);
        }, 140);
      }
    };

    const resolvedPrompt =
      (await resolveReengineeringPromptForPiece(params.record.pieceType).catch(
        () => undefined
      )) ?? undefined;

    const providerObj = providers.find((p) => p.id === params.record.providerId);
    const response = await fetch('/api/ai/reingenieria', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: params.signal,
      body: JSON.stringify({
        providerId: params.record.providerId,
        modelId: params.record.requestedModelId,
        apiKey: providerObj?.apiKey || undefined,
        name: params.record.name,
        pieceType: params.record.pieceType,
        sourceMode: params.record.sourceMode,
        sourceLabel: params.record.sourceLabel,
        copyText: params.record.extractedText,
        url: params.urlForContext,
        useUrlContext: params.useUrlContext,
        customSystemPrompt:
          resolvedPrompt?.content || activePromptMeta?.content || undefined,
        partialMarkdown: params.partialMarkdown,
      }),
    });

    const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
    if (!response.ok || !response.body || !contentType.includes('application/x-ndjson')) {
      let errMessage = 'No se pudo completar la reingeniería de copy.';
      try {
        const errPayload = await parseJsonResponseSafely<{ error?: string }>(response);
        if (errPayload.error) errMessage = errPayload.error;
      } catch {
        // use default error
      }
      throw Object.assign(new Error(errMessage), { httpStatus: response.status });
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let truncated = false;
    let doneReceived = false;
    let requestedModelId = params.record.requestedModelId;
    let usedModelId = params.record.requestedModelId;
    let fallbackTriggered = false;
    let fallbackReason: string | undefined;

    const handleEventLine = (rawLine: string) => {
      const trimmed = rawLine.trim();
      if (!trimmed) return;
      let evt: {
        type?: 'start' | 'ping' | 'delta' | 'done' | 'error';
        text?: string;
        truncated?: boolean;
        error?: string;
        requestedModelId?: string;
        usedModelId?: string;
        fallbackTriggered?: boolean;
        fallbackReason?: string;
      };
      try {
        evt = JSON.parse(trimmed);
      } catch {
        return;
      }

      if (evt.type === 'start' || evt.type === 'ping') return;
      if (evt.type === 'delta' && evt.text) {
        accumulated += evt.text;
        flushStream(false);
      } else if (evt.type === 'error') {
        throw new Error(evt.error || 'Error en transmisión de IA.');
      } else if (evt.type === 'done') {
        doneReceived = true;
        truncated = Boolean(evt.truncated);
        if (evt.requestedModelId) requestedModelId = evt.requestedModelId;
        if (evt.usedModelId) usedModelId = evt.usedModelId;
        if (evt.fallbackTriggered) fallbackTriggered = true;
        if (evt.fallbackReason) fallbackReason = evt.fallbackReason;
      }
    };

    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';
        for (const rawLine of lines) {
          handleEventLine(rawLine);
        }
      }
      if (buffer.trim()) handleEventLine(buffer);
    } finally {
      if (flushTimer) {
        clearTimeout(flushTimer);
        flushTimer = null;
      }
      flushStream(true);
    }

    if (!doneReceived) {
      if (accumulated.trim().length > 100) {
        truncated = true;
      } else {
        throw new Error(
          'La conexión se cerró antes de recibir el análisis completo. Inténtalo nuevamente.'
        );
      }
    }

    return {
      rawText: accumulated,
      truncated,
      requestedModelId,
      usedModelId,
      fallbackTriggered,
      fallbackReason,
    };
  };

  const handleRunReengineering = async () => {
    setStageError(null);
    setUrlWarning(null);

    if (!activeChoice) {
      setStage('error');
      setStageError(
        'No hay modelos activos. Habilita un proveedor en Configuración > Proveedores de IA.'
      );
      return;
    }

    const trimmedUrl = urlInput.trim();
    const trimmedText = pastedText.trim();

    if (sourceMode === 'url' && !/^https?:\/\/.+/i.test(trimmedUrl)) {
      setStageError('Ingresa una URL válida que comience por https:// o http://.');
      return;
    }
    if (sourceMode === 'file' && !uploadedFileText.trim()) {
      setStageError(
        'Sube o arrastra un archivo válido (.html, .pdf, .docx, .md o .txt) antes de analizar.'
      );
      return;
    }
    if (sourceMode === 'text' && countWordsSimple(trimmedText) < 8) {
      setStageError('Pega el texto completo de la pieza de copy (mínimo unas líneas).');
      return;
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;

    let finalExtractedText = '';
    let finalSourceLabel = '';
    let useUrlContext = false;
    let urlTitleCandidate = '';

    try {
      setStage('extracting');

      if (sourceMode === 'url') {
        const fetchRes = await fetch('/api/reingenieria/fetch-url', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({ url: trimmedUrl }),
        });
        const payload = await parseJsonResponseSafely<{
          ok?: boolean;
          url?: string;
          title?: string;
          extractedText?: string;
          warning?: string;
          error?: string;
        }>(fetchRes);

        if (!fetchRes.ok && payload.error) {
          throw new Error(payload.error);
        }

        finalSourceLabel = payload.url || trimmedUrl;
        urlTitleCandidate = payload.title?.trim() ?? '';
        finalExtractedText = payload.extractedText?.trim() ?? '';

        if (!payload.ok || countWordsSimple(finalExtractedText) < 25) {
          if (payload.warning) setUrlWarning(payload.warning);
          if (activeChoice.provider.id === 'gemini') {
            useUrlContext = true;
          } else if (!finalExtractedText) {
            throw new Error(
              payload.warning ||
                'No se pudo extraer texto desde esa URL con el proveedor seleccionado. Prueba usando Gemini, subiendo el .html guardado o pegando el copy directamente.'
            );
          }
        }
      } else if (sourceMode === 'file') {
        finalExtractedText = uploadedFileText.trim();
        finalSourceLabel = uploadedFileName || 'Archivo cargado';
      } else {
        finalExtractedText = trimmedText;
        finalSourceLabel =
          trimmedText.split('\n')[0]?.slice(0, 60).trim() || 'Copy pegado';
      }

      if (controller.signal.aborted) return;

      const resolvedPrompt = await resolveReengineeringPromptForPiece(pieceType).catch(
        () => undefined
      );

      const nowIso = new Date().toISOString();
      const baseRecord: ReengineeringRecord = {
        id: generateId(),
        name: pieceName.trim() || urlTitleCandidate.slice(0, 90) || '',
        pieceType,
        sourceMode,
        sourceLabel: finalSourceLabel,
        sourceWordCount: countWordsSimple(finalExtractedText),
        sourceCharCount: finalExtractedText.length,
        extractedText: finalExtractedText,
        providerId: activeChoice.provider.id,
        requestedModelId: activeChoice.model.id,
        usedModelId: activeChoice.model.id,
        promptId: resolvedPrompt?.prompt.id ?? activePromptMeta?.id ?? 'prompt-reingenieria-master',
        promptName:
          resolvedPrompt?.prompt.name ??
          activePromptMeta?.name ??
          'Reingeniería persuasiva — Prompt Maestro Adaptable',
        promptVersionLabel:
          resolvedPrompt?.versionLabel ?? activePromptMeta?.versionLabel ?? '1.0',
        promptVersionNumber:
          resolvedPrompt?.versionNumber ?? activePromptMeta?.versionNumber ?? 1,
        promptScope:
          resolvedPrompt?.sourceScope ?? activePromptMeta?.sourceScope ?? 'master',
        status: 'parcial',
        markdown: '',
        structured: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      setActiveRecord(baseRecord);
      setStage('analyzing');
      setResultTab('markdown');

      const result = await executeReengineeringStream({
        record: baseRecord,
        urlForContext: sourceMode === 'url' ? trimmedUrl : undefined,
        useUrlContext,
        signal: controller.signal,
      });

      const parsed = parseReengineeringOutput(result.rawText);
      const completed: ReengineeringRecord = {
        ...baseRecord,
        usedModelId: result.usedModelId,
        fallbackTriggered: result.fallbackTriggered,
        fallbackReason: result.fallbackReason,
        status: result.truncated ? 'parcial' : 'ok',
        errorMessage: result.truncated
          ? 'La respuesta alcanzó el límite de longitud.'
          : undefined,
        markdown: parsed.cleanMarkdown,
        structured: parsed.structured,
        updatedAt: new Date().toISOString(),
      };

      await saveReengineeringRecord(completed);
      await refreshHistory();
      setActiveRecord(completed);
      setStreamingText(completed.markdown);
      setResultTab(completed.structured ? 'tablero' : 'markdown');
      setRawMarkdownToggle(false);
      setStage('done');

      notify({
        tone: result.truncated
          ? 'warning'
          : result.fallbackTriggered
            ? 'warning'
            : 'success',
        title: result.truncated
          ? 'Reingeniería persuasiva parcial completada'
          : 'Reingeniería persuasiva completada',
        description: result.fallbackTriggered
          ? result.fallbackReason
          : `Análisis de ${REENGINEERING_PIECE_LABELS[pieceType]} guardado en tu histórico.`,
      });
    } catch (err) {
      if (controller.signal.aborted) {
        setStage('idle');
        notify({
          tone: 'info',
          title: 'Análisis detenido',
          description: 'Se canceló la ejecución en curso.',
        });
        return;
      }

      const rawMsg =
        err instanceof Error ? err.message : 'No se pudo completar la reingeniería.';
      const friendly = formatStreamErrorForUser(rawMsg);
      const httpStatus = (err as { httpStatus?: number } | null)?.httpStatus;
      const log = await recordAppError({
        module: 'Reingeniería persuasiva',
        action: `Analizar ${REENGINEERING_PIECE_LABELS[pieceType]}`,
        error: err,
        requestedModelId: activeChoice.model.id,
        httpStatus,
      });

      const msgWithCode = `${friendly} (Código: ${log.code})`;
      setStage('error');
      setStageError(msgWithCode);

      const partialRaw = unwrapOuterMarkdownFence(latestStreamRef.current);
      if (partialRaw.length > 100 && activeRecord) {
        const partialParsed = parseReengineeringOutput(partialRaw);
        const partialSave: ReengineeringRecord = {
          ...activeRecord,
          status: 'parcial',
          errorMessage: msgWithCode,
          markdown: partialParsed.cleanMarkdown,
          structured: partialParsed.structured,
          updatedAt: new Date().toISOString(),
        };
        await saveReengineeringRecord(partialSave).catch(() => {});
        await refreshHistory();
        setActiveRecord(partialSave);
      }
    } finally {
      abortControllerRef.current = null;
    }
  };

  const handleContinuePartial = async () => {
    if (!activeRecord || !activeChoice) return;
    setStageError(null);
    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      setStage('analyzing');
      const result = await executeReengineeringStream({
        record: {
          ...activeRecord,
          providerId: activeChoice.provider.id,
          requestedModelId: activeChoice.model.id,
        },
        urlForContext:
          activeRecord.sourceMode === 'url' ? activeRecord.sourceLabel : undefined,
        useUrlContext:
          activeRecord.sourceMode === 'url' &&
          !activeRecord.extractedText &&
          activeChoice.provider.id === 'gemini',
        partialMarkdown: activeRecord.markdown,
        signal: controller.signal,
      });

      const parsed = parseReengineeringOutput(result.rawText);
      const updated: ReengineeringRecord = {
        ...activeRecord,
        usedModelId: result.usedModelId,
        status: result.truncated ? 'parcial' : 'ok',
        errorMessage: result.truncated
          ? 'La respuesta volvió a alcanzar el límite de longitud.'
          : undefined,
        markdown: parsed.cleanMarkdown,
        structured: parsed.structured,
        updatedAt: new Date().toISOString(),
      };
      await saveReengineeringRecord(updated);
      await refreshHistory();
      setActiveRecord(updated);
      setStreamingText(updated.markdown);
      setResultTab(updated.structured ? 'tablero' : 'markdown');
      setStage('done');
    } catch (err) {
      if (!controller.signal.aborted) {
        setStage('error');
        setStageError(
          formatStreamErrorForUser(
            err instanceof Error ? err.message : 'No se pudo continuar la generación.'
          )
        );
      } else {
        setStage('done');
      }
    } finally {
      abortControllerRef.current = null;
    }
  };

  const handleCancel = () => {
    abortControllerRef.current?.abort();
  };

  const handleOpenHistoryRecord = (rec: ReengineeringRecord) => {
    setStageError(rec.status === 'error' && rec.errorMessage ? rec.errorMessage : null);
    setUrlWarning(null);
    setActiveRecord(rec);
    setStreamingText(rec.markdown);
    setResultTab(rec.structured ? 'tablero' : 'markdown');
    setRawMarkdownToggle(false);
    setStage(rec.markdown ? 'done' : 'idle');
    dashboardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleReuseInForm = (rec: ReengineeringRecord) => {
    setPieceName(rec.name);
    setPieceType(rec.pieceType);
    if (rec.extractedText) {
      setSourceMode('text');
      setPastedText(rec.extractedText);
    } else if (rec.sourceMode === 'url') {
      setSourceMode('url');
      setUrlInput(rec.sourceLabel);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
    notify({
      tone: 'info',
      title: 'Pieza cargada en el formulario',
      description: 'Ya puedes probar otra categoría o modelo (ej. comparar V1 vs V2).',
    });
  };

  const handleExport = async (
    rec: ReengineeringRecord,
    format: 'md' | 'pdf' | 'docx'
  ) => {
    try {
      if (format === 'md') {
        exportReengineeringToMarkdown(rec);
        notify({ tone: 'success', title: 'Archivo .md descargado' });
        return;
      }
      setExportingFormat(format);
      if (format === 'pdf') {
        await exportReengineeringToPdf(rec);
        notify({ tone: 'success', title: 'PDF exportado correctamente' });
      } else {
        await exportReengineeringToDocx(rec);
        notify({ tone: 'success', title: 'Documento Word (.docx) exportado' });
      }
    } catch (err) {
      notify({
        tone: 'error',
        title: `No se pudo exportar a ${format.toUpperCase()}`,
        description: err instanceof Error ? err.message : 'Inténtalo nuevamente.',
      });
    } finally {
      setExportingFormat(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteReengineeringRecord(deleteTarget.id);
      if (activeRecord?.id === deleteTarget.id) {
        setActiveRecord(null);
        setStreamingText('');
        setStage('idle');
      }
      setDeleteTarget(null);
      await refreshHistory();
      notify({ tone: 'info', title: 'Análisis eliminado del histórico' });
    } catch (err) {
      notify({
        tone: 'error',
        title: 'No se pudo eliminar',
        description: err instanceof Error ? err.message : 'Intenta nuevamente.',
      });
    }
  };

  const filteredHistory = React.useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return historyList.filter((item) => {
      if (historyPieceFilter !== 'todas' && item.pieceType !== historyPieceFilter) {
        return false;
      }
      if (!q) return true;
      const display = getDisplayReengineeringName(item).toLowerCase();
      return (
        display.includes(q) ||
        item.sourceLabel.toLowerCase().includes(q) ||
        item.usedModelId.toLowerCase().includes(q) ||
        REENGINEERING_PIECE_LABELS[item.pieceType].toLowerCase().includes(q)
      );
    });
  }, [historyList, historySearch, historyPieceFilter]);

  const displayedMarkdown = React.useMemo(() => {
    if (stage === 'analyzing') {
      return parseReengineeringOutput(streamingText).cleanMarkdown;
    }
    return activeRecord?.markdown || parseReengineeringOutput(streamingText).cleanMarkdown;
  }, [stage, streamingText, activeRecord]);

  const structured = activeRecord?.structured ?? null;

  return (
    <div>
      <PageHeader
        title="Reingeniería persuasiva"
        subtitle="Desarma cartas de venta, landings, emails, anuncios y VSLs para extraer su arquitectura persuasiva, mecanismos, matriz de objeciones y swipe accionable."
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            <AppLink href="/biblioteca-prompts">
              <Button variant="secondary" size="sm">
                <BookOpen className="w-4 h-4" />
                <span>Subir prompts (.md)</span>
              </Button>
            </AppLink>
            <AppLink href="/prompts-activos">
              <Button variant="secondary" size="sm">
                <SlidersHorizontal className="w-4 h-4" />
                <span>Prompts por pieza</span>
              </Button>
            </AppLink>
          </div>
        }
      />

      {/* Capture & Configuration Form */}
      <Card className="mb-6">
        <CardHeader>
          <div className="flex items-center gap-2">
            <FlaskConical className="w-4 h-4 text-[var(--primary)]" />
            <h2 className="text-base font-medium text-[var(--text)]">
              Nueva pieza a analizar
            </h2>
          </div>
          {activePromptMeta && (
            <span className="text-xs text-[var(--text-muted)] tabular-nums">
              Prompt: <strong className="text-[var(--text)]">{activePromptMeta.name}</strong> (
              {activePromptMeta.versionLabel} ·{' '}
              {activePromptMeta.sourceScope === 'piece'
                ? `específico para ${REENGINEERING_PIECE_LABELS[pieceType]}`
                : 'maestro adaptable'}
              )
            </span>
          )}
        </CardHeader>

        <CardBody className="space-y-5">
          {/* 1. Nombre (opcional) */}
          <div>
            <FieldLabel htmlFor="reeng-name">
              Nombre del análisis <span className="text-[var(--text-muted)] font-normal">(opcional)</span>
            </FieldLabel>
            <TextInput
              id="reeng-name"
              value={pieceName}
              onChange={(e) => setPieceName(e.target.value)}
              placeholder="Ej: Carta de ventas V1 — Suplemento articular (si lo dejas vacío se guarda sin nombre)"
              disabled={isRunning}
            />
          </div>

          {/* 2. Entrada de contenido: URL | Archivo (Drag & Drop) | Pegar texto */}
          <div>
            <FieldLabel>Contenido de la pieza (elige cómo ingresarla)</FieldLabel>
            <div
              role="tablist"
              aria-label="Modo de entrada de copy"
              className="grid grid-cols-1 sm:grid-cols-3 gap-2 mb-3"
            >
              {SOURCE_MODE_TABS.map((tab) => {
                const Icon = tab.icon;
                const active = sourceMode === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    disabled={isRunning}
                    onClick={() => {
                      setSourceMode(tab.id);
                      setStageError(null);
                    }}
                    className={cn(
                      'flex items-center gap-2.5 px-3.5 py-2.5 rounded-[6px] border text-left text-sm font-medium transition-colors cursor-pointer',
                      active
                        ? 'bg-[var(--active-bg)] border-[var(--primary)] text-[var(--active-text)]'
                        : 'bg-[var(--surface-secondary)] border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)] hover:border-[var(--border-hover)]'
                    )}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {sourceMode === 'url' && (
              <div className="space-y-2">
                <div className="relative">
                  <Globe className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <TextInput
                    id="reeng-url"
                    type="url"
                    value={urlInput}
                    onChange={(e) => setUrlInput(e.target.value)}
                    placeholder="https://tusitio.com/carta-de-ventas"
                    className="pl-9"
                    disabled={isRunning}
                  />
                </div>
                <p className="text-xs text-[var(--text-muted)]">
                  El sistema descargará y limpiará automáticamente el HTML público de la página. Si la web bloquea bots o depende de JavaScript, puedes guardar la página como <code>.html</code> o pegar el texto directamente.
                </p>
              </div>
            )}

            {sourceMode === 'file' && (
              <div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".html,.htm,.pdf,.docx,.md,.markdown,.txt"
                  className="hidden"
                  onChange={(e) => {
                    const picked = e.target.files?.[0] ?? null;
                    e.target.value = '';
                    handleFilePicked(picked);
                  }}
                />
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    if (!isRunning) setIsDragging(true);
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDragging(false);
                    if (isRunning) return;
                    const dropped = e.dataTransfer.files?.[0] ?? null;
                    handleFilePicked(dropped);
                  }}
                  className={cn(
                    'rounded-[8px] border-2 border-dashed p-6 text-center transition-colors',
                    isDragging
                      ? 'border-[var(--primary)] bg-[var(--active-bg)]/50'
                      : 'border-[var(--border)] bg-[var(--surface-secondary)]/50 hover:border-[var(--border-hover)]'
                  )}
                >
                  <Upload className="w-7 h-7 text-[var(--text-muted)] mx-auto mb-2" />
                  <p className="text-sm font-medium text-[var(--text)]">
                    Arrastra y suelta aquí tu archivo, o cárgalo desde tu computadora
                  </p>
                  <p className="text-xs text-[var(--text-muted)] mt-1">
                    Compatible con HTML guardado (<code>.html</code>, <code>.htm</code>), PDF (<code>.pdf</code>), Word (<code>.docx</code>), Markdown (<code>.md</code>) y Texto (<code>.txt</code>).
                  </p>
                  <div className="mt-3 flex items-center justify-center gap-2">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      loading={readingFile}
                      disabled={isRunning}
                      onClick={() => fileInputRef.current?.click()}
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>Cargar archivo</span>
                    </Button>
                    {uploadedFileName && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={isRunning}
                        onClick={() => {
                          setUploadedFileName('');
                          setUploadedFileSize(0);
                          setUploadedFileText('');
                        }}
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>Quitar</span>
                      </Button>
                    )}
                  </div>

                  {uploadedFileName && (
                    <div className="mt-4 pt-3 border-t border-[var(--border)] text-xs text-[var(--text)] flex items-center justify-center gap-3 flex-wrap tabular-nums">
                      <span className="inline-flex items-center gap-1.5 font-medium">
                        <FileCode2 className="w-3.5 h-3.5 text-[var(--primary)]" />
                        {uploadedFileName}
                      </span>
                      <span className="text-[var(--text-muted)]">
                        {formatFileSize(uploadedFileSize)}
                      </span>
                      <span className="text-[var(--text-muted)]">
                        {formatNumber(countWordsSimple(uploadedFileText))} palabras extraídas
                      </span>
                    </div>
                  )}
                </div>
              </div>
            )}

            {sourceMode === 'text' && (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs text-[var(--text-muted)]">
                    Pega aquí la carta de ventas, correo, anuncio o transcripción del VSL
                  </span>
                  <span className="text-xs text-[var(--text-muted)] tabular-nums">
                    {formatNumber(countWordsSimple(pastedText))} palabras ·{' '}
                    {formatNumber(pastedText.length)} caracteres
                  </span>
                </div>
                <TextArea
                  id="reeng-text"
                  rows={8}
                  value={pastedText}
                  onChange={(e) => setPastedText(e.target.value)}
                  placeholder="Pega aquí el texto completo de la pieza de copywriting..."
                  disabled={isRunning}
                />
              </div>
            )}
          </div>

          {/* 3. Tipo de pieza de copy (debajo del input) + Modelo + Botón */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end pt-2 border-t border-[var(--border)]">
            <div className="md:col-span-4">
              <FieldLabel htmlFor="reeng-piece-type" required>
                Tipo de pieza a analizar
              </FieldLabel>
              <SelectInput
                id="reeng-piece-type"
                value={pieceType}
                disabled={isRunning}
                onChange={(e) =>
                  setPieceType(e.target.value as ReengineeringPieceType)
                }
              >
                {REENGINEERING_PIECE_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </SelectInput>
              <p className="text-[11px] text-[var(--text-muted)] mt-1">
                {
                  REENGINEERING_PIECE_OPTIONS.find((o) => o.id === pieceType)
                    ?.shortHint
                }
              </p>
            </div>

            <div className="md:col-span-5">
              <FieldLabel htmlFor="reeng-model" required>
                Modelo de IA
              </FieldLabel>
              {readyModels.length > 0 ? (
                <>
                  <SelectInput
                    id="reeng-model"
                    value={activeChoiceValue}
                    disabled={isRunning}
                    onChange={(e) => setSelectedChoiceKey(e.target.value)}
                  >
                    {readyModels.map((item) => {
                      const val = encodeReadySelection(
                        item.provider.id,
                        item.model.id
                      );
                      return (
                        <option key={val} value={val}>
                          {item.provider.name} · {item.model.label}
                        </option>
                      );
                    })}
                  </SelectInput>
                  <p className="text-[11px] text-[var(--text-muted)] mt-1">
                    Incluye respaldo automático ante saturación en modelos Gemini.
                  </p>
                </>
              ) : (
                <div className="h-10 px-3 rounded-[6px] border border-[var(--border)] bg-[var(--surface-secondary)] flex items-center justify-between text-xs text-[var(--text-muted)]">
                  <span>Sin modelos activos</span>
                  <AppLink
                    href="/configuracion"
                    className="text-[var(--primary)] font-medium hover:underline"
                  >
                    Configurar IA
                  </AppLink>
                </div>
              )}
            </div>

            <div className="md:col-span-3 flex items-center gap-2 justify-end pb-4 md:pb-5">
              {isRunning ? (
                <Button
                  type="button"
                  variant="danger"
                  className="w-full"
                  onClick={handleCancel}
                >
                  <Square className="w-3.5 h-3.5" />
                  <span>Cancelar</span>
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="brand"
                  className="w-full"
                  disabled={readyModels.length === 0 || readingFile}
                  onClick={handleRunReengineering}
                >
                  <Play className="w-4 h-4" />
                  <span>Hacer Reingeniería</span>
                </Button>
              )}
            </div>
          </div>

          {isRunning && (
            <AlertBanner
              tone="info"
              title={
                stage === 'extracting'
                  ? 'Extrayendo y limpiando la pieza de copy…'
                  : `Ejecutando Reingeniería de ${REENGINEERING_PIECE_LABELS[pieceType]} con ${activeChoice?.model.label ?? 'IA'}…`
              }
            >
              {stage === 'analyzing' && (
                <span>
                  El diagnóstico está apareciendo en tiempo real debajo del formulario.
                </span>
              )}
            </AlertBanner>
          )}

          {urlWarning && (
            <AlertBanner tone="warning" title="Aviso sobre la URL consultada">
              {urlWarning}
            </AlertBanner>
          )}

          {stageError && (
            <AlertBanner tone="error" title="No se pudo completar el análisis">
              {stageError}
            </AlertBanner>
          )}
        </CardBody>
      </Card>

      {/* Full-Viewport Reengineering Output Dashboard */}
      {(activeRecord || (stage === 'analyzing' && displayedMarkdown)) && (
        <div ref={dashboardRef} className="mb-8 space-y-4">
          <Card>
            <CardHeader className="flex-wrap gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <h2 className="text-base font-semibold text-[var(--text)] truncate">
                    {activeRecord
                      ? getDisplayReengineeringName(activeRecord)
                      : pieceName.trim() || 'Análisis en curso…'}
                  </h2>
                  {activeRecord && (
                    <StatusBadge
                      tone={STATUS_BADGE_MAP[activeRecord.status].tone}
                      label={STATUS_BADGE_MAP[activeRecord.status].label}
                    />
                  )}
                </div>
                {activeRecord && (
                  <p className="text-xs text-[var(--text-muted)] mt-1 tabular-nums">
                    {REENGINEERING_PIECE_LABELS[activeRecord.pieceType]} · Fuente:{' '}
                    {activeRecord.sourceLabel} · Modelo:{' '}
                    {resolveProviderModelLabel(
                      providers,
                      activeRecord.providerId,
                      activeRecord.usedModelId
                    )}{' '}
                    · Prompt: {activeRecord.promptName} ({activeRecord.promptVersionLabel})
                  </p>
                )}
              </div>

              {activeRecord && activeRecord.markdown && (
                <div className="flex items-center gap-2 flex-wrap">
                  {activeRecord.status === 'parcial' && !isRunning && (
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={handleContinuePartial}
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Continuar generación</span>
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      handleCopyText(
                        activeRecord.markdown,
                        'full-md',
                        'Informe completo copiado'
                      )
                    }
                  >
                    {copiedId === 'full-md' ? (
                      <Check className="w-3.5 h-3.5" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>Copiar</span>
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => handleExport(activeRecord, 'md')}
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>MD</span>
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={exportingFormat === 'pdf'}
                    onClick={() => handleExport(activeRecord, 'pdf')}
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>PDF</span>
                  </Button>
                  <Button
                    size="sm"
                    variant="brand"
                    loading={exportingFormat === 'docx'}
                    onClick={() => handleExport(activeRecord, 'docx')}
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>DOCX</span>
                  </Button>
                </div>
              )}
            </CardHeader>

            {/* Result Tabs */}
            <div className="px-5 pt-3 border-b border-[var(--border)] flex items-center justify-between gap-3 flex-wrap bg-[var(--surface-secondary)]/40">
              <div className="flex items-center gap-1" role="tablist">
                {structured && (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={resultTab === 'tablero'}
                    onClick={() => setResultTab('tablero')}
                    className={cn(
                      'px-3.5 py-2 text-xs font-medium border-b-2 transition-colors cursor-pointer',
                      resultTab === 'tablero'
                        ? 'border-[var(--primary)] text-[var(--primary)]'
                        : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text)]'
                    )}
                  >
                    Tablero Estructural
                  </button>
                )}
                {structured &&
                  (structured.matriz.length > 0 ||
                    structured.swipeAccionable.length > 0) && (
                    <button
                      type="button"
                      role="tab"
                      aria-selected={resultTab === 'matriz'}
                      onClick={() => setResultTab('matriz')}
                      className={cn(
                        'px-3.5 py-2 text-xs font-medium border-b-2 transition-colors cursor-pointer tabular-nums',
                        resultTab === 'matriz'
                          ? 'border-[var(--primary)] text-[var(--primary)]'
                          : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text)]'
                      )}
                    >
                      Matriz y Swipe ({structured.matriz.length + structured.swipeAccionable.length})
                    </button>
                  )}
                <button
                  type="button"
                  role="tab"
                  aria-selected={resultTab === 'markdown'}
                  onClick={() => setResultTab('markdown')}
                  className={cn(
                    'px-3.5 py-2 text-xs font-medium border-b-2 transition-colors cursor-pointer',
                    resultTab === 'markdown'
                      ? 'border-[var(--primary)] text-[var(--primary)]'
                      : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text)]'
                  )}
                >
                  Informe Completo
                </button>
              </div>

              {resultTab === 'markdown' && (
                <button
                  type="button"
                  onClick={() => setRawMarkdownToggle((p) => !p)}
                  className="mb-1.5 text-xs font-medium text-[var(--primary)] hover:underline cursor-pointer inline-flex items-center gap-1"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>
                    {rawMarkdownToggle ? 'Ver renderizado' : 'Ver Markdown bruto'}
                  </span>
                </button>
              )}
            </div>

            <CardBody className="p-5">
              {/* TAB 1: STRUCTURED VISUAL BOARD */}
              {resultTab === 'tablero' && structured && (
                <div className="space-y-6">
                  {structured.resumenEjecutivo && (
                    <div className="p-4 rounded-[6px] border border-[var(--border)] bg-[var(--surface-secondary)]/60">
                      <p className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)] mb-1">
                        Resumen Ejecutivo
                      </p>
                      <p className="text-sm text-[var(--text)] leading-relaxed">
                        {structured.resumenEjecutivo}
                      </p>
                    </div>
                  )}

                  {/* Row 1: Cabecera & Lead */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <div className="p-4 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] space-y-2.5">
                      <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-[var(--primary)]">
                        <Target className="w-4 h-4" />
                        <span>Cabecera y Promesa Central</span>
                      </div>
                      {structured.cabecera.titularPrincipal && (
                        <div>
                          <p className="text-[11px] font-medium text-[var(--text-muted)]">
                            Titular detectado
                          </p>
                          <p className="text-sm font-semibold text-[var(--text)]">
                            {structured.cabecera.titularPrincipal}
                          </p>
                        </div>
                      )}
                      {structured.cabecera.subtitular && (
                        <div>
                          <p className="text-[11px] font-medium text-[var(--text-muted)]">
                            Subtitular
                          </p>
                          <p className="text-xs text-[var(--text)]">
                            {structured.cabecera.subtitular}
                          </p>
                        </div>
                      )}
                      {structured.cabecera.promesaCentral && (
                        <div>
                          <p className="text-[11px] font-medium text-[var(--text-muted)]">
                            Promesa central
                          </p>
                          <p className="text-xs text-[var(--text)] leading-relaxed">
                            {structured.cabecera.promesaCentral}
                          </p>
                        </div>
                      )}
                      {structured.cabecera.analisis && (
                        <p className="text-xs text-[var(--text-muted)] leading-relaxed pt-1 border-t border-[var(--border)]">
                          {structured.cabecera.analisis}
                        </p>
                      )}
                    </div>

                    <div className="p-4 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] space-y-2.5">
                      <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-[var(--primary)]">
                        <Sparkles className="w-4 h-4" />
                        <span>Lead y Gancho Inicial</span>
                      </div>
                      {structured.lead.tipoDeLead && (
                        <div>
                          <p className="text-[11px] font-medium text-[var(--text-muted)]">
                            Tipo de Lead
                          </p>
                          <p className="text-sm font-semibold text-[var(--text)]">
                            {structured.lead.tipoDeLead}
                          </p>
                        </div>
                      )}
                      {structured.lead.ganchoInicial && (
                        <div>
                          <p className="text-[11px] font-medium text-[var(--text-muted)]">
                            Gancho inicial
                          </p>
                          <p className="text-xs text-[var(--text)] leading-relaxed">
                            {structured.lead.ganchoInicial}
                          </p>
                        </div>
                      )}
                      {structured.lead.ideaDominante && (
                        <div>
                          <p className="text-[11px] font-medium text-[var(--text-muted)]">
                            Big Idea / Idea dominante
                          </p>
                          <p className="text-xs text-[var(--text)] leading-relaxed">
                            {structured.lead.ideaDominante}
                          </p>
                        </div>
                      )}
                      {structured.lead.analisis && (
                        <p className="text-xs text-[var(--text-muted)] leading-relaxed pt-1 border-t border-[var(--border)]">
                          {structured.lead.analisis}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Row 2: Mecanismos & Cliente Ideal */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <div className="p-4 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] space-y-2.5">
                      <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-[var(--primary)]">
                        <Layers className="w-4 h-4" />
                        <span>Mecanismos de Venta (UMP & UMS)</span>
                      </div>
                      {structured.mecanismos.nombreMecanismoUnico && (
                        <p className="text-sm font-semibold text-[var(--text)]">
                          {structured.mecanismos.nombreMecanismoUnico}
                        </p>
                      )}
                      {structured.mecanismos.mecanismoProblema && (
                        <div>
                          <p className="text-[11px] font-medium text-[var(--text-muted)]">
                            Mecanismo del Problema
                          </p>
                          <p className="text-xs text-[var(--text)] leading-relaxed">
                            {structured.mecanismos.mecanismoProblema}
                          </p>
                        </div>
                      )}
                      {structured.mecanismos.mecanismoSolucion && (
                        <div>
                          <p className="text-[11px] font-medium text-[var(--text-muted)]">
                            Mecanismo Único de la Solución
                          </p>
                          <p className="text-xs text-[var(--text)] leading-relaxed">
                            {structured.mecanismos.mecanismoSolucion}
                          </p>
                        </div>
                      )}
                      {structured.mecanismos.porQueFunciona && (
                        <p className="text-xs text-[var(--text-muted)] leading-relaxed pt-1 border-t border-[var(--border)]">
                          {structured.mecanismos.porQueFunciona}
                        </p>
                      )}
                    </div>

                    <div className="p-4 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] space-y-2.5">
                      <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-[var(--primary)]">
                        <Users className="w-4 h-4" />
                        <span>Cliente Ideal / Avatar y Consciencia</span>
                      </div>
                      {structured.clienteIdeal.perfilAvatar && (
                        <p className="text-xs text-[var(--text)] leading-relaxed">
                          {structured.clienteIdeal.perfilAvatar}
                        </p>
                      )}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                        {structured.clienteIdeal.nivelConsciencia && (
                          <div className="p-2.5 rounded-[5px] bg-[var(--surface-secondary)] border border-[var(--border)]">
                            <p className="text-[11px] font-medium text-[var(--text-muted)]">
                              Nivel de consciencia
                            </p>
                            <p className="text-xs font-medium text-[var(--text)] mt-0.5">
                              {structured.clienteIdeal.nivelConsciencia}
                            </p>
                          </div>
                        )}
                        {structured.clienteIdeal.sofisticacionMercado && (
                          <div className="p-2.5 rounded-[5px] bg-[var(--surface-secondary)] border border-[var(--border)]">
                            <p className="text-[11px] font-medium text-[var(--text-muted)]">
                              Sofisticación de mercado
                            </p>
                            <p className="text-xs font-medium text-[var(--text)] mt-0.5">
                              {structured.clienteIdeal.sofisticacionMercado}
                            </p>
                          </div>
                        )}
                      </div>
                      {structured.clienteIdeal.creenciasPrevias && (
                        <p className="text-xs text-[var(--text-muted)] leading-relaxed pt-1 border-t border-[var(--border)]">
                          <strong className="text-[var(--text)]">Creencias previas:</strong>{' '}
                          {structured.clienteIdeal.creenciasPrevias}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Row 3: Mapa Psicológico 4-cuadrantes (Dolores, Problemas, Sueños, Deseos) */}
                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)] mb-2.5">
                      Mapa Psicológico del Prospecto
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
                      {(
                        [
                          { key: 'dolores', title: 'Dolores emocionales' },
                          { key: 'problemas', title: 'Problemas prácticos' },
                          { key: 'suenos', title: 'Sueños e identidad' },
                          { key: 'deseos', title: 'Deseos concretos' },
                        ] as const
                      ).map((quad) => {
                        const list = structured.psicologia[quad.key];
                        return (
                          <div
                            key={quad.key}
                            className="p-3.5 rounded-[6px] border border-[var(--border)] bg-[var(--surface-secondary)]/40"
                          >
                            <p className="text-xs font-semibold text-[var(--text)] mb-2">
                              {quad.title}
                            </p>
                            {list.length > 0 ? (
                              <ul className="space-y-1.5 text-xs text-[var(--text)] list-disc pl-4">
                                {list.map((entry, idx) => (
                                  <li key={idx} className="leading-relaxed">
                                    {entry}
                                  </li>
                                ))}
                              </ul>
                            ) : (
                              <p className="text-xs text-[var(--text-muted)]">
                                Sin elementos explícitos detectados.
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Row 4: Cuerpo, Historias & Oferta */}
                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                    <div className="p-4 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] space-y-2">
                      <p className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                        Cuerpo y Argumentación
                      </p>
                      {structured.cuerpo.estructuraNarrativa && (
                        <p className="text-xs text-[var(--text)] leading-relaxed">
                          {structured.cuerpo.estructuraNarrativa}
                        </p>
                      )}
                      {structured.cuerpo.bloquesArgumentales.length > 0 && (
                        <ol className="list-decimal pl-4 space-y-1 text-xs text-[var(--text)]">
                          {structured.cuerpo.bloquesArgumentales.map((b, i) => (
                            <li key={i}>{b}</li>
                          ))}
                        </ol>
                      )}
                      {structured.cuerpo.transicionesClave && (
                        <p className="text-xs text-[var(--text-muted)] pt-1 border-t border-[var(--border)]">
                          {structured.cuerpo.transicionesClave}
                        </p>
                      )}
                    </div>

                    <div className="p-4 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] space-y-2">
                      <p className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                        Historias y Storytelling
                      </p>
                      {structured.historias.historiaPrincipal && (
                        <p className="text-xs text-[var(--text)] leading-relaxed">
                          {structured.historias.historiaPrincipal}
                        </p>
                      )}
                      {structured.historias.microHistorias.length > 0 && (
                        <ul className="list-disc pl-4 space-y-1 text-xs text-[var(--text)]">
                          {structured.historias.microHistorias.map((m, i) => (
                            <li key={i}>{m}</li>
                          ))}
                        </ul>
                      )}
                      {structured.historias.funcionPersuasiva && (
                        <p className="text-xs text-[var(--text-muted)] pt-1 border-t border-[var(--border)]">
                          {structured.historias.funcionPersuasiva}
                        </p>
                      )}
                    </div>

                    <div className="p-4 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] space-y-2">
                      <p className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                        Oferta, Garantía y Cierre
                      </p>
                      {structured.oferta.propuestaValor && (
                        <p className="text-xs font-medium text-[var(--text)] leading-relaxed">
                          {structured.oferta.propuestaValor}
                        </p>
                      )}
                      {structured.oferta.componentesStack.length > 0 && (
                        <ul className="list-disc pl-4 space-y-1 text-xs text-[var(--text)]">
                          {structured.oferta.componentesStack.map((c, i) => (
                            <li key={i}>{c}</li>
                          ))}
                        </ul>
                      )}
                      {structured.oferta.precioYAnclaje && (
                        <p className="text-xs text-[var(--text)]">
                          <strong>Precio / Anclaje:</strong>{' '}
                          {structured.oferta.precioYAnclaje}
                        </p>
                      )}
                      {structured.oferta.garantia && (
                        <p className="text-xs text-[var(--text)]">
                          <strong>Garantía:</strong> {structured.oferta.garantia}
                        </p>
                      )}
                      {structured.oferta.urgenciaEscasez && (
                        <p className="text-xs text-[var(--text-muted)]">
                          <strong>Urgencia / Escasez:</strong>{' '}
                          {structured.oferta.urgenciaEscasez}
                        </p>
                      )}
                    </div>
                  </div>

                  {structured.hallazgosCriticos.length > 0 && (
                    <div className="p-4 rounded-[6px] border border-[var(--border)] bg-[var(--surface-secondary)]/50">
                      <p className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)] mb-2">
                        Palancas de Optimización y Hallazgos Críticos
                      </p>
                      <ul className="list-disc pl-4 space-y-1 text-xs text-[var(--text)]">
                        {structured.hallazgosCriticos.map((h, i) => (
                          <li key={i} className="leading-relaxed">
                            {h}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 2: MATRIZ DE OBJECIONES/PROMESAS/PRUEBAS Y SWIPE ACCIONABLE */}
              {resultTab === 'matriz' && structured && (
                <div className="space-y-6">
                  <div>
                    <h3 className="text-sm font-semibold text-[var(--text)] mb-2.5">
                      Matriz de Promesas, Pruebas y Objeciones
                    </h3>
                    {structured.matriz.length === 0 ? (
                      <p className="text-xs text-[var(--text-muted)]">
                        No se extrajeron filas en la matriz para esta pieza. Revisa la pestaña Informe Completo.
                      </p>
                    ) : (
                      <div className="overflow-x-auto rounded-[6px] border border-[var(--border)]">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead className="bg-[var(--surface-secondary)] border-b border-[var(--border)] text-[var(--text-muted)]">
                            <tr>
                              <th className="py-2.5 px-3 font-medium">Promesa</th>
                              <th className="py-2.5 px-3 font-medium">Prueba / Evidencia</th>
                              <th className="py-2.5 px-3 font-medium">Objeción que neutraliza</th>
                              <th className="py-2.5 px-3 font-medium">Respuesta / Cierre</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[var(--border)]">
                            {structured.matriz.map((row, idx) => (
                              <tr
                                key={idx}
                                className="hover:bg-[var(--surface-secondary)]/50 align-top"
                              >
                                <td className="py-2.5 px-3 font-medium text-[var(--text)]">
                                  {row.promesa}
                                </td>
                                <td className="py-2.5 px-3 text-[var(--text)]">
                                  {row.prueba}
                                </td>
                                <td className="py-2.5 px-3 text-[var(--text)]">
                                  {row.objecion}
                                </td>
                                <td className="py-2.5 px-3 text-[var(--text-muted)]">
                                  {row.respuesta}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>

                  <div>
                    <h3 className="text-sm font-semibold text-[var(--text)] mb-2.5">
                      Swipe Accionable (Fórmulas listas para adaptar)
                    </h3>
                    {structured.swipeAccionable.length === 0 ? (
                      <p className="text-xs text-[var(--text-muted)]">
                        Sin fórmulas swipe detectadas en este bloque.
                      </p>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                        {structured.swipeAccionable.map((item, idx) => {
                          const copyId = `swipe-${idx}`;
                          const payloadToCopy = [
                            item.formulaReutilizable,
                            item.swipeAdaptable ? `\nEjemplo adaptado:\n${item.swipeAdaptable}` : '',
                          ]
                            .filter(Boolean)
                            .join('\n');
                          return (
                            <div
                              key={idx}
                              className="p-4 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] flex flex-col justify-between gap-3"
                            >
                              <div className="space-y-2">
                                <div className="flex items-start justify-between gap-2">
                                  <div>
                                    <span className="text-[11px] font-medium uppercase tracking-wide text-[var(--primary)]">
                                      {item.categoria}
                                    </span>
                                    <h4 className="text-sm font-semibold text-[var(--text)]">
                                      {item.titulo}
                                    </h4>
                                  </div>
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    onClick={() =>
                                      handleCopyText(
                                        payloadToCopy,
                                        copyId,
                                        `Swipe "${item.titulo}" copiado`
                                      )
                                    }
                                  >
                                    {copiedId === copyId ? (
                                      <Check className="w-3.5 h-3.5" />
                                    ) : (
                                      <Copy className="w-3.5 h-3.5" />
                                    )}
                                    <span>Copiar</span>
                                  </Button>
                                </div>

                                {item.ejemploDetectado && (
                                  <p className="text-xs text-[var(--text-muted)] italic">
                                    Original: &ldquo;{item.ejemploDetectado}&rdquo;
                                  </p>
                                )}

                                {item.formulaReutilizable && (
                                  <div className="p-2.5 rounded-[5px] bg-[var(--surface-secondary)] border border-[var(--border)] text-xs font-mono-code text-[var(--text)] leading-relaxed">
                                    {item.formulaReutilizable}
                                  </div>
                                )}

                                {item.swipeAdaptable && (
                                  <p className="text-xs text-[var(--text)] leading-relaxed">
                                    <strong>Aplicación:</strong> {item.swipeAdaptable}
                                  </p>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* TAB 3: FULL MARKDOWN */}
              {(resultTab === 'markdown' || !structured) && (
                <div>
                  {rawMarkdownToggle ? (
                    <pre className="p-4 rounded-[6px] border border-[var(--border)] bg-[var(--surface-secondary)] text-xs font-mono-code whitespace-pre-wrap leading-relaxed overflow-x-auto text-[var(--text)]">
                      {displayedMarkdown}
                    </pre>
                  ) : (
                    <ReengineeringMarkdownView markdown={displayedMarkdown} />
                  )}
                </div>
              )}
            </CardBody>
          </Card>
        </div>
      )}

      {/* Historical Analyses Table */}
      <Card>
        <CardHeader className="flex-wrap gap-3">
          <div>
            <h2 className="text-base font-medium text-[var(--text)]">
              Histórico de reingenierías ({historyList.length})
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Todas tus piezas analizadas con el modelo y prompt utilizado, listas para abrir, reutilizar o exportar.
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap w-full sm:w-auto">
            <div className="relative flex-1 sm:w-60">
              <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <TextInput
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                placeholder="Buscar por nombre, fuente o modelo..."
                className="pl-8 h-9 text-xs"
              />
            </div>
            <SelectInput
              value={historyPieceFilter}
              onChange={(e) =>
                setHistoryPieceFilter(
                  e.target.value as 'todas' | ReengineeringPieceType
                )
              }
              className="w-40 h-9 text-xs"
            >
              <option value="todas">Todas las piezas</option>
              {REENGINEERING_PIECE_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </SelectInput>
          </div>
        </CardHeader>

        {filteredHistory.length === 0 ? (
          <CardBody className="p-6">
            <EmptyState
              icon={FlaskConical}
              title={
                historyList.length === 0
                  ? 'Aún no has ejecutado reingenierías'
                  : 'Ningún análisis coincide con tu filtro'
              }
              description={
                historyList.length === 0
                  ? 'Ingresa una URL, sube un archivo o pega una pieza de copy arriba y pulsa "Hacer Reingeniería".'
                  : 'Prueba limpiando la búsqueda o seleccionando otro tipo de pieza.'
              }
            />
          </CardBody>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--border)] bg-[var(--surface-secondary)] text-xs font-medium text-[var(--text-muted)]">
                  <th className="py-2.5 px-4">Nombre</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Pieza</th>
                  <th className="py-2.5 px-3">Origen / Fuente</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Modelo</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Estado</th>
                  <th className="py-2.5 px-3 whitespace-nowrap text-right">Fecha</th>
                  <th className="py-2.5 px-4 whitespace-nowrap text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)] text-xs">
                {filteredHistory.map((item) => {
                  const statusMeta = STATUS_BADGE_MAP[item.status];
                  const isActiveRow = activeRecord?.id === item.id;
                  return (
                    <tr
                      key={item.id}
                      className={cn(
                        'hover:bg-[var(--surface-secondary)]/60 transition-colors',
                        isActiveRow && 'bg-[var(--active-bg)]/35'
                      )}
                    >
                      <td className="py-2.5 px-4 max-w-[240px]">
                        <button
                          type="button"
                          onClick={() => handleOpenHistoryRecord(item)}
                          className="font-medium text-[var(--text)] hover:text-[var(--primary)] text-left truncate block w-full cursor-pointer"
                        >
                          {getDisplayReengineeringName(item)}
                        </button>
                        <span className="text-[11px] text-[var(--text-muted)] block truncate">
                          {item.promptName} ({item.promptVersionLabel})
                        </span>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap text-[var(--text)]">
                        {REENGINEERING_PIECE_LABELS[item.pieceType]}
                      </td>
                      <td className="py-2.5 px-3 max-w-[200px] truncate text-[var(--text-muted)]">
                        {item.sourceLabel}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap text-[var(--text)]">
                        {resolveProviderModelLabel(
                          providers,
                          item.providerId,
                          item.usedModelId
                        )}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <StatusBadge tone={statusMeta.tone} label={statusMeta.label} />
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap text-right tabular-nums text-[var(--text-muted)]">
                        {formatDateTime(item.updatedAt)}
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap text-right">
                        <div className="inline-flex items-center gap-1">
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => handleOpenHistoryRecord(item)}
                            title="Ver análisis completo"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>Ver</span>
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => handleReuseInForm(item)}
                            title="Cargar en formulario para re-analizar con otro modelo o prompt"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => handleExport(item, 'md')}
                            title="Descargar Markdown"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setDeleteTarget(item)}
                            title="Eliminar del histórico"
                            className="text-[var(--danger)] hover:text-[var(--danger)]"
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
        )}
      </Card>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Eliminar análisis de Reingeniería persuasiva"
        description={`¿Seguro que deseas eliminar "${deleteTarget ? getDisplayReengineeringName(deleteTarget) : ''}" del histórico?`}
        confirmLabel="Eliminar"
        danger
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
