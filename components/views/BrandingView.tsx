'use client';

import * as React from 'react';
import {
  AlertTriangle,
  Check,
  Code2,
  Copy,
  Download,
  Eye,
  FileCode2,
  FileImage,
  FileText,
  FolderOpen,
  Globe,
  Palette,
  Play,
  RefreshCw,
  Sparkles,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { useApp } from '@/components/providers/AppProviders';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Button } from '@/components/ui/Button';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { EmptyState } from '@/components/ui/EmptyState';
import { FieldLabel, SelectInput, TextInput } from '@/components/ui/FormControls';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { computeWcagContrastsFromHexList } from '@/lib/branding/colors-wcag';
import { buildHtmlTechnicalDigest } from '@/lib/branding/html-digest';
import {
  processImageFileForBranding,
  processPdfCoverForBranding,
} from '@/lib/branding/image-pdf';
import {
  BRANDING_DESTINATIONS,
  buildBrandingFileSlug,
  buildUsagePrompt,
} from '@/lib/branding/prompts-matrix';
import {
  clearOldBrandingExtractions,
  DEFAULT_BRANDING_PREFERENCES,
  deleteBrandingExtraction,
  importBrandingExtractionsJson,
  listBrandingExtractions,
  loadBrandingPreferences,
  saveBrandingExtraction,
  saveBrandingPreferences,
} from '@/lib/branding/storage';
import type {
  BrandingDestination,
  BrandingPreferences,
  BrandingSourceType,
  DominantColor,
  HtmlTechnicalDigest,
  SavedBrandingExtraction,
  WcagContrastPair,
} from '@/lib/branding/types';
import { flattenReadyModels, resolveProviderModelLabel } from '@/lib/ai/provider-filters';
import { recordAppError } from '@/lib/errors/error-logger';
import { resolvePromptForFunction } from '@/lib/prompts-library/function-bindings';
import { getCachedSnapshot, getRepository } from '@/lib/repositories';
import { AppLink } from '@/components/ui/AppLink';
import type { AIProviderConfig, ProviderId } from '@/lib/types/domain';
import {
  cn,
  formatDateTime,
  formatFileSize,
  generateId,
  parseJsonResponseSafely,
} from '@/lib/utils';

type PipelineStage =
  | 'idle'
  | 'reading'
  | 'generating'
  | 'done'
  | 'error';

const STAGE_STEPS: Array<{ key: PipelineStage; label: string }> = [
  { key: 'reading', label: 'Leyendo la fuente…' },
  { key: 'generating', label: 'Analizando y generando branding.md…' },
  { key: 'done', label: 'Listo' },
];

const SOURCE_OPTIONS: Array<{
  id: BrandingSourceType;
  label: string;
  hint: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    id: 'html',
    label: 'HTML guardado',
    hint: '.html / .htm (incluso archivos grandes)',
    icon: FileCode2,
  },
  {
    id: 'imagen',
    label: 'Imagen',
    hint: 'Captura o diseño (PNG, JPG, WebP)',
    icon: FileImage,
  },
  {
    id: 'portada',
    label: 'Portada de PDF o libro',
    hint: 'PDF (solo pág. 1) o imagen',
    icon: FileText,
  },
  {
    id: 'url',
    label: 'URL',
    hint: 'Opcional (ver aviso de compatibilidad)',
    icon: Globe,
  },
];

const SOURCE_LABELS: Record<BrandingSourceType, string> = {
  html: 'HTML guardado',
  imagen: 'Imagen',
  portada: 'Portada PDF/libro',
  url: 'URL',
};

function encodeReadySelection(providerId: ProviderId, modelId: string): string {
  return `${providerId}::${modelId}`;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = typeof reader.result === 'string' ? reader.result : '';
      const comma = res.indexOf(',');
      resolve(comma >= 0 ? res.slice(comma + 1) : res);
    };
    reader.onerror = () =>
      reject(new Error('No se pudo leer el archivo original para guardarlo.'));
    reader.readAsDataURL(file);
  });
}

function validateFileForSource(file: File, sourceType: BrandingSourceType): void {
  const lower = file.name.toLowerCase();
  const isHtml =
    lower.endsWith('.html') || lower.endsWith('.htm') || file.type === 'text/html';
  const isImage =
    /\.(png|jpe?g|webp)$/i.test(lower) ||
    ['image/png', 'image/jpeg', 'image/webp'].includes(file.type);
  const isPdf = lower.endsWith('.pdf') || file.type === 'application/pdf';

  if (sourceType === 'html' && !isHtml) {
    throw new Error(
      `Tipo de archivo no soportado ("${file.name}"). Para "HTML guardado" sube un archivo .html o .htm.`
    );
  }
  if (sourceType === 'imagen' && !isImage) {
    throw new Error(
      `Tipo de archivo no soportado ("${file.name}"). Para "Imagen" sube PNG, JPG o WebP.`
    );
  }
  if (sourceType === 'portada' && !isPdf && !isImage) {
    throw new Error(
      `Tipo de archivo no soportado ("${file.name}"). Para "Portada de PDF o libro" sube un PDF o una imagen PNG, JPG o WebP.`
    );
  }
}

function unwrapOuterMarkdownCodeBlock(raw: string): string {
  const lines = raw.split('\n');
  const startIdx = lines.findIndex((l) => /^```(?:markdown|md)\s*$/i.test(l.trim()));
  if (startIdx === -1 || startIdx > 6) return raw.trim();

  let depth = 1;
  let endIdx = -1;
  for (let i = startIdx + 1; i < lines.length; i += 1) {
    const t = lines[i].trim();
    if (/^```[a-z0-9_-]+/i.test(t)) {
      depth += 1;
    } else if (t === '```') {
      depth -= 1;
      if (depth === 0) {
        endIdx = i;
        break;
      }
    }
  }
  if (endIdx > startIdx) {
    return lines.slice(startIdx + 1, endIdx).join('\n').trim();
  }
  return lines.slice(startIdx + 1).join('\n').trim();
}

function validateMarkdownJsonBlocks(markdown: string): {
  hasJsonBlock: boolean;
  valid: boolean;
  error?: string;
} {
  const regex = /```json\s*([\s\S]*?)```/gi;
  const blocks: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = regex.exec(markdown)) !== null) {
    blocks.push(match[1].trim());
  }
  if (blocks.length === 0) {
    return { hasJsonBlock: false, valid: true };
  }
  const lastBlock = blocks[blocks.length - 1];
  try {
    JSON.parse(lastBlock);
    return { hasJsonBlock: true, valid: true };
  } catch (err) {
    return {
      hasJsonBlock: true,
      valid: false,
      error:
        err instanceof Error
          ? err.message
          : 'El bloque JSON final del Markdown no es válido.',
    };
  }
}

function formatErrorForUser(raw: string): string {
  const lower = raw.toLowerCase();
  if (
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('network')
  ) {
    return 'Sin conexión o el servidor local no respondió. Verifica tu conexión a internet e inténtalo de nuevo.';
  }
  if (lower.includes('429') || lower.includes('quota') || lower.includes('resource_exhausted')) {
    return 'Se alcanzó el límite de uso o cuota del modelo de IA. Espera unos segundos y vuelve a intentarlo.';
  }
  if (lower.includes('llave api') || lower.includes('api key') || lower.includes('401') || lower.includes('403')) {
    return 'Clave de API no disponible o rechazada. Revisa la configuración del proveedor en el apartado Configuración > Proveedores de IA.';
  }
  return raw;
}

// ---------- Lightweight Built-in Markdown Renderer (Zero New Dependencies) ----------

