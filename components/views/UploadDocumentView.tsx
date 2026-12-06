'use client';

import * as React from 'react';
import { FileText, FileUp, Upload } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { useApp } from '@/components/providers/AppProviders';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Button } from '@/components/ui/Button';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import {
  FieldLabel,
  SelectInput,
  TextInput,
} from '@/components/ui/FormControls';
import { readDocumentFile, type ParsedDocumentPayload } from '@/lib/documents/file-reader';
import { recordAppError } from '@/lib/errors/error-logger';
import { getRepository } from '@/lib/repositories';
import type { DocumentRecord, Project } from '@/lib/types/domain';
import { cn, formatFileSize, generateId } from '@/lib/utils';

export function UploadDocumentView() {
  const { notify, navigate } = useApp();

  const [projects, setProjects] = React.useState<Project[]>([]);
  const [selectedProjectId, setSelectedProjectId] = React.useState('');
  const [customTitle, setCustomTitle] = React.useState('');
  const [dragging, setDragging] = React.useState(false);
  const [parsing, setParsing] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [parseError, setParseError] = React.useState<string | null>(null);
  const [parsed, setParsed] = React.useState<ParsedDocumentPayload | null>(null);

  React.useEffect(() => {
    let mounted = true;
    getRepository()
      .listProjects()
      .then((list) => {
        if (mounted) setProjects(list);
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);

  const processFile = async (file: File) => {
    setParseError(null);
    setParsing(true);
    try {
      const payload = await readDocumentFile(file);
      setParsed(payload);
      setCustomTitle(payload.title);
      notify({
        tone: 'success',
        title: 'Archivo leído correctamente',
        description: `${payload.pageCount} ${payload.pageCount === 1 ? 'página' : 'páginas'} detectadas.`,
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'No se pudo leer el archivo seleccionado.';
      setParsed(null);
      const entry = await recordAppError({
        module: 'Subir documento',
        action: `Lectura de ${file.name}`,
        error: err,
      });
      setParseError(`${msg} (Código: ${entry.code})`);
      notify({
        tone: 'error',
        title: `No se pudo leer el archivo (${entry.code})`,
        description: msg,
      });
    } finally {
      setParsing(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) void processFile(file);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void processFile(file);
  };

  const handleSaveAndOpen = async () => {
    if (!parsed) return;
    const cleanTitle = customTitle.trim() || parsed.title;
    setSaving(true);
    try {
      const repo = getRepository();
      const now = new Date().toISOString();
      const id = generateId();
      const doc: DocumentRecord = {
        id,
        projectId: selectedProjectId || undefined,
        title: cleanTitle,
        fileName: parsed.fileName,
        fileType: parsed.fileType,
        sizeBytes: parsed.sizeBytes,
        pageCount: parsed.pageCount,
        pages: parsed.pages,
        coverDataUrl: parsed.coverDataUrl,
        status: 'uploaded',
        createdAt: now,
        updatedAt: now,
      };
      await repo.saveDocument(doc);
      await repo.addActivity({
        id: generateId(),
        action: 'upload',
        entityType: 'document',
        entityId: id,
        title: `Documento subido: ${doc.title}`,
        detail: `${doc.fileType.toUpperCase()} · ${doc.pageCount} páginas · ${formatFileSize(doc.sizeBytes)}`,
        createdAt: now,
      });
      notify({ tone: 'success', title: 'Documento guardado en tu biblioteca' });
      navigate(`/documentos/${id}`);
    } catch (err) {
      const entry = await recordAppError({
        module: 'Subir documento',
        action: 'Guardar documento en IndexedDB',
        error: err,
      });
      notify({
        tone: 'error',
        title: `No se pudo guardar el documento (${entry.code})`,
        description: err instanceof Error ? err.message : undefined,
      });
      setSaving(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Subir documento"
        subtitle="Admite PDF con texto seleccionable, Word (.docx), ePub (.epub), Markdown (.md) y texto plano (.txt)."
        breadcrumbs={[
          { label: 'Inicio', href: '/' },
          { label: 'Traducir documento', href: '/traducir' },
          { label: 'Biblioteca', href: '/traducir?tab=biblioteca' },
          { label: 'Subir documento' },
        ]}
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="lg:col-span-2">
          <CardHeader>
            <h2 className="text-base font-medium text-[var(--text)]">
              Seleccionar archivo
            </h2>
          </CardHeader>
          <CardBody className="space-y-4">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={handleDrop}
              className={cn(
                'border-2 border-dashed rounded-[8px] p-8 text-center transition-colors',
                dragging
                  ? 'border-[var(--primary)] bg-[var(--active-bg)]'
                  : 'border-[var(--border)] bg-[var(--surface-secondary)]'
              )}
            >
              <div className="w-12 h-12 mx-auto rounded-[8px] bg-[var(--surface)] border border-[var(--border)] flex items-center justify-center text-[var(--primary)] mb-3">
                <FileUp className="w-6 h-6" />
              </div>
              <p className="text-sm font-medium text-[var(--text)]">
                Arrastra y suelta tu archivo aquí
              </p>
              <p className="text-xs text-[var(--text-muted)] mt-1">
                PDF con texto, Word (.docx), ePub (.epub), Markdown (.md) o TXT (.txt). El
                procesamiento inicial ocurre en tu navegador.
              </p>
              <div className="mt-4">
                <label className="inline-flex items-center gap-2 h-10 px-4 rounded-[6px] bg-[var(--primary)] text-[var(--primary-text)] hover:bg-[var(--primary-hover)] text-sm font-medium cursor-pointer">
                  <Upload className="w-4 h-4" />
                  <span>{parsing ? 'Leyendo archivo...' : 'Elegir archivo'}</span>
                  <input
                    type="file"
                    accept=".pdf,.docx,.epub,.txt,.md,.markdown,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/epub+zip,text/plain,text/markdown"
                    onChange={handleFileChange}
                    disabled={parsing}
                    className="hidden"
                  />
                </label>
              </div>
            </div>

            {parseError && (
              <AlertBanner tone="error" title="No se pudo procesar el archivo">
                {parseError}
              </AlertBanner>
            )}

            {parsed && (
              <div className="space-y-4 pt-2">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <FieldLabel htmlFor="doc-title" required>
                      Título del documento
                    </FieldLabel>
                    <TextInput
                      id="doc-title"
                      value={customTitle}
                      onChange={(e) => setCustomTitle(e.target.value)}
                      placeholder="Título..."
                    />
                  </div>
                  <div>
                    <FieldLabel htmlFor="doc-project">
                      Asignar a proyecto (opcional)
                    </FieldLabel>
                    <SelectInput
                      id="doc-project"
                      value={selectedProjectId}
                      onChange={(e) => setSelectedProjectId(e.target.value)}
                    >
                      <option value="">Sin proyecto</option>
                      {projects.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </SelectInput>
                  </div>
                </div>

                <div className="border border-[var(--border)] rounded-[6px] p-4 bg-[var(--surface-secondary)]">
                  <p className="text-xs font-medium text-[var(--text-muted)] mb-2">
                    Vista previa del inicio (Página 1 de {parsed.pageCount})
                  </p>
                  <p className="text-xs text-[var(--text)] whitespace-pre-wrap line-clamp-6 leading-relaxed">
                    {parsed.pages[0]?.text || '(Sin texto visible en la primera página)'}
                  </p>
                </div>

                <div className="flex items-center justify-end gap-3">
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setParsed(null);
                      setParseError(null);
                    }}
                  >
                    Descartar
                  </Button>
                  <Button
                    variant="primary"
                    loading={saving}
                    onClick={handleSaveAndOpen}
                  >
                    Guardar y abrir espacio de trabajo
                  </Button>
                </div>
              </div>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader>
            <h2 className="text-base font-medium text-[var(--text)]">Resumen del archivo</h2>
          </CardHeader>
          <CardBody>
            {!parsed ? (
              <div className="py-8 text-center text-sm text-[var(--text-muted)]">
                <FileText className="w-8 h-8 mx-auto mb-2 opacity-60" />
                <p>Selecciona un archivo para ver sus detalles antes de guardarlo.</p>
              </div>
            ) : (
              <div className="space-y-4">
                {parsed.coverDataUrl && (
                  <div className="border border-[var(--border)] rounded-[6px] overflow-hidden bg-[var(--surface-secondary)]">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={parsed.coverDataUrl}
                      alt="Portada detectada"
                      className="w-full max-h-56 object-contain mx-auto"
                    />
                  </div>
                )}
                <dl className="space-y-2 text-xs">
                  <div className="flex justify-between gap-2">
                    <dt className="text-[var(--text-muted)]">Archivo</dt>
                    <dd className="font-medium text-[var(--text)] truncate max-w-[180px]">
                      {parsed.fileName}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-[var(--text-muted)]">Formato</dt>
                    <dd className="font-mono-code uppercase text-[var(--text)]">
                      {parsed.fileType}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-[var(--text-muted)]">Páginas</dt>
                    <dd className="tabular-nums text-[var(--text)]">{parsed.pageCount}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-[var(--text-muted)]">Tamaño</dt>
                    <dd className="tabular-nums text-[var(--text)]">
                      {formatFileSize(parsed.sizeBytes)}
                    </dd>
                  </div>
                </dl>
              </div>
            )}
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
