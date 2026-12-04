import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router';
import Icon, { type IconName } from './Icon';
import {
  lienResultat, rechercherGlobal,
  type PorteeRecherche, type ResultatRecherche, type TypeResultat
} from '../services/rechercheApi';
import { formatApiError } from '../lib/api';

const TYPES: Record<TypeResultat, { libelle: string; icone: IconName }> = {
  dossier: { libelle: 'Dossiers', icone: 'folder' },
  projet: { libelle: 'Projets', icone: 'project' },
  wbs: { libelle: 'Lots WBS', icone: 'portfolio' },
  activite: { libelle: 'Activités', icone: 'calendar' },
  livrable: { libelle: 'Livrables', icone: 'file-text' },
  risque: { libelle: 'Risques', icone: 'warning' },
  partie_prenante: { libelle: 'Parties prenantes', icone: 'users' },
  cout: { libelle: 'Coûts', icone: 'dashboard' },
  ressource: { libelle: 'Ressources', icone: 'user' },
  approvisionnement: { libelle: 'Approvisionnements', icone: 'download' }
};
const ORDRE_TYPES = Object.keys(TYPES) as TypeResultat[];

interface RechercheGlobaleProps {
  /** Projet ouvert (absent sur l'accueil : recherche dans tous mes projets). */
  projetId?: string;
  /** Le projet ouvert est un dossier. */
  estDossier?: boolean;
  /** Le projet ouvert est rangé dans un dossier. */
  dansDossier?: boolean;
}

/**
 * Barre de recherche de l'en-tête : un clic (ou Ctrl+K) ouvre une palette
 * qui cherche dans le projet en cours, dans tout le dossier, ou dans tous
 * mes projets. Entrée ouvre la page du résultat.
 */
export function RechercheGlobale({ projetId, estDossier, dansDossier }: RechercheGlobaleProps) {
  const [ouvert, setOuvert] = useState(false);

  // Raccourci Ctrl+K / Cmd+K.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOuvert((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <>
      <button
        type="button"
        onClick={() => setOuvert(true)}
        className="hidden w-64 items-center gap-2 rounded-md border border-gray-300 bg-gray-50 px-3 py-1.5 text-sm text-slate-500 hover:border-gray-400 hover:bg-white md:flex lg:w-80"
      >
        <Icon name="search" size="sm" />
        <span className="flex-1 text-left">Rechercher…</span>
        <kbd className="rounded border border-gray-300 bg-white px-1.5 py-0.5 font-sans text-[10px] text-slate-500">Ctrl K</kbd>
      </button>
      <button
        type="button"
        onClick={() => setOuvert(true)}
        className="rounded-md p-1.5 text-slate-600 hover:bg-gray-100 md:hidden"
        aria-label="Rechercher"
      >
        <Icon name="search" />
      </button>
      {ouvert && (
        <Palette
          projetId={projetId}
          estDossier={estDossier}
          dansDossier={dansDossier}
          onClose={() => setOuvert(false)}
        />
      )}
    </>
  );
}

