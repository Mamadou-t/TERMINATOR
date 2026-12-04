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
import { Button, Icon, Modal, ModalFooter } from '../../index';
import { SearchSelect } from '../../SearchSelect';
import type { Activite, StatutActivite, Wbs as WbsEntity } from '../../../types';

/**
 * #1 / #2 : tableau Kanban du planning. Les activités sont réparties par
 * statut ; on les déplace librement par glisser-déposer (souris, tactile,
 * clavier). Statut et avancement restent cohérents :
 * À faire = 0 %, Terminé = 100 %, En cours = avancement saisi (1 à 99 %).
 */

const COLONNES: { statut: StatutActivite; titre: string; couleur: string }[] = [
  { statut: 'À faire', titre: 'À faire', couleur: 'bg-slate-400' },
  { statut: 'En cours', titre: 'En cours', couleur: 'bg-amber-500' },
  { statut: 'Terminé', titre: 'Terminé', couleur: 'bg-green-500' }
];

const fmtDate = (v?: string) => (v ? new Date(v).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' }) : '');

/** Statut cohérent avec un avancement. */
export const statutPourProgression = (p: number): StatutActivite =>
  p >= 100 ? 'Terminé' : p <= 0 ? 'À faire' : 'En cours';

/** Estimation de l'avancement d'après les dates (temps écoulé), bornée à 5-95 %. */
const estimerDepuisDates = (a: Activite): number => {
  if (!a.date_debut_prevue || !a.date_fin_prevue) return 50;
  const debut = new Date(a.date_debut_prevue).getTime();
  const fin = new Date(a.date_fin_prevue).getTime();
  if (!(fin > debut)) return 50;
  const ratio = (Date.now() - debut) / (fin - debut);
  return Math.min(95, Math.max(5, Math.round(ratio * 100)));
};

interface KanbanProps {
  wbs: WbsEntity[];
  activites: Activite[];
  /** Enregistre le statut et l'avancement (toujours cohérents entre eux). */
  onEnregistrer: (act: Activite, statut: StatutActivite, progression: number) => Promise<void>;
  onEditer: (act: Activite) => void;
  onAjouter: (lot: WbsEntity) => void;
}

export function KanbanActivites({ wbs, activites, onEnregistrer, onEditer, onAjouter }: KanbanProps) {
  const [lotFiltre, setLotFiltre] = useState<string>('');
  const [enDeplacement, setEnDeplacement] = useState<Activite | null>(null);
  // Mise à jour optimiste : la carte reste dans sa nouvelle colonne pendant l'enregistrement.
  const [optimiste, setOptimiste] = useState<Record<string, StatutActivite>>({});
  // Fenêtre de saisie de l'avancement (passage en « En cours » ou clic sur le %).
  const [saisie, setSaisie] = useState<{ act: Activite; valeur: string } | null>(null);
  const [enCours, setEnCours] = useState(false);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 6 } }),
    useSensor(KeyboardSensor)
  );

  const lotParId = useMemo(() => new Map(wbs.map((w) => [w.id_wbs, w])), [wbs]);
  const optionsLots = useMemo(
    () => [...wbs]
      .sort((a, b) => a.code_wbs.localeCompare(b.code_wbs, undefined, { numeric: true }))
      .map((w) => ({ value: w.id_wbs, label: w.nom_travail, code: w.code_wbs })),
    [wbs]
  );

  const statutDe = (a: Activite): StatutActivite => optimiste[a.id_activites] ?? a.statut_activite ?? 'À faire';

  const visibles = useMemo(
    () => activites
      .filter((a) => !lotFiltre || a.id_wbs === lotFiltre)
      .sort((a, b) => (a.code_activite || '').localeCompare(b.code_activite || '', undefined, { numeric: true })),
    [activites, lotFiltre]
  );

  const enregistrer = async (act: Activite, statut: StatutActivite, progression: number) => {
    setOptimiste((o) => ({ ...o, [act.id_activites]: statut }));
    try {
      await onEnregistrer(act, statut, progression);
    } finally {
      setOptimiste((o) => {
        const { [act.id_activites]: _retire, ...reste } = o;
        return reste;
      });
    }
  };

  const ouvrirSaisie = (act: Activite) => {
    const actuel = act.progression ?? 0;
    const valeur = actuel > 0 && actuel < 100 ? actuel : estimerDepuisDates(act);
    setSaisie({ act, valeur: String(valeur) });
  };

  const onDragStart = (e: DragStartEvent) => {
    setEnDeplacement(activites.find((a) => a.id_activites === e.active.id) ?? null);
  };

  const onDragEnd = (e: DragEndEvent) => {
    setEnDeplacement(null);
    const act = activites.find((a) => a.id_activites === e.active.id);
    const cible = e.over?.id as StatutActivite | undefined;
    if (!act || !cible || statutDe(act) === cible) return;
    if (cible === 'Terminé') void enregistrer(act, 'Terminé', 100);
    else if (cible === 'À faire') void enregistrer(act, 'À faire', 0);
    else ouvrirSaisie(act); // En cours : on demande l'avancement
  };

  const validerSaisie = async () => {
    if (!saisie) return;
    const p = Math.min(100, Math.max(0, Math.round(Number(saisie.valeur) || 0)));
    setEnCours(true);
    try {
      await enregistrer(saisie.act, statutPourProgression(p), p);
      setSaisie(null);
    } finally {
      setEnCours(false);
    }
  };

  const lotSelectionne = lotFiltre ? lotParId.get(lotFiltre) : undefined;
  const pSaisie = saisie ? Math.min(100, Math.max(0, Math.round(Number(saisie.valeur) || 0))) : 0;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-gray-200 bg-white px-3 py-2">
        <span className="text-xs font-medium text-slate-500">Lot WBS</span>
        <SearchSelect
          className="w-72 max-w-full"
          options={optionsLots}
          value={lotFiltre}
          onChange={setLotFiltre}
          optionVide="Tous les lots"
          placeholder="Rechercher un lot…"
        />
        <span className="ml-auto text-xs text-slate-500">Glissez une carte pour changer son statut · cliquez sur le % pour l'ajuster.</span>
      </div>

      <DndContext sensors={sensors} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => setEnDeplacement(null)}>
        {/* items-start : chaque colonne prend la hauteur de son contenu */}
        <div className="grid min-h-0 flex-1 grid-cols-1 items-start gap-3 overflow-y-auto bg-gray-50 p-3 md:grid-cols-3 md:overflow-hidden">
          {COLONNES.map((col) => {
            const cartes = visibles.filter((a) => statutDe(a) === col.statut);
            return (
              <Colonne key={col.statut} id={col.statut} titre={col.titre} couleur={col.couleur} nombre={cartes.length}
                onAjouter={col.statut === 'À faire' ? (lotSelectionne ? () => onAjouter(lotSelectionne) : null) : undefined}
              >
                {cartes.length === 0 ? (
                  <p className="py-6 text-center text-xs text-slate-400">Déposez une activité ici</p>
                ) : cartes.map((a) => (
                  <Carte key={a.id_activites} act={a} lot={lotParId.get(a.id_wbs)} onEditer={onEditer} onProgression={ouvrirSaisie} />
                ))}
              </Colonne>
            );
          })}
        </div>

        <DragOverlay>
          {enDeplacement && <ContenuCarte act={enDeplacement} lot={lotParId.get(enDeplacement.id_wbs)} flottante />}
        </DragOverlay>
      </DndContext>

      <Modal isOpen={!!saisie} onClose={() => setSaisie(null)} title="Avancement de l'activité" size="sm">
        {saisie && (
          <div className="space-y-3">
            <p className="text-sm text-slate-700">
              <span className="mr-1 font-mono text-xs text-slate-500">{saisie.act.code_activite}</span>
              {saisie.act.nom_activite}
            </p>
            <div className="flex items-center gap-3">
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={pSaisie}
                onChange={(e) => setSaisie((s) => (s ? { ...s, valeur: e.target.value } : s))}
                className="flex-1 accent-[#1e3a5f]"
              />
              <div className="flex items-center gap-1">
                <input
                  type="number"
                  min={0}
                  max={100}
                  autoFocus
                  value={saisie.valeur}
                  onChange={(e) => setSaisie((s) => (s ? { ...s, valeur: e.target.value } : s))}
                  onKeyDown={(e) => { if (e.key === 'Enter') void validerSaisie(); }}
                  className="w-16 rounded-md border border-gray-300 px-2 py-1 text-right text-sm outline-none focus:ring-2 focus:ring-[#1e3a5f]"
                />
                <span className="text-sm text-slate-500">%</span>
              </div>
            </div>
            <p className="text-xs text-slate-500">
              Statut après validation : <span className="font-medium text-slate-700">{statutPourProgression(pSaisie)}</span>
              {' '}(0 % = À faire, 100 % = Terminé).
            </p>
          </div>
        )}
        <ModalFooter>
          <Button variant="secondary" onClick={() => setSaisie(null)}>Annuler</Button>
          <Button variant="primary" onClick={() => { void validerSaisie(); }} loading={enCours}>Valider</Button>
        </ModalFooter>
      </Modal>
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
      className={`flex min-h-40 flex-col rounded-lg border bg-white transition-colors md:max-h-full ${isOver ? 'border-[#1e3a5f] bg-blue-50/60' : 'border-gray-200'}`}
    >
      <header className="flex shrink-0 items-center justify-between border-b border-gray-100 px-3 py-2">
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
      {/* La colonne grandit avec ses cartes, puis défile seule au-delà de l'écran */}
      <div className="min-h-0 space-y-2 overflow-y-auto p-2">{children}</div>
    </section>
  );
}

