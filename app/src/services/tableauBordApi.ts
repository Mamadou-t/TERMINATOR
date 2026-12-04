import { apiRequest, apiRequestList } from '../lib/api';

/** Tableau de bord par phase (#5) : widgets affichés pour un projet et une phase. */
export interface ConfigurationTableauBord {
  id: string;
  projet: string;
  phase: string;
  widgets: string[];
}

export const chargerConfigTableauBord = async (
  projetId: string,
  phase: string
): Promise<ConfigurationTableauBord | null> => {
  const rows = await apiRequestList<ConfigurationTableauBord>(
    `/projets/tableaux-de-bord/?projet=${projetId}&phase=${encodeURIComponent(phase)}`
  );
  return rows[0] ?? null;
};

export const enregistrerConfigTableauBord = (
  projetId: string,
  phase: string,
  widgets: string[],
  existantId?: string
): Promise<ConfigurationTableauBord> =>
  existantId
    ? apiRequest<ConfigurationTableauBord>(`/projets/tableaux-de-bord/${existantId}/`, {
        method: 'PATCH',
        body: JSON.stringify({ widgets })
      })
    : apiRequest<ConfigurationTableauBord>('/projets/tableaux-de-bord/', {
        method: 'POST',
        body: JSON.stringify({ projet: projetId, phase, widgets })
      });
