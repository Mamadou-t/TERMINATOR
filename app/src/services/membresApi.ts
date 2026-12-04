import { apiRequest, apiRequestList } from '../lib/api';
import type { Utilisateur } from '../lib/auth';

/** Membre du projet (#4) : compte utilisateur ayant accès au projet. */
export interface MembreProjet {
  id: string;
  projet: string;
  utilisateur: string;
  utilisateur_detail: Utilisateur;
  role: string;
  cree_le: string;
}

/** Délai au-delà duquel un membre n'est plus considéré comme connecté. */
export const SEUIL_EN_LIGNE_MS = 60_000;

export const estEnLigne = (membre: MembreProjet, maintenant = Date.now()): boolean => {
  const vu = membre.utilisateur_detail?.derniere_activite;
  return !!vu && maintenant - new Date(vu).getTime() < SEUIL_EN_LIGNE_MS;
};

export const listerMembres = (projetId: string): Promise<MembreProjet[]> =>
  apiRequestList<MembreProjet>(`/projets/membres/?projet=${projetId}`);

export const ajouterMembre = (projetId: string, email: string, role = 'Collaborateur'): Promise<MembreProjet> =>
  apiRequest<MembreProjet>('/projets/membres/', {
    method: 'POST',
    body: JSON.stringify({ projet: projetId, email, role })
  });

export const retirerMembre = (membreId: string): Promise<void> =>
  apiRequest<void>(`/projets/membres/${membreId}/`, { method: 'DELETE' });

export const ROLE_CHEF = 'Chef de projet';
export const ROLE_COLLABORATEUR = 'Collaborateur';

export const changerRoleMembre = (membreId: string, role: string): Promise<MembreProjet> =>
  apiRequest<MembreProjet>(`/projets/membres/${membreId}/`, {
    method: 'PATCH',
    body: JSON.stringify({ role })
  });
