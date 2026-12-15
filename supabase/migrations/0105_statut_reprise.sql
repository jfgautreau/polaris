-- 0105 : une personne qui revient est « À venir » jusqu'à son prochain contrat (2026-12-15).
--
-- Avant : arrivée = PREMIER contrat ; une intérimaire déjà venue en juillet, sans
-- contrat aujourd'hui et reprise le 28/12, restait « Active » (masquée du
-- Planning les jours sans contrat) et n'apparaissait pas dans « À venir ».
--
-- Décision utilisateur : sans contrat aujourd'hui, avec un contrat à venir →
-- « À venir » (bascule « Active » au début de ce contrat, au prochain
-- rafraîchissement des statuts). Un écart de 3 jours au plus entre deux
-- contrats (fin vendredi, reprise lundi) ne compte pas : la personne reste
-- « Active ». Miroir applicatif : `dateReprise` (src/lib/personne-statut.ts).
--
-- Seule `personne_statut_calcule` change : le trigger de contrat_periode (0050)
-- et `rafraichir_statuts_personnes` l'appellent déjà. Le trigger 0078 (départ
-- → poste fixe libéré) ne concerne que PARTI : un « À venir » garde son poste fixe.

create or replace function public.personne_statut_calcule(p_personne uuid)
returns text
language sql stable security invoker
set search_path = public
as $$
  with c as (
    select date_debut, date_fin
      from public.contrat_periode
     where personne_id = p_personne
       and date_debut is not null
  ),
  base as (
    select public.statut_calcule(a.arrivee, a.depart) as s
      from public.personne_arrivee_depart(p_personne) a
  ),
  reprise as (
    select
      (select min(date_debut) from c where date_debut > current_date) as prochain,
      (select max(date_fin) from c where date_fin < current_date)     as derniere_fin,
      exists (select 1 from c
               where date_debut <= current_date
                 and (date_fin is null or date_fin >= current_date)) as couvert
  )
  select case
    when b.s is distinct from 'ACTIF' then b.s
    when r.couvert then 'ACTIF'
    when r.prochain is null then 'ACTIF'
    when r.derniere_fin is not null and r.prochain <= r.derniere_fin + 4 then 'ACTIF'
    else 'A_VENIR'
  end
  from base b, reprise r
$$;

-- Recalcul immédiat du cache (seules les lignes qui changent sont écrites).
update public.personne p
   set statut = public.personne_statut_calcule(p.id)
 where p.statut is distinct from public.personne_statut_calcule(p.id);

-- =====================================================================
-- FIN 0105
-- =====================================================================
