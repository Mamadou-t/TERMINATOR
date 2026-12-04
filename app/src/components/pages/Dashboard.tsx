import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Icon } from '../';
import { useProjet } from '../../context/ProjetContext';
import { useNotification } from '../../hooks/useNotification';
import { formatApiError } from '../../lib/api';
import { DEFAULT_PHASE, PHASES, findPhase } from '../../lib/domaines';
import { isBackendId } from '../../services/demarrageApi';
import { chargerConfigTableauBord, enregistrerConfigTableauBord } from '../../services/tableauBordApi';
import { WIDGETS, WIDGETS_PAR_DEFAUT } from './DashboardWidgets';
import { DossierSynthese } from './SyntheseSousProjets';

/**
 * #5 : tableau de bord lié à chaque phase. La phase est dans l'URL (?phase=),
 * et les widgets affichés sont choisis via « Personnaliser » puis sauvegardés
 * par projet + phase (partagés entre les membres du projet).
 */
export default function Dashboard() {
  const { projet, isLoadingProjet } = useProjet();
  // Un dossier n'a pas de tableau de bord par phase : seulement sa synthèse.
  if (!isLoadingProjet && projet.est_dossier) return <DossierSynthese dossier={projet} />;
  return <TableauDeBordPhase />;
}

function TableauDeBordPhase() {
  const { projetId } = useProjet();
  const { notifyError, NotificationToast } = useNotification();
  const [searchParams, setSearchParams] = useSearchParams();
  const phase = findPhase(searchParams.get('phase') || DEFAULT_PHASE).slug;

  const defauts = WIDGETS_PAR_DEFAUT[phase] ?? [];
  const [selection, setSelection] = useState<string[]>(defauts);
  const [configId, setConfigId] = useState<string | undefined>(undefined);
  const [menuOuvert, setMenuOuvert] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  // Chargement de la configuration de la phase (sinon sélection par défaut).
  useEffect(() => {
    let annule = false;
    setSelection(WIDGETS_PAR_DEFAUT[phase] ?? []);
    setConfigId(undefined);
    if (!isBackendId(projetId)) return;
    chargerConfigTableauBord(projetId, phase)
      .then((config) => {
        if (annule || !config) return;
        setConfigId(config.id);
        setSelection(config.widgets);
      })
      .catch(() => {});
    return () => { annule = true; };
  }, [projetId, phase]);

  // Fermeture du menu au clic extérieur.
  useEffect(() => {
    if (!menuOuvert) return;
    const onClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOuvert(false);
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, [menuOuvert]);

  const sauvegarder = async (widgets: string[]) => {
    setSelection(widgets);
    if (!isBackendId(projetId)) return;
    try {
      const config = await enregistrerConfigTableauBord(projetId, phase, widgets, configId);
      setConfigId(config.id);
    } catch (err) {
      notifyError(formatApiError(err));
    }
  };

  const basculer = (cle: string) => {
    const suivante = selection.includes(cle) ? selection.filter((c) => c !== cle) : [...selection, cle];
    void sauvegarder(suivante);
  };

  // Ordre d'affichage : celui du catalogue.
  const affiches = WIDGETS.filter((w) => selection.includes(w.cle));

  return (
    <div className="w-full space-y-5">
      {NotificationToast}

      {/* Phase + personnalisation */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1 rounded-lg border border-gray-200 bg-white p-1">
          {PHASES.map((p) => (
            <button
              key={p.slug}
              type="button"
              onClick={() => setSearchParams({ phase: p.slug })}
              className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                p.slug === phase ? 'bg-[#1e3a5f] text-white' : 'text-slate-600 hover:bg-gray-100'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="relative" ref={menuRef}>
          <button
            type="button"
            onClick={() => setMenuOuvert((o) => !o)}
            className="flex items-center gap-2 rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-gray-50"
          >
            <Icon name="settings" size="sm" />
            Personnaliser
            <Icon name={menuOuvert ? 'chevron-up' : 'chevron-down'} size="xs" />
          </button>

          {menuOuvert && (
            <div className="absolute right-0 z-30 mt-1 w-72 rounded-lg border border-gray-200 bg-white p-2 shadow-lg">
              <p className="px-2 pb-1 text-xs font-medium uppercase tracking-wide text-slate-500">
                Éléments affichés — {findPhase(phase).label}
              </p>
              <ul className="max-h-80 overflow-y-auto">
                {WIDGETS.map((w) => (
                  <li key={w.cle}>
                    <label className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm text-slate-700 hover:bg-gray-50">
                      <input
                        type="checkbox"
                        checked={selection.includes(w.cle)}
                        onChange={() => basculer(w.cle)}
                        className="h-4 w-4 accent-[#1e3a5f]"
                      />
                      {w.libelle}
                    </label>
                  </li>
                ))}
              </ul>
              <button
                type="button"
                onClick={() => { void sauvegarder(defauts); }}
                className="mt-1 w-full rounded-md px-2 py-1.5 text-left text-xs text-[#1e3a5f] hover:bg-gray-50"
              >
                Réinitialiser la sélection par défaut de la phase
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Widgets */}
      {affiches.length === 0 ? (
        <div className="rounded-xl border border-dashed border-gray-300 bg-white p-10 text-center text-sm text-slate-500">
          Aucun élément sélectionné pour cette phase. Utilisez « Personnaliser » pour en ajouter.
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {affiches.map(({ cle, large, Composant }) => (
            <div key={cle} className={large ? 'lg:col-span-2' : ''}>
              <Composant />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
