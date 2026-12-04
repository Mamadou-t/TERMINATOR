import { useMemo, useState, type ReactNode } from 'react';
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent
} from '@dnd-kit/core';
import { Icon } from '../../index';
import type { Activite, StatutActivite, Wbs as WbsEntity } from '../../../types';

/**
 * #1 / #2 : tableau Kanban du planning. Les activités sont réparties par
 * statut ; on les déplace librement par glisser-déposer (souris, tactile,
 * clavier), ce qui met à jour leur statut.
 */

const COLONNES: { statut: StatutActivite; titre: string; couleur: string }[] = [
  { statut: 'À faire', titre: 'À faire', couleur: 'bg-slate-400' },
  { statut: 'En cours', titre: 'En cours', couleur: 'bg-amber-500' },
  { statut: 'Terminé', titre: 'Terminé', couleur: 'bg-green-500' }
];

const fmtDate = (v?: string) => (v ? new Date(v).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' }) : '');

interface KanbanProps {
  wbs: WbsEntity[];
  activites: Activite[];
  onChangerStatut: (act: Activite, statut: StatutActivite) => Promise<void>;
  onEditer: (act: Activite) => void;
  onAjouter: (lot: WbsEntity) => void;
}

export function KanbanActivites({ wbs, activites, onChangerStatut, onEditer, onAjouter }: KanbanProps) {
  const [lotFiltre, setLotFiltre] = useState<string>('');
  const [enDeplacement, setEnDeplacement] = useState<Activite | null>(null);
  // Mise à jour optimiste : la carte reste dans sa nouvelle colonne pendant l'enregistrement.
  const [optimiste, setOptimiste] = useState<Record<string, StatutActivite>>({});

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 6 } }),
    useSensor(KeyboardSensor)
  );

  const lotsTries = useMemo(
    () => [...wbs].sort((a, b) => a.code_wbs.localeCompare(b.code_wbs, undefined, { numeric: true })),
    [wbs]
  );
  const lotParId = useMemo(() => new Map(wbs.map((w) => [w.id_wbs, w])), [wbs]);

  const statutDe = (a: Activite): StatutActivite => optimiste[a.id_activites] ?? a.statut_activite ?? 'À faire';

  const visibles = useMemo(
    () => activites
      .filter((a) => !lotFiltre || a.id_wbs === lotFiltre)
      .sort((a, b) => (a.code_activite || '').localeCompare(b.code_activite || '', undefined, { numeric: true })),
    [activites, lotFiltre]
  );

  const onDragStart = (e: DragStartEvent) => {
    setEnDeplacement(activites.find((a) => a.id_activites === e.active.id) ?? null);
  };

  const onDragEnd = async (e: DragEndEvent) => {
    setEnDeplacement(null);
    const act = activites.find((a) => a.id_activites === e.active.id);
    const cible = e.over?.id as StatutActivite | undefined;
    if (!act || !cible || statutDe(act) === cible) return;
    setOptimiste((o) => ({ ...o, [act.id_activites]: cible }));
    try {
      await onChangerStatut(act, cible);
    } finally {
      setOptimiste((o) => {
        const { [act.id_activites]: _retire, ...reste } = o;
        return reste;
      });
    }
  };

  const lotSelectionne = lotFiltre ? lotParId.get(lotFiltre) : undefined;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-gray-200 bg-white px-3 py-2">
        <label className="text-xs font-medium text-slate-500" htmlFor="kanban-lot">Lot WBS</label>
        <select
          id="kanban-lot"
          value={lotFiltre}
          onChange={(e) => setLotFiltre(e.target.value)}
          className="rounded-md border border-gray-300 bg-white px-2 py-1 text-sm text-slate-700"
        >
          <option value="">Tous les lots</option>
          {lotsTries.map((w) => (
            <option key={w.id_wbs} value={w.id_wbs}>{w.code_wbs} — {w.nom_travail}</option>
          ))}
        </select>
        <span className="ml-auto text-xs text-slate-500">Glissez une carte d'une colonne à l'autre pour changer son statut.</span>
      </div>

      <DndContext sensors={sensors} onDragStart={onDragStart} onDragEnd={(e) => { void onDragEnd(e); }} onDragCancel={() => setEnDeplacement(null)}>
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-auto bg-gray-50 p-3 md:grid-cols-3">
          {COLONNES.map((col) => {
            const cartes = visibles.filter((a) => statutDe(a) === col.statut);
            return (
              <Colonne key={col.statut} id={col.statut} titre={col.titre} couleur={col.couleur} nombre={cartes.length}
                onAjouter={col.statut === 'À faire' ? (lotSelectionne ? () => onAjouter(lotSelectionne) : null) : undefined}
              >
                {cartes.length === 0 ? (
                  <p className="py-6 text-center text-xs text-slate-400">Déposez une activité ici</p>
                ) : cartes.map((a) => (
                  <Carte key={a.id_activites} act={a} lot={lotParId.get(a.id_wbs)} onEditer={onEditer} />
                ))}
              </Colonne>
            );
          })}
        </div>

        <DragOverlay>
          {enDeplacement && <ContenuCarte act={enDeplacement} lot={lotParId.get(enDeplacement.id_wbs)} flottante />}
        </DragOverlay>
      </DndContext>
    </div>
  );
}

