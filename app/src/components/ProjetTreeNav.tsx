import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useParams } from 'react-router';
import { Button, Icon, InputText, Modal, ModalFooter } from './index';
import { InputSelect } from './InputSelect';
import { useConfirm } from '../hooks/useConfirm';
import { useNotification } from '../hooks/useNotification';
import { formatApiError } from '../lib/api';
import { listerProjets, creerOuMajProjet, supprimerProjet, dupliquerProjet } from '../services/demarrageApi';
import { buildProjetTree } from '../types/helpers';
import type { Projet } from '../types';

const STATUTS = ['En attente', 'En cours', 'Terminé', 'Suspendu'] as const;

const emptyDraft = { nom_projet: '', code_projet: '', description_projet: '', statut_projet: 'En attente' as string, est_dossier: false };

interface ProjetTreeNavProps {
  activeProjetId?: string;
}

type ActionMenu = 'monter' | 'descendre' | 'modifier' | 'ajouter' | 'dupliquer' | 'supprimer';

function MenuOptions({ refMenu, node, top, left, freres, onAction }: {
  refMenu: React.RefObject<HTMLDivElement | null>;
  node: Projet;
  top: number;
  left: number;
  freres: Projet[];
  onAction: (action: ActionMenu) => void;
}) {
  const idx = freres.findIndex((s) => s.id_projet === node.id_projet);
  const Item = ({ action, icone, label, disabled, danger }: {
    action: ActionMenu; icone: Parameters<typeof Icon>[0]['name']; label: ReactNode; disabled?: boolean; danger?: boolean;
  }) => (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      onClick={() => onAction(action)}
      className={`flex w-full items-center gap-2 rounded-md px-3 py-1.5 text-left text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
        danger ? 'text-red-600 hover:bg-red-50' : 'text-slate-700 hover:bg-gray-100'
      }`}
    >
      <Icon name={icone} size="sm" className={danger ? 'text-red-500' : 'text-slate-500'} />
      {label}
    </button>
  );

  return (
    <div
      ref={refMenu}
      role="menu"
      style={{ top, left }}
      className="fixed z-50 w-56 rounded-lg border border-gray-200 bg-white p-1 shadow-xl"
    >
      <p className="truncate px-3 pt-1 pb-1.5 text-xs font-medium text-slate-400" title={node.nom_projet}>
        {node.est_dossier ? 'Dossier' : 'Projet'} · {node.nom_projet}
      </p>
      <Item action="monter" icone="chevron-up" label="Monter" disabled={idx <= 0} />
      <Item action="descendre" icone="chevron-down" label="Descendre" disabled={idx < 0 || idx >= freres.length - 1} />
      <Item action="modifier" icone="edit" label="Modifier" />
      <Item action="ajouter" icone="plus" label={node.est_dossier ? 'Ajouter dans le dossier' : 'Ajouter un sous-projet'} />
      {!node.est_dossier && <Item action="dupliquer" icone="copy" label="Dupliquer" />}
      <div className="my-1 border-t border-gray-100" />
      <Item action="supprimer" icone="delete" label="Supprimer" danger />
    </div>
  );
}

