'use client';

import * as React from 'react';
import { Activity, RefreshCw, Trash2 } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { useApp } from '@/components/providers/AppProviders';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader } from '@/components/ui/Card';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { EmptyState } from '@/components/ui/EmptyState';
import { SelectInput } from '@/components/ui/FormControls';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { getCachedSnapshot, getRepository } from '@/lib/repositories';
import type { ActivityAction, ActivityLog } from '@/lib/types/domain';
import { formatDateTime, formatUsd } from '@/lib/utils';

const ACTION_LABELS: Record<ActivityAction, string> = {
  upload: 'Subida',
  analyze: 'Análisis',
  translate: 'Traducción',
  export: 'Exportación',
  glossary: 'Glosario',
  project: 'Proyecto',
  utility: 'Utilidad PDF',
  backup: 'Respaldo',
  config: 'Configuración',
  prompt: 'Prompt / IA',
};

export function ActivityView({ embedded = false }: { embedded?: boolean }) {
  const { notify } = useApp();
  const initialSnap = React.useMemo(() => getCachedSnapshot(), []);
  const [loading, setLoading] = React.useState(!initialSnap.activities);
  const [logs, setLogs] = React.useState<ActivityLog[]>(initialSnap.activities ?? []);
  const [filter, setFilter] = React.useState<string>('all');
  const [confirmClearOpen, setConfirmClearOpen] = React.useState(false);
  const [clearing, setClearing] = React.useState(false);

  const refreshLogs = React.useCallback(async () => {
    try {
      const list = await getRepository().listActivity();
      setLogs(list);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    let mounted = true;
    getRepository()
      .listActivity()
      .then((list) => {
        if (!mounted) return;
        setLogs(list);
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

  const filtered = React.useMemo(() => {
    if (filter === 'all') return logs;
    return logs.filter((l) => l.action === filter);
  }, [logs, filter]);

  const handleClear = async () => {
    setClearing(true);
    try {
      await getRepository().clearActivity();
      setLogs([]);
      setConfirmClearOpen(false);
      notify({ tone: 'success', title: 'Historial de actividad limpiado' });
    } finally {
      setClearing(false);
    }
  };

  return (
    <div>
      {!embedded ? (
        <PageHeader
          title="Actividad"
          subtitle="Registro local de prompts ejecutados, análisis, traducciones, exportaciones, respaldos y utilidades."
          breadcrumbs={[{ label: 'Inicio', href: '/' }, { label: 'Actividad' }]}
          actions={
            logs.length > 0 ? (
              <Button variant="secondary" onClick={() => setConfirmClearOpen(true)}>
                <Trash2 className="w-4 h-4" />
                <span>Limpiar historial</span>
              </Button>
            ) : undefined
          }
        />
      ) : (
        <Card className="mb-4">
          <CardHeader className="flex-wrap">
            <div>
              <h2 className="text-base font-medium text-[var(--text)]">
                Actividad de prompts y operaciones ({logs.length})
              </h2>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                Historial local de los prompts ejecutados, análisis, traducciones, exportaciones y respaldos.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="secondary"
                onClick={() => void refreshLogs()}
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Actualizar</span>
              </Button>
              {logs.length > 0 && (
                <Button
                  size="sm"
                  variant="danger"
                  onClick={() => setConfirmClearOpen(true)}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Limpiar historial</span>
                </Button>
              )}
            </div>
          </CardHeader>
        </Card>
      )}

      <div className="mb-4 max-w-xs">
        <SelectInput
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          aria-label="Filtrar tipo de actividad"
        >
          <option value="all">Todas las acciones</option>
          {Object.entries(ACTION_LABELS).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </SelectInput>
      </div>

      {loading ? (
        <div className="h-56 rounded-[8px] bg-[var(--surface-secondary)] animate-pulse" />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={Activity}
          title="Sin actividad registrada"
          description="Aquí aparecerán los prompts ejecutados, análisis, traducciones, exportaciones y operaciones realizadas en la aplicación."
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left border-collapse">
              <thead>
                <tr className="bg-[var(--surface-secondary)] border-b border-[var(--border)] text-xs font-medium text-[var(--text-muted)]">
                  <th className="py-3 px-4">Tipo</th>
                  <th className="py-3 px-4">Evento / Prompt</th>
                  <th className="py-3 px-4">Detalle</th>
                  <th className="py-3 px-4 text-right">Costo</th>
                  <th className="py-3 px-4 text-right">Fecha</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {filtered.map((item) => (
                  <tr
                    key={item.id}
                    className="hover:bg-[var(--table-row-hover)] transition-colors"
                  >
                    <td className="py-3 px-4">
                      <StatusBadge
                        tone={
                          item.action === 'translate' || item.action === 'prompt'
                            ? 'info'
                            : 'neutral'
                        }
                        label={ACTION_LABELS[item.action] ?? item.action}
                      />
                    </td>
                    <td className="py-3 px-4 font-medium text-[var(--text)]">
                      {item.title}
                    </td>
                    <td className="py-3 px-4 text-xs text-[var(--text-muted)]">
                      {item.detail || '—'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-code text-xs tabular-nums">
                      {typeof item.costUsd === 'number' && item.costUsd > 0
                        ? formatUsd(item.costUsd)
                        : '—'}
                    </td>
                    <td className="py-3 px-4 text-right text-xs text-[var(--text-muted)] tabular-nums whitespace-nowrap">
                      {formatDateTime(item.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <ConfirmModal
        open={confirmClearOpen}
        title="Limpiar historial de actividad"
        description="¿Deseas borrar todas las entradas del registro de actividad? Esto no elimina tus documentos ni tus proyectos."
        confirmLabel="Limpiar historial"
        danger
        loading={clearing}
        onConfirm={handleClear}
        onCancel={() => setConfirmClearOpen(false)}
      />
    </div>
  );
}
