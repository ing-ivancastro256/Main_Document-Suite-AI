'use client';

import * as React from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { ActivityView } from '@/components/views/ActivityView';
import { useApp } from '@/components/providers/AppProviders';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Button } from '@/components/ui/Button';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { EmptyState } from '@/components/ui/EmptyState';
import {
  FieldLabel,
  SelectInput,
  TextInput,
} from '@/components/ui/FormControls';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { formatErrorReportForAI, recordAppError } from '@/lib/errors/error-logger';
import { getCachedSnapshot, getRepository } from '@/lib/repositories';
import type {
  AIModelRate,
  AIProviderConfig,
  BackupFile,
  ErrorLogEntry,
} from '@/lib/types/domain';
import {
  cn,
  formatDateTime,
  generateId,
  maskApiKey,
  parseJsonResponseSafely,
  TARGET_LANGUAGES,
} from '@/lib/utils';

type SettingsTab =
  | 'actividad'
  | 'proveedores'
  | 'respaldo'
  | 'preferencias'
  | 'errores';

export function SettingsView({
  initialTab = 'proveedores',
}: {
  initialTab?: SettingsTab;
}) {
  const { preferences, updatePreferences, notify, geminiEnvConfigured } = useApp();
  const initialSnap = React.useMemo(() => getCachedSnapshot(), []);
  const [activeTab, setActiveTab] = React.useState<SettingsTab>(initialTab);
  const [loading, setLoading] = React.useState(!initialSnap.providers);
  const [providers, setProviders] = React.useState<AIProviderConfig[]>(
    initialSnap.providers ?? []
  );
  const [revealedKeys, setRevealedKeys] = React.useState<Record<string, boolean>>({});
  const [testingId, setTestingId] = React.useState<string | null>(null);

  // Add model inline form per provider
  const [addingModelFor, setAddingModelFor] = React.useState<string | null>(null);
  const [newModelId, setNewModelId] = React.useState('');
  const [newModelLabel, setNewModelLabel] = React.useState('');
  const [newModelInRate, setNewModelInRate] = React.useState('0.15');
  const [newModelOutRate, setNewModelOutRate] = React.useState('0.60');
  const [deleteModelTarget, setDeleteModelTarget] = React.useState<{
    provider: AIProviderConfig;
    model: AIModelRate;
  } | null>(null);

  // Backup import state
  const [pendingBackup, setPendingBackup] = React.useState<BackupFile | null>(null);
  const [importMode, setImportMode] = React.useState<'replace' | 'merge'>('replace');
  const [importing, setImporting] = React.useState(false);
  const [confirmClearOpen, setConfirmClearOpen] = React.useState(false);
  const [clearing, setClearing] = React.useState(false);

  // Error log state
  const [errorLogs, setErrorLogs] = React.useState<ErrorLogEntry[]>(
    initialSnap.errorLogs ?? []
  );
  const [selectedErrorId, setSelectedErrorId] = React.useState<string | null>(null);
  const [confirmClearErrorsOpen, setConfirmClearErrorsOpen] = React.useState(false);
  const [clearingErrors, setClearingErrors] = React.useState(false);
  const [copiedErrorId, setCopiedErrorId] = React.useState<string | null>(null);

  const refreshErrorLogs = React.useCallback(async () => {
    try {
      const logs = await getRepository().listErrorLogs();
      setErrorLogs(logs);
    } catch {
      // ignore
    }
  }, []);

  React.useEffect(() => {
    let mounted = true;
    const repo = getRepository();
    Promise.all([repo.listProviders(), repo.listErrorLogs()])
      .then(([list, logs]) => {
        if (!mounted) return;
        setProviders(list);
        setErrorLogs(logs);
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

  const persistProvider = async (updated: AIProviderConfig) => {
    setProviders((prev) =>
      prev.map((p) => (p.id === updated.id ? updated : p))
    );
    await getRepository().saveProvider(updated);
  };

  const handleTestConnection = async (provider: AIProviderConfig) => {
    const enabledModels = provider.models.filter((m) => m.enabled !== false);
    const effectiveModelId =
      enabledModels.find((m) => m.id === provider.defaultModelId)?.id ||
      enabledModels[0]?.id ||
      provider.defaultModelId ||
      provider.models[0]?.id ||
      '';
    setTestingId(provider.id);
    try {
      const res = await fetch('/api/ai/test-connection', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          providerId: provider.id,
          modelId: effectiveModelId,
          apiKey: provider.apiKey,
        }),
      });
      const data = await parseJsonResponseSafely<{
        ok: boolean;
        message?: string;
        error?: string;
      }>(res);
      const now = new Date().toISOString();
      const testSucceeded = Boolean(data.ok);
      await persistProvider({
        ...provider,
        lastTestedAt: now,
        lastTestOk: testSucceeded,
        enabled: testSucceeded ? provider.enabled : false,
      });
      if (testSucceeded) {
        notify({
          tone: 'success',
          title: `${provider.name}: conexión verificada`,
          description: provider.enabled
            ? data.message
            : `${data.message ?? 'Conexión válida.'} Ya puedes activarlo con la casilla «Activo».`,
        });
      } else {
        const entry = await recordAppError({
          module: 'Configuración · Proveedores',
          action: `Probar conexión (${provider.name})`,
          error: data.error || 'Error de conexión con el proveedor.',
          requestedModelId: effectiveModelId,
          httpStatus: res.status,
        });
        await refreshErrorLogs();
        notify({
          tone: 'error',
          title: `${provider.name}: error de conexión (${entry.code})`,
          description: data.error,
        });
      }
    } catch (err) {
      const now = new Date().toISOString();
      await persistProvider({
        ...provider,
        lastTestedAt: now,
        lastTestOk: false,
        enabled: false,
      });
      const entry = await recordAppError({
        module: 'Configuración · Proveedores',
        action: `Probar conexión (${provider.name})`,
        error: err,
        requestedModelId: effectiveModelId,
      });
      await refreshErrorLogs();
      notify({
        tone: 'error',
        title: `No se pudo probar la conexión (${entry.code})`,
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setTestingId(null);
    }
  };

  const handleToggleModelEnabled = async (
    provider: AIProviderConfig,
    modelId: string,
    checked: boolean
  ) => {
    const updatedModels = provider.models.map((m) =>
      m.id === modelId ? { ...m, enabled: checked } : m
    );
    const enabledOnes = updatedModels.filter((m) => m.enabled !== false);
    const nextDefault =
      enabledOnes.find((m) => m.id === provider.defaultModelId)?.id ??
      enabledOnes[0]?.id ??
      provider.defaultModelId;
    await persistProvider({
      ...provider,
      models: updatedModels,
      defaultModelId: nextDefault,
      enabled: enabledOnes.length === 0 ? false : provider.enabled,
    });
  };

  const handleUpdateModelRate = async (
    provider: AIProviderConfig,
    modelId: string,
    field: 'inputPerMillionUsd' | 'outputPerMillionUsd',
    rawValue: string
  ) => {
    const val = Math.max(0, Number(rawValue) || 0);
    const updatedModels = provider.models.map((m) =>
      m.id === modelId ? { ...m, [field]: val } : m
    );
    await persistProvider({ ...provider, models: updatedModels });
  };

  const handleAddModel = async (provider: AIProviderConfig) => {
    const id = newModelId.trim();
    if (!id) {
      notify({ tone: 'error', title: 'El identificador del modelo es obligatorio.' });
      return;
    }
    if (provider.models.some((m) => m.id === id)) {
      notify({ tone: 'error', title: 'Ese modelo ya existe en el catálogo.' });
      return;
    }
    const newModel: AIModelRate = {
      id,
      label: newModelLabel.trim() || id,
      inputPerMillionUsd: Math.max(0, Number(newModelInRate) || 0),
      outputPerMillionUsd: Math.max(0, Number(newModelOutRate) || 0),
    };
    await persistProvider({
      ...provider,
      models: [...provider.models, newModel],
    });
    setAddingModelFor(null);
    setNewModelId('');
    setNewModelLabel('');
    notify({ tone: 'success', title: `Modelo ${id} agregado` });
  };

  const requestRemoveModel = (provider: AIProviderConfig, model: AIModelRate) => {
    if (provider.models.length <= 1) {
      notify({
        tone: 'warning',
        title: 'Cada proveedor debe conservar al menos un modelo.',
      });
      return;
    }
    setDeleteModelTarget({ provider, model });
  };

  const handleConfirmRemoveModel = async () => {
    if (!deleteModelTarget) return;
    const { provider, model } = deleteModelTarget;
    const remaining = provider.models.filter((m) => m.id !== model.id);
    if (remaining.length === 0) {
      setDeleteModelTarget(null);
      return;
    }
    const nextDefault =
      provider.defaultModelId === model.id ? remaining[0].id : provider.defaultModelId;
    await persistProvider({
      ...provider,
      defaultModelId: nextDefault,
      models: remaining,
    });
    setDeleteModelTarget(null);
    notify({ tone: 'success', title: `Modelo ${model.id} quitado` });
  };

  const handleExportBackup = async () => {
    try {
      const repo = getRepository();
      const backup = await repo.exportFullBackup();
      updatePreferences({ lastBackupAt: backup.exportedAt });
      await repo.addActivity({
        id: generateId(),
        action: 'backup',
        entityType: 'backup',
        title: 'Respaldo completo exportado',
        detail: `${backup.data.documents.length} documentos, ${backup.data.projects.length} proyectos, ${backup.data.glossaries.length} glosarios`,
        createdAt: backup.exportedAt,
      });

      const blob = new Blob([JSON.stringify(backup, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `document-suite-respaldo-${backup.exportedAt.slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      notify({ tone: 'success', title: 'Respaldo descargado en formato JSON' });
    } catch (err) {
      notify({
        tone: 'error',
        title: 'No se pudo exportar el respaldo',
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const handleSelectBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as BackupFile;
      if (!parsed || !parsed.data) {
        throw new Error('Estructura JSON incompatible.');
      }
      setPendingBackup(parsed);
    } catch (err) {
      notify({
        tone: 'error',
        title: 'Archivo de respaldo inválido',
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const handleConfirmImport = async () => {
    if (!pendingBackup) return;
    setImporting(true);
    try {
      const repo = getRepository();
      await repo.importFullBackup(pendingBackup, importMode);
      const [refreshedProviders, refreshedLogs] = await Promise.all([
        repo.listProviders(),
        repo.listErrorLogs(),
      ]);
      setProviders(refreshedProviders);
      setErrorLogs(refreshedLogs);
      if (pendingBackup.preferences) {
        updatePreferences(pendingBackup.preferences);
      }
      await repo.addActivity({
        id: generateId(),
        action: 'backup',
        entityType: 'backup',
        title: `Respaldo importado (${importMode === 'replace' ? 'reemplazo' : 'fusión'})`,
        createdAt: new Date().toISOString(),
      });
      setPendingBackup(null);
      notify({ tone: 'success', title: 'Respaldo restaurado correctamente' });
    } catch (err) {
      notify({
        tone: 'error',
        title: 'Error al importar respaldo',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setImporting(false);
    }
  };

  const handleClearAllData = async () => {
    setClearing(true);
    try {
      const repo = getRepository();
      await repo.clearAllData();
      const [list, logs] = await Promise.all([
        repo.listProviders(),
        repo.listErrorLogs(),
      ]);
      setProviders(list);
      setErrorLogs(logs);
      setConfirmClearOpen(false);
      notify({ tone: 'success', title: 'Datos locales eliminados' });
    } finally {
      setClearing(false);
    }
  };

  const handleClearErrorLogs = async () => {
    setClearingErrors(true);
    try {
      await getRepository().clearErrorLogs();
      setErrorLogs([]);
      setSelectedErrorId(null);
      setConfirmClearErrorsOpen(false);
      notify({ tone: 'success', title: 'Registro de errores limpiado' });
    } finally {
      setClearingErrors(false);
    }
  };

  const handleCopyErrorReport = async (entry: ErrorLogEntry) => {
    try {
      await navigator.clipboard.writeText(formatErrorReportForAI(entry));
      setCopiedErrorId(entry.id);
      setTimeout(() => {
        setCopiedErrorId((curr) => (curr === entry.id ? null : curr));
      }, 2000);
      notify({
        tone: 'success',
        title: `Reporte ${entry.code} copiado al portapapeles`,
      });
    } catch {
      notify({
        tone: 'error',
        title: 'No se pudo copiar el reporte',
      });
    }
  };

  return (
    <div>
      <PageHeader
        title="Configuración"
        subtitle="Actividad de prompts ejecutados, proveedores de IA, catálogo de modelos, respaldos locales y preferencias de interfaz."
        breadcrumbs={[{ label: 'Inicio', href: '/' }, { label: 'Configuración' }]}
      />

      <div
        role="tablist"
        aria-label="Secciones de configuración"
        className="flex flex-wrap items-center gap-1 p-1 bg-[var(--surface-secondary)] border border-[var(--border)] rounded-[8px] w-fit mb-6"
      >
        {(
          [
            ['actividad', 'Actividad'],
            ['proveedores', 'Proveedores de IA'],
            ['respaldo', 'Respaldo'],
            ['preferencias', 'Preferencias'],
            ['errores', 'Registro de errores'],
          ] as Array<[SettingsTab, string]>
        ).map(([tabKey, label]) => (
          <button
            key={tabKey}
            type="button"
            role="tab"
            aria-selected={activeTab === tabKey}
            onClick={() => setActiveTab(tabKey)}
            className={cn(
              'inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-[6px] transition-colors whitespace-nowrap cursor-pointer',
              activeTab === tabKey
                ? 'bg-[var(--surface)] text-[var(--text)] shadow-xs border border-[var(--border)]'
                : 'text-[var(--text-muted)] hover:text-[var(--text)]'
            )}
          >
            <span>{label}</span>
            {tabKey === 'errores' && errorLogs.length > 0 && (
              <span className="px-1.5 py-0.5 text-[10px] rounded-[4px] bg-[var(--error-bg)] text-[var(--error-text)] tabular-nums">
                {errorLogs.length}
              </span>
            )}
          </button>
        ))}
      </div>

      {activeTab === 'actividad' && <ActivityView embedded />}

      {activeTab === 'proveedores' && (
        <div className="space-y-5">
          <AlertBanner tone="warning" title="Aviso de entorno prototipo">
            Prototipo: las llaves se guardan en este navegador. Eliminar esta pantalla
            antes de desplegar. Si dejas vacía la llave de Google Gemini, el servidor
            usará la variable de entorno configurada.
          </AlertBanner>

          {loading ? (
            <div className="h-64 rounded-[8px] bg-[var(--surface-secondary)] animate-pulse" />
          ) : (
            providers.map((provider) => {
              const revealed = Boolean(revealedKeys[provider.id]);
              const isVerified = provider.lastTestOk === true;
              const enabledModelsCount = provider.models.filter(
                (m) => m.enabled !== false
              ).length;
              const canToggleActive =
                (isVerified && enabledModelsCount > 0) || Boolean(provider.enabled);
              return (
                <Card key={provider.id}>
                  <CardHeader>
                    <div className="flex items-center gap-3 flex-wrap">
                      <h2 className="text-base font-medium text-[var(--text)]">
                        {provider.name}
                      </h2>
                      <StatusBadge
                        tone={provider.enabled && isVerified ? 'success' : 'neutral'}
                        label={
                          provider.enabled && isVerified
                            ? 'Habilitado y verificado'
                            : provider.enabled
                              ? 'Activo (sin verificar)'
                              : 'Inactivo'
                        }
                      />
                      {provider.id === 'gemini' &&
                        geminiEnvConfigured &&
                        !provider.apiKey.trim() && (
                          <StatusBadge
                            tone="info"
                            label="API Key AI Studio detectada"
                          />
                        )}
                      {provider.lastTestedAt ? (
                        <StatusBadge
                          tone={provider.lastTestOk ? 'info' : 'error'}
                          label={
                            provider.lastTestOk ? 'Conexión verificada' : 'Error de prueba'
                          }
                        />
                      ) : (
                        <StatusBadge tone="warning" label="Pendiente de verificar" />
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <label
                        className={cn(
                          'inline-flex items-center gap-2 text-xs font-medium',
                          canToggleActive
                            ? 'text-[var(--text)] cursor-pointer'
                            : 'text-[var(--text-muted)] cursor-not-allowed opacity-70'
                        )}
                        title={
                          !isVerified
                            ? 'Primero verifica la conexión con «Probar conexión» para activar este proveedor'
                            : enabledModelsCount === 0
                              ? 'Activa al menos un modelo en la tabla inferior'
                              : 'Activar o desactivar proveedor'
                        }
                      >
                        <input
                          type="checkbox"
                          checked={Boolean(provider.enabled)}
                          disabled={!canToggleActive}
                          onChange={(e) => {
                            const nextChecked = e.target.checked;
                            if (nextChecked && !isVerified) {
                              notify({
                                tone: 'warning',
                                title: 'Verifica la conexión primero',
                                description:
                                  'Pulsa «Probar conexión» antes de activar este proveedor.',
                              });
                              return;
                            }
                            if (nextChecked && enabledModelsCount === 0) {
                              notify({
                                tone: 'warning',
                                title: 'Sin modelos habilitados',
                                description:
                                  'Habilita al menos un modelo del catálogo antes de activar el proveedor.',
                              });
                              return;
                            }
                            void persistProvider({
                              ...provider,
                              enabled: nextChecked,
                            });
                          }}
                          className="rounded border-[var(--border)]"
                        />
                        <span>Activo</span>
                      </label>
                      <Button
                        size="sm"
                        variant="secondary"
                        loading={testingId === provider.id}
                        onClick={() => handleTestConnection(provider)}
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Probar conexión</span>
                      </Button>
                    </div>
                  </CardHeader>
                  <CardBody className="space-y-4">
                    {!isVerified && (
                      <AlertBanner tone="warning" title="Conexión pendiente de verificación">
                        Primero pulsa <strong>Probar conexión</strong> para confirmar que la llave API funciona; solo los proveedores verificados y activos aparecerán en los desplegables de IA.
                      </AlertBanner>
                    )}

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <FieldLabel htmlFor={`key-${provider.id}`}>
                          Llave API (
                          {provider.id === 'gemini' &&
                          geminiEnvConfigured &&
                          !provider.apiKey.trim()
                            ? 'Cargada por defecto desde Google AI Studio'
                            : maskApiKey(provider.apiKey)}
                          )
                        </FieldLabel>
                        <div className="flex items-center gap-2">
                          <TextInput
                            id={`key-${provider.id}`}
                            type={revealed ? 'text' : 'password'}
                            value={provider.apiKey ?? ''}
                            onChange={(e) =>
                              persistProvider({
                                ...provider,
                                apiKey: e.target.value,
                                lastTestOk: undefined,
                                lastTestedAt: undefined,
                                enabled: false,
                              })
                            }
                            placeholder={
                              provider.id === 'gemini'
                                ? geminiEnvConfigured
                                  ? 'Usando llave de Google AI Studio (opcional sobrescribir aquí)'
                                  : 'Pega tu llave de Google Gemini aquí...'
                                : 'Pega tu llave API aquí...'
                            }
                            className="font-mono-code text-xs"
                          />
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() =>
                              setRevealedKeys((prev) => ({
                                ...prev,
                                [provider.id]: !prev[provider.id],
                              }))
                            }
                            aria-label={revealed ? 'Ocultar llave' : 'Mostrar llave'}
                          >
                            {revealed ? (
                              <EyeOff className="w-4 h-4" />
                            ) : (
                              <Eye className="w-4 h-4" />
                            )}
                          </Button>
                        </div>
                      </div>

                      <div>
                        <FieldLabel htmlFor={`model-${provider.id}`}>
                          Modelo por defecto
                        </FieldLabel>
                        <SelectInput
                          id={`model-${provider.id}`}
                          value={provider.defaultModelId ?? ''}
                          onChange={(e) =>
                            persistProvider({
                              ...provider,
                              defaultModelId: e.target.value,
                            })
                          }
                        >
                          {provider.models.map((m) => (
                            <option
                              key={m.id}
                              value={m.id}
                              disabled={m.enabled === false}
                            >
                              {m.label} ({m.id})
                              {m.enabled === false ? ' [Deshabilitado]' : ''}
                            </option>
                          ))}
                        </SelectInput>
                      </div>
                    </div>

                    {/* Editable model catalog & rates */}
                    <div className="pt-2 border-t border-[var(--border)]">
                      <div className="flex items-center justify-between mb-2">
                        <p className="text-xs font-medium text-[var(--text-muted)]">
                          Catálogo de modelos y tarifas (USD por 1M de tokens)
                        </p>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            setAddingModelFor(
                              addingModelFor === provider.id ? null : provider.id
                            )
                          }
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Agregar modelo</span>
                        </Button>
                      </div>

                      {addingModelFor === provider.id && (
                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 p-3 mb-3 rounded-[6px] bg-[var(--surface-secondary)] border border-[var(--border)] items-end">
                          <div className="sm:col-span-4">
                            <FieldLabel>ID del modelo</FieldLabel>
                            <TextInput
                              value={newModelId}
                              onChange={(e) => setNewModelId(e.target.value)}
                              placeholder="Ej: gemini-4-hydrogen"
                              className="h-9 text-xs font-mono-code"
                            />
                          </div>
                          <div className="sm:col-span-3">
                            <FieldLabel>Etiqueta</FieldLabel>
                            <TextInput
                              value={newModelLabel}
                              onChange={(e) => setNewModelLabel(e.target.value)}
                              placeholder="Nombre visible"
                              className="h-9 text-xs"
                            />
                          </div>
                          <div className="sm:col-span-2">
                            <FieldLabel>Entrada $/1M</FieldLabel>
                            <TextInput
                              type="number"
                              step="0.001"
                              min="0"
                              value={newModelInRate}
                              onChange={(e) => setNewModelInRate(e.target.value)}
                              className="h-9 text-xs tabular-nums"
                            />
                          </div>
                          <div className="sm:col-span-2">
                            <FieldLabel>Salida $/1M</FieldLabel>
                            <TextInput
                              type="number"
                              step="0.001"
                              min="0"
                              value={newModelOutRate}
                              onChange={(e) => setNewModelOutRate(e.target.value)}
                              className="h-9 text-xs tabular-nums"
                            />
                          </div>
                          <div className="sm:col-span-1">
                            <Button
                              size="sm"
                              variant="primary"
                              className="w-full"
                              onClick={() => handleAddModel(provider)}
                            >
                              <Check className="w-3.5 h-3.5" />
                            </Button>
                          </div>
                        </div>
                      )}

                      <div className="overflow-x-auto border border-[var(--border)] rounded-[6px]">
                        <table className="w-full text-xs text-left border-collapse">
                          <thead>
                            <tr className="bg-[var(--surface-secondary)] border-b border-[var(--border)] text-[var(--text-muted)]">
                              <th className="py-2 px-3">Activo</th>
                              <th className="py-2 px-3">Modelo</th>
                              <th className="py-2 px-3">ID</th>
                              <th className="py-2 px-3 text-right">Entrada ($/1M)</th>
                              <th className="py-2 px-3 text-right">Salida ($/1M)</th>
                              <th className="py-2 px-3 text-right">Quitar</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[var(--border)]">
                            {provider.models.map((m) => {
                              const modelActive = m.enabled !== false;
                              return (
                                <tr
                                  key={m.id}
                                  className={!modelActive ? 'opacity-60' : undefined}
                                >
                                  <td className="py-2 px-3">
                                    <input
                                      type="checkbox"
                                      checked={modelActive}
                                      onChange={(e) =>
                                        void handleToggleModelEnabled(
                                          provider,
                                          m.id,
                                          e.target.checked
                                        )
                                      }
                                      aria-label={`Habilitar modelo ${m.id}`}
                                      className="rounded border-[var(--border)] cursor-pointer"
                                    />
                                  </td>
                                  <td className="py-2 px-3 font-medium text-[var(--text)]">
                                    {m.label}
                                  </td>
                                  <td className="py-2 px-3 font-mono-code text-[var(--text-muted)]">
                                    {m.id}
                                  </td>
                                  <td className="py-2 px-3 text-right">
                                    <input
                                      type="number"
                                      step="0.001"
                                      min="0"
                                      value={m.inputPerMillionUsd ?? 0}
                                      onChange={(e) =>
                                        handleUpdateModelRate(
                                          provider,
                                          m.id,
                                          'inputPerMillionUsd',
                                          e.target.value
                                        )
                                      }
                                      aria-label={`Tarifa de entrada ${m.id}`}
                                      className="w-24 h-7 px-2 text-right rounded border border-[var(--border)] bg-[var(--surface)] tabular-nums"
                                    />
                                  </td>
                                  <td className="py-2 px-3 text-right">
                                    <input
                                      type="number"
                                      step="0.001"
                                      min="0"
                                      value={m.outputPerMillionUsd ?? 0}
                                      onChange={(e) =>
                                        handleUpdateModelRate(
                                          provider,
                                          m.id,
                                          'outputPerMillionUsd',
                                          e.target.value
                                        )
                                      }
                                      aria-label={`Tarifa de salida ${m.id}`}
                                      className="w-24 h-7 px-2 text-right rounded border border-[var(--border)] bg-[var(--surface)] tabular-nums"
                                    />
                                  </td>
                                  <td className="py-2 px-3 text-right">
                                    <button
                                      type="button"
                                      onClick={() => requestRemoveModel(provider, m)}
                                      aria-label={`Quitar modelo ${m.id}`}
                                      className="p-1 text-[var(--text-muted)] hover:text-[var(--danger)] cursor-pointer"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </CardBody>
                </Card>
              );
            })
          )}
        </div>
      )}

      {activeTab === 'respaldo' && (
        <div className="space-y-5 max-w-2xl">
          <Card>
            <CardHeader>
              <h2 className="text-base font-medium text-[var(--text)]">
                Exportar e importar respaldo
              </h2>
            </CardHeader>
            <CardBody className="space-y-5">
              <p className="text-sm text-[var(--text-muted)] leading-relaxed">
                Descarga una copia completa en JSON con todos tus proyectos, documentos,
                secciones, traducciones, versiones, glosarios y configuración.
              </p>
              <div className="text-xs text-[var(--text-muted)] tabular-nums">
                Último respaldo registrado:{' '}
                <span className="font-medium text-[var(--text)]">
                  {preferences.lastBackupAt
                    ? formatDateTime(preferences.lastBackupAt)
                    : 'Ninguno todavía'}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <Button variant="primary" onClick={handleExportBackup}>
                  <Download className="w-4 h-4" />
                  <span>Exportar respaldo JSON</span>
                </Button>

                <label className="inline-flex items-center gap-2 h-10 px-4 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-secondary)] text-sm font-medium cursor-pointer">
                  <Upload className="w-4 h-4" />
                  <span>Importar respaldo JSON</span>
                  <input
                    type="file"
                    accept="application/json,.json"
                    onChange={handleSelectBackupFile}
                    className="hidden"
                  />
                </label>
              </div>

              {pendingBackup && (
                <div className="p-4 rounded-[6px] bg-[var(--surface-secondary)] border border-[var(--border)] space-y-3">
                  <p className="text-sm font-medium text-[var(--text)]">
                    Respaldo listo para restaurar ({pendingBackup.data.documents.length}{' '}
                    documentos, {pendingBackup.data.projects.length} proyectos)
                  </p>
                  <div className="flex flex-col sm:flex-row gap-3">
                    <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
                      <input
                        type="radio"
                        name="import-mode"
                        checked={importMode === 'replace'}
                        onChange={() => setImportMode('replace')}
                      />
                      <span>Reemplazar todos los datos actuales</span>
                    </label>
                    <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
                      <input
                        type="radio"
                        name="import-mode"
                        checked={importMode === 'merge'}
                        onChange={() => setImportMode('merge')}
                      />
                      <span>Combinar con los datos actuales</span>
                    </label>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      variant="primary"
                      loading={importing}
                      onClick={handleConfirmImport}
                    >
                      Confirmar importación
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => setPendingBackup(null)}
                    >
                      Cancelar
                    </Button>
                  </div>
                </div>
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader>
              <h2 className="text-base font-medium text-[var(--danger)]">
                Zona de limpieza
              </h2>
            </CardHeader>
            <CardBody className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <p className="text-sm text-[var(--text-muted)]">
                Elimina todos los documentos, proyectos, glosarios e historial guardados en
                IndexedDB.
              </p>
              <Button variant="danger" onClick={() => setConfirmClearOpen(true)}>
                <Trash2 className="w-4 h-4" />
                <span>Borrar todo</span>
              </Button>
            </CardBody>
          </Card>
        </div>
      )}

      {activeTab === 'preferencias' && (
        <Card className="max-w-xl">
          <CardHeader>
            <h2 className="text-base font-medium text-[var(--text)]">
              Preferencias de interfaz y traducción
            </h2>
          </CardHeader>
          <CardBody className="space-y-4">
            <div>
              <FieldLabel htmlFor="pref-theme">Tema visual</FieldLabel>
              <SelectInput
                id="pref-theme"
                value={preferences.theme ?? 'light'}
                onChange={(e) =>
                  updatePreferences({
                    theme: e.target.value === 'dark' ? 'dark' : 'light',
                  })
                }
              >
                <option value="light">Claro</option>
                <option value="dark">Oscuro</option>
              </SelectInput>
            </div>
            <div>
              <FieldLabel htmlFor="pref-lang">Idioma destino por defecto</FieldLabel>
              <SelectInput
                id="pref-lang"
                value={preferences.defaultTargetLanguage ?? 'Español'}
                onChange={(e) =>
                  updatePreferences({ defaultTargetLanguage: e.target.value })
                }
              >
                {TARGET_LANGUAGES.map((lang) => (
                  <option key={lang} value={lang}>
                    {lang}
                  </option>
                ))}
              </SelectInput>
            </div>
            <div>
              <FieldLabel htmlFor="pref-cap">
                Tope máximo de costo por defecto (USD)
              </FieldLabel>
              <TextInput
                id="pref-cap"
                type="number"
                step="0.5"
                min="0"
                value={preferences.defaultMaxCostUsd ?? 5}
                onChange={(e) =>
                  updatePreferences({
                    defaultMaxCostUsd: Math.max(0, Number(e.target.value) || 0),
                  })
                }
                className="tabular-nums"
              />
            </div>
          </CardBody>
        </Card>
      )}

      {activeTab === 'errores' && (
        <div className="space-y-4">
          <Card>
            <CardHeader className="flex-wrap">
              <div>
                <h2 className="text-base font-medium text-[var(--text)]">
                  Registro de errores ({errorLogs.length})
                </h2>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  Cada fallo queda guardado localmente en IndexedDB con su código único, módulo,
                  modelo solicitado/usado y detalle técnico para diagnóstico rápido.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => void refreshErrorLogs()}
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Actualizar</span>
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  disabled={errorLogs.length === 0}
                  onClick={() => setConfirmClearErrorsOpen(true)}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Limpiar registro</span>
                </Button>
              </div>
            </CardHeader>
            <CardBody>
              {errorLogs.length === 0 ? (
                <EmptyState
                  icon={AlertTriangle}
                  title="No hay errores registrados"
                  description="Cuando ocurra un fallo al leer un archivo o al consultar un modelo de IA se guardará aquí con su código único."
                />
              ) : (
                <div className="divide-y divide-[var(--border)]">
                  {errorLogs.map((entry) => {
                    const expanded = selectedErrorId === entry.id;
                    return (
                      <div key={entry.id} className="py-3 first:pt-0 last:pb-0 space-y-2">
                        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedErrorId(expanded ? null : entry.id)
                            }
                            className="text-left flex-1 min-w-0 cursor-pointer space-y-1"
                          >
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="px-2 py-0.5 rounded-[4px] border border-[var(--border)] bg-[var(--error-bg)] text-[var(--error-text)] font-mono-code text-[11px] font-medium">
                                {entry.code}
                              </span>
                              <span className="text-xs font-medium text-[var(--text)]">
                                {entry.module}
                              </span>
                              <span className="text-xs text-[var(--text-muted)]">
                                · {entry.action}
                              </span>
                              {entry.httpStatus && (
                                <span className="text-[11px] font-mono-code text-[var(--text-muted)]">
                                  HTTP {entry.httpStatus}
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-[var(--text)] break-words">
                              {entry.summary}
                            </p>
                            <p className="text-[11px] text-[var(--text-muted)] tabular-nums">
                              {formatDateTime(entry.createdAt)}
                              {entry.requestedModelId &&
                                ` · Modelo solicitado: ${entry.requestedModelId}`}
                              {entry.usedModelId &&
                                entry.usedModelId !== entry.requestedModelId &&
                                ` · Ejecutado: ${entry.usedModelId}`}
                            </p>
                          </button>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => void handleCopyErrorReport(entry)}
                            >
                              {copiedErrorId === entry.id ? (
                                <Check className="w-3.5 h-3.5" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                              <span>Copiar reporte para IA</span>
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() =>
                                setSelectedErrorId(expanded ? null : entry.id)
                              }
                            >
                              {expanded ? 'Ocultar' : 'Ver detalle'}
                            </Button>
                          </div>
                        </div>

                        {expanded && (
                          <div className="p-3 rounded-[6px] bg-[var(--surface-secondary)] border border-[var(--border)] space-y-2">
                            <p className="text-[11px] font-medium text-[var(--text-muted)] uppercase tracking-wide">
                              Detalle técnico completo
                            </p>
                            <pre className="text-xs font-mono-code whitespace-pre-wrap break-words text-[var(--text)] max-h-64 overflow-y-auto leading-relaxed">
                              {entry.detail}
                            </pre>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </CardBody>
          </Card>
        </div>
      )}

      <ConfirmModal
        open={confirmClearOpen}
        title="Borrar todos los datos locales"
        description="Esta acción eliminará permanentemente todos los documentos, traducciones, proyectos y glosarios del navegador. Asegúrate de haber exportado un respaldo primero."
        confirmLabel="Borrar todo"
        danger
        loading={clearing}
        onConfirm={handleClearAllData}
        onCancel={() => setConfirmClearOpen(false)}
      />

      <ConfirmModal
        open={confirmClearErrorsOpen}
        title="Limpiar registro de errores"
        description={`Se eliminarán los ${errorLogs.length} registros de errores almacenados en este navegador.`}
        confirmLabel="Limpiar registro"
        danger
        loading={clearingErrors}
        onConfirm={() => void handleClearErrorLogs()}
        onCancel={() => setConfirmClearErrorsOpen(false)}
      />

      <ConfirmModal
        open={Boolean(deleteModelTarget)}
        title="Quitar modelo del catálogo"
        description={`¿Seguro que deseas quitar el modelo "${deleteModelTarget?.model.label ?? ''}" (${deleteModelTarget?.model.id ?? ''}) de ${deleteModelTarget?.provider.name ?? ''}?`}
        confirmLabel="Quitar modelo"
        danger
        onConfirm={handleConfirmRemoveModel}
        onCancel={() => setDeleteModelTarget(null)}
      />
    </div>
  );
}
