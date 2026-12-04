import type { ReactNode } from 'react';
import { Alert, Badge, Card, CardContent, CardHeader, KpiCard } from '../';
import { useProjet } from '../../context/ProjetContext';
import { SyntheseSousProjets } from './SyntheseSousProjets';

/**
 * #5 : catalogue des widgets du tableau de bord. Chaque phase en affiche une
 * sélection (par défaut ci-dessous, personnalisable et sauvegardée).
 */

const fmtMontant = (v: number) => `${Math.round(v || 0).toLocaleString('fr-FR')} XOF`;
const fmtDate = (v?: string) => {
  if (!v) return '—';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? v : d.toLocaleDateString('fr-FR');
};
const aujourdhui = () => new Date().toISOString().slice(0, 10);

function Bloc({ titre, children }: { titre: string; children: ReactNode }) {
  return (
    <Card className="h-full">
      <CardHeader>
        <h4 className="text-base font-semibold text-slate-900">{titre}</h4>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

const Vide = ({ texte }: { texte: string }) => <p className="text-sm text-slate-500">{texte}</p>;

// ---------------------------------------------------------------------------
// Widgets
// ---------------------------------------------------------------------------

function InfosProjet() {
  const { projet, partiesPrenantes, activites } = useProjet();
  const progression = activites.length
    ? Math.round(activites.reduce((s, a) => s + (a.progression ?? 0), 0) / activites.length)
    : 0;
  const responsable =
    partiesPrenantes.find((p) => p.role === 'Chef projet')?.nom_entite ||
    partiesPrenantes.find((p) => p.role === 'Sponsor')?.nom_entite ||
    'À définir';
  const statut = projet.statut_projet || 'En attente';
  return (
    <div className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold text-slate-900">{projet.nom_projet || 'Projet sans nom'}</h1>
          <p className="mt-1 text-slate-600">{projet.description_projet || 'Aucune description'}</p>
        </div>
        <Badge variant={statut === 'En cours' ? 'success' : statut === 'Terminé' ? 'secondary' : 'warning'}>{statut}</Badge>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
        <span><span className="text-slate-500">Responsable : </span><span className="font-medium">{responsable}</span></span>
        <span><span className="text-slate-500">Budget : </span><span className="font-medium">{projet.budget_total != null ? fmtMontant(projet.budget_total) : 'À définir'}</span></span>
        <span><span className="text-slate-500">Période : </span><span className="font-medium">{fmtDate(projet.date_debut_prevue)} → {fmtDate(projet.date_fin_prevue)}</span></span>
        <span><span className="text-slate-500">Progression : </span><span className="font-medium">{progression}%</span></span>
      </div>
    </div>
  );
}

function KpiTaches() {
  const { activites } = useProjet();
  const terminees = activites.filter((a) => a.statut_activite === 'Terminé').length;
  const enCours = activites.filter((a) => a.statut_activite === 'En cours').length;
  const progression = activites.length
    ? Math.round(activites.reduce((s, a) => s + (a.progression ?? 0), 0) / activites.length)
    : 0;
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <KpiCard value={activites.length} label="Total activités" barColor="bg-blue-500" />
      <KpiCard value={enCours} label="En cours" barColor="bg-amber-500" />
      <KpiCard value={terminees} label="Terminées" barColor="bg-green-500" />
      <KpiCard value={`${progression}%`} label="Progression moyenne" barColor="bg-purple-500" />
    </div>
  );
}

function Alertes() {
  const { projet, charte, partiesPrenantes, risques } = useProjet();
  const alertes: { variant: 'warning' | 'success' | 'error'; title: string; message: string }[] = [];
  const jours = projet.date_fin_prevue
    ? Math.ceil((new Date(projet.date_fin_prevue).getTime() - Date.now()) / 86_400_000)
    : null;
  const ouverts = risques.filter((r) => r.statut_risque === 'Ouvert').length;

  if (partiesPrenantes.length === 0) alertes.push({ variant: 'warning', title: 'Parties prenantes manquantes', message: "Aucune partie prenante n'a encore été ajoutée." });
  if (charte.statut_charte !== 'Approuvé') alertes.push({ variant: 'warning', title: 'Charte non approuvée', message: 'La charte doit encore être validée par le sponsor et le chef de projet.' });
  if (projet.statut_projet !== 'Terminé' && jours != null && jours < 0) alertes.push({ variant: 'error', title: 'Échéance dépassée', message: `La date de fin prévue (${fmtDate(projet.date_fin_prevue)}) est dépassée.` });
  else if (projet.statut_projet !== 'Terminé' && jours != null && jours <= 14) alertes.push({ variant: 'warning', title: 'Échéance proche', message: `Fin prévue dans ${jours} jour(s).` });
  if (ouverts > 0) alertes.push({ variant: 'warning', title: 'Risques ouverts', message: `${ouverts} risque(s) encore ouvert(s) à traiter.` });
  if (alertes.length === 0) alertes.push({ variant: 'success', title: 'Tout est en ordre', message: 'Aucune alerte pour le moment.' });

  return (
    <Bloc titre="Alertes & informations">
      <div className="space-y-3">
        {alertes.map((a, i) => <Alert key={i} variant={a.variant} title={a.title} message={a.message} />)}
      </div>
    </Bloc>
  );
}

function CharteWidget() {
  const { charte, lignesBudgetaires, lignesCalendrier } = useProjet();
  const parents = new Set(lignesBudgetaires.filter((l) => l.id_tache_parent).map((l) => l.id_tache_parent));
  const budgetPrev = lignesBudgetaires
    .filter((l) => !parents.has(l.id_ligne))
    .reduce((s, l) => s + (l.prix_unitaire || 0) * (l.quantite || 0), 0);
  const approuvee = charte.statut_charte === 'Approuvé';
  return (
    <Bloc titre="Charte du projet">
      <div className="space-y-2 text-sm">
        <div className="flex items-center justify-between">
          <span className="text-slate-600">Statut</span>
          <Badge variant={approuvee ? 'success' : 'warning'}>{charte.statut_charte || 'Brouillon'}</Badge>
        </div>
        <div className="flex justify-between"><span className="text-slate-600">Approuvée le</span><span className="font-medium">{fmtDate(charte.date_approbation)}</span></div>
        <div className="flex justify-between"><span className="text-slate-600">Budget prévisionnel</span><span className="font-medium">{fmtMontant(budgetPrev)}</span></div>
        <div className="flex justify-between"><span className="text-slate-600">Phases au calendrier</span><span className="font-medium">{lignesCalendrier.length}</span></div>
      </div>
    </Bloc>
  );
}

function PartiesPrenantesWidget() {
  const { partiesPrenantes } = useProjet();
  return (
    <Bloc titre="Parties prenantes">
      {partiesPrenantes.length === 0 ? <Vide texte="Aucune partie prenante renseignée." /> : (
        <div className="flex flex-wrap gap-2">
          {partiesPrenantes.map((p) => (
            <Badge key={p.id_partie_prenante} variant="secondary">{p.nom_entite}{p.role ? ` · ${p.role}` : ''}</Badge>
          ))}
        </div>
      )}
    </Bloc>
  );
}

function LivrablesWidget() {
  const { livrables } = useProjet();
  const tries = [...livrables].sort((a, b) => (a.date_livraison_prevue || '').localeCompare(b.date_livraison_prevue || ''));
  return (
    <Bloc titre="Livrables">
      {tries.length === 0 ? <Vide texte="Aucun livrable défini." /> : (
        <ul className="divide-y divide-gray-100 text-sm">
          {tries.slice(0, 8).map((l) => (
            <li key={l.id_livrable} className="flex items-center justify-between gap-2 py-1.5">
              <span className="min-w-0 truncate text-slate-800">{l.nom_livrable}</span>
              <span className="flex shrink-0 items-center gap-2">
                <span className="text-xs text-slate-500">{fmtDate(l.date_livraison_prevue)}</span>
                <Badge size="sm" variant={l.statut_livrable === 'Livré' ? 'success' : 'secondary'}>{l.statut_livrable || 'Planifié'}</Badge>
              </span>
            </li>
          ))}
        </ul>
      )}
    </Bloc>
  );
}

function CoutsWidget() {
  const { ressources, projet } = useProjet();
  const ds = ressources.reduce((s, r) => s + (r.quantite ?? 1) * (r.cout_unitaire || 0), 0);
  const revient = ds * (1 + (projet.taux_frais ?? 0) / 100 + (projet.taux_majorations ?? 0) / 100);
  const vente = revient * (1 + (projet.taux_marge_aleas ?? 0) / 100);
  return (
    <Bloc titre="Coûts du projet">
      <div className="space-y-2 text-sm">
        <div className="flex justify-between"><span className="text-slate-600">Déboursé sec</span><span className="font-medium">{fmtMontant(ds)}</span></div>
        <div className="flex justify-between"><span className="text-slate-600">Coût de revient</span><span className="font-medium">{fmtMontant(revient)}</span></div>
        <div className="flex justify-between rounded-md bg-green-50 px-2 py-1"><span className="font-semibold text-green-800">Coût de vente</span><span className="font-bold text-green-700">{fmtMontant(vente)}</span></div>
      </div>
    </Bloc>
  );
}

function RisquesWidget() {
  const { risques } = useProjet();
  const ouverts = risques
    .filter((r) => r.statut_risque !== 'Clôturé')
    .sort((a, b) => (b.score_risque ?? 0) - (a.score_risque ?? 0));
  return (
    <Bloc titre="Risques ouverts">
      {ouverts.length === 0 ? <Vide texte="Aucun risque ouvert." /> : (
        <ul className="divide-y divide-gray-100 text-sm">
          {ouverts.slice(0, 6).map((r) => (
            <li key={r.id_risque} className="flex items-center justify-between gap-2 py-1.5">
              <span className="min-w-0 truncate text-slate-800">{r.description_risque}</span>
              <Badge size="sm" variant={(r.score_risque ?? 0) >= 15 ? 'danger' : (r.score_risque ?? 0) >= 8 ? 'warning' : 'secondary'}>
                {r.probabilite} / {r.impact}
              </Badge>
            </li>
          ))}
        </ul>
      )}
    </Bloc>
  );
}

function RetardsWidget() {
  const { activites } = useProjet();
  const jour = aujourdhui();
  const retards = activites.filter((a) => a.statut_activite !== 'Terminé' && a.date_fin_prevue && a.date_fin_prevue < jour);
  return (
    <Bloc titre="Activités en retard">
      {retards.length === 0 ? <Vide texte="Aucune activité en retard." /> : (
        <ul className="divide-y divide-gray-100 text-sm">
          {retards.slice(0, 8).map((a) => (
            <li key={a.id_activites} className="flex items-center justify-between gap-2 py-1.5">
              <span className="min-w-0 truncate text-slate-800"><span className="font-mono text-slate-500">{a.code_activite}</span> {a.nom_activite}</span>
              <span className="shrink-0 text-xs font-medium text-red-600">fin {fmtDate(a.date_fin_prevue)}</span>
            </li>
          ))}
        </ul>
      )}
    </Bloc>
  );
}

function ActivitesEnCoursWidget() {
  const { activites } = useProjet();
  const enCours = activites.filter((a) => a.statut_activite === 'En cours');
  return (
    <Bloc titre="Activités en cours">
      {enCours.length === 0 ? <Vide texte="Aucune activité en cours." /> : (
        <ul className="space-y-2 text-sm">
          {enCours.slice(0, 8).map((a) => (
            <li key={a.id_activites}>
              <div className="flex justify-between gap-2"><span className="truncate text-slate-800">{a.nom_activite}</span><span className="text-xs text-slate-500">{a.progression ?? 0}%</span></div>
              <div className="mt-1 h-1.5 rounded-full bg-gray-100"><div className="h-1.5 rounded-full bg-[#1e3a5f]" style={{ width: `${Math.min(100, a.progression ?? 0)}%` }} /></div>
            </li>
          ))}
        </ul>
      )}
    </Bloc>
  );
}

function ResumeWidget() {
  const { wbs, activites, livrables, risques, ressources } = useProjet();
  const lignes: [string, number][] = [
    ['Lots WBS', wbs.length], ['Activités', activites.length], ['Livrables', livrables.length],
    ['Risques', risques.length], ['Ressources', ressources.length]
  ];
  return (
    <Bloc titre="Résumé du projet">
      <div className="space-y-1.5 text-sm">
        {lignes.map(([label, n]) => (
          <div key={label} className="flex justify-between"><span className="text-slate-600">{label}</span><span className="font-medium">{n}</span></div>
        ))}
      </div>
    </Bloc>
  );
}

function SyntheseWidget() {
  const { projetId } = useProjet();
  return <SyntheseSousProjets projetId={projetId} />;
}

// ---------------------------------------------------------------------------
// Catalogue + sélections par défaut
// ---------------------------------------------------------------------------

export interface WidgetDef {
  cle: string;
  libelle: string;
  /** Occupe toute la largeur de la grille. */
  large?: boolean;
  Composant: () => ReactNode;
}

export const WIDGETS: WidgetDef[] = [
  { cle: 'infos_projet', libelle: 'Informations du projet', large: true, Composant: InfosProjet },
  { cle: 'kpi_taches', libelle: 'Indicateurs des activités', large: true, Composant: KpiTaches },
  { cle: 'alertes', libelle: 'Alertes & informations', Composant: Alertes },
  { cle: 'charte', libelle: 'Charte du projet', Composant: CharteWidget },
  { cle: 'parties_prenantes', libelle: 'Parties prenantes', Composant: PartiesPrenantesWidget },
  { cle: 'livrables', libelle: 'Livrables', Composant: LivrablesWidget },
  { cle: 'couts', libelle: 'Coûts du projet', Composant: CoutsWidget },
  { cle: 'risques', libelle: 'Risques ouverts', Composant: RisquesWidget },
  { cle: 'retards', libelle: 'Activités en retard', Composant: RetardsWidget },
  { cle: 'activites_en_cours', libelle: 'Activités en cours', Composant: ActivitesEnCoursWidget },
  { cle: 'resume', libelle: 'Résumé du projet', Composant: ResumeWidget },
  { cle: 'synthese_sous_projets', libelle: 'Synthèse des sous-projets', large: true, Composant: SyntheseWidget }
];

export const WIDGETS_PAR_DEFAUT: Record<string, string[]> = {
  Demarrage: ['infos_projet', 'charte', 'parties_prenantes', 'livrables', 'alertes'],
  Planification: ['infos_projet', 'kpi_taches', 'couts', 'risques', 'resume', 'alertes'],
  Execution: ['infos_projet', 'kpi_taches', 'activites_en_cours', 'retards', 'couts', 'alertes'],
  Surveillance: ['infos_projet', 'kpi_taches', 'retards', 'risques', 'couts', 'alertes', 'synthese_sous_projets'],
  Cloture: ['infos_projet', 'kpi_taches', 'livrables', 'synthese_sous_projets', 'alertes']
};