function renderInlineMarkdown(text: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const tokenRe = /(`[^`]+`|\*\*[^*]+\*\*|#[0-9A-Fa-f]{6}\b)/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  let k = 0;

  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > lastIdx) {
      nodes.push(text.slice(lastIdx, match.index));
    }
    const tok = match[0];
    if (tok.startsWith('`') && tok.endsWith('`')) {
      const inner = tok.slice(1, -1);
      const isHex = /^#[0-9A-Fa-f]{6}$/.test(inner);
      nodes.push(
        <code
          key={`c-${k++}`}
          className="inline-flex items-center gap-1.5 px-1.5 py-0.5 rounded-[4px] bg-[var(--surface-secondary)] border border-[var(--border)] text-[12px] font-mono-code"
        >
          {isHex && (
            <span
              className="inline-block w-2.5 h-2.5 rounded-[2px] border border-black/20 shrink-0"
              style={{ backgroundColor: inner }}
            />
          )}
          {inner}
        </code>
      );
    } else if (tok.startsWith('**') && tok.endsWith('**')) {
      nodes.push(
        <strong key={`b-${k++}`} className="font-semibold text-[var(--text)]">
          {tok.slice(2, -2)}
        </strong>
      );
    } else if (/^#[0-9A-Fa-f]{6}$/.test(tok)) {
      nodes.push(
        <span key={`h-${k++}`} className="inline-flex items-center gap-1 font-mono-code text-[12px]">
          <span
            className="inline-block w-2.5 h-2.5 rounded-[2px] border border-black/20 shrink-0"
            style={{ backgroundColor: tok }}
          />
          {tok}
        </span>
      );
    }
    lastIdx = match.index + tok.length;
  }

  if (lastIdx < text.length) {
    nodes.push(text.slice(lastIdx));
  }
  return nodes;
}

const SimpleMarkdownView = React.memo(function SimpleMarkdownView({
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

    // Fenced code block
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
          <pre className="p-3 text-xs font-mono-code overflow-x-auto leading-relaxed text-[var(--text)]">
            {codeLines.join('\n')}
          </pre>
        </div>
      );
      continue;
    }

    // Markdown table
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

    // Headings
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

    // Horizontal rule
    if (/^\s*---+\s*$/.test(line)) {
      elements.push(
        <hr key={`hr-${keyCounter++}`} className="my-4 border-[var(--border)]" />
      );
      i += 1;
      continue;
    }

    // Blockquote
    if (line.trim().startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i += 1;
      }
      elements.push(
        <blockquote
          key={`bq-${keyCounter++}`}
          className="my-2.5 pl-3 border-l-2 border-[var(--primary)] text-sm text-[var(--text-muted)] space-y-1"
        >
          {quoteLines.map((ql, idx) => (
            <p key={idx}>{renderInlineMarkdown(ql)}</p>
          ))}
        </blockquote>
      );
      continue;
    }

    // Unordered or ordered list
    if (/^\s*(?:[-*]|\d+\.)\s+/.test(line)) {
      const isOrdered = /^\s*\d+\.\s+/.test(line);
      const items: string[] = [];
      while (
        i < lines.length &&
        /^\s*(?:[-*]|\d+\.)\s+/.test(lines[i])
      ) {
        items.push(lines[i].replace(/^\s*(?:[-*]|\d+\.)\s+/, ''));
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

    // Blank line
    if (!line.trim()) {
      i += 1;
      continue;
    }

    // Paragraph
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !lines[i].trim().startsWith('#') &&
      !lines[i].trim().startsWith('```') &&
      !lines[i].trim().startsWith('|') &&
      !lines[i].trim().startsWith('>') &&
      !/^\s*(?:[-*]|\d+\.)\s+/.test(lines[i]) &&
      !/^\s*---+\s*$/.test(lines[i])
    ) {
      paraLines.push(lines[i].trim());
      i += 1;
    }
    elements.push(
      <p key={`p-${keyCounter++}`} className="my-2 text-sm text-[var(--text)] leading-relaxed">
        {renderInlineMarkdown(paraLines.join(' '))}
      </p>
    );
  }

  return <div className="space-y-0.5">{elements}</div>;
});

