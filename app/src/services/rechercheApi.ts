import { apiRequest } from '../lib/api';

export type PorteeRecherche = 'projet' | 'dossier' | 'tout';

export type TypeResultat =
  | 'projet' | 'dossier' | 'wbs' | 'activite' | 'livrable' | 'risque'
  | 'partie_prenante' | 'cout' | 'ressource' | 'approvisionnement';

export interface ResultatRecherche {
  type: TypeResultat;
  id: string;
  titre: string;
  sous_titre: string;
  projet_id: string;
  projet_nom: string;
  /** Où ouvrir le résultat (null pour un projet/dossier : tableau de bord). */
  phase: string | null;
  domaine: string | null;
  processus: string | null;
}

/** Recherche globale (projet courant, dossier, ou tous mes projets). */
export const rechercherGlobal = async (
  q: string, portee: PorteeRecherche, projetId?: string, signal?: AbortSignal
): Promise<ResultatRecherche[]> => {
  const params = new URLSearchParams({ q, portee });
  if (projetId) params.set('projet', projetId);
  const res = await apiRequest<{ resultats: ResultatRecherche[] }>(`/projets/recherche/?${params}`, { signal });
  return res.resultats;
};

/** URL de la page où se trouve un résultat. */
export const lienResultat = (r: ResultatRecherche): string => {
  if (!r.phase || !r.domaine) return `/projet/${r.projet_id}/Dashboard`;
  const base = `/projet/${r.projet_id}/${r.phase}/${r.domaine}`;
  return r.processus ? `${base}?processus=${encodeURIComponent(r.processus)}` : base;
};
