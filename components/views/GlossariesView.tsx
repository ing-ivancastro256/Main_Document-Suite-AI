'use client';

import * as React from 'react';
import { BookMarked, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { useApp } from '@/components/providers/AppProviders';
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
import { getCachedSnapshot, getRepository } from '@/lib/repositories';
import type { Glossary, GlossaryTerm, Project } from '@/lib/types/domain';
import {
  cn,
  generateId,
  SOURCE_LANGUAGES,
  TARGET_LANGUAGES,
} from '@/lib/utils';

export function GlossariesView({ embedded = false }: { embedded?: boolean } = {}) {
  const { notify } = useApp();
  const initialSnap = React.useMemo(() => getCachedSnapshot(), []);
  const hasCache = Boolean(
    initialSnap.glossaries && initialSnap.glossaryTerms && initialSnap.projects
  );
  const [loading, setLoading] = React.useState(!hasCache);
  const [glossaries, setGlossaries] = React.useState<Glossary[]>(initialSnap.glossaries ?? []);
  const [terms, setTerms] = React.useState<GlossaryTerm[]>(initialSnap.glossaryTerms ?? []);
  const [projects, setProjects] = React.useState<Project[]>(initialSnap.projects ?? []);
  const [selectedGlossaryId, setSelectedGlossaryId] = React.useState<string | null>(
    initialSnap.glossaries?.[0]?.id ?? null
  );
  const [search, setSearch] = React.useState('');

  // Glossary form state
  const [glossaryFormOpen, setGlossaryFormOpen] = React.useState(false);
  const [editingGlossaryId, setEditingGlossaryId] = React.useState<string | null>(null);
  const [gName, setGName] = React.useState('');
  const [gDesc, setGDesc] = React.useState('');
  const [gSourceLang, setGSourceLang] = React.useState<string>('Inglés');
  const [gTargetLang, setGTargetLang] = React.useState<string>('Español');
  const [gProjectId, setGProjectId] = React.useState<string>('');
  const [savingGlossary, setSavingGlossary] = React.useState(false);

  // Term form state
  const [tSource, setTSource] = React.useState('');
  const [tTarget, setTTarget] = React.useState('');
  const [tNotes, setTNotes] = React.useState('');
  const [termError, setTermError] = React.useState<string | null>(null);
  const [savingTerm, setSavingTerm] = React.useState(false);

  // Confirm modals
  const [deleteGlossaryTarget, setDeleteGlossaryTarget] = React.useState<Glossary | null>(null);
  const [deleteTermTarget, setDeleteTermTarget] = React.useState<GlossaryTerm | null>(null);
  const [deleting, setDeleting] = React.useState(false);

  const reload = React.useCallback(async (keepId?: string | null) => {
    const repo = getRepository();
    const [gList, tList, pList] = await Promise.all([
      repo.listGlossaries(),
      repo.listGlossaryTerms(),
      repo.listProjects(),
    ]);
    setGlossaries(gList);
    setTerms(tList);
    setProjects(pList);
    setSelectedGlossaryId((prev) => {
      const target = keepId !== undefined ? keepId : prev;
      if (target && gList.some((g) => g.id === target)) return target;
      return gList[0]?.id ?? null;
    });
    setLoading(false);
  }, []);

  React.useEffect(() => {
    let mounted = true;
    const repo = getRepository();
    Promise.all([
      repo.listGlossaries(),
      repo.listGlossaryTerms(),
      repo.listProjects(),
    ])
      .then(([gList, tList, pList]) => {
        if (!mounted) return;
        setGlossaries(gList);
        setTerms(tList);
        setProjects(pList);
        setSelectedGlossaryId(gList[0]?.id ?? null);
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

  const selectedGlossary = React.useMemo(
    () => glossaries.find((g) => g.id === selectedGlossaryId) ?? null,
    [glossaries, selectedGlossaryId]
  );

  const selectedTerms = React.useMemo(() => {
    if (!selectedGlossary) return [];
    const q = search.trim().toLowerCase();
    return terms
      .filter((t) => t.glossaryId === selectedGlossary.id)
      .filter(
        (t) =>
          !q ||
          t.sourceTerm.toLowerCase().includes(q) ||
          t.targetTerm.toLowerCase().includes(q) ||
          (t.notes ?? '').toLowerCase().includes(q)
      );
  }, [terms, selectedGlossary, search]);

  const normalizeTermKey = React.useCallback(
    (value: string) => value.replace(/\s+/g, ' ').trim().toLowerCase(),
    []
  );

  const duplicateTermInSelected = React.useMemo(() => {
    if (!selectedGlossary) return null;
    const key = normalizeTermKey(tSource);
    if (!key) return null;
    return (
      terms.find(
        (t) =>
          t.glossaryId === selectedGlossary.id &&
          normalizeTermKey(t.sourceTerm) === key
      ) ?? null
    );
  }, [terms, selectedGlossary, tSource, normalizeTermKey]);

  const openCreateGlossary = () => {
    setEditingGlossaryId(null);
    setGName('');
    setGDesc('');
    setGSourceLang('Inglés');
    setGTargetLang('Español');
    setGProjectId('');
    setGlossaryFormOpen(true);
  };

  const openEditGlossary = (g: Glossary) => {
    setEditingGlossaryId(g.id);
    setGName(g.name ?? '');
    setGDesc(g.description ?? '');
    setGSourceLang(g.sourceLanguage ?? 'Inglés');
    setGTargetLang(g.targetLanguage ?? 'Español');
    setGProjectId(g.projectId ?? '');
    setGlossaryFormOpen(true);
  };

  const handleSaveGlossary = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!gName.trim()) {
      notify({ tone: 'error', title: 'El nombre del glosario es obligatorio.' });
      return;
    }

    setSavingGlossary(true);
    try {
      const repo = getRepository();
      const now = new Date().toISOString();
      const existing = editingGlossaryId
        ? glossaries.find((g) => g.id === editingGlossaryId)
        : undefined;
      const record: Glossary = {
        id: editingGlossaryId ?? generateId(),
        name: gName.trim(),
        description: gDesc.trim(),
        sourceLanguage: gSourceLang,
        targetLanguage: gTargetLang,
        projectId: gProjectId || undefined,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };
      await repo.saveGlossary(record);
      await repo.addActivity({
        id: generateId(),
        action: 'glossary',
        entityType: 'glossary',
        entityId: record.id,
        title: editingGlossaryId
          ? `Glosario actualizado: ${record.name}`
          : `Glosario creado: ${record.name}`,
        createdAt: now,
      });
      await reload(record.id);
      setGlossaryFormOpen(false);
      notify({
        tone: 'success',
        title: editingGlossaryId ? 'Glosario actualizado' : 'Glosario creado',
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: 'No se pudo guardar el glosario',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSavingGlossary(false);
    }
  };

  const handleAddTerm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedGlossary) return;
    const src = tSource.replace(/\s+/g, ' ').trim();
    const tgt = tTarget.replace(/\s+/g, ' ').trim();
    if (!src || !tgt) {
      setTermError('Ingresa tanto el término original como su traducción.');
      notify({
        tone: 'error',
        title: 'Ingresa tanto el término original como su traducción.',
      });
      return;
    }

    const srcKey = normalizeTermKey(src);
    const localDuplicate = terms.find(
      (t) =>
        t.glossaryId === selectedGlossary.id &&
        normalizeTermKey(t.sourceTerm) === srcKey
    );
    if (localDuplicate) {
      const msg = `Ya agregaste este término ("${localDuplicate.sourceTerm}" → "${localDuplicate.targetTerm}").`;
      setTermError(msg);
      notify({
        tone: 'warning',
        title: 'Ya agregaste este término',
        description: `El término "${localDuplicate.sourceTerm}" ya existe en este glosario.`,
      });
      return;
    }

    setSavingTerm(true);
    setTermError(null);
    try {
      const repo = getRepository();
      const persistedTerms = await repo.listGlossaryTerms(selectedGlossary.id);
      const persistedDuplicate = persistedTerms.find(
        (t) => normalizeTermKey(t.sourceTerm) === srcKey
      );
      if (persistedDuplicate) {
        const msg = `Ya agregaste este término ("${persistedDuplicate.sourceTerm}" → "${persistedDuplicate.targetTerm}").`;
        setTermError(msg);
        notify({
          tone: 'warning',
          title: 'Ya agregaste este término',
          description: `El término "${persistedDuplicate.sourceTerm}" ya existe en este glosario.`,
        });
        await reload(selectedGlossary.id);
        return;
      }

      const now = new Date().toISOString();
      await repo.saveGlossaryTerm({
        id: generateId(),
        glossaryId: selectedGlossary.id,
        sourceTerm: src,
        targetTerm: tgt,
        notes: tNotes.trim() || undefined,
        createdAt: now,
      });
      await repo.saveGlossary({ ...selectedGlossary, updatedAt: now });
      setTSource('');
      setTTarget('');
      setTNotes('');
      setTermError(null);
      await reload(selectedGlossary.id);
      notify({ tone: 'success', title: 'Término agregado al glosario' });
    } catch (err) {
      notify({
        tone: 'error',
        title: 'No se pudo agregar el término',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSavingTerm(false);
    }
  };

  const handleConfirmDeleteGlossary = async () => {
    if (!deleteGlossaryTarget) return;
    setDeleting(true);
    try {
      const repo = getRepository();
      await repo.deleteGlossary(deleteGlossaryTarget.id);
      await repo.addActivity({
        id: generateId(),
        action: 'glossary',
        entityType: 'glossary',
        entityId: deleteGlossaryTarget.id,
        title: `Glosario eliminado: ${deleteGlossaryTarget.name}`,
        createdAt: new Date().toISOString(),
      });
      setDeleteGlossaryTarget(null);
      await reload(null);
      notify({ tone: 'success', title: 'Glosario eliminado' });
    } finally {
      setDeleting(false);
    }
  };

  const handleConfirmDeleteTerm = async () => {
    if (!deleteTermTarget) return;
    setDeleting(true);
    try {
      const repo = getRepository();
      await repo.deleteGlossaryTerm(deleteTermTarget.id);
      setDeleteTermTarget(null);
      await reload(selectedGlossaryId);
      notify({ tone: 'success', title: 'Término eliminado' });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div>
      {embedded ? (
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="text-base font-medium text-[var(--text)]">
              Glosarios de traducción
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Define terminología obligatoria para mantener coherencia en tus traducciones.
            </p>
          </div>
          <Button variant="primary" size="sm" onClick={openCreateGlossary}>
            <Plus className="w-4 h-4" />
            <span>Nuevo glosario</span>
          </Button>
        </div>
      ) : (
        <PageHeader
          title="Glosarios"
          subtitle="Define terminología obligatoria para mantener coherencia en tus traducciones."
          breadcrumbs={[{ label: 'Inicio', href: '/' }, { label: 'Glosarios' }]}
          actions={
            <Button variant="primary" onClick={openCreateGlossary}>
              <Plus className="w-4 h-4" />
              <span>Nuevo glosario</span>
            </Button>
          }
        />
      )}

      {glossaryFormOpen && (
        <Card className="mb-6">
          <CardHeader>
            <h2 className="text-base font-medium text-[var(--text)]">
              {editingGlossaryId ? 'Editar glosario' : 'Nuevo glosario'}
            </h2>
            <button
              type="button"
              onClick={() => setGlossaryFormOpen(false)}
              aria-label="Cerrar formulario"
              className="p-1 text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </CardHeader>
          <CardBody>
            <form onSubmit={handleSaveGlossary} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <FieldLabel htmlFor="glos-name" required>
                    Nombre
                  </FieldLabel>
                  <TextInput
                    id="glos-name"
                    value={gName}
                    onChange={(e) => setGName(e.target.value)}
                    placeholder="Ej: Terminología de Arquitectura de Software"
                    required
                  />
                </div>
                <div>
                  <FieldLabel htmlFor="glos-proj">Proyecto asociado (opcional)</FieldLabel>
                  <SelectInput
                    id="glos-proj"
                    value={gProjectId}
                    onChange={(e) => setGProjectId(e.target.value)}
                  >
                    <option value="">Uso general (sin proyecto)</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </SelectInput>
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <FieldLabel htmlFor="glos-src">Idioma origen</FieldLabel>
                  <SelectInput
                    id="glos-src"
                    value={gSourceLang}
                    onChange={(e) => setGSourceLang(e.target.value)}
                  >
                    {SOURCE_LANGUAGES.map((l) => (
                      <option key={l} value={l}>
                        {l}
                      </option>
                    ))}
                  </SelectInput>
                </div>
                <div>
                  <FieldLabel htmlFor="glos-tgt">Idioma destino</FieldLabel>
                  <SelectInput
                    id="glos-tgt"
                    value={gTargetLang}
                    onChange={(e) => setGTargetLang(e.target.value)}
                  >
                    {TARGET_LANGUAGES.map((l) => (
                      <option key={l} value={l}>
                        {l}
                      </option>
                    ))}
                  </SelectInput>
                </div>
              </div>
              <div>
                <FieldLabel htmlFor="glos-desc">Descripción</FieldLabel>
                <TextArea
                  id="glos-desc"
                  rows={2}
                  value={gDesc}
                  onChange={(e) => setGDesc(e.target.value)}
                  placeholder="Contexto de uso de este glosario..."
                />
              </div>
              <div className="flex items-center justify-end gap-2">
                <Button variant="secondary" onClick={() => setGlossaryFormOpen(false)}>
                  Cancelar
                </Button>
                <Button type="submit" variant="primary" loading={savingGlossary}>
                  {editingGlossaryId ? 'Guardar cambios' : 'Crear glosario'}
                </Button>
              </div>
            </form>
          </CardBody>
        </Card>
      )}

      {loading ? (
        <div className="h-64 rounded-[8px] bg-[var(--surface-secondary)] animate-pulse" />
      ) : glossaries.length === 0 ? (
        <EmptyState
          icon={BookMarked}
          title="No tienes glosarios creados"
          description="Crea un glosario con pares término original → traducción para que el traductor respete tus términos clave en cada bloque."
          action={
            <Button variant="primary" onClick={openCreateGlossary}>
              <Plus className="w-4 h-4" />
              <span>Crear primer glosario</span>
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Glossary Selector List */}
          <Card className="lg:col-span-1">
            <CardHeader>
              <h2 className="text-sm font-medium text-[var(--text)]">
                Tus glosarios ({glossaries.length})
              </h2>
            </CardHeader>
            <div className="divide-y divide-[var(--border)]">
              {glossaries.map((g) => {
                const count = terms.filter((t) => t.glossaryId === g.id).length;
                const active = g.id === selectedGlossaryId;
                return (
                  <div
                    key={g.id}
                    className={cn(
                      'p-4 flex items-start justify-between gap-2 transition-colors',
                      active
                        ? 'bg-[var(--active-bg)]'
                        : 'hover:bg-[var(--surface-secondary)]'
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedGlossaryId(g.id)}
                      className="text-left flex-1 min-w-0 cursor-pointer"
                    >
                      <p
                        className={cn(
                          'text-sm font-medium truncate',
                          active ? 'text-[var(--active-text)]' : 'text-[var(--text)]'
                        )}
                      >
                        {g.name}
                      </p>
                      <p className="text-xs text-[var(--text-muted)] mt-0.5 tabular-nums">
                        {g.sourceLanguage} → {g.targetLanguage} · {count}{' '}
                        {count === 1 ? 'término' : 'términos'}
                      </p>
                    </button>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEditGlossary(g)}
                        aria-label={`Editar ${g.name}`}
                        className="p-1.5 rounded text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteGlossaryTarget(g)}
                        aria-label={`Eliminar ${g.name}`}
                        className="p-1.5 rounded text-[var(--text-muted)] hover:text-[var(--danger)] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>

          {/* Selected Glossary Terms */}
          <Card className="lg:col-span-2">
            {selectedGlossary && (
              <>
                <CardHeader>
                  <div>
                    <h2 className="text-base font-medium text-[var(--text)]">
                      {selectedGlossary.name}
                    </h2>
                    <p className="text-xs text-[var(--text-muted)] mt-0.5">
                      {selectedGlossary.sourceLanguage} → {selectedGlossary.targetLanguage}
                      {selectedGlossary.description ? ` · ${selectedGlossary.description}` : ''}
                    </p>
                  </div>
                </CardHeader>
                <CardBody className="space-y-5">
                  <form
                    onSubmit={handleAddTerm}
                    className="space-y-2.5 p-4 rounded-[6px] bg-[var(--surface-secondary)] border border-[var(--border)]"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                      <div className="sm:col-span-4">
                        <FieldLabel htmlFor="term-src" required>
                          Término original
                        </FieldLabel>
                        <TextInput
                          id="term-src"
                          value={tSource}
                          onChange={(e) => {
                            setTSource(e.target.value);
                            if (termError) setTermError(null);
                          }}
                          placeholder="Ej: Eventual consistency"
                        />
                      </div>
                      <div className="sm:col-span-4">
                        <FieldLabel htmlFor="term-tgt" required>
                          Traducción fija
                        </FieldLabel>
                        <TextInput
                          id="term-tgt"
                          value={tTarget}
                          onChange={(e) => {
                            setTTarget(e.target.value);
                            if (termError) setTermError(null);
                          }}
                          placeholder="Ej: Consistencia eventual"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <FieldLabel htmlFor="term-notes">Nota</FieldLabel>
                        <TextInput
                          id="term-notes"
                          value={tNotes}
                          onChange={(e) => setTNotes(e.target.value)}
                          placeholder="Opcional"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <Button
                          type="submit"
                          variant="primary"
                          className="w-full"
                          loading={savingTerm}
                          disabled={Boolean(duplicateTermInSelected)}
                        >
                          Agregar
                        </Button>
                      </div>
                    </div>
                    {(termError || duplicateTermInSelected) && (
                      <p
                        role="alert"
                        className="text-xs font-medium text-[var(--warning-text)]"
                      >
                        {duplicateTermInSelected
                          ? `Ya agregaste este término ("${duplicateTermInSelected.sourceTerm}" → "${duplicateTermInSelected.targetTerm}").`
                          : termError}
                      </p>
                    )}
                  </form>

                  <div className="relative max-w-sm">
                    <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                    <TextInput
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Filtrar términos..."
                      className="pl-9"
                      aria-label="Filtrar términos"
                    />
                  </div>

                  {selectedTerms.length === 0 ? (
                    <p className="text-sm text-[var(--text-muted)] py-6 text-center">
                      No hay términos en este glosario todavía. Agrega el primero arriba.
                    </p>
                  ) : (
                    <div className="overflow-x-auto border border-[var(--border)] rounded-[6px]">
                      <table className="w-full text-sm text-left border-collapse">
                        <thead>
                          <tr className="bg-[var(--surface-secondary)] border-b border-[var(--border)] text-xs font-medium text-[var(--text-muted)]">
                            <th className="py-2.5 px-3">Original</th>
                            <th className="py-2.5 px-3">Traducción obligatoria</th>
                            <th className="py-2.5 px-3">Nota</th>
                            <th className="py-2.5 px-3 text-right">Acción</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border)]">
                          {selectedTerms.map((term) => (
                            <tr
                              key={term.id}
                              className="hover:bg-[var(--table-row-hover)] transition-colors"
                            >
                              <td className="py-2.5 px-3 font-medium text-[var(--text)]">
                                {term.sourceTerm}
                              </td>
                              <td className="py-2.5 px-3 text-[var(--text)]">
                                {term.targetTerm}
                              </td>
                              <td className="py-2.5 px-3 text-xs text-[var(--text-muted)]">
                                {term.notes || '—'}
                              </td>
                              <td className="py-2.5 px-3 text-right">
                                <button
                                  type="button"
                                  onClick={() => setDeleteTermTarget(term)}
                                  aria-label={`Eliminar término ${term.sourceTerm}`}
                                  className="p-1.5 rounded text-[var(--text-muted)] hover:text-[var(--danger)] cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </CardBody>
              </>
            )}
          </Card>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteGlossaryTarget)}
        title="Eliminar glosario"
        description={`¿Deseas eliminar el glosario "${deleteGlossaryTarget?.name ?? ''}" y todos sus términos?`}
        confirmLabel="Eliminar"
        danger
        loading={deleting}
        onConfirm={handleConfirmDeleteGlossary}
        onCancel={() => setDeleteGlossaryTarget(null)}
      />

      <ConfirmModal
        open={Boolean(deleteTermTarget)}
        title="Eliminar término"
        description={`¿Eliminar "${deleteTermTarget?.sourceTerm ?? ''}" → "${deleteTermTarget?.targetTerm ?? ''}"?`}
        confirmLabel="Eliminar"
        danger
        loading={deleting}
        onConfirm={handleConfirmDeleteTerm}
        onCancel={() => setDeleteTermTarget(null)}
      />
    </div>
  );
}