export function BrandingView() {
  const { notify, navigate } = useApp();
  const initialSnap = React.useMemo(() => getCachedSnapshot(), []);

  const [providers, setProviders] = React.useState<AIProviderConfig[]>(
    () => initialSnap.providers ?? []
  );
  const readyModels = React.useMemo(
    () => flattenReadyModels(providers),
    [providers]
  );
  const [selectedChoiceKey, setSelectedChoiceKey] = React.useState<string>('');

  const activeChoice = React.useMemo(() => {
    if (readyModels.length === 0) return null;
    if (selectedChoiceKey) {
      const match = readyModels.find(
        (item) =>
          encodeReadySelection(item.provider.id, item.model.id) ===
          selectedChoiceKey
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
  const hasReadyModels = readyModels.length > 0;

  // Form state
  const [prefs, setPrefs] = React.useState<BrandingPreferences>(
    DEFAULT_BRANDING_PREFERENCES
  );
  const [sourceType, setSourceType] = React.useState<BrandingSourceType>('html');
  const [selectedFile, setSelectedFile] = React.useState<File | null>(null);
  const [urlInput, setUrlInput] = React.useState('');
  const [projectName, setProjectName] = React.useState('Proyecto');
  const [destinations, setDestinations] = React.useState<BrandingDestination[]>([
    'SaaS',
  ]);
  const [saveOriginalFile, setSaveOriginalFile] = React.useState(false);

  // Pipeline state
  const [stage, setStage] = React.useState<PipelineStage>('idle');
  const [stageError, setStageError] = React.useState<string | null>(null);
  const [storageFullError, setStorageFullError] = React.useState(false);
  const [isDragging, setIsDragging] = React.useState(false);
  const abortControllerRef = React.useRef<AbortController | null>(null);
  const latestStreamingRef = React.useRef<string>('');

  // Active result & saved extractions
  const [savedList, setSavedList] = React.useState<SavedBrandingExtraction[]>([]);
  const [activeExtraction, setActiveExtraction] =
    React.useState<SavedBrandingExtraction | null>(null);
  const [activeDestinationKey, setActiveDestinationKey] = React.useState<string>('');
  const [streamingMarkdown, setStreamingMarkdown] = React.useState<string>('');
  const [truncatedNotice, setTruncatedNotice] = React.useState(false);
  const [viewMode, setViewMode] = React.useState<'texto' | 'renderizado'>('renderizado');
  const [copiedId, setCopiedId] = React.useState<string | null>(null);
  const [activePromptInfo, setActivePromptInfo] = React.useState<{
    name: string;
    versionLabel: string;
    versionNumber: number;
  } | null>(null);

  // Another destination mode
  const [reusingMode, setReusingMode] = React.useState(false);
  const [reuseDestinations, setReuseDestinations] = React.useState<
    BrandingDestination[]
  >(['Landing']);

  // Confirm modals
  const [deleteTarget, setDeleteTarget] =
    React.useState<SavedBrandingExtraction | null>(null);
  const [confirmClearOldOpen, setConfirmClearOldOpen] = React.useState(false);

  const fileInputRef = React.useRef<HTMLInputElement | null>(null);
  const importInputRef = React.useRef<HTMLInputElement | null>(null);

  const isRunning = stage === 'reading' || stage === 'generating';

  React.useEffect(() => {
    let active = true;

    Promise.resolve().then(() => {
      if (!active) return;
      const loadedPrefs = loadBrandingPreferences();
      setPrefs(loadedPrefs);
      setDestinations(loadedPrefs.lastDestinations);
      setViewMode(loadedPrefs.lastViewMode);
      setSaveOriginalFile(loadedPrefs.saveOriginalFile);
    });

    getRepository()
      .listProviders()
      .then((loadedProviders) => {
        if (!active) return;
        setProviders(loadedProviders);
      })
      .catch(() => {});

    listBrandingExtractions()
      .then((rows) => {
        if (!active) return;
        setSavedList(rows);
      })
      .catch(() => {});

    resolvePromptForFunction('branding-extractor')
      .then((resolved) => {
        if (!active || !resolved) return;
        setActivePromptInfo({
          name: resolved.prompt.name,
          versionLabel: resolved.versionLabel,
          versionNumber: resolved.versionNumber,
        });
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, []);

  const persistPrefs = React.useCallback(
    (patch: Partial<BrandingPreferences>) => {
      setPrefs((prev) => {
        const next = { ...prev, ...patch };
        saveBrandingPreferences(next);
        return next;
      });
    },
    []
  );

  const refreshSavedList = React.useCallback(async () => {
    const rows = await listBrandingExtractions();
    setSavedList(rows);
  }, []);

  const toggleDestination = (dest: BrandingDestination) => {
    setDestinations((prev) => {
      const exists = prev.includes(dest);
      const next = exists ? prev.filter((d) => d !== dest) : [...prev, dest];
      if (next.length > 0) {
        persistPrefs({ lastDestinations: next });
      }
      return next;
    });
  };

  const toggleReuseDestination = (dest: BrandingDestination) => {
    setReuseDestinations((prev) =>
      prev.includes(dest) ? prev.filter((d) => d !== dest) : [...prev, dest]
    );
  };

  const handleFileChosen = (file: File | null) => {
    if (!file) return;
    setStageError(null);
    try {
      validateFileForSource(file, sourceType);
      setSelectedFile(file);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Archivo no soportado.';
      setStageError(msg);
      setSelectedFile(null);
    }
  };

  const persistRecordSafely = async (record: SavedBrandingExtraction) => {
    try {
      await saveBrandingExtraction(record);
      setStorageFullError(false);
      await refreshSavedList();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.toLowerCase().includes('almacenamiento local') || msg.toLowerCase().includes('lleno')) {
        setStorageFullError(true);
      }
      throw err;
    }
  };

  const runUnifiedBrandingStream = async (params: {
    record: SavedBrandingExtraction;
    targetDestinations: BrandingDestination[];
    imageBase64?: string;
    imageMimeType?: string;
    dominantColors?: DominantColor[];
    url?: string;
    previousMarkdown?: string;
    partialMarkdown?: string;
    overrideProviderId?: ProviderId;
    overrideModelId?: string;
    overrideApiKey?: string;
    signal: AbortSignal;
  }): Promise<{
    finalMarkdown: string;
    truncated: boolean;
    requestedModelId?: string;
    usedModelId?: string;
    fallbackTriggered?: boolean;
    fallbackReason?: string;
  }> => {
    const destKey = params.targetDestinations.join(' + ');
    setActiveDestinationKey(destKey);
    setTruncatedNotice(false);

    let accumulated = params.partialMarkdown ?? '';
    latestStreamingRef.current = accumulated;
    setStreamingMarkdown(accumulated);

    let lastFlushMs = 0;
    let flushTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleStreamingFlush = (force = false) => {
      latestStreamingRef.current = accumulated;
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (force || now - lastFlushMs >= 150) {
        if (flushTimer) {
          clearTimeout(flushTimer);
          flushTimer = null;
        }
        lastFlushMs = now;
        setStreamingMarkdown(accumulated);
        return;
      }
      if (!flushTimer) {
        flushTimer = setTimeout(() => {
          flushTimer = null;
          lastFlushMs =
            typeof performance !== 'undefined' ? performance.now() : Date.now();
          setStreamingMarkdown(latestStreamingRef.current);
        }, 150);
      }
    };

    const requestProviderId =
      params.overrideProviderId || activeChoice?.provider.id;
    const requestModel =
      params.overrideModelId || activeChoice?.model.id || '';
    const requestProviderObj = requestProviderId
      ? providers.find((p) => p.id === requestProviderId)
      : activeChoice?.provider;
    const requestApiKey =
      params.overrideApiKey ??
      requestProviderObj?.apiKey ??
      activeChoice?.provider.apiKey;

    const resolvedPrompt = await resolvePromptForFunction('branding-extractor').catch(
      () => undefined
    );
    if (resolvedPrompt) {
      setActivePromptInfo({
        name: resolvedPrompt.prompt.name,
        versionLabel: resolvedPrompt.versionLabel,
        versionNumber: resolvedPrompt.versionNumber,
      });
    }

    const response = await fetch('/api/ai/branding/run', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: params.signal,
      body: JSON.stringify({
        providerId: requestProviderId,
        modelId: requestModel,
        apiKey: requestApiKey || undefined,
        projectName: params.record.projectName,
        destinations: params.targetDestinations,
        sourceType: params.record.sourceType,
        digest: params.record.digest,
        imageBase64: params.imageBase64,
        imageMimeType: params.imageMimeType,
        dominantColors: params.dominantColors,
        url: params.url,
        precomputedContrasts: params.record.contrasts,
        previousMarkdown: params.previousMarkdown,
        partialMarkdown: params.partialMarkdown,
        customSystemPrompt: resolvedPrompt?.content || undefined,
      }),
    });

    const contentType = (response.headers.get('content-type') ?? '').toLowerCase();

    if (!response.ok || !response.body || !contentType.includes('application/x-ndjson')) {
      let errMessage = 'No se pudo generar el documento Markdown.';
      try {
        const errPayload = await parseJsonResponseSafely<{ error?: string }>(response);
        if (errPayload.error) errMessage = errPayload.error;
      } catch (parseErr) {
        if (parseErr instanceof Error && parseErr.message) {
          errMessage = parseErr.message;
        }
      }
      throw Object.assign(new Error(errMessage), { httpStatus: response.status });
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let truncated = false;
    let doneReceived = false;
    let requestedModelId: string | undefined = requestModel;
    let usedModelId: string | undefined = requestModel;
    let fallbackTriggered = false;
    let fallbackReason: string | undefined;

    const processEventLine = (rawLine: string) => {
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
        if (trimmed.startsWith('<')) {
          throw new Error(
            'El servidor devolvió una respuesta HTML inesperada durante la transmisión. Vuelve a intentarlo o usa "Continuar generación".'
          );
        }
        return;
      }

      if (evt.type === 'start' || evt.type === 'ping') {
        return;
      }
      if (evt.type === 'delta' && evt.text) {
        accumulated += evt.text;
        scheduleStreamingFlush(false);
      } else if (evt.type === 'error') {
        throw new Error(evt.error || 'Error durante la generación en streaming.');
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
          processEventLine(rawLine);
        }
      }

      if (buffer.trim()) {
        processEventLine(buffer);
      }
    } finally {
      if (flushTimer) {
        clearTimeout(flushTimer);
        flushTimer = null;
      }
      scheduleStreamingFlush(true);
    }

    if (!doneReceived) {
      if (accumulated.trim().length > 80) {
        truncated = true;
      } else {
        throw new Error(
          'La conexión se cerró antes de completar el documento. Inténtalo de nuevo.'
        );
      }
    }

    const cleanMarkdown = unwrapOuterMarkdownCodeBlock(accumulated);
    setStreamingMarkdown(cleanMarkdown);

    return {
      finalMarkdown: cleanMarkdown,
      truncated,
      requestedModelId,
      usedModelId,
      fallbackTriggered,
      fallbackReason,
    };
  };

  const handleGenerate = async () => {
    setStageError(null);
    setTruncatedNotice(false);
    setReusingMode(false);

    if (!activeChoice) {
      setStage('error');
      setStageError(
        'No hay proveedores activos y verificados. Verifica la conexión y habilita al menos un proveedor y modelo en Configuración > Proveedores de IA.'
      );
      return;
    }

    const chosenProvider = activeChoice.provider;
    const chosenModel = activeChoice.model;

    if (destinations.length === 0) {
      setStageError('Selecciona al menos un destino para generar el manual de marca.');
      return;
    }

    if (sourceType !== 'url' && !selectedFile) {
      setStageError(
        'Falta la fuente visual. Sube un archivo compatible antes de pulsar Generar.'
      );
      return;
    }

    if (sourceType === 'url' && !/^https?:\/\/.+/i.test(urlInput.trim())) {
      setStageError(
        'Ingresa una URL válida (por ejemplo https://ejemplo.com) o elige HTML guardado / Imagen.'
      );
      return;
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;

    const cleanProjectName = projectName.trim() || 'Proyecto';
    const recordId = generateId();
    const nowIso = new Date().toISOString();

    let digest: HtmlTechnicalDigest | null = null;
    let imagePayload: {
      base64: string;
      mimeType: string;
      dominantColors: DominantColor[];
    } | null = null;
    let originalFileData: SavedBrandingExtraction['originalFile'] = null;
    let precomputedContrasts: WcagContrastPair[] = [];

    let activeUsedModel = chosenModel.id;

    let currentRecord: SavedBrandingExtraction = {
      id: recordId,
      createdAt: nowIso,
      updatedAt: nowIso,
      projectName: cleanProjectName,
      sourceType,
      sourceName:
        sourceType === 'url' ? urlInput.trim() : selectedFile?.name ?? 'fuente',
      sourceNotes: '',
      digest: null,
      extraction: null,
      contrasts: [],
      markdowns: {},
      status: 'parcial',
      requestedProviderId: chosenProvider.id,
      usedProviderId: chosenProvider.id,
      requestedModelId: chosenModel.id,
      usedModelId: chosenModel.id,
    };

    try {
      // Stage 1: Leyendo la fuente...
      setStage('reading');
      if (sourceType === 'html' && selectedFile) {
        validateFileForSource(selectedFile, 'html');
        await new Promise((resolve) => setTimeout(resolve, 0));
        const htmlText = await selectedFile.text();
        digest = buildHtmlTechnicalDigest(htmlText, selectedFile.name);
        precomputedContrasts = computeWcagContrastsFromHexList(
          digest.colores_hex_por_uso.map((c) => c.hex)
        );
        currentRecord.sourceNotes = digest.analizado;
        currentRecord.digest = digest;
        currentRecord.contrasts = precomputedContrasts;
        if (saveOriginalFile) {
          if (selectedFile.size > 4 * 1024 * 1024) {
            notify({
              tone: 'warning',
              title: 'Archivo HTML muy pesado para guardar copia bruta',
              description:
                'Se guardará el resumen técnico y la extracción sin adjuntar el archivo original (>4 MB) para evitar saturar IndexedDB.',
            });
          } else {
            originalFileData = {
              name: selectedFile.name,
              mimeType: selectedFile.type || 'text/html',
              sizeBytes: selectedFile.size,
              dataBase64: await fileToBase64(selectedFile),
            };
            currentRecord.originalFile = originalFileData;
          }
        }
      } else if (sourceType === 'imagen' && selectedFile) {
        validateFileForSource(selectedFile, 'imagen');
        const processed = await processImageFileForBranding(selectedFile);
        imagePayload = {
          base64: processed.base64,
          mimeType: processed.mimeType,
          dominantColors: processed.dominantColors,
        };
        precomputedContrasts = computeWcagContrastsFromHexList(
          processed.dominantColors.map((c) => c.hex)
        );
        currentRecord.sourceNotes = `Imagen ${processed.width}×${processed.height} px`;
        currentRecord.contrasts = precomputedContrasts;
        if (saveOriginalFile) {
          originalFileData = {
            name: selectedFile.name,
            mimeType: selectedFile.type || processed.mimeType,
            sizeBytes: selectedFile.size,
            dataBase64: await fileToBase64(selectedFile),
          };
          currentRecord.originalFile = originalFileData;
        }
      } else if (sourceType === 'portada' && selectedFile) {
        validateFileForSource(selectedFile, 'portada');
        const isPdf =
          selectedFile.name.toLowerCase().endsWith('.pdf') ||
          selectedFile.type === 'application/pdf';
        const processed = isPdf
          ? await processPdfCoverForBranding(selectedFile)
          : await processImageFileForBranding(selectedFile);
        imagePayload = {
          base64: processed.base64,
          mimeType: processed.mimeType,
          dominantColors: processed.dominantColors,
        };
        precomputedContrasts = computeWcagContrastsFromHexList(
          processed.dominantColors.map((c) => c.hex)
        );
        currentRecord.sourceNotes = isPdf
          ? `Página 1 de PDF (${processed.width}×${processed.height} px)`
          : `Portada imagen (${processed.width}×${processed.height} px)`;
        currentRecord.contrasts = precomputedContrasts;
        if (saveOriginalFile) {
          originalFileData = {
            name: selectedFile.name,
            mimeType: selectedFile.type || processed.mimeType,
            sizeBytes: selectedFile.size,
            dataBase64: await fileToBase64(selectedFile),
          };
          currentRecord.originalFile = originalFileData;
        }
      } else if (sourceType === 'url') {
        currentRecord.sourceNotes = `Intento de lectura URL: ${urlInput.trim()}`;
      }

      if (controller.signal.aborted) return;

      // Save source digest / metadata before AI call so it's never lost
      await persistRecordSafely(currentRecord);
      setActiveExtraction(currentRecord);

      // Stage 2: Analizando y generando branding.md con el prompt unificado
      setStage('generating');
      const destKey = destinations.join(' + ');
      const runResult = await runUnifiedBrandingStream({
        record: currentRecord,
        targetDestinations: destinations,
        imageBase64: imagePayload?.base64,
        imageMimeType: imagePayload?.mimeType,
        dominantColors: imagePayload?.dominantColors,
        url: sourceType === 'url' ? urlInput.trim() : undefined,
        overrideProviderId: chosenProvider.id,
        overrideModelId: chosenModel.id,
        overrideApiKey: chosenProvider.apiKey || undefined,
        signal: controller.signal,
      });

      const finalUsedModel = runResult.usedModelId || chosenModel.id;
      const finalFallback = Boolean(runResult.fallbackTriggered);
      const finalFallbackReason = runResult.fallbackReason;
      activeUsedModel = finalUsedModel;

      const updatedRecord: SavedBrandingExtraction = {
        ...currentRecord,
        markdowns: {
          ...currentRecord.markdowns,
          [destKey]: runResult.finalMarkdown,
        },
        status: runResult.truncated ? 'parcial' : 'ok',
        error: runResult.truncated
          ? 'La respuesta se cortó por límite de longitud.'
          : undefined,
        requestedProviderId: chosenProvider.id,
        usedProviderId: chosenProvider.id,
        requestedModelId: runResult.requestedModelId || chosenModel.id,
        usedModelId: finalUsedModel,
        fallbackTriggered: finalFallback,
        fallbackReason: finalFallbackReason,
        updatedAt: new Date().toISOString(),
      };

      await persistRecordSafely(updatedRecord);
      setActiveExtraction(updatedRecord);
      setActiveDestinationKey(destKey);
      setTruncatedNotice(runResult.truncated);
      setStage('done');

      notify({
        tone: runResult.truncated
          ? 'warning'
          : finalFallback
            ? 'warning'
            : 'success',
        title: runResult.truncated
          ? 'Generación parcial completada'
          : finalFallback
            ? `Branding extraído con ${resolveProviderModelLabel(providers, chosenProvider.id, finalUsedModel)}`
            : 'Branding extraído',
        description: runResult.truncated
          ? 'Puedes pulsar "Continuar generación" para completar el documento.'
          : finalFallback
            ? finalFallbackReason || `Documento listo para ${destKey}.`
            : `Documento listo para ${destKey}.`,
      });
    } catch (err) {
      if (controller.signal.aborted) {
        setStage('idle');
        notify({
          tone: 'info',
          title: 'Proceso cancelado',
          description: 'Se detuvo la extracción en curso.',
        });
        return;
      }
      const rawMsg =
        err instanceof Error ? err.message : 'Ocurrió un error inesperado.';
      const friendly = formatErrorForUser(rawMsg);
      const httpStatus = (err as { httpStatus?: number } | null)?.httpStatus;
      const entry = await recordAppError({
        module: 'Extractor de branding',
        action: `Extraer branding (${SOURCE_LABELS[sourceType]})`,
        error: err,
        requestedModelId: chosenModel.id,
        usedModelId: activeUsedModel,
        httpStatus,
      });

      const messageWithCode = `${friendly} (Código: ${entry.code})`;
      setStage('error');
      setStageError(messageWithCode);

      const destKey = destinations.join(' + ');
      const partialMd = unwrapOuterMarkdownCodeBlock(latestStreamingRef.current);
      const hasPartialMd = partialMd.length > 80;
      if (hasPartialMd || currentRecord.digest) {
        const failedRecord: SavedBrandingExtraction = {
          ...currentRecord,
          markdowns: hasPartialMd
            ? { ...currentRecord.markdowns, [destKey]: partialMd }
            : currentRecord.markdowns,
          status: 'parcial',
          error: messageWithCode,
          updatedAt: new Date().toISOString(),
        };
        if (hasPartialMd) {
          setActiveDestinationKey(destKey);
          setStreamingMarkdown(partialMd);
          setTruncatedNotice(true);
        }
        try {
          await persistRecordSafely(failedRecord);
          setActiveExtraction(failedRecord);
        } catch {
          // storage error already flagged
        }
      }
    } finally {
      abortControllerRef.current = null;
    }
  };

  const handleGenerateAnotherDestination = async (
    targetDests: BrandingDestination[],
    partialMarkdown?: string
  ) => {
    if (!activeExtraction) return;
    const existingKeys = Object.keys(activeExtraction.markdowns);
    const referenceMarkdown =
      (activeDestinationKey && activeExtraction.markdowns[activeDestinationKey]) ||
      (existingKeys[0] ? activeExtraction.markdowns[existingKeys[0]] : '') ||
      (activeExtraction.extraction
        ? JSON.stringify(activeExtraction.extraction, null, 2)
        : '');

    if (!activeExtraction.digest && !referenceMarkdown) return;
    if (!activeChoice) {
      setStage('error');
      setStageError(
        'No hay proveedores activos y verificados. Verifica y habilita un proveedor en Configuración > Proveedores de IA.'
      );
      return;
    }
    if (targetDests.length === 0) {
      setStageError('Selecciona al menos un destino para generar.');
      return;
    }

    const chosenProvider = activeChoice.provider;
    const chosenModel = activeChoice.model;

    setStageError(null);
    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      setStage('generating');
      const destKey = targetDests.join(' + ');
      const runResult = await runUnifiedBrandingStream({
        record: activeExtraction,
        targetDestinations: targetDests,
        previousMarkdown: partialMarkdown ? undefined : referenceMarkdown || undefined,
        partialMarkdown,
        overrideProviderId: chosenProvider.id,
        overrideModelId: chosenModel.id,
        overrideApiKey: chosenProvider.apiKey || undefined,
        signal: controller.signal,
      });

      const finalUsedModel = runResult.usedModelId || chosenModel.id;
      const fallbackTriggered =
        Boolean(activeExtraction.fallbackTriggered) ||
        Boolean(runResult.fallbackTriggered);
      const fallbackReason =
        runResult.fallbackReason || activeExtraction.fallbackReason;

      const updated: SavedBrandingExtraction = {
        ...activeExtraction,
        markdowns: {
          ...activeExtraction.markdowns,
          [destKey]: runResult.finalMarkdown,
        },
        status: runResult.truncated ? 'parcial' : 'ok',
        error: runResult.truncated
          ? 'La respuesta se cortó por límite de longitud.'
          : undefined,
        requestedProviderId: chosenProvider.id,
        usedProviderId: chosenProvider.id,
        requestedModelId: chosenModel.id,
        usedModelId: finalUsedModel,
        fallbackTriggered,
        fallbackReason,
        updatedAt: new Date().toISOString(),
      };

      await persistRecordSafely(updated);
      setActiveExtraction(updated);
      setActiveDestinationKey(destKey);
      setTruncatedNotice(runResult.truncated);
      setReusingMode(false);
      setStage('done');

      if (runResult.fallbackTriggered) {
        notify({
          tone: 'warning',
          title: `Destino generado con ${resolveProviderModelLabel(providers, chosenProvider.id, finalUsedModel)}`,
          description: runResult.fallbackReason,
        });
      }
    } catch (err) {
      if (controller.signal.aborted) {
        setStage('idle');
        return;
      }
      const friendly = formatErrorForUser(
        err instanceof Error ? err.message : 'No se pudo generar el documento.'
      );
      const httpStatus = (err as { httpStatus?: number } | null)?.httpStatus;
      const entry = await recordAppError({
        module: 'Extractor de branding',
        action: 'Generar branding para otro destino',
        error: err,
        requestedModelId: chosenModel.id,
        httpStatus,
      });
      setStage('error');
      setStageError(`${friendly} (Código: ${entry.code})`);
    } finally {
      abortControllerRef.current = null;
    }
  };

  const handleCancel = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
  };

  const activeMarkdown = React.useMemo(() => {
    if (stage === 'generating' && streamingMarkdown) {
      return streamingMarkdown;
    }
    if (activeExtraction && activeDestinationKey) {
      return activeExtraction.markdowns[activeDestinationKey] ?? streamingMarkdown;
    }
    if (activeExtraction) {
      const keys = Object.keys(activeExtraction.markdowns);
      if (keys.length > 0) {
        return activeExtraction.markdowns[keys[0]];
      }
    }
    return streamingMarkdown;
  }, [stage, streamingMarkdown, activeExtraction, activeDestinationKey]);

  const jsonValidation = React.useMemo(() => {
    if (!activeMarkdown || stage === 'generating') {
      return { hasJsonBlock: false, valid: true };
    }
    return validateMarkdownJsonBlocks(activeMarkdown);
  }, [activeMarkdown, stage]);

  const activeProjectDisplayName =
    activeExtraction?.projectName || projectName.trim() || 'Proyecto';

  const usagePromptText = React.useMemo(
    () => buildUsagePrompt(activeProjectDisplayName),
    [activeProjectDisplayName]
  );

  const handleCopyText = async (text: string, id: string, successTitle: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 2000);
      notify({ tone: 'success', title: successTitle });
    } catch {
      notify({
        tone: 'error',
        title: 'No se pudo copiar al portapapeles',
        description: 'Copia el texto manualmente desde la vista de texto.',
      });
    }
  };

  const handleDownloadMarkdown = () => {
    if (!activeMarkdown) return;
    const slug = buildBrandingFileSlug(activeProjectDisplayName);
    const fileName = `${slug}.md`;
    const blob = new Blob([activeMarkdown], {
      type: 'text/markdown;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleOpenSaved = (item: SavedBrandingExtraction) => {
    setStageError(item.status === 'error' && item.error ? item.error : null);
    setReusingMode(false);
    setActiveExtraction(item);
    setProjectName(item.projectName);
    const keys = Object.keys(item.markdowns);
    const firstKey = keys[0] ?? '';
    setActiveDestinationKey(firstKey);
    setStreamingMarkdown(firstKey ? item.markdowns[firstKey] : '');
    setTruncatedNotice(item.status === 'parcial' && keys.length > 0);
    setStage(keys.length > 0 ? 'done' : 'idle');
  };

  const confirmDeleteExtraction = async () => {
    if (!deleteTarget) return;
    try {
      await deleteBrandingExtraction(deleteTarget.id);
      if (activeExtraction?.id === deleteTarget.id) {
        setActiveExtraction(null);
        setActiveDestinationKey('');
        setStreamingMarkdown('');
        setStage('idle');
      }
      setDeleteTarget(null);
      await refreshSavedList();
      notify({ tone: 'success', title: 'Extracción eliminada' });
    } catch (err) {
      notify({
        tone: 'error',
        title: 'No se pudo eliminar',
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const handleClearOld = async () => {
    try {
      const removed = await clearOldBrandingExtractions(3);
      setConfirmClearOldOpen(false);
      setStorageFullError(false);
      await refreshSavedList();
      notify({
        tone: 'success',
        title:
          removed > 0
            ? `Se eliminaron ${removed} extracciones antiguas`
            : 'No había suficientes extracciones antiguas para limpiar',
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: 'Error al limpiar extracciones',
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const handleExportAllJson = () => {
    const payload = JSON.stringify(savedList, null, 2);
    const blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `extracciones-branding-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportJson = async (file: File | null) => {
    if (!file) return;
    try {
      const text = await file.text();
      const count = await importBrandingExtractionsJson(text);
      await refreshSavedList();
      notify({
        tone: 'success',
        title: `Se importaron ${count} extracciones`,
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: 'No se pudo importar el JSON',
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const stageOrderIndex = React.useMemo(() => {
    if (stage === 'idle') return -1;
    if (stage === 'error') return -1;
    return STAGE_STEPS.findIndex((s) => s.key === stage);
  }, [stage]);

  const activeDestKeys = activeExtraction
    ? Object.keys(activeExtraction.markdowns)
    : [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Extractor de branding"
        subtitle="Extrae colores, tipografías, espaciados, contrastes WCAG y componentes desde una fuente visual y genera un manual branding.md adaptado a tu destino."
        breadcrumbs={[{ label: 'Inicio', href: '/' }, { label: 'Extractor de branding' }]}
        actions={
          <div className="flex items-center gap-2">
            <span className="text-xs text-[var(--text-muted)] hidden sm:inline">
              Modelo de IA:
            </span>
            <SelectInput
              aria-label="Modelo de IA para Extractor de branding"
              value={activeChoiceValue}
              onChange={(e) => setSelectedChoiceKey(e.target.value)}
              disabled={isRunning || !hasReadyModels}
              className="h-9 w-64 text-xs"
            >
              {readyModels.map(({ provider, model }) => {
                const optVal = encodeReadySelection(provider.id, model.id);
                return (
                  <option key={optVal} value={optVal}>
                    {provider.name} — {model.label}
                  </option>
                );
              })}
            </SelectInput>
          </div>
        }
      />

      {!hasReadyModels && (
        <AlertBanner
          tone="warning"
          title="No hay proveedores ni modelos activos y verificados"
          action={
            <Button
              size="sm"
              variant="secondary"
              onClick={() => navigate('/configuracion')}
            >
              Ir a Configuración
            </Button>
          }
        >
          Para ejecutar el extractor de branding, ve a Configuración &gt; Proveedores de IA,
          verifica la conexión con &laquo;Probar conexión&raquo; y activa al menos un proveedor
          y un modelo.
        </AlertBanner>
      )}

      {storageFullError && (
        <AlertBanner
          tone="error"
          title="Almacenamiento local lleno"
          action={
            <Button
              size="sm"
              variant="danger"
              onClick={() => setConfirmClearOldOpen(true)}
            >
              Borrar antiguas
            </Button>
          }
        >
          No queda espacio en IndexedDB para guardar esta extracción. Borra extracciones antiguas o
          desactiva &ldquo;Guardar también el archivo original&rdquo;.
        </AlertBanner>
      )}

      {stageError && (
        <AlertBanner tone="error" title="No se pudo completar la operación">
          {stageError}
        </AlertBanner>
      )}

      {/* Zona principal: Formulario + Resultado */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Formulario */}
        <Card className="lg:col-span-5">
          <CardHeader>
            <div className="flex items-center gap-2">
              <Palette className="w-4 h-4 text-[var(--primary)]" />
              <h2 className="text-sm font-medium text-[var(--text)]">
                Configurar fuente y destino
              </h2>
            </div>
          </CardHeader>
          <CardBody className="space-y-5">
            {/* Tipo de fuente */}
            <div>
              <FieldLabel required>Fuente visual</FieldLabel>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {SOURCE_OPTIONS.map((opt) => {
                  const Icon = opt.icon;
                  const active = sourceType === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={isRunning}
                      onClick={() => {
                        if (opt.id === sourceType) return;
                        setSourceType(opt.id);
                        setSelectedFile(null);
                        setStageError(null);
                        if (fileInputRef.current) {
                          fileInputRef.current.value = '';
                        }
                      }}
                      className={cn(
                        'text-left p-2.5 rounded-[6px] border transition-colors cursor-pointer disabled:opacity-50',
                        active
                          ? 'bg-[var(--active-bg)] border-[var(--primary)] text-[var(--active-text)]'
                          : 'bg-[var(--surface)] border-[var(--border)] text-[var(--text)] hover:bg-[var(--surface-secondary)]'
                      )}
                    >
                      <div className="flex items-center gap-2">
                        <Icon className="w-4 h-4 shrink-0" />
                        <span className="text-xs font-medium">{opt.label}</span>
                      </div>
                      <p className="mt-1 text-[11px] opacity-80 leading-snug">
                        {opt.hint}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Carga de archivo o URL */}
            {sourceType === 'url' ? (
              <div className="space-y-2">
                <FieldLabel htmlFor="branding-url" required>
                  URL de la página
                </FieldLabel>
                <TextInput
                  id="branding-url"
                  type="url"
                  placeholder="https://tusitio.com"
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  disabled={isRunning}
                />
                <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                  Aviso: desde el navegador no es fiable leer estilos CSS externos por restricciones de
                  acceso entre sitios. Si falla la lectura automática, guarda la web completa
                  (&laquo;Guardar como&raquo;) y súbela como <strong>HTML guardado</strong> o sube una
                  captura.
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                <FieldLabel required>
                  {sourceType === 'html'
                    ? 'Archivo HTML guardado'
                    : sourceType === 'imagen'
                      ? 'Imagen de referencia'
                      : 'PDF o imagen de portada'}
                </FieldLabel>
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragging(true);
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDragging(false);
                    const file = e.dataTransfer.files?.[0] ?? null;
                    handleFileChosen(file);
                  }}
                  onClick={() => !isRunning && fileInputRef.current?.click()}
                  className={cn(
                    'rounded-[6px] border border-dashed px-4 py-5 text-center transition-colors cursor-pointer',
                    isDragging
                      ? 'border-[var(--primary)] bg-[var(--active-bg)]'
                      : 'border-[var(--border)] bg-[var(--surface-secondary)] hover:border-[var(--border-hover)]'
                  )}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    className="hidden"
                    accept={
                      sourceType === 'html'
                        ? '.html,.htm,text/html'
                        : sourceType === 'imagen'
                          ? '.png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp'
                          : '.pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/png,image/jpeg,image/webp'
                    }
                    onChange={(e) => {
                      handleFileChosen(e.target.files?.[0] ?? null);
                      e.target.value = '';
                    }}
                  />
                  <Upload className="w-5 h-5 mx-auto text-[var(--text-muted)] mb-1.5" />
                  {selectedFile ? (
                    <div>
                      <p className="text-xs font-medium text-[var(--text)] truncate">
                        {selectedFile.name}
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)] mt-0.5 tabular-nums">
                        {formatFileSize(selectedFile.size)} · Haz clic para cambiar
                      </p>
                    </div>
                  ) : (
                    <div>
                      <p className="text-xs font-medium text-[var(--text)]">
                        Haz clic o arrastra un archivo aquí
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                        {sourceType === 'html'
                          ? 'Acepta .html o .htm (se eliminan datos base64 antes de analizar)'
                          : sourceType === 'imagen'
                            ? 'Acepta PNG, JPG o WebP (se escala automáticamente a ~1568 px)'
                            : 'Acepta PDF (se renderiza solo la página 1) o imagen PNG/JPG/WebP'}
                      </p>
                    </div>
                  )}
                </div>

                <label className="flex items-center gap-2 pt-1 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={saveOriginalFile}
                    disabled={isRunning}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setSaveOriginalFile(next);
                      persistPrefs({ saveOriginalFile: next });
                    }}
                    className="rounded border-[var(--border)] text-[var(--primary)]"
                  />
                  <span className="text-xs text-[var(--text-muted)]">
                    Guardar también el archivo original en IndexedDB (desactivado por defecto)
                  </span>
                </label>
              </div>
            )}

            {/* Destinos */}
            <div>
              <FieldLabel required>Destino (selección múltiple)</FieldLabel>
              <div className="flex flex-wrap gap-1.5">
                {BRANDING_DESTINATIONS.map((dest) => {
                  const active = destinations.includes(dest.id);
                  return (
                    <button
                      key={dest.id}
                      type="button"
                      disabled={isRunning}
                      onClick={() => toggleDestination(dest.id)}
                      className={cn(
                        'px-2.5 py-1.5 rounded-[6px] border text-xs font-medium transition-colors cursor-pointer disabled:opacity-50',
                        active
                          ? 'bg-[var(--active-bg)] border-[var(--primary)] text-[var(--active-text)]'
                          : 'bg-[var(--surface)] border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface-secondary)]'
                      )}
                    >
                      {dest.label}
                    </button>
                  );
                })}
              </div>
              <p className="mt-1.5 text-[11px] text-[var(--text-muted)]">
                Si eliges varios destinos, el documento incluye la unión de secciones de la matriz
                diferenciadas con subtítulos.
              </p>
            </div>

            {/* Nombre del proyecto */}
            <div>
              <FieldLabel htmlFor="branding-project-name">
                Nombre del proyecto (opcional)
              </FieldLabel>
              <TextInput
                id="branding-project-name"
                value={projectName}
                onChange={(e) => setProjectName(e.target.value)}
                placeholder="Proyecto"
                disabled={isRunning}
              />
            </div>

            {/* Modelo disponible al momento de generar */}
            <div>
              <FieldLabel htmlFor="branding-form-model">
                Modelo disponible
              </FieldLabel>
              <SelectInput
                id="branding-form-model"
                value={activeChoiceValue}
                onChange={(e) => setSelectedChoiceKey(e.target.value)}
                disabled={isRunning || !hasReadyModels}
              >
                {readyModels.map(({ provider, model }) => {
                  const optVal = encodeReadySelection(provider.id, model.id);
                  return (
                    <option key={optVal} value={optVal}>
                      {provider.name} — {model.label} ({model.id})
                    </option>
                  );
                })}
              </SelectInput>
              <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                {hasReadyModels
                  ? 'Solo aparecen proveedores activos con conexión verificada y modelos habilitados.'
                  : 'No hay modelos activos y verificados. Activa y verifica un proveedor en Configuración.'}
              </p>
              {activePromptInfo && (
                <p className="mt-1.5 text-[11px] text-[var(--text-muted)] tabular-nums">
                  Prompt en uso: <span className="text-[var(--text)]">{activePromptInfo.name}</span> ·{' '}
                  {activePromptInfo.versionLabel} (#{activePromptInfo.versionNumber}) ·{' '}
                  <AppLink
                    href="/prompts-activos"
                    className="text-[var(--primary)] hover:underline"
                  >
                    Cambiar versión
                  </AppLink>
                </p>
              )}
            </div>

            {/* Acciones */}
            <div className="flex items-center gap-2 pt-1">
              <Button
                variant="brand"
                onClick={handleGenerate}
                disabled={isRunning || !hasReadyModels}
                loading={isRunning}
                className="flex-1"
              >
                <Sparkles className="w-4 h-4" />
                <span>Generar</span>
              </Button>
              {isRunning && (
                <Button variant="danger" onClick={handleCancel}>
                  <Square className="w-3.5 h-3.5" />
                  <span>Cancelar</span>
                </Button>
              )}
            </div>

            {/* Progreso por etapas (§9) */}
            {stage !== 'idle' && (
              <div className="pt-3 border-t border-[var(--border)] space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-[var(--text)]">
                    {stage === 'error'
                      ? 'Proceso detenido con errores'
                      : STAGE_STEPS.find((s) => s.key === stage)?.label ?? ''}
                  </span>
                  {stage !== 'error' && (
                    <span className="text-[var(--text-muted)] tabular-nums">
                      {Math.max(1, stageOrderIndex + 1)} / {STAGE_STEPS.length}
                    </span>
                  )}
                </div>
                <div className="h-1.5 w-full rounded-[4px] bg-[var(--surface-secondary)] overflow-hidden">
                  <div
                    className={cn(
                      'h-full transition-all duration-300',
                      stage === 'error' ? 'bg-[var(--danger)]' : 'bg-[var(--primary)]'
                    )}
                    style={{
                      width:
                        stage === 'error'
                          ? '100%'
                          : `${((stageOrderIndex + 1) / STAGE_STEPS.length) * 100}%`,
                    }}
                  />
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {STAGE_STEPS.map((st, idx) => {
                    const reached = stage !== 'error' && idx <= stageOrderIndex;
                    return (
                      <div key={st.key} className="flex items-center gap-1.5 min-w-0">
                        <span
                          className={cn(
                            'w-2 h-2 rounded-full shrink-0',
                            reached ? 'bg-[var(--primary)]' : 'bg-[var(--border)]'
                          )}
                        />
                        <span
                          className={cn(
                            'text-[11px] truncate',
                            reached
                              ? 'text-[var(--text)] font-medium'
                              : 'text-[var(--text-muted)]'
                          )}
                          title={st.label}
                        >
                          {st.label.replace('…', '')}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </CardBody>
        </Card>

        {/* Resultado */}
        <div className="lg:col-span-7 space-y-4">
          <Card>
            <CardHeader className="flex-wrap">
              <div className="min-w-0">
                <h2 className="text-sm font-medium text-[var(--text)] truncate">
                  {activeExtraction
                    ? `Resultado: ${activeExtraction.projectName}`
                    : 'Documento branding.md'}
                </h2>
                {activeExtraction && (
                  <p className="text-xs text-[var(--text-muted)] mt-0.5 truncate">
                    {SOURCE_LABELS[activeExtraction.sourceType]} · {activeExtraction.sourceName}
                    {activeExtraction.usedModelId && (
                      <>
                        {' · '}
                        Generado con{' '}
                        <strong className="text-[var(--text)] font-medium">
                          {resolveProviderModelLabel(
                            providers,
                            activeExtraction.usedProviderId,
                            activeExtraction.usedModelId
                          )}
                        </strong>
                      </>
                    )}
                  </p>
                )}
              </div>

              <div className="flex items-center gap-1.5 flex-wrap">
                {/* Vista texto / renderizado */}
                <div className="inline-flex rounded-[6px] border border-[var(--border)] p-0.5 bg-[var(--surface-secondary)]">
                  <button
                    type="button"
                    onClick={() => {
                      setViewMode('renderizado');
                      persistPrefs({ lastViewMode: 'renderizado' });
                    }}
                    className={cn(
                      'inline-flex items-center gap-1 px-2.5 py-1 rounded-[4px] text-xs font-medium cursor-pointer',
                      viewMode === 'renderizado'
                        ? 'bg-[var(--surface)] text-[var(--text)] shadow-xs'
                        : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                    )}
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Renderizado</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setViewMode('texto');
                      persistPrefs({ lastViewMode: 'texto' });
                    }}
                    className={cn(
                      'inline-flex items-center gap-1 px-2.5 py-1 rounded-[4px] text-xs font-medium cursor-pointer',
                      viewMode === 'texto'
                        ? 'bg-[var(--surface)] text-[var(--text)] shadow-xs'
                        : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                    )}
                  >
                    <Code2 className="w-3.5 h-3.5" />
                    <span>Texto</span>
                  </button>
                </div>

                <Button
                  size="sm"
                  variant="secondary"
                  disabled={!activeMarkdown}
                  onClick={() =>
                    handleCopyText(
                      activeMarkdown,
                      'markdown',
                      'Markdown copiado al portapapeles'
                    )
                  }
                >
                  {copiedId === 'markdown' ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>Copiar</span>
                </Button>

                <Button
                  size="sm"
                  variant="primary"
                  disabled={!activeMarkdown}
                  onClick={handleDownloadMarkdown}
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Descargar .md</span>
                </Button>

                {(activeExtraction?.extraction ||
                  activeExtraction?.digest ||
                  activeDestKeys.length > 0) && (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={isRunning}
                    onClick={() => setReusingMode((v) => !v)}
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Generar para otro destino</span>
                  </Button>
                )}

                {activeExtraction && (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={isRunning}
                    onClick={() => setDeleteTarget(activeExtraction)}
                    aria-label="Eliminar extracción actual"
                  >
                    <Trash2 className="w-3.5 h-3.5 text-[var(--danger)]" />
                  </Button>
                )}
              </div>
            </CardHeader>

            <CardBody className="space-y-4">
              {activeExtraction?.fallbackTriggered && (
                <AlertBanner
                  tone="info"
                  title={`Completado automáticamente con ${resolveProviderModelLabel(
                    providers,
                    activeExtraction.usedProviderId,
                    activeExtraction.usedModelId || 'gemini-3.1-flash-lite'
                  )}`}
                >
                  {activeExtraction.fallbackReason ||
                    `El modelo solicitado (${resolveProviderModelLabel(
                      providers,
                      activeExtraction.requestedProviderId,
                      activeExtraction.requestedModelId
                    )}) presentó saturación o falla temporal y el proceso continuó con ${resolveProviderModelLabel(
                      providers,
                      activeExtraction.usedProviderId,
                      activeExtraction.usedModelId || 'gemini-3.1-flash-lite'
                    )}.`}
                </AlertBanner>
              )}

              {/*Selector entre destinos ya generados para esta extracción*/}
              {activeDestKeys.length > 1 && (
                <div className="flex items-center gap-1.5 flex-wrap pb-2 border-b border-[var(--border)]">
                  <span className="text-xs text-[var(--text-muted)] mr-1">
                    Versiones generadas:
                  </span>
                  {activeDestKeys.map((dk) => (
                    <button
                      key={dk}
                      type="button"
                      onClick={() => {
                        setActiveDestinationKey(dk);
                        setStreamingMarkdown(activeExtraction?.markdowns[dk] ?? '');
                      }}
                      className={cn(
                        'px-2.5 py-1 rounded-[4px] text-xs font-medium border cursor-pointer',
                        activeDestinationKey === dk
                          ? 'bg-[var(--active-bg)] border-[var(--primary)] text-[var(--active-text)]'
                          : 'bg-[var(--surface-secondary)] border-[var(--border)] text-[var(--text-muted)]'
                      )}
                    >
                      {dk}
                    </button>
                  ))}
                </div>
              )}

              {/* Panel para "Generar para otro destino" sin volver a analizar la fuente */}
              {reusingMode &&
                (activeExtraction?.extraction ||
                  activeExtraction?.digest ||
                  activeDestKeys.length > 0) && (
                <div className="p-3.5 rounded-[6px] border border-[var(--border)] bg-[var(--surface-secondary)] space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-medium text-[var(--text)]">
                      Reutilizar extracción guardada para otro destino (no vuelve a leer la fuente)
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {BRANDING_DESTINATIONS.map((dest) => {
                      const active = reuseDestinations.includes(dest.id);
                      return (
                        <button
                          key={dest.id}
                          type="button"
                          onClick={() => toggleReuseDestination(dest.id)}
                          className={cn(
                            'px-2.5 py-1 rounded-[4px] border text-xs font-medium cursor-pointer',
                            active
                              ? 'bg-[var(--active-bg)] border-[var(--primary)] text-[var(--active-text)]'
                              : 'bg-[var(--surface)] border-[var(--border)] text-[var(--text-muted)]'
                          )}
                        >
                          {dest.label}
                        </button>
                      );
                    })}
                  </div>
                  <div>
                    <FieldLabel htmlFor="branding-reuse-model">
                      Modelo disponible para generar
                    </FieldLabel>
                    <SelectInput
                      id="branding-reuse-model"
                      value={activeChoiceValue}
                      onChange={(e) => setSelectedChoiceKey(e.target.value)}
                      disabled={isRunning || !hasReadyModels}
                    >
                      {readyModels.map(({ provider, model }) => {
                        const optVal = encodeReadySelection(provider.id, model.id);
                        return (
                          <option key={optVal} value={optVal}>
                            {provider.name} — {model.label} ({model.id})
                          </option>
                        );
                      })}
                    </SelectInput>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      variant="brand"
                      disabled={isRunning || !hasReadyModels || reuseDestinations.length === 0}
                      onClick={() =>
                        handleGenerateAnotherDestination(reuseDestinations)
                      }
                    >
                      <Play className="w-3.5 h-3.5" />
                      <span>Generar ahora</span>
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setReusingMode(false)}
                    >
                      Cerrar
                    </Button>
                  </div>
                </div>
              )}

              {/* Aviso de respuesta cortada (§9) */}
              {truncatedNotice && activeMarkdown && (
                <AlertBanner
                  tone="warning"
                  title="La respuesta se cortó"
                  action={
                    <Button
                      size="sm"
                      variant="primary"
                      disabled={isRunning || !hasReadyModels}
                      onClick={() => {
                        const dests = activeDestinationKey
                          ? (activeDestinationKey
                              .split(' + ')
                              .filter(Boolean) as BrandingDestination[])
                          : destinations;
                        void handleGenerateAnotherDestination(dests, activeMarkdown);
                      }}
                    >
                      Continuar generación
                    </Button>
                  }
                >
                  El modelo alcanzó el límite de tokens de salida antes de completar todo el
                  documento. Pulsa &ldquo;Continuar generación&rdquo; para completarlo desde este
                  punto.
                </AlertBanner>
              )}

              {/* Validación del JSON final del Markdown (§11) */}
              {jsonValidation.hasJsonBlock && !jsonValidation.valid && (
                <AlertBanner tone="warning" title="Advertencia en el bloque JSON final">
                  El bloque JSON incluido al final del documento Markdown tiene un error de sintaxis (
                  {jsonValidation.error}). Revisa el último bloque antes de usarlo o regenera el
                  destino.
                </AlertBanner>
              )}

              {/* Reintentar generación si la lectura/digest quedó guardada pero falló la generación */}
              {(activeExtraction?.extraction || activeExtraction?.digest) &&
                !activeMarkdown &&
                stage !== 'generating' && (
                <AlertBanner
                  tone="info"
                  title="Análisis base guardado"
                  action={
                    <Button
                      size="sm"
                      variant="primary"
                      disabled={isRunning || !hasReadyModels}
                      onClick={() => handleGenerateAnotherDestination(destinations)}
                    >
                      Generar documento ahora
                    </Button>
                  }
                >
                  Los datos técnicos y contrastes WCAG de esta fuente ya están guardados en
                  IndexedDB. Genera el Markdown directamente sin volver a leer el archivo.
                </AlertBanner>
              )}

              {/* Contenido del Markdown */}
              {activeMarkdown ? (
                stage === 'generating' ? (
                  <div className="rounded-[6px] border border-[var(--border)] bg-[var(--surface-secondary)] overflow-hidden">
                    <div className="px-3.5 py-2 border-b border-[var(--border)] flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
                      <span>Generando documento en tiempo real…</span>
                      <span>
                        {viewMode === 'renderizado'
                          ? 'La vista renderizada se aplicará automáticamente al finalizar'
                          : 'Vista de texto en vivo'}
                      </span>
                    </div>
                    <pre className="p-4 text-xs font-mono-code whitespace-pre-wrap break-words max-h-[580px] overflow-y-auto leading-relaxed text-[var(--text)]">
                      {activeMarkdown}
                    </pre>
                  </div>
                ) : viewMode === 'texto' ? (
                  <pre className="p-4 rounded-[6px] border border-[var(--border)] bg-[var(--surface-secondary)] text-xs font-mono-code whitespace-pre-wrap break-words max-h-[620px] overflow-y-auto leading-relaxed text-[var(--text)]">
                    {activeMarkdown}
                  </pre>
                ) : (
                  <div className="p-4 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] max-h-[620px] overflow-y-auto">
                    <SimpleMarkdownView markdown={activeMarkdown} />
                  </div>
                )
              ) : (
                <EmptyState
                  icon={Palette}
                  title="Todavía no hay un manual de marca generado"
                  description="Elige una fuente visual (HTML guardado, imagen o portada PDF), selecciona uno o varios destinos y pulsa Generar."
                />
              )}

              {/* Resumen rápido de contrastes calculados en código */}
              {activeExtraction && activeExtraction.contrasts.length > 0 && (
                <details className="rounded-[6px] border border-[var(--border)] bg-[var(--surface-secondary)] px-3.5 py-2.5">
                  <summary className="text-xs font-medium text-[var(--text)] cursor-pointer select-none">
                    Contrastes WCAG calculados en código ({activeExtraction.contrasts.length}{' '}
                    combinaciones)
                  </summary>
                  <div className="mt-2.5 overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="border-b border-[var(--border)] text-[var(--text-muted)]">
                          <th className="py-1.5 pr-3 font-medium">Combinación</th>
                          <th className="py-1.5 pr-3 font-medium">Modo</th>
                          <th className="py-1.5 pr-3 font-medium">Ratio</th>
                          <th className="py-1.5 font-medium">AA</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border)]">
                        {activeExtraction.contrasts.map((c, idx) => (
                          <tr key={idx}>
                            <td className="py-1.5 pr-3 text-[var(--text)]">
                              <span className="inline-flex items-center gap-1.5">
                                <span
                                  className="inline-block w-2.5 h-2.5 rounded-[2px] border border-black/20"
                                  style={{ backgroundColor: c.fgHex }}
                                />
                                <span className="font-mono-code">{c.fgHex}</span>
                                <span className="text-[var(--text-muted)]">sobre</span>
                                <span
                                  className="inline-block w-2.5 h-2.5 rounded-[2px] border border-black/20"
                                  style={{ backgroundColor: c.bgHex }}
                                />
                                <span className="font-mono-code">{c.bgHex}</span>
                              </span>
                            </td>
                            <td className="py-1.5 pr-3 text-[var(--text-muted)]">{c.mode}</td>
                            <td className="py-1.5 pr-3 font-mono-code tabular-nums">
                              {c.ratio.toFixed(2)}:1
                            </td>
                            <td className="py-1.5">
                              {c.passNormalAA ? (
                                <span className="text-[var(--success-text)] font-medium">
                                  AA normal
                                </span>
                              ) : c.passLargeAA ? (
                                <span className="text-[var(--warning-text)] font-medium">
                                  Solo texto grande
                                </span>
                              ) : (
                                <span className="text-[var(--error-text)] font-medium">
                                  No cumple
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>
              )}
            </CardBody>
          </Card>

          {/* Prompt de uso (§10) */}
          {activeMarkdown && (
            <Card>
              <CardHeader>
                <div>
                  <h3 className="text-sm font-medium text-[var(--text)]">
                    Prompt de uso para programar con este branding
                  </h3>
                  <p className="text-xs text-[var(--text-muted)] mt-0.5">
                    Cópialo y dáselo junto con el archivo{' '}
                    <span className="font-mono-code">
                      {buildBrandingFileSlug(activeProjectDisplayName)}.md
                    </span>{' '}
                    a la IA que construya tu proyecto.
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    handleCopyText(
                      usagePromptText,
                      'usage-prompt',
                      'Prompt de uso copiado'
                    )
                  }
                >
                  {copiedId === 'usage-prompt' ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>Copiar prompt</span>
                </Button>
              </CardHeader>
              <CardBody>
                <pre className="p-3.5 rounded-[6px] border border-[var(--border)] bg-[var(--surface-secondary)] text-xs font-mono-code whitespace-pre-wrap leading-relaxed text-[var(--text)]">
                  {usagePromptText}
                </pre>
              </CardBody>
            </Card>
          )}
        </div>
      </div>

      {/* Lista de extracciones guardadas (§3 & §8) */}
      <Card>
        <CardHeader className="flex-wrap">
          <div>
            <h2 className="text-sm font-medium text-[var(--text)]">
              Extracciones guardadas ({savedList.length})
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Guardadas localmente en IndexedDB. Al abrir una extracción puedes descargarla de nuevo
              o generar otro destino sin volver a leer la fuente.
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <input
              ref={importInputRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0] ?? null;
                void handleImportJson(file);
                e.target.value = '';
              }}
            />
            <Button
              size="sm"
              variant="secondary"
              onClick={() => importInputRef.current?.click()}
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Importar .json</span>
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={savedList.length === 0}
              onClick={handleExportAllJson}
            >
              <Download className="w-3.5 h-3.5" />
              <span>Exportar .json</span>
            </Button>
            {savedList.length > 3 && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setConfirmClearOldOpen(true)}
              >
                <AlertTriangle className="w-3.5 h-3.5 text-[var(--warning-text)]" />
                <span>Limpiar antiguas</span>
              </Button>
            )}
          </div>
        </CardHeader>
        <CardBody>
          {savedList.length === 0 ? (
            <EmptyState
              icon={FolderOpen}
              title="No hay extracciones guardadas todavía"
              description="Cuando analices una fuente visual se guardará automáticamente aquí para reutilizarla o exportarla."
            />
          ) : (
            <div className="divide-y divide-[var(--border)]">
              {savedList.map((item) => {
                const destKeys = Object.keys(item.markdowns);
                const isSelected = activeExtraction?.id === item.id;
                return (
                  <div
                    key={item.id}
                    className={cn(
                      'py-3 px-3 -mx-3 rounded-[6px] flex flex-col sm:flex-row sm:items-center justify-between gap-3',
                      isSelected && 'bg-[var(--active-bg)]/40'
                    )}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-medium text-[var(--text)] truncate">
                          {item.projectName}
                        </span>
                        <StatusBadge
                          tone={
                            item.status === 'ok'
                              ? 'success'
                              : item.status === 'parcial'
                                ? 'warning'
                                : 'error'
                          }
                          label={
                            item.status === 'ok'
                              ? 'Completo'
                              : item.status === 'parcial'
                                ? 'Parcial'
                                : 'Error'
                          }
                        />
                        <span className="text-xs text-[var(--text-muted)]">
                          {SOURCE_LABELS[item.sourceType]}
                        </span>
                      </div>
                      <p className="text-xs text-[var(--text-muted)] truncate">
                        {item.sourceName} · {formatDateTime(item.updatedAt)}
                        {destKeys.length > 0 && ` · Destinos: ${destKeys.join(' | ')}`}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <Button
                        size="sm"
                        variant={isSelected ? 'primary' : 'secondary'}
                        onClick={() => handleOpenSaved(item)}
                      >
                        Abrir
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setDeleteTarget(item)}
                        aria-label={`Eliminar ${item.projectName}`}
                      >
                        <Trash2 className="w-3.5 h-3.5 text-[var(--danger)]" />
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardBody>
      </Card>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Eliminar extracción de branding"
        description={`¿Seguro que deseas eliminar "${deleteTarget?.projectName ?? ''}" y sus manuales generados? Esta acción no se puede deshacer.`}
        confirmLabel="Eliminar"
        danger
        onConfirm={() => void confirmDeleteExtraction()}
        onCancel={() => setDeleteTarget(null)}
      />

      <ConfirmModal
        open={confirmClearOldOpen}
        title="Limpiar extracciones antiguas"
        description="Se conservarán únicamente las 3 extracciones más recientes y se eliminarán las más antiguas para liberar espacio en IndexedDB."
        confirmLabel="Borrar antiguas"
        danger
        onConfirm={() => void handleClearOld()}
        onCancel={() => setConfirmClearOldOpen(false)}
      />
    </div>
  );
}
