import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { Badge, Card, CardContent, CardHeader, Icon, KpiCard } from '../';
import { listerProjets } from '../../services/demarrageApi';
import { loadProjetData } from '../../services/projetApi';
import type { Projet, ProjetData } from '../../types';

const fmt = (v: number) => `${Math.round(v || 0).toLocaleString('fr-FR')} XOF`;

interface Figures {
  budgetPrev: number;
  coutVente: number;
  nbActivites: number;
  progression: number;
  retards: number;
  risquesOuverts: number;
}

// Agrège les indicateurs clés d'un projet à partir de ses données chargées.
function figuresFromData(data: ProjetData): Figures {
  const lignes = data.lignesBudgetaires;
  const parents = new Set(lignes.filter(l => l.id_tache_parent).map(l => l.id_tache_parent));
  const budgetPrev = lignes
    .filter(l => !parents.has(l.id_ligne))
    .reduce((s, l) => s + (l.prix_unitaire || 0) * (l.quantite || 0), 0);

  const deboursesSec = data.ressources.reduce((s, r) => s + (r.quantite ?? 1) * (r.cout_unitaire || 0), 0);
  const tf = data.projet.taux_frais ?? 0;
  const tm = data.projet.taux_majorations ?? 0;
  const tma = data.projet.taux_marge_aleas ?? 0;
  const coutRevient = deboursesSec + deboursesSec * tf / 100 + deboursesSec * tm / 100;
  const coutVente = coutRevient + coutRevient * tma / 100;

  const nbActivites = data.activites.length;
  const progression = nbActivites
    ? Math.round(data.activites.reduce((s, a) => s + (a.progression ?? 0), 0) / nbActivites)
    : 0;
  const jour = new Date().toISOString().slice(0, 10);
  const retards = data.activites.filter(a => a.statut_activite !== 'Terminé' && a.date_fin_prevue && a.date_fin_prevue < jour).length;
  const risquesOuverts = data.risques.filter(r => r.statut_risque === 'Ouvert').length;

  return { budgetPrev, coutVente, nbActivites, progression, retards, risquesOuverts };
}

export interface LigneSynthese {
  projet: Projet;
  /** Dossiers intermédiaires entre le dossier courant et le projet. */
  chemin: string[];
  figures: Figures;
}

/**
 * Projets (hors dossiers) contenus dans un dossier, à tous les niveaux, avec
 * leurs indicateurs. Seuls les projets auxquels l'utilisateur a accès
 * remontent (la liste des projets est déjà filtrée par le serveur).
 */
export function useSyntheseDossier(projetId: string) {
  const [lignes, setLignes] = useState<LigneSynthese[] | null>(null);

  useEffect(() => {
    let annule = false;
    setLignes(null);
    (async () => {
      try {
        const tous = await listerProjets();
        const enfantsDe = (pid: string) => tous.filter(p => (p.id_projet_1 || '') === pid);
        const projets: { projet: Projet; chemin: string[] }[] = [];
        const parcourir = (pid: string, chemin: string[]) => {
          for (const enfant of enfantsDe(pid)) {
            if (enfant.est_dossier) parcourir(enfant.id_projet, [...chemin, enfant.nom_projet]);
            else projets.push({ projet: enfant, chemin });
          }
        };
        parcourir(projetId, []);

        const resultats = await Promise.all(projets.map(async ({ projet, chemin }) => {
          try {
            return { projet, chemin, figures: figuresFromData(await loadProjetData(projet.id_projet)) };
          } catch {
            return null; // projet devenu inaccessible entre-temps
          }
        }));
        if (!annule) setLignes(resultats.filter((l): l is LigneSynthese => l !== null));
      } catch {
        if (!annule) setLignes([]);
      }
    })();
    return () => { annule = true; };
  }, [projetId]);

  return lignes;
}

const totaux = (lignes: LigneSynthese[]) => lignes.reduce((acc, l) => ({
  budgetPrev: acc.budgetPrev + l.figures.budgetPrev,
  coutVente: acc.coutVente + l.figures.coutVente,
  nbActivites: acc.nbActivites + l.figures.nbActivites,
  retards: acc.retards + l.figures.retards,
  risquesOuverts: acc.risquesOuverts + l.figures.risquesOuverts
}), { budgetPrev: 0, coutVente: 0, nbActivites: 0, retards: 0, risquesOuverts: 0 });