function Colonne({ id, titre, couleur, nombre, onAjouter, children }: {
  id: StatutActivite; titre: string; couleur: string; nombre: number;
  /** undefined = pas de bouton ; null = bouton désactivé (aucun lot choisi). */
  onAjouter?: (() => void) | null;
  children: ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id });
  return (
    <section
      ref={setNodeRef}
      className={`flex min-h-48 flex-col rounded-lg border bg-white transition-colors ${isOver ? 'border-[#1e3a5f] bg-blue-50/60' : 'border-gray-200'}`}
    >
      <header className="flex items-center justify-between border-b border-gray-100 px-3 py-2">
        <div className="flex items-center gap-2">
          <span className={`h-2.5 w-2.5 rounded-full ${couleur}`} />
          <h3 className="text-sm font-semibold text-slate-800">{titre}</h3>
          <span className="rounded-full bg-gray-100 px-2 text-xs text-slate-600">{nombre}</span>
        </div>
        {onAjouter !== undefined && (
          <button
            type="button"
            disabled={onAjouter === null}
            onClick={() => onAjouter?.()}
            title={onAjouter === null ? 'Choisissez un lot WBS pour ajouter une activité' : 'Ajouter une activité'}
            className="rounded p-1 text-slate-500 hover:bg-gray-100 hover:text-[#1e3a5f] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Icon name="plus" size="sm" />
          </button>
        )}
      </header>
      <div className="flex-1 space-y-2 p-2">{children}</div>
    </section>
  );
}

function Carte({ act, lot, onEditer }: { act: Activite; lot?: WbsEntity; onEditer: (a: Activite) => void }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: act.id_activites });
  return (
    <div
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      onDoubleClick={() => onEditer(act)}
      className={`cursor-grab touch-none active:cursor-grabbing ${isDragging ? 'opacity-30' : ''}`}
    >
      <ContenuCarte act={act} lot={lot} onEditer={onEditer} />
    </div>
  );
}

function ContenuCarte({ act, lot, onEditer, flottante }: {
  act: Activite; lot?: WbsEntity; onEditer?: (a: Activite) => void; flottante?: boolean;
}) {
  const progression = Math.min(100, act.progression ?? 0);
  return (
    <div className={`rounded-md border border-gray-200 bg-white p-2.5 text-left ${flottante ? 'rotate-2 shadow-xl' : 'shadow-sm hover:shadow'}`}>
      <div className="flex items-start justify-between gap-2">
        <p className="text-sm font-medium text-slate-800">
          <span className="mr-1 font-mono text-xs text-slate-500">{act.code_activite}</span>
          {act.nom_activite}
        </p>
        {onEditer && (
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => onEditer(act)}
            title="Modifier"
            className="shrink-0 rounded p-0.5 text-slate-400 hover:bg-gray-100 hover:text-[#1e3a5f]"
          >
            <Icon name="edit" size="xs" />
          </button>
        )}
      </div>
      {lot && <p className="mt-0.5 truncate text-xs text-slate-500">{lot.code_wbs} — {lot.nom_travail}</p>}
      <div className="mt-2 flex items-center gap-2">
        <div className="h-1.5 flex-1 rounded-full bg-gray-100">
          <div className="h-1.5 rounded-full bg-[#1e3a5f]" style={{ width: `${progression}%` }} />
        </div>
        <span className="text-[10px] text-slate-500">{progression}%</span>
      </div>
      {(act.date_debut_prevue || act.date_fin_prevue) && (
        <p className="mt-1.5 flex items-center gap-1 text-[10px] text-slate-500">
          <Icon name="calendar" size="xs" />
          {fmtDate(act.date_debut_prevue)} → {fmtDate(act.date_fin_prevue)}
        </p>
      )}
    </div>
  );
}
