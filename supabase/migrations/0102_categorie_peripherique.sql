-- 0102 : quatrième catégorie de poste, « périphérique ».
--
-- `poste.categorie` (0021) ne connaissait que manager / conducteur / operateur :
-- les postes autour des lignes (périphériques) étaient rangés en « opérateur ».
-- On les sépare (2026-12-11) pour que « opérateur » regroupe exactement les
-- opérateurs de ligne et du CDT — population comptée contre l'objectif
-- opérateurs saisi par la production à l'Ordonnancement (0103).
--
-- Aucune donnée modifiée : les postes périphériques sont reclassés à la main
-- au Référentiel. Les bilans (Planning, Feuille de route, Polyvalence, Assez de
-- compétences ?, GPEC) affichent la nouvelle catégorie à part entière.

do $$
declare
  c record;
begin
  -- La contrainte de 0021 est anonyme (nom généré) : on retire toute contrainte
  -- CHECK de `poste` qui porte sur `categorie`.
  for c in
    select con.conname
    from pg_constraint con
    where con.conrelid = 'public.poste'::regclass
      and con.contype = 'c'
      and pg_get_constraintdef(con.oid) ilike '%categorie%'
  loop
    execute format('alter table public.poste drop constraint %I', c.conname);
  end loop;
end
$$;

alter table public.poste
  add constraint poste_categorie_check
  check (categorie in ('manager', 'conducteur', 'peripherique', 'operateur'));