function TableauSynthese({ lignes }: { lignes: LigneSynthese[] }) {
  const navigate = useNavigate();
  const total = totaux(lignes);
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="bg-slate-100 text-left text-xs uppercase tracking-wider text-slate-500">
          <tr>
            <th className="px-3 py-2">Projet</th>
            <th className="px-3 py-2 text-right">Budget prév.</th>
            <th className="px-3 py-2 text-right">Coût de vente</th>
            <th className="px-3 py-2 text-right">Activités</th>
            <th className="px-3 py-2 text-right">Progression</th>
            <th className="px-3 py-2 text-right">Retards</th>
            <th className="px-3 py-2 text-right">Risques ouverts</th>
          </tr>
        </thead>
        <tbody>
          {lignes.map((l) => (
            <tr
              key={l.projet.id_projet}
              onClick={() => navigate(`/projet/${l.projet.id_projet}/Dashboard`)}
              className="cursor-pointer border-b border-slate-100 hover:bg-blue-50/50"
              title="Ouvrir le projet"
            >
              <td className="px-3 py-2">
                {l.chemin.length > 0 && <span className="text-xs text-slate-400">{l.chemin.join(' / ')} / </span>}
                <span className="text-slate-800">{l.projet.nom_projet || 'Projet sans nom'}</span>
              </td>
              <td className="px-3 py-2 text-right text-slate-700">{fmt(l.figures.budgetPrev)}</td>
              <td className="px-3 py-2 text-right text-slate-700">{fmt(l.figures.coutVente)}</td>
              <td className="px-3 py-2 text-right text-slate-700">{l.figures.nbActivites}</td>
              <td className="px-3 py-2 text-right text-slate-700">{l.figures.progression}%</td>
              <td className={`px-3 py-2 text-right ${l.figures.retards ? 'font-medium text-red-600' : 'text-slate-700'}`}>{l.figures.retards}</td>
              <td className="px-3 py-2 text-right text-slate-700">{l.figures.risquesOuverts}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="bg-amber-50 font-semibold text-slate-800">
            <td className="px-3 py-2">Total consolidé</td>
            <td className="px-3 py-2 text-right text-amber-700">{fmt(total.budgetPrev)}</td>
            <td className="px-3 py-2 text-right text-amber-700">{fmt(total.coutVente)}</td>
            <td className="px-3 py-2 text-right">{total.nbActivites}</td>
            <td className="px-3 py-2 text-right">—</td>
            <td className="px-3 py-2 text-right">{total.retards}</td>
            <td className="px-3 py-2 text-right">{total.risquesOuverts}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

// #12 : widget de synthèse (tableau de bord). Se masque s'il n'y a pas de sous-projet.
export function SyntheseSousProjets({ projetId }: { projetId: string }) {
  const lignes = useSyntheseDossier(projetId);
  if (!lignes || lignes.length === 0) return null;
  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-lg font-semibold text-slate-900">Synthèse des sous-projets</h4>
          <Badge variant="secondary">{lignes.length} projet{lignes.length > 1 ? 's' : ''}</Badge>
        </div>
      </CardHeader>
      <CardContent>
        <TableauSynthese lignes={lignes} />
      </CardContent>
    </Card>
  );
}

/** Page principale d'un dossier : il ne porte pas de données, il consolide ses projets. */
export function DossierSynthese({ dossier }: { dossier: Projet }) {
  const lignes = useSyntheseDossier(dossier.id_projet);
  const total = lignes ? totaux(lignes) : null;
  const avancement = lignes && lignes.length
    ? Math.round(lignes.reduce((s, l) => s + l.figures.progression, 0) / lignes.length)
    : 0;

  return (
    <div className="w-full space-y-5">
      <div className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
        <div className="flex items-start gap-3">
          <Icon name="folder" size="xl" className="shrink-0 text-[#1e3a5f]" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold text-slate-900">{dossier.nom_projet}</h1>
              <Badge variant="secondary">Dossier</Badge>
            </div>
            <p className="mt-1 text-slate-600">{dossier.description_projet || 'Synthèse des projets de ce dossier.'}</p>
          </div>
        </div>
      </div>

      {lignes === null ? (
        <p className="text-sm text-slate-500">Calcul de la synthèse…</p>
      ) : lignes.length === 0 ? (
        <div className="rounded-xl border border-dashed border-gray-300 bg-white p-10 text-center text-sm text-slate-500">
          Ce dossier ne contient encore aucun projet auquel vous avez accès. Ajoutez-en un depuis l'arbre des projets (bouton « + » sur le dossier).
        </div>
      ) : total && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
            <KpiCard value={lignes.length} label="Projets" />
            <KpiCard value={fmt(total.budgetPrev)} label="Budget prévisionnel" barColor="bg-blue-500" />
            <KpiCard value={fmt(total.coutVente)} label="Coût de vente" barColor="bg-green-600" valueClassName="text-green-700" />
            <KpiCard value={`${avancement}%`} label="Avancement moyen" barColor="bg-purple-500" />
            <KpiCard value={total.retards} label="Activités en retard" barColor="bg-red-500" valueClassName={total.retards ? 'text-red-600' : 'text-gray-900'} />
            <KpiCard value={total.risquesOuverts} label="Risques ouverts" barColor="bg-amber-500" />
          </div>
          <Card>
            <CardHeader>
              <h4 className="text-lg font-semibold text-slate-900">Projets du dossier</h4>
            </CardHeader>
            <CardContent>
              <TableauSynthese lignes={lignes} />
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
