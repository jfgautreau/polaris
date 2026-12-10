-- 0100 : formation sur poste (« Formation atelier »).
--
-- Besoin (2026-12-10) : un motif de formation dont la pendule du Planning
-- propose la liste des postes. La personne en formation apparaît alors dans la
-- tuile de ce poste au Placement et sur sa ligne de l'Affichage par poste,
-- marquée « formation », SANS compter dans l'effectif présent du poste.
--
-- 1. motif_absence.formation_poste : case « Formation sur poste » de Param. RH.
--    Défaut false : aucun motif existant ne change de comportement.
-- 2. horaire_exception.poste_id : poste choisi dans la pendule pour ce jour.
--    NULL = pas de poste (cas général). Poste supprimé => NULL (la pendule garde
--    son horaire et son commentaire).
-- 3. Filet multi-site (0092) : le trigger verifier_site_fk de horaire_exception
--    est recréé pour couvrir la nouvelle référence vers poste.
--
-- Colonnes ajoutées à des tables existantes : droits et RLS inchangés.

alter table public.motif_absence
  add column if not exists formation_poste boolean not null default false;

alter table public.horaire_exception
  add column if not exists poste_id uuid references public.poste (id) on delete set null;

create index if not exists horaire_exception_poste_idx
  on public.horaire_exception (poste_id)
  where poste_id is not null;

-- Rejoue le bloc de 0092, borné à horaire_exception.
do $$
declare
  r record;
begin
  for r in
    select cl.relname as tname,
           string_agg(
             format('%L, %L, %L, %L', a.attname, rcl.relname, ra.attname, format_type(ra.atttypid, ra.atttypmod)),
             ', ' order by c.conname
           ) as args
    from pg_constraint c
    join pg_class cl      on cl.oid = c.conrelid
    join pg_namespace n   on n.oid = cl.relnamespace and n.nspname = 'public'
    join pg_class rcl     on rcl.oid = c.confrelid
    join pg_namespace rn  on rn.oid = rcl.relnamespace and rn.nspname = 'public'
    join pg_attribute a   on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    join pg_attribute ra  on ra.attrelid = c.confrelid and ra.attnum = c.confkey[1]
    where c.contype = 'f'
      and cl.relname = 'horaire_exception'
      and array_length(c.conkey, 1) = 1
      and rcl.relname not in ('site', 'app_user')
      and a.attname <> 'site_id'
      and exists (select 1 from pg_attribute s
                  where s.attrelid = c.conrelid and s.attname = 'site_id' and not s.attisdropped)
      and exists (select 1 from pg_attribute s
                  where s.attrelid = c.confrelid and s.attname = 'site_id' and not s.attisdropped)
    group by cl.relname
  loop
    execute format('drop trigger if exists verifier_site_fk on public.%I', r.tname);
    execute format(
      'create trigger verifier_site_fk before insert or update on public.%I '
      'for each row execute function public.verifier_site_fk(%s)',
      r.tname, r.args);
    raise notice 'verifier_site_fk sur % : %', r.tname, r.args;
  end loop;
end $$;
