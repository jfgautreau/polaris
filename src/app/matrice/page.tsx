import { getServerClient } from "@/lib/supabase-server";
import { correspond, lireListe } from "@/lib/planning-filtres";
import AppHeader from "@/components/AppHeader";
import { requireModule, canWrite } from "@/lib/permissions";
import { getAteliersC, getEquipesC, getNiveauxC, getNbNiveauxC, getSeuilCompetentC, getCouleursNiveauxC, getTypesAgenceC } from "@/lib/refdata";
import { couleursNiveau } from "@/lib/couleurs-niveau";
import { fetchAll } from "@/lib/fetch-all";
import MatricePanel from "./MatricePanel";

type PosteRow = {
  id: string;
  nom: string;
  actif: boolean;
  objectif_polyvalence: number;
  objectif_cible: number;
  ordre_affichage: number;
  niveau_min_requis: number;
  zone_attente: boolean;
};
type LigneRow = { id: string; nom: string; atelier_id: string; ordre_affichage: number; poste: PosteRow[] };
type Atelier = { id: string; nom: string };
type Equipe = { id: string; nom: string };
type Personne = { id: string; nom: string; prenom: string; equipe_id: string | null; atelier_id: string | null; type_contrat: string; statut: string };
type MatriceRow = {
  personne_id: string;
  poste_id: string;
  niveau_actuel: number;
  niveau_cible: number;
};

