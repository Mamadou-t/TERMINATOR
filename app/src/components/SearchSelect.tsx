import { useEffect, useMemo, useRef, useState } from 'react';
import Icon from './Icon';

export interface SearchOption {
  value: string;
  /** Texte principal affiché (ex. nom de l'activité). */
  label: string;
  /** Préfixe court (ex. code « 1.2 »), aussi utilisé pour la recherche. */
  code?: string;
  /** Ligne secondaire (ex. lot WBS), aussi utilisée pour la recherche. */
  detail?: string;
}

/** Normalise pour une recherche sans accents ni majuscules. */
const normaliser = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

interface SearchSelectProps {
  options: SearchOption[];
  /** Valeur sélectionnée (mode « choix ») ; laisser vide en mode « ajout ». */
  value?: string;
  onChange: (value: string) => void;
  placeholder?: string;
  /** Mode ajout : le champ se vide après chaque choix (ex. ajouter un prédécesseur). */
  resetApresChoix?: boolean;
  /** Option « aucune » affichée en tête (ex. « Tous les lots »). */
  optionVide?: string;
  disabled?: boolean;
  className?: string;
}

/**
 * Liste déroulante avec recherche : on tape quelques lettres du code ou du
 * nom pour filtrer, au lieu de faire défiler toute la liste. Navigation au
 * clavier (↑ ↓ Entrée Échap).
 */
export function SearchSelect({
  options, value, onChange, placeholder = 'Rechercher…', resetApresChoix, optionVide, disabled, className = ''
}: SearchSelectProps) {
  const [ouvert, setOuvert] = useState(false);
  const [saisie, setSaisie] = useState('');
  const [actif, setActif] = useState(0);
  const racine = useRef<HTMLDivElement>(null);
  const liste = useRef<HTMLUListElement>(null);

  const selection = options.find((o) => o.value === value);

  const filtrees = useMemo(() => {
    const q = normaliser(saisie);
    const base = q
      ? options.filter((o) => normaliser(`${o.code ?? ''} ${o.label} ${o.detail ?? ''}`).includes(q))
      : options;
    return optionVide !== undefined && !q ? [{ value: '', label: optionVide } as SearchOption, ...base] : base;
  }, [options, saisie, optionVide]);

  useEffect(() => { setActif(0); }, [saisie, ouvert]);

  useEffect(() => {
    if (!ouvert) return;
    const onDown = (e: MouseEvent) => {
      if (racine.current && !racine.current.contains(e.target as Node)) { setOuvert(false); setSaisie(''); }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [ouvert]);

  useEffect(() => {
    liste.current?.querySelector<HTMLElement>(`[data-index="${actif}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [actif]);

  const choisir = (o: SearchOption) => {
    onChange(o.value);
    setSaisie('');
    setOuvert(false);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOuvert(true); setActif((i) => Math.min(i + 1, filtrees.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActif((i) => Math.max(i - 1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); if (ouvert && filtrees[actif]) choisir(filtrees[actif]); }
    else if (e.key === 'Escape') { setOuvert(false); setSaisie(''); }
  };

  const affichage = ouvert || resetApresChoix
    ? saisie
    : selection ? `${selection.code ? `${selection.code} — ` : ''}${selection.label}` : (optionVide ?? '');

  return (
    <div ref={racine} className={`relative ${className}`}>
      <div className="relative">
        <Icon name="search" size="xs" className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-gray-400" />
        <input
          type="text"
          role="combobox"
          aria-expanded={ouvert}
          disabled={disabled}
          value={affichage}
          placeholder={disabled ? 'Aucun élément disponible' : placeholder}
          onFocus={() => setOuvert(true)}
          onClick={() => setOuvert(true)}
          onChange={(e) => { setSaisie(e.target.value); setOuvert(true); }}
          onKeyDown={onKeyDown}
          className="w-full rounded-md border border-gray-300 bg-white py-1.5 pl-7 pr-7 text-sm outline-none focus:ring-2 focus:ring-[#1e3a5f] disabled:bg-gray-50 disabled:text-gray-400"
        />
        <Icon name="chevron-down" size="xs" className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-gray-400" />
      </div>

      {ouvert && !disabled && (
        <ul
          ref={liste}
          role="listbox"
          className="absolute z-40 mt-1 max-h-64 w-full overflow-y-auto rounded-md border border-gray-200 bg-white py-1 shadow-lg"
        >
          {filtrees.length === 0 ? (
            <li className="px-3 py-2 text-sm text-gray-500">Aucun résultat pour « {saisie} »</li>
          ) : filtrees.map((o, i) => (
            <li
              key={o.value || '__vide__'}
              data-index={i}
              role="option"
              aria-selected={o.value === value}
              onMouseDown={(e) => { e.preventDefault(); choisir(o); }}
              onMouseEnter={() => setActif(i)}
              className={`cursor-pointer px-3 py-1.5 text-sm ${i === actif ? 'bg-blue-50' : ''} ${o.value === value ? 'font-medium text-[#1e3a5f]' : 'text-slate-700'}`}
            >
              <span>
                {o.code && <span className="mr-1.5 font-mono text-xs text-slate-500">{o.code}</span>}
                {o.label}
              </span>
              {o.detail && <span className="block truncate text-xs text-slate-400">{o.detail}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