function Palette({ projetId, estDossier, dansDossier, onClose }: RechercheGlobaleProps & { onClose: () => void }) {
  const navigate = useNavigate();
  const portees = useMemo(() => {
    const p: { cle: PorteeRecherche; libelle: string }[] = [];
    if (projetId && !estDossier) p.push({ cle: 'projet', libelle: 'Ce projet' });
    if (projetId && (estDossier || dansDossier)) p.push({ cle: 'dossier', libelle: 'Tout le dossier' });
    p.push({ cle: 'tout', libelle: 'Tous mes projets' });
    return p;
  }, [projetId, estDossier, dansDossier]);

  const [portee, setPortee] = useState<PorteeRecherche>(portees[0].cle);
  const [saisie, setSaisie] = useState('');
  const [resultats, setResultats] = useState<ResultatRecherche[]>([]);
  const [chargement, setChargement] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [actif, setActif] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const liste = useRef<HTMLDivElement>(null);

  useEffect(() => { input.current?.focus(); }, []);

  // Recherche avec un léger délai pendant la frappe ; la requête précédente est annulée.
  useEffect(() => {
    const q = saisie.trim();
    if (q.length < 2) { setResultats([]); setErreur(null); setChargement(false); return; }
    const ctrl = new AbortController();
    setChargement(true);
    const t = window.setTimeout(() => {
      rechercherGlobal(q, portee, projetId, ctrl.signal)
        .then((r) => { setResultats(r); setErreur(null); setActif(0); })
        .catch((err) => { if (!ctrl.signal.aborted) setErreur(formatApiError(err)); })
        .finally(() => { if (!ctrl.signal.aborted) setChargement(false); });
    }, 250);
    return () => { ctrl.abort(); window.clearTimeout(t); };
  }, [saisie, portee, projetId]);

  // Résultats groupés par type, dans un ordre fixe ; `aplatis` sert à la navigation clavier.
  const groupes = useMemo(() => ORDRE_TYPES
    .map((type) => ({ type, items: resultats.filter((r) => r.type === type) }))
    .filter((g) => g.items.length > 0), [resultats]);
  const aplatis = useMemo(() => groupes.flatMap((g) => g.items), [groupes]);

  useEffect(() => {
    liste.current?.querySelector<HTMLElement>(`[data-index="${actif}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [actif]);

  const ouvrir = (r: ResultatRecherche) => {
    onClose();
    navigate(lienResultat(r));
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); onClose(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setActif((i) => Math.min(i + 1, aplatis.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActif((i) => Math.max(i - 1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); if (aplatis[actif]) ouvrir(aplatis[actif]); }
    else if (e.key === 'Tab' && portees.length > 1) {
      // Tab : portée suivante (Maj+Tab : précédente).
      e.preventDefault();
      const i = portees.findIndex((p) => p.cle === portee);
      const n = (i + (e.shiftKey ? -1 : 1) + portees.length) % portees.length;
      setPortee(portees[n].cle);
    }
  };

  const q = saisie.trim();
  const afficherProjet = portee !== 'projet';
  let index = -1;

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 px-4 pt-[12vh]" onMouseDown={onClose}>
      <div
        role="dialog"
        aria-label="Recherche"
        className="flex max-h-[70vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl ring-1 ring-black/5"
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={onKeyDown}
      >
        <div className="flex items-center gap-3 border-b border-gray-200 px-4">
          <Icon name="search" className="text-slate-400" />
          <input
            ref={input}
            value={saisie}
            onChange={(e) => setSaisie(e.target.value)}
            placeholder="Rechercher une activité, un lot, un risque, une partie prenante…"
            className="h-12 flex-1 bg-transparent text-sm outline-none placeholder:text-slate-400"
          />
          {chargement && <Icon name="sync" size="sm" className="animate-spin text-slate-400" />}
          <kbd className="rounded border border-gray-300 px-1.5 py-0.5 text-[10px] text-slate-500">Échap</kbd>
        </div>

        <div className="flex gap-1 border-b border-gray-100 px-3 py-2">
          {portees.map((p) => (
            <button
              key={p.cle}
              type="button"
              onClick={() => { setPortee(p.cle); input.current?.focus(); }}
              className={`rounded-full px-3 py-1 text-xs font-medium ${portee === p.cle ? 'bg-[#1e3a5f] text-white' : 'text-slate-600 hover:bg-gray-100'}`}
            >
              {p.libelle}
            </button>
          ))}
        </div>

        <div ref={liste} className="min-h-0 flex-1 overflow-y-auto py-2">
          {q.length < 2 ? (
            <p className="px-4 py-6 text-center text-sm text-slate-500">Tapez au moins 2 caractères.</p>
          ) : erreur ? (
            <p className="px-4 py-6 text-center text-sm text-red-600">{erreur}</p>
          ) : !chargement && aplatis.length === 0 ? (
            <p className="px-4 py-6 text-center text-sm text-slate-500">Aucun résultat pour « {q} ».</p>
          ) : groupes.map((g) => (
            <div key={g.type} className="mb-1">
              <p className="px-4 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">{TYPES[g.type].libelle}</p>
              {g.items.map((r) => {
                index += 1;
                const i = index;
                return (
                  <button
                    key={`${r.type}-${r.id}-${r.projet_id}`}
                    type="button"
                    data-index={i}
                    onMouseEnter={() => setActif(i)}
                    onClick={() => ouvrir(r)}
                    className={`flex w-full items-center gap-3 px-4 py-2 text-left ${i === actif ? 'bg-blue-50' : ''}`}
                  >
                    <Icon name={TYPES[r.type].icone} size="sm" className="shrink-0 text-slate-400" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm text-slate-800">{r.titre}</span>
                      <span className="block truncate text-xs text-slate-500">
                        {[r.sous_titre, afficherProjet && r.type !== 'projet' && r.type !== 'dossier' ? r.projet_nom : '', r.processus]
                          .filter(Boolean).join(' · ')}
                      </span>
                    </span>
                    {i === actif && <Icon name="arrow-right" size="xs" className="shrink-0 text-slate-400" />}
                  </button>
                );
              })}
            </div>
          ))}
        </div>

        <div className="flex items-center gap-4 border-t border-gray-100 px-4 py-2 text-[11px] text-slate-400">
          <span>↑ ↓ naviguer</span>
          <span>Entrée ouvrir</span>
          {portees.length > 1 && <span>Tab changer de portée</span>}
        </div>
      </div>
    </div>,
    document.body
  );
}