export default async function MatricePage({
  searchParams,
}: {
  searchParams: Promise<{ atelier?: string; equipe?: string; cond?: string }>;
}) {
  const { profile, perms } = await requireModule("matrice", "read");

  const sp = await searchParams;
  const supabase = await getServerClient();
  // Pas de raccourci « role === admin » : c'est la matrice qui accorde le droit,
  // l'admin l'obtient par elle. canEditMatrice ci-dessous en decoule.
  // Droit "matrice: write" (hors chef) : édition complète. Le chef d'équipe garde
  // uniquement son périmètre (via chefEquipes ci-dessous).
  const canEditMatrice = canWrite(perms, "matrice") && profile.role !== "chef_equipe";

  // Lignes (+ postes) eventuellement filtrees par atelier
  let ligneQ = supabase
    .from("ligne")
    .select("id, nom, atelier_id, ordre_affichage, poste(id, nom, actif, objectif_polyvalence, objectif_cible, ordre_affichage, niveau_min_requis, zone_attente)")
    .eq("actif", true)
    .order("nom");
  // Ctrl+clic (2026-12-11) : plusieurs services possibles (« a,b »).
  const atelierListe = lireListe(sp.atelier);
  if (atelierListe.length) ligneQ = ligneQ.in("atelier_id", atelierListe);

  // Personnes : on charge TOUT l'effectif actif (les filtres équipe/atelier ne
  // sont PAS appliqués en base). Les filtres décident seulement du sous-ensemble
  // affiché PAR DÉFAUT (`displayedIds` plus bas) ; la recherche par nom, côté
  // client, balaie l'effectif complet et retrouve donc quelqu'un hors filtre —
  // ex. taper GAUTREAU (atelier Condi) alors qu'on a filtré sur FAB. Les colonnes
  // (postes) restent, elles, bornées au filtre atelier (cf. ligneQ ci-dessus).
  const persQ = supabase
    .from("personne")
    .select("id, nom, prenom, equipe_id, atelier_id, type_contrat, statut")
    // Actifs + personnes À venir (déjà recrutées, pas encore arrivées) : on veut
    // pouvoir préparer/renseigner leur polyvalence avant l'arrivée.
    .in("statut", ["ACTIF", "A_VENIR"])
    .order("nom");

  // Vague 1 : tout ce qui est independant part en parallele.
  // Donnees de reference (atelier / equipe / niveaux) servies par le cache.
  const [
    ateliers,
    equipesC,
    { data: lignesData },
    { data: persData },
    { data: chefData },
    niveauLibelles,
    nbNiveaux,
    seuilCompetent,
    couleursCustom,
  ] = await Promise.all([
    getAteliersC(),
    getEquipesC(),
    ligneQ.returns<LigneRow[]>(),
    persQ.returns<Personne[]>(),
    canEditMatrice
      ? Promise.resolve({ data: [] as { equipe_id: string }[] })
      : supabase.from("equipe_chef").select("equipe_id").eq("app_user_id", profile.authId).returns<{ equipe_id: string }[]>(),
    getNiveauxC(),
    getNbNiveauxC(),
    getSeuilCompetentC(),
    getCouleursNiveauxC(),
  ]);
  const couleurs = couleursNiveau(couleursCustom);
  const equipes: Equipe[] = equipesC.map((e) => ({ id: e.id, nom: e.nom }));
  const personnes = persData ?? [];
  const chefEquipes = new Set((chefData ?? []).map((r) => r.equipe_id));

  // Ordre du referentiel : lignes puis postes par ordre_affichage (fallback nom).
  const byOrdre = <T extends { ordre_affichage?: number; nom: string }>(a: T, b: T) =>
    (a.ordre_affichage ?? 0) - (b.ordre_affichage ?? 0) || a.nom.localeCompare(b.nom);
  // Services d'abord, dans l'ordre du Référentiel (N° aff. du service, 0085 —
  // getAteliersC les rend déjà triés) ; un service inconnu / inactif passe en fin.
  const rangAtelier = new Map(ateliers.map((a, i) => [a.id, i]));
  const groups = (lignesData ?? [])
    .map((l) => ({
      ligneId: l.id,
      ligneNom: l.nom,
      ligneOrdre: l.ordre_affichage ?? 0,
      atelierRang: rangAtelier.get(l.atelier_id) ?? Number.MAX_SAFE_INTEGER,
      // Postes « en attente » (zone_attente, ex. CDT) exclus : ce sont des zones de
      // répartition du planning, pas des postes où l'on mesure une compétence.
      postes: [...(l.poste ?? [])]
        .filter((p) => p.actif && !p.zone_attente)
        .sort(byOrdre)
        .map((p) => ({
          id: p.id,
          nom: p.nom,
          objectifActuel: p.objectif_polyvalence ?? 0,
          objectifCible: p.objectif_cible ?? 0,
          niveauMin: p.niveau_min_requis ?? 0,
        })),
    }))
    .filter((g) => g.postes.length > 0)
    .sort((a, b) => a.atelierRang - b.atelierRang || a.ligneOrdre - b.ligneOrdre || a.ligneNom.localeCompare(b.ligneNom));

  const posteIds = groups.flatMap((g) => g.postes.map((p) => p.id));

  // Vague 2 (perf P5, 2026-09-28) : les trois lectures de `matrice` et les types
  // d'agence partent ENSEMBLE (elles étaient enchaînées). fetchAll : `matrice`
  // dépasse 1000 lignes (L8).
  //  - niveaux existants : dépend des postes affichés et des personnes ;
  //  - drapeau « sans compétence » — calculé sur TOUS les postes actifs du site,
  //    indépendamment du filtre atelier : une personne peut être toute blanche
  //    dans l'atelier affiché mais compétente ailleurs. On n'alerte que celles qui
  //    n'ont aucun niveau actuel ≥ 1 nulle part. `.gte("niveau_actuel", 1)` exclut
  //    d'office le blanc (0) ET la restriction (−1) ;
  //  - filtre Conducteurs (?cond=1) : au moins une compétence (≥ 1) sur au moins
  //    un poste `categorie = 'conducteur'` actif — critère orthogonal au filtre
  //    atelier (« sait conduire », partout dans l'usine).
  //  Les deux derniers ignorent les postes « en attente » (zone_attente), absents
  //  de la matrice.
  const filtreConducteurs = sp.cond === "1";
  // Plus de liste d'ids de personnes dans l'URL (2026-10-14, journaux Supabase :
  // 326 ids ≈ 13 Ko, répétés à chaque tranche). La RLS borne déjà au site ; on y
  // ajoute `site_id` et on garde en mémoire les seules personnes chargées. Service
  // filtré : jointure poste -> ligne filtrée sur le service (2026-10-16) au lieu de
  // la liste de ses postes (~1,5 Ko d'URL par tranche pour le grand service), ce
  // qui évite toujours de lire toute la matrice du site ; le filtre mémoire sur
  // `posteSet` ne garde ensuite que les postes affichés (actifs, hors attente).
  const persSet = new Set(personnes.map((p) => p.id));
  const posteSet = new Set(posteIds);
  const [m, avecRows, condRows, typesAgence] = await Promise.all([
    posteIds.length && personnes.length
      ? fetchAll<MatriceRow>(() => {
          const q = atelierListe.length
            ? supabase
                .from("matrice")
                .select("personne_id, poste_id, niveau_actuel, niveau_cible, poste!inner(ligne!inner(atelier_id))")
                .eq("site_id", profile.siteId)
                .in("poste.ligne.atelier_id", atelierListe)
            : supabase
                .from("matrice")
                .select("personne_id, poste_id, niveau_actuel, niveau_cible")
                .eq("site_id", profile.siteId);
          return q.order("id").returns<MatriceRow[]>();
        }).then((rows) => rows.filter((r) => persSet.has(r.personne_id) && posteSet.has(r.poste_id)))
      : Promise.resolve([] as MatriceRow[]),
    personnes.length
      ? fetchAll<{ personne_id: string }>(() =>
          supabase
            .from("matrice")
            .select("personne_id, poste!inner(actif, zone_attente)")
            .eq("poste.actif", true)
            .eq("poste.zone_attente", false)
            .gte("niveau_actuel", 1)
            .eq("site_id", profile.siteId)
            .order("id")
            .returns<{ personne_id: string }[]>()
        ).then((rows) => rows.filter((r) => persSet.has(r.personne_id)))
      : Promise.resolve([] as { personne_id: string }[]),
    filtreConducteurs
      ? fetchAll<{ personne_id: string }>(() =>
          supabase
            .from("matrice")
            .select("personne_id, poste!inner(categorie, actif, zone_attente)")
            .eq("poste.categorie", "conducteur")
            .eq("poste.actif", true)
            .eq("poste.zone_attente", false)
            .gte("niveau_actuel", 1)
            .order("id")
            .returns<{ personne_id: string }[]>(),
        )
      : Promise.resolve([] as { personne_id: string }[]),
    getTypesAgenceC(),
  ]);
  const initial: Record<string, { a: number; c: number }> = {};
  for (const r of m) {
    initial[`${r.personne_id}:${r.poste_id}`] = { a: r.niveau_actuel, c: r.niveau_cible };
  }
  const avecCompetence = new Set(avecRows.map((r) => r.personne_id));
  const conducteurIds = new Set(condRows.map((r) => r.personne_id));

  // Sous-ensemble affiché par défaut : les personnes passant les filtres
  // équipe + atelier (+ Conducteurs). La recherche par nom (client) passe outre
  // et balaie tout.
  const displayedIds = personnes
    .filter(
      (p) =>
        correspond(sp.equipe, p.equipe_id) &&
        correspond(sp.atelier, p.atelier_id) &&
        (!filtreConducteurs || conducteurIds.has(p.id)),
    )
    .map((p) => p.id);

  // Contrats pilotés par agence (drapeau avec_agence, 0072) : surlignés en jaune
  // comme l'intérim (intérim + CDI intérimaire…).
  const agenceCodesSet = new Set(typesAgence);

  // Perimetre d'edition (chefEquipes recupere en vague 1)
  const gridPersonnes = personnes.map((p) => ({
    id: p.id,
    label: `${p.nom} ${p.prenom}`,
    interim: agenceCodesSet.has(p.type_contrat),
    avenir: p.statut === "A_VENIR",
    editable: canEditMatrice || (p.equipe_id != null && chefEquipes.has(p.equipe_id)),
    // Alerte réservée aux ACTIFS : une personne « À venir » sans compétence est normale.
    sansCompetence: p.statut === "ACTIF" && !avecCompetence.has(p.id),
  }));

  return (
    <>
      <div className="pagecol">
        <AppHeader role={profile.role} active="/matrice" />

        {/* La grille, elle, s'etale sur toute la largeur de la fenetre. */}
        <MatricePanel
          groups={groups}
          personnes={gridPersonnes}
          displayedIds={displayedIds}
          initial={initial}
          canEditObjectif={canEditMatrice}
          ateliers={ateliers.map((a) => ({ id: a.id, label: a.nom }))}
          equipes={equipes.map((e) => ({ id: e.id, label: e.nom }))}
          atelier={sp.atelier ?? ""}
          equipe={sp.equipe ?? ""}
          niveauLibelles={niveauLibelles}
          nbNiveaux={nbNiveaux}
          seuilCompetent={seuilCompetent}
          couleurs={couleurs}
        />
      </div>
    </>
  );
}