function Carte({ act, lot, onEditer, onProgression }: {
  act: Activite; lot?: WbsEntity; onEditer: (a: Activite) => void; onProgression: (a: Activite) => void;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: act.id_activites });
  return (
    <div
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      onDoubleClick={() => onEditer(act)}
      className={`cursor-grab touch-none active:cursor-grabbing ${isDragging ? 'opacity-30' : ''}`}
    >
      <ContenuCarte act={act} lot={lot} onEditer={onEditer} onProgression={onProgression} />
    </div>
  );
}

function ContenuCarte({ act, lot, onEditer, onProgression, flottante }: {
  act: Activite; lot?: WbsEntity; onEditer?: (a: Activite) => void; onProgression?: (a: Activite) => void; flottante?: boolean;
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
      <button
        type="button"
        disabled={!onProgression}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={() => onProgression?.(act)}
        title="Ajuster l'avancement"
        className="mt-2 flex w-full items-center gap-2 rounded px-0.5 py-0.5 hover:bg-gray-50 disabled:hover:bg-transparent"
      >
        <span className="h-1.5 flex-1 rounded-full bg-gray-100">
          <span className="block h-1.5 rounded-full bg-[#1e3a5f]" style={{ width: `${progression}%` }} />
        </span>
        <span className="text-[10px] font-medium text-slate-600">{progression}%</span>
      </button>
      {(act.date_debut_prevue || act.date_fin_prevue) && (
        <p className="mt-1.5 flex items-center gap-1 text-[10px] text-slate-500">
          <Icon name="calendar" size="xs" />
          {fmtDate(act.date_debut_prevue)} → {fmtDate(act.date_fin_prevue)}
        </p>
      )}
    </div>
  );
}