export function ProjetTreeNav({ activeProjetId }: ProjetTreeNavProps) {
  const navigate = useNavigate();
  // #15 : on reste dans la meme partie (phase/domaine) en changeant de projet.
  const { phase, domaine } = useParams();
  // Un dossier s'ouvre toujours sur sa synthèse (il n'a ni phases ni domaines).
  const goToProjet = (node: Projet) =>
    navigate(!node.est_dossier && phase && domaine
      ? `/projet/${node.id_projet}/${phase}/${domaine}`
      : `/projet/${node.id_projet}/Dashboard`);
  const { confirm, ConfirmDialog } = useConfirm();
  const { notifySuccess, notifyError, NotificationToast } = useNotification();

  const [projets, setProjets] = useState<Projet[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [expandedNodes, setExpandedNodes] = useState<Set<string>>(new Set());

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [parentId, setParentId] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ id?: string } & typeof emptyDraft>(emptyDraft);

  // Menu d'options « ⋮ » : un seul ouvert à la fois, rendu hors de la sidebar
  // (portal) pour ne pas être coupé par son défilement.
  const [menu, setMenu] = useState<{ node: Projet; top: number; left: number } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const ouvrirMenu = (node: Projet, bouton: HTMLElement) => {
    if (menu?.node.id_projet === node.id_projet) { setMenu(null); return; }
    const r = bouton.getBoundingClientRect();
    const largeur = 224;
    const hauteur = 260;
    const left = r.right + 4 + largeur <= window.innerWidth ? r.right + 4 : Math.max(8, r.right - largeur);
    const top = Math.max(8, Math.min(r.top, window.innerHeight - hauteur - 8));
    setMenu({ node, top, left });
  };

  useEffect(() => {
    if (!menu) return;
    const fermer = () => setMenu(null);
    const onMouseDown = (e: MouseEvent) => {
      const cible = e.target as HTMLElement;
      // Le bouton « ⋮ » gère lui-même l'ouverture/fermeture (bascule).
      if (cible.closest('[data-menu-projet]')) return;
      if (menuRef.current && !menuRef.current.contains(cible)) fermer();
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') fermer(); };
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', fermer, true);
    window.addEventListener('resize', fermer);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', fermer, true);
      window.removeEventListener('resize', fermer);
    };
  }, [menu]);

  useEffect(() => {
    let cancelled = false;
    listerProjets()
      .then((rows) => { if (!cancelled) setProjets(rows); })
      .catch((err) => { if (!cancelled) notifyError(formatApiError(err)); })
      .finally(() => { if (!cancelled) setIsLoading(false); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const rootNodes = useMemo(() => buildProjetTree(projets), [projets]);

  const toggleExpanded = (id: string) => {
    setExpandedNodes((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const openAddRoot = () => {
    setParentId(null);
    setDraft(emptyDraft);
    setIsModalOpen(true);
  };

  const openAddChild = (parent: Projet) => {
    setParentId(parent.id_projet);
    setDraft(emptyDraft);
    setIsModalOpen(true);
    setExpandedNodes((prev) => new Set(prev).add(parent.id_projet));
  };

  const openEdit = (node: Projet) => {
    setParentId(node.id_projet_1 || null);
    setDraft({
      id: node.id_projet,
      nom_projet: node.nom_projet,
      code_projet: node.code_projet,
      description_projet: node.description_projet || '',
      statut_projet: node.statut_projet,
      est_dossier: !!node.est_dossier
    });
    setIsModalOpen(true);
  };

  const handleSave = async () => {
    const nom = draft.nom_projet.trim();
    if (!nom) return;

    setIsSaving(true);
    try {
      const existing = draft.id ? projets.find((p) => p.id_projet === draft.id) : undefined;
      const aujourdhui = new Date();
      const finPrevue = new Date(aujourdhui);
      finPrevue.setDate(finPrevue.getDate() + 90);
      const toIso = (date: Date) => date.toISOString().slice(0, 10);

      const payload: Projet = existing
        ? { ...existing, nom_projet: nom, code_projet: draft.code_projet.trim() || existing.code_projet, description_projet: draft.description_projet.trim(), statut_projet: draft.statut_projet, id_projet_1: parentId || undefined }
        : {
            id_projet: '',
            nom_projet: nom,
            code_projet: draft.code_projet.trim() || `PRJ-${Date.now().toString().slice(-6)}`,
            description_projet: draft.description_projet.trim(),
            date_creation: toIso(aujourdhui),
            date_debut_prevue: toIso(aujourdhui),
            date_fin_prevue: toIso(finPrevue),
            statut_projet: draft.statut_projet,
            budget_total: 0,
            id_projet_1: parentId || undefined,
            est_dossier: draft.est_dossier
          };

      const saved = await creerOuMajProjet(payload);
      if (!existing && parentId) {
        // Le parent a pu être converti en dossier par le serveur : on recharge l'arbre.
        setProjets(await listerProjets());
      } else {
        setProjets((prev) => {
          const exists = prev.some((p) => p.id_projet === saved.id_projet);
          return exists ? prev.map((p) => (p.id_projet === saved.id_projet ? saved : p)) : [...prev, saved];
        });
      }
      setIsModalOpen(false);
    } catch (err) {
      notifyError(formatApiError(err));
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async (node: Projet) => {
    const hasChildren = projets.some((p) => p.id_projet_1 === node.id_projet);
    const ok = await confirm({
      message: hasChildren
        ? `Supprimer "${node.nom_projet}" ? Ses sous-projets ne seront pas supprimés : ils deviendront des projets racine.`
        : `Supprimer "${node.nom_projet}" ? Cette action est irréversible.`
    });
    if (!ok) return;

    try {
      await supprimerProjet(node.id_projet);
      setProjets((prev) =>
        prev
          .filter((p) => p.id_projet !== node.id_projet)
          .map((p) => (p.id_projet_1 === node.id_projet ? { ...p, id_projet_1: undefined } : p))
      );
    } catch (err) {
      notifyError(formatApiError(err));
    }
  };

  // #13 : duplication d'un projet et de toutes ses donnees (deep-clone serveur).
  const handleDuplicate = async (node: Projet) => {
    const ok = await confirm({
      title: 'Dupliquer le projet',
      message: `Dupliquer "${node.nom_projet}" et toutes ses données (charte, WBS, activités, coûts, ressources, risques, livrables, parties prenantes) ? Une copie sera créée.`,
      confirmLabel: 'Dupliquer',
      variant: 'primary'
    });
    if (!ok) return;
    try {
      const copie = await dupliquerProjet(node.id_projet);
      const rows = await listerProjets();
      setProjets(rows);
      notifySuccess(`Projet dupliqué : « ${copie.nom_projet} ».`);
    } catch (err) {
      notifyError(formatApiError(err));
    }
  };

  // Monter / descendre un projet dans sa fratrie (borné aux frères : un
  // sous-projet ne peut jamais passer au-dessus de son parent).
  const moveSibling = async (node: Projet, dir: 'up' | 'down') => {
    const siblings = buildProjetTree(projets, node.id_projet_1 || undefined);
    const idx = siblings.findIndex((s) => s.id_projet === node.id_projet);
    const target = dir === 'up' ? idx - 1 : idx + 1;
    if (idx < 0 || target < 0 || target >= siblings.length) return;

    const reordered = [...siblings];
    [reordered[idx], reordered[target]] = [reordered[target], reordered[idx]];
    // Réindexe la fratrie (ordre = position) et persiste les projets modifiés.
    const changed = reordered
      .map((s, i) => ({ s, i }))
      .filter(({ s, i }) => (s.ordre ?? 0) !== i);
    try {
      const saved = await Promise.all(changed.map(({ s, i }) => creerOuMajProjet({ ...s, ordre: i })));
      setProjets((prev) => prev.map((p) => saved.find((sv) => sv.id_projet === p.id_projet) || p));
    } catch (err) {
      notifyError(formatApiError(err));
    }
  };

  const Node = ({ node, level = 0 }: { node: Projet; level?: number }) => {
    const children = buildProjetTree(projets, node.id_projet);
    const hasChildren = children.length > 0;
    const isExpanded = expandedNodes.has(node.id_projet);
    const isActive = activeProjetId === node.id_projet;
    const menuOuvert = menu?.node.id_projet === node.id_projet;

    return (
      <div className="mb-0.5">
        <div
          className={`group flex items-center gap-1.5 px-2 py-1.5 rounded-md cursor-pointer transition-all duration-200 ${
            isActive ? 'bg-[#ffffff20] text-white' : 'text-[#ffffffcc] hover:bg-[#ffffff10] hover:text-white'
          }`}
          onClick={() => goToProjet(node)}
        >
          <div
            className="w-4 h-4 shrink-0 flex items-center justify-center text-xs font-medium text-[#ffffffa0]"
            onClick={(e) => {
              e.stopPropagation();
              if (hasChildren) toggleExpanded(node.id_projet);
            }}
          >
            {hasChildren ? (isExpanded ? '−' : '+') : '·'}
          </div>
          <Icon
            name={node.est_dossier ? (isExpanded ? 'folder-open' : 'folder') : 'file-text'}
            size="xs"
            className={`shrink-0 ${node.est_dossier ? 'text-amber-300' : 'text-[#ffffff80]'}`}
          />
          <span className="flex-1 text-xs truncate min-w-0" title={node.est_dossier ? `Dossier : ${node.nom_projet}` : node.nom_projet}>
            {node.nom_projet}
          </span>
          {/* Options : bouton « ⋮ » (au survol, ou toujours visible sur mobile) */}
          <button
            type="button"
            data-menu-projet
            aria-label={`Options de ${node.nom_projet}`}
            aria-haspopup="menu"
            aria-expanded={menuOuvert}
            title="Options"
            onClick={(e) => { e.stopPropagation(); ouvrirMenu(node, e.currentTarget); }}
            className={`w-5 h-5 shrink-0 rounded flex items-center justify-center hover:bg-[#ffffff20] transition-opacity ${
              menuOuvert ? 'bg-[#ffffff20] opacity-100' : 'opacity-100 lg:opacity-0 lg:group-hover:opacity-100 focus:opacity-100'
            }`}
          >
            <Icon name="more-vertical" size="xs" className="text-[#ffffffcc]" />
          </button>
        </div>

        {hasChildren && isExpanded && (
          <div className="ml-3 border-l border-dashed border-[#ffffff25] pl-2">
            {children.map((child) => (
              <Node key={child.id_projet} node={child} level={level + 1} />
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="pl-3 pt-5 overflow-y-auto flex-1">
      <div className="pb-2 flex items-center justify-between pr-3">
        <p className="text-[2vh] text-[#ffffff61]">PROJETS</p>
        <button
          type="button"
          className="w-5 h-5 rounded flex items-center justify-center hover:bg-[#ffffff15]"
          onClick={openAddRoot}
          title="Ajouter un projet"
        >
          <Icon name="plus" size="xs" className="text-[#ffffffcc]" />
        </button>
      </div>

      <div className="space-y-0.5 pr-2">
        {isLoading ? (
          <p className="text-xs text-[#ffffff61] px-2">Chargement...</p>
        ) : rootNodes.length === 0 ? (
          <p className="text-xs text-[#ffffff61] px-2">Aucun projet. Cliquez sur + pour en créer un.</p>
        ) : (
          rootNodes.map((node) => <Node key={node.id_projet} node={node} />)
        )}
      </div>

      {NotificationToast}

      {menu && createPortal(
        <MenuOptions
          refMenu={menuRef}
          node={menu.node}
          top={menu.top}
          left={menu.left}
          freres={buildProjetTree(projets, menu.node.id_projet_1 || undefined)}
          onAction={(action) => {
            const node = menu.node;
            setMenu(null);
            if (action === 'monter') void moveSibling(node, 'up');
            else if (action === 'descendre') void moveSibling(node, 'down');
            else if (action === 'modifier') openEdit(node);
            else if (action === 'ajouter') openAddChild(node);
            else if (action === 'dupliquer') void handleDuplicate(node);
            else if (action === 'supprimer') void handleDelete(node);
          }}
        />,
        document.body
      )}

      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={draft.id ? (draft.est_dossier ? 'Modifier le dossier' : 'Modifier le projet') : parentId ? 'Ajouter dans ce dossier' : 'Créer'}
        size="md"
      >
        <div className="space-y-4">
          {/* Type : choisi une fois pour toutes à la création */}
          {draft.id ? (
            <p className="text-xs text-slate-500">
              Type : <span className="font-medium text-slate-700">{draft.est_dossier ? 'Dossier' : 'Projet'}</span>
            </p>
          ) : (
            <div>
              <p className="mb-1.5 text-sm font-medium text-slate-700">Type</p>
              <div className="grid grid-cols-2 gap-2">
                {([
                  { valeur: false, titre: 'Projet', texte: 'Charte, planning, coûts, risques… Se gère phase par phase.', icone: 'file-text' },
                  { valeur: true, titre: 'Dossier', texte: 'Regroupe des projets (ou d\'autres dossiers) et en affiche la synthèse.', icone: 'folder' }
                ] as const).map((t) => (
                  <button
                    key={t.titre}
                    type="button"
                    onClick={() => setDraft((d) => ({ ...d, est_dossier: t.valeur }))}
                    className={`rounded-lg border p-3 text-left transition-colors ${
                      draft.est_dossier === t.valeur ? 'border-[#1e3a5f] bg-blue-50' : 'border-gray-200 hover:bg-gray-50'
                    }`}
                  >
                    <span className="flex items-center gap-2 text-sm font-semibold text-slate-800">
                      <Icon name={t.icone} size="sm" /> {t.titre}
                    </span>
                    <span className="mt-1 block text-xs text-slate-500">{t.texte}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
          <InputText
            label={draft.est_dossier ? 'Nom du dossier' : 'Nom du projet'}
            placeholder="Ex. Déploiement ERP"
            value={draft.nom_projet}
            onChange={(e) => setDraft((d) => ({ ...d, nom_projet: e.target.value }))}
            required
          />
          <InputText
            label="Code du projet"
            placeholder="Ex. ERP-2026"
            value={draft.code_projet}
            onChange={(e) => setDraft((d) => ({ ...d, code_projet: e.target.value }))}
          />
          <InputText
            label="Description"
            type="textarea"
            value={draft.description_projet}
            onChange={(e) => setDraft((d) => ({ ...d, description_projet: e.target.value }))}
          />
          <InputSelect
            label="Statut"
            value={draft.statut_projet}
            onChange={(e) => setDraft((d) => ({ ...d, statut_projet: e.target.value }))}
            options={STATUTS.map((statut) => ({ label: statut, value: statut }))}
          />
        </div>
        <ModalFooter>
          <Button variant="secondary" onClick={() => setIsModalOpen(false)}>Annuler</Button>
          <Button variant="primary" onClick={handleSave} loading={isSaving}>{draft.id ? 'Enregistrer' : 'Créer'}</Button>
        </ModalFooter>
      </Modal>

      {ConfirmDialog}
    </div>
  );
}
