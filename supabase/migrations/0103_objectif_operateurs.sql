-- 0103 : objectif d'opérateurs saisi par la production (2026-12-11).
--
-- À l'Ordonnancement, chaque service porte une ligne « Objectif opérateurs » :
-- un nombre par jour × quart tournant (matin / après-midi / nuit). La
-- production y saisit le nombre d'opérateurs dont elle a besoin ; case vide =
-- pas de ligne ici = le besoin reste calculé depuis le Référentiel (effectif
-- des postes de catégorie « opérateur » des lignes ouvertes).
--
-- « Opérateur » = catégorie de poste `operateur` (opérateurs de ligne et CDT ;
-- conducteurs, managers et périphériques — 0102 — à part). Le Planning compte,
-- dans son bilan, les personnes placées sur un poste de cette catégorie contre
-- cet objectif.
--
-- Droit dédié `objectif_operateurs` (matrice des droits, accordé à personne par
-- défaut) : la production reçoit l'Ordonnancement en lecture et ce droit en
-- écriture — elle ne touche pas à l'ouverture des lignes.
--
-- Sécurité : lecture sous RLS bornée au site ; écriture en service_role
-- seulement (route /api/ordonnancement/objectif, garde du droit en écriture).

create table if not exists public.objectif_operateurs (
  id          uuid primary key default gen_random_uuid(),
  site_id     uuid not null references public.site(id) on delete cascade,
  atelier_id  uuid not null references public.atelier(id) on delete cascade,
  jour        date not null,
  quart_code  text not null,
  nombre      integer not null check (nombre between 0 and 999),
  updated_at  timestamptz not null default now(),
  constraint objectif_operateurs_unique unique (atelier_id, jour, quart_code)
);

create index if not exists objectif_operateurs_site_jour_idx
  on public.objectif_operateurs (site_id, jour);

alter table public.objectif_operateurs enable row level security;

drop policy if exists objectif_operateurs_select on public.objectif_operateurs;
create policy objectif_operateurs_select on public.objectif_operateurs
  for select to authenticated
  using (site_id = (select public.current_site_id()));

grant select, insert, update, delete on public.objectif_operateurs to authenticated, service_role;

-- Journal d'audit, comme les autres tables de l'Ordonnancement.
drop trigger if exists audit_objectif_operateurs on public.objectif_operateurs;
create trigger audit_objectif_operateurs after insert or update or delete on public.objectif_operateurs
  for each row execute function public.audit_trigger();

-- Filet multi-site (0092) : objectif_operateurs référence atelier — on rejoue
-- le bloc qui pose `verifier_site_fk` sur toute table à FK site-scopée.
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
  end loop;
end $$;
