-- 0104 : une seule initialisation « TP + pré-affectation » par semaine (2026-12-14).
--
-- Problème : relancer le bouton « TP + pré-affectation » du Planning sur une
-- semaine déjà préparée replaçait sur leur poste fixe les titulaires laissés
-- volontairement vides (seules les cases remplies étaient épargnées).
--
-- Décision utilisateur : une semaine initialisée ne peut plus l'être. Le marqueur
-- est porté par `tp_charge` (une ligne par site × semaine), dans une colonne
-- DISTINCTE de la ligne elle-même : la « Pré-affectation du jour » du Placement
-- pose aussi `tp_charge` (TP de la semaine) mais n'initialise pas la semaine,
-- elle ne remplit donc pas `prefill_le`.
--
-- Reprise : les semaines déjà chargées sont considérées comme initialisées
-- (`prefill_le = charge_le`). Une semaine dont seul un jour a été pré-affecté au
-- Placement depuis le 2026-11-27 est donc, elle aussi, verrouillée.
--
-- Aucune table nouvelle : RLS et droits de 0064 inchangés.

alter table public.tp_charge
  add column if not exists prefill_le timestamptz;

update public.tp_charge
   set prefill_le = charge_le
 where prefill_le is null;

notify pgrst, 'reload schema';

-- =====================================================================
-- FIN 0104
-- =====================================================================
