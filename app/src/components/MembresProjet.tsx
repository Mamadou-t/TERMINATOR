import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { Button, Icon, InputText, Modal, ModalFooter } from './index';
import { useAuth } from '../context/AuthContext';
import { useConfirm } from '../hooks/useConfirm';
import { useNotification } from '../hooks/useNotification';
import { formatApiError } from '../lib/api';
import {
  ROLE_CHEF,
  ROLE_COLLABORATEUR,
  ajouterMembre,
  changerRoleMembre,
  estEnLigne,
  listerMembres,
  retirerMembre,
  type MembreProjet
} from '../services/membresApi';

/** Rafraîchissement de la liste (présence) : aligné sur le heartbeat. */
const POLL_MS = 20_000;

const initiales = (m: MembreProjet) =>
  `${m.utilisateur_detail?.prenom?.[0] ?? ''}${m.utilisateur_detail?.nom?.[0] ?? ''}`.toUpperCase() || '?';
const nomComplet = (m: MembreProjet) => `${m.utilisateur_detail.prenom} ${m.utilisateur_detail.nom}`.trim();

/**
 * #4 : membres du projet (comptes ayant accès), en bas de la sidebar, avec un
 * point vert lumineux devant ceux connectés. Seul un chef de projet gère les
 * membres ; un collaborateur peut quitter le projet.
 */
