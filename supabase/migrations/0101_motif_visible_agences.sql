-- 0101 : motif d'absence affiché ou non pour les agences d'intérim.
--
-- Jusqu'ici, le prévisionnel des intérimaires (Bilans > Synthèses : PDF / Excel
-- intérim, par agence) reprenait les motifs DÉMASQUÉS de l'Affichage TV (0098).
-- Les deux usages se séparent (2026-12-11) : « Non Dispo » doit sortir pour les
-- agences sans apparaître sur les écrans TV. Nouvelle colonne de Param. RH,
-- « Agences » : coché = le libellé du motif (+ horaire / commentaire) figure sur
-- le prévisionnel des agences.
--
-- Reprise : un motif déjà démasqué pour l'Affichage reste visible des agences
-- (rien ne change à la sortie tant que les RH ne touchent pas la nouvelle case).
--
-- Colonne ajoutée à une table existante : droits et RLS de motif_absence inchangés.

alter table public.motif_absence
  add column if not exists visible_agences boolean not null default false;

update public.motif_absence
  set visible_agences = true
  where masque_affichage = false;