export function MembresProjet({ projetId }: { projetId: string }) {
  const navigate = useNavigate();
  const { utilisateur } = useAuth();
  const { confirm, ConfirmDialog } = useConfirm();
  const { notifySuccess, notifyError, NotificationToast } = useNotification();

  const [membres, setMembres] = useState<MembreProjet[]>([]);
  const [charge, setCharge] = useState(false);
  const [maintenant, setMaintenant] = useState(() => Date.now());
  const [modalOuverte, setModalOuverte] = useState(false);
  const [email, setEmail] = useState('');
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);

  const charger = useCallback(async () => {
    try {
      setMembres(await listerMembres(projetId));
      setMaintenant(Date.now());
    } catch {
      // Silencieux : la présence n'est qu'un indicateur, on réessaiera au prochain cycle.
    } finally {
      setCharge(true);
    }
  }, [projetId]);

  useEffect(() => {
    setCharge(false);
    setMembres([]);
    void charger();
    const timer = window.setInterval(() => { void charger(); }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [charger]);

  const moi = membres.find((m) => m.utilisateur === utilisateur?.id);
  const jeSuisChef = moi?.role === ROLE_CHEF;

  // Connectés d'abord, puis chefs, puis ordre alphabétique.
  const tries = useMemo(() => [...membres].sort((a, b) => {
    const enLigne = Number(estEnLigne(b, maintenant)) - Number(estEnLigne(a, maintenant));
    if (enLigne !== 0) return enLigne;
    const chef = Number(b.role === ROLE_CHEF) - Number(a.role === ROLE_CHEF);
    if (chef !== 0) return chef;
    return (a.utilisateur_detail?.prenom ?? '').localeCompare(b.utilisateur_detail?.prenom ?? '');
  }), [membres, maintenant]);

  const nbEnLigne = tries.filter((m) => estEnLigne(m, maintenant)).length;

  const ouvrirAjout = () => { setEmail(''); setErreur(null); setModalOuverte(true); };

  const valider = async () => {
    if (!email.trim()) { setErreur("Saisissez l'email du compte à ajouter."); return; }
    setEnCours(true);
    setErreur(null);
    try {
      const membre = await ajouterMembre(projetId, email.trim());
      setModalOuverte(false);
      notifySuccess(`${nomComplet(membre)} a été ajouté(e) au projet.`);
      await charger();
    } catch (err) {
      setErreur(formatApiError(err));
    } finally {
      setEnCours(false);
    }
  };

  const retirer = async (m: MembreProjet) => {
    const estMoi = m.utilisateur === utilisateur?.id;
    const ok = await confirm(estMoi
      ? { title: 'Quitter le projet', message: "Quitter ce projet ? Vous n'y aurez plus accès, sauf si un chef de projet vous rajoute.", confirmLabel: 'Quitter' }
      : { title: 'Retirer un membre', message: `Retirer ${nomComplet(m)} du projet ? Cette personne n'y aura plus accès.`, confirmLabel: 'Retirer' });
    if (!ok) return;
    try {
      await retirerMembre(m.id);
      if (estMoi) {
        navigate('/');
        return;
      }
      setMembres((prev) => prev.filter((x) => x.id !== m.id));
    } catch (err) {
      notifyError(formatApiError(err));
    }
  };

  const basculerRole = async (m: MembreProjet) => {
    const role = m.role === ROLE_CHEF ? ROLE_COLLABORATEUR : ROLE_CHEF;
    try {
      const maj = await changerRoleMembre(m.id, role);
      setMembres((prev) => prev.map((x) => (x.id === m.id ? maj : x)));
      notifySuccess(`${nomComplet(m)} est maintenant ${role.toLowerCase()}.`);
    } catch (err) {
      notifyError(formatApiError(err));
    }
  };

  return (
    <div className="border-t border-t-[#ffffff17] pl-3 pr-2 pt-3 pb-2">
      {NotificationToast}
      <div className="mb-2 flex items-center justify-between">
        <div>
          <p className="text-xs font-medium tracking-wide text-[#ffffff61]">MEMBRES DU PROJET</p>
          {moi && <p className="text-[10px] text-[#ffffff50]">{nbEnLigne} en ligne · {tries.length} au total</p>}
        </div>
        {jeSuisChef && (
          <button
            type="button"
            onClick={ouvrirAjout}
            title="Ajouter un membre"
            className="rounded-md p-1 text-[#ffffffaa] hover:bg-[#ffffff10] hover:text-white"
          >
            <Icon name="user-plus" size="sm" />
          </button>
        )}
      </div>

      {charge && !moi ? (
        <p className="px-2 py-1 text-xs text-[#ffffff60]">
          Lecture seule : vous n'êtes pas membre de ce dossier/projet.
        </p>
      ) : (
        <ul className="max-h-40 space-y-0.5 overflow-y-auto">
          {tries.map((m) => {
            const enLigne = estEnLigne(m, maintenant);
            const estMoi = m.utilisateur === utilisateur?.id;
            const estChef = m.role === ROLE_CHEF;
            return (
              <li key={m.id} className="group flex items-center gap-2 rounded-md px-2 py-1 hover:bg-[#ffffff10]">
                <span className="relative flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#ffffff20] text-[10px] font-semibold text-white">
                  {initiales(m)}
                  <span
                    title={enLigne ? 'Connecté' : 'Hors ligne'}
                    className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-[#1e3a5f] ${
                      enLigne ? 'bg-green-400 shadow-[0_0_6px_2px_rgba(74,222,128,0.75)]' : 'bg-gray-400'
                    }`}
                  />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs text-white">
                    {nomComplet(m)}
                    {estMoi && <span className="text-[#ffffff61]"> (vous)</span>}
                  </p>
                  <p className={`truncate text-[10px] ${estChef ? 'text-amber-300' : 'text-[#ffffff50]'}`}>{m.role || ROLE_COLLABORATEUR}</p>
                </div>
                <div className="hidden shrink-0 items-center gap-0.5 group-hover:flex">
                  {jeSuisChef && !estMoi && (
                    <button
                      type="button"
                      onClick={() => { void basculerRole(m); }}
                      title={estChef ? 'Repasser collaborateur' : 'Nommer chef de projet'}
                      className="rounded p-0.5 text-amber-300 hover:bg-[#ffffff20]"
                    >
                      <Icon name={estChef ? 'star-filled' : 'star'} size="xs" />
                    </button>
                  )}
                  {(jeSuisChef || estMoi) && (
                    <button
                      type="button"
                      onClick={() => { void retirer(m); }}
                      title={estMoi ? 'Quitter le projet' : 'Retirer du projet'}
                      className="rounded p-0.5 text-red-300 hover:bg-[#ffffff20]"
                    >
                      <Icon name="x" size="xs" />
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <Modal isOpen={modalOuverte} onClose={() => setModalOuverte(false)} title="Ajouter un membre" size="sm">
        <div className="space-y-3">
          <p className="text-sm text-slate-600">
            Saisissez l'email d'un compte Terminator existant. La personne aura accès à <strong>ce projet uniquement</strong> (pas aux autres projets d'un même dossier).
          </p>
          <InputText
            type="email"
            label="Email"
            placeholder="collegue@exemple.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') void valider(); }}
            error={erreur ?? undefined}
            fullWidth
          />
        </div>
        <ModalFooter>
          <Button variant="secondary" onClick={() => setModalOuverte(false)}>Annuler</Button>
          <Button variant="primary" onClick={() => { void valider(); }} loading={enCours}>Ajouter</Button>
        </ModalFooter>
      </Modal>

      {ConfirmDialog}
    </div>
  );
}
