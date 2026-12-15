import { getServerClient } from "@/lib/supabase-server";
import AppHeader from "@/components/AppHeader";
import { requireModule, canWrite } from "@/lib/permissions";
import { fetchAll } from "@/lib/fetch-all";
import { getEquipesC, getMotifsC } from "@/lib/refdata";
import { grouperAbsences, type JourAbsence } from "@/lib/absences-periodes";
import { isoDate, addDays } from "@/lib/week";
import AbsencesEditor, { MOTIF_TP, type PeriodeVue } from "./AbsencesEditor";

type Personne = { id: string; nom: string; prenom: string; atelier_id: string | null; equipe_id: string | null; type_contrat: string | null };
type Motif = { id: string; code_court: string; libelle: string; couleur: string; couleur_texte?: string | null };
type Atelier = { id: string; nom: string };

// Écran « Absences spécifiques » (menu Planning). Comme la modale Personnel, la
// liste est reconstruite à partir des JOURS d'absence (placement.motif_absence_id),
// et non de la seule table `absence` : la quasi-totalité des absences est posée
// jour par jour au planning sans période déclarée. On les regroupe en périodes
// (grouperAbsences) pour TOUT l'effectif.
//
// `?atelier=<id>` et `?search=<texte>` : filtres transmis depuis le Planning
// (bouton « 🤒 »). Servent de valeurs initiales aux filtres client de l'éditeur
// et sont renvoyés au Planning via le lien de retour, pour que le contexte de
// travail (recherche par nom, atelier filtré) soit préservé à l'aller-retour.
export default async function AbsencesSpecifiquesPage({
  searchParams,
}: {
  searchParams: Promise<{ atelier?: string; search?: string; motif?: string; equipe?: string; contrat?: string; historique?: string }>;
}) {
  const { profile, perms } = await requireModule("absences", "read");
  const canEdit = canWrite(perms, "absences");
  const sp = await searchParams;
  const atelierInit = sp.atelier ?? "";
  const searchInit = sp.search ?? "";
  // Motifs filtrés (?motif=id1,id2), revalidés côté client contre la liste.
  const motifInit = (sp.motif ?? "").split(",").filter(Boolean);
  const equipeInit = sp.equipe ?? "";
  // Type de contrat (?contrat=<code>) : reflet du contrat sur la fiche (personne.type_contrat).
  const contratInit = sp.contrat ?? "";
  // Historique (2026-10-16, journaux Supabase : ~24 000 jours relus à chaque
  // ouverture, 24 appels). Par défaut, seules les périodes qui se terminent
  // depuis moins de 12 mois (ou à venir) ; `?historique=tout` charge tout.
  const toutHistorique = sp.historique === "tout";
  const d = new Date();
  d.setMonth(d.getMonth() - 12);
  const limite = toutHistorique ? null : isoDate(d);

  const supabase = await getServerClient();
  const [persData, { data: motifData }, { data: ateliersData }, joursRecents, { data: absData }, equipes, { data: contratsData }, joursTp] = await Promise.all([
    // Map des libellés : toutes les personnes (y compris parties) pour ne jamais
    // afficher « ? » sur une absence dont la personne a changé de statut.
    // fetchAll : partis compris, l'effectif approche les 1000 lignes (troncature muette).
    fetchAll<Personne>(() => supabase.from("personne").select("id, nom, prenom, atelier_id, equipe_id, type_contrat").order("nom").order("id").returns<Personne[]>()),
    // Motifs actifs du site, en cache (refdata) : portent aussi la couleur du texte (0099).
    getMotifsC().then((data): { data: Motif[] } => ({ data })),
    supabase.from("atelier").select("id, nom").eq("actif", true).order("ordre_affichage").order("nom").returns<Atelier[]>(),
    // Jours d'absence (depuis la limite, ou tous), dédoublonnés par (personne,
    // jour). fetchAll : la table dépasse 1000 lignes (cf. CLAUDE.md L8).
    fetchAll<JourAbsence & { personne_id: string }>(() => {
      const q = supabase
        .from("placement")
        .select("personne_id, jour, motif_absence_id, absence_id")
        .eq("site_id", profile.siteId)
        .not("motif_absence_id", "is", null);
      return (limite ? q.gte("jour", limite) : q)
        .order("personne_id")
        .order("jour")
        .returns<(JourAbsence & { personne_id: string })[]>();
    }),
    // Commentaires des absences déclarées, indexés par id.
    supabase.from("absence").select("id, commentaire").returns<{ id: string; commentaire: string | null }[]>(),
    getEquipesC(),
    // Types de contrat du site (filtre « Contrat »), même lecture que le Personnel.
    supabase.from("type_contrat").select("code, libelle").eq("actif", true).order("ordre").returns<{ code: string; libelle: string }[]>(),
    // Temps partiels posés (2026-12-15) : jours « TP » du Planning (placement.tp),
    // listés en lecture seule sous le motif MOTIF_TP. Seuls existent ceux des
    // semaines initialisées ou posés à la main (le TP calculé n'est pas en base).
    fetchAll<{ personne_id: string; jour: string }>(() => {
      const q = supabase
        .from("placement")
        .select("personne_id, jour")
        .eq("site_id", profile.siteId)
        .eq("tp", true);
      return (limite ? q.gte("jour", limite) : q)
        .order("personne_id")
        .order("jour")
        .returns<{ personne_id: string; jour: string }[]>();
    }),
  ]);

  // Une absence en cours à la limite (jour posé dans ses premiers jours) a pu
  // commencer avant : on relit le passé de CES seules personnes (liste courte)
  // pour la reconstituer en entier, au lieu de l'afficher coupée à la limite.
  // Marge = écart toléré entre deux jours d'une même période (grouperAbsences).
  let joursAll = joursRecents;
  if (limite) {
    const seuil = isoDate(addDays(new Date(`${limite}T00:00`), 3));
    const aCompleter = [...new Set(joursRecents.filter((j) => j.jour <= seuil).map((j) => j.personne_id))];
    if (aCompleter.length) {
      const anciens = await fetchAll<JourAbsence & { personne_id: string }>(() =>
        supabase
          .from("placement")
          .select("personne_id, jour, motif_absence_id, absence_id")
          .eq("site_id", profile.siteId)
          .not("motif_absence_id", "is", null)
          .lt("jour", limite)
          .in("personne_id", aCompleter)
          .order("personne_id")
          .order("jour")
          .returns<(JourAbsence & { personne_id: string })[]>()
      );
      joursAll = [...anciens, ...joursRecents];
    }
  }

  const personnes = persData;
  const motifs = motifData ?? [];
  const ateliers = ateliersData ?? [];
  const persById = new Map(persData.map((p) => [p.id, p]));
  const commentaires = new Map((absData ?? []).map((a) => [a.id, a.commentaire ?? ""]));

  // Regroupement par personne, puis grouperAbsences sur ses jours.
  const parPersonne = new Map<string, JourAbsence[]>();
  for (const j of joursAll) {
    (parPersonne.get(j.personne_id) ?? parPersonne.set(j.personne_id, []).get(j.personne_id)!).push(j);
  }

  const periodes: PeriodeVue[] = [];
  for (const [pid, jours] of parPersonne) {
    const p = persById.get(pid);
    const label = p ? `${p.nom} ${p.prenom}` : "?";
    for (const per of grouperAbsences(jours)) {
      // Passé relu pour compléter une période : ses autres périodes, terminées
      // avant la limite, ne s'affichent pas.
      if (limite && per.fin < limite) continue;
      periodes.push({
        key: `${pid}:${per.debut}:${per.motif_absence_id ?? "?"}`,
        personne_id: pid,
        label,
        atelier_id: p?.atelier_id ?? null,
        equipe_id: p?.equipe_id ?? null,
        type_contrat: p?.type_contrat ?? null,
        motif_absence_id: per.motif_absence_id ?? "",
        debut: per.debut,
        fin: per.fin,
        jours: per.jours,
        absence_id: per.absence_id,
        commentaire: per.absence_id ? commentaires.get(per.absence_id) ?? "" : "",
        declaree: per.declaree,
      });
    }
  }
  // Temps partiels : même regroupement (jours contigus, week-end enjambé), en
  // lecture seule — aucune absence derrière (absence_id null, non déclarée).
  const tpParPersonne = new Map<string, JourAbsence[]>();
  for (const j of joursTp) {
    (tpParPersonne.get(j.personne_id) ?? tpParPersonne.set(j.personne_id, []).get(j.personne_id)!).push({
      jour: j.jour,
      motif_absence_id: MOTIF_TP,
      absence_id: null,
    });
  }
  for (const [pid, jours] of tpParPersonne) {
    const p = persById.get(pid);
    for (const per of grouperAbsences(jours)) {
      periodes.push({
        key: `${pid}:${per.debut}:${MOTIF_TP}`,
        personne_id: pid,
        label: p ? `${p.nom} ${p.prenom}` : "?",
        atelier_id: p?.atelier_id ?? null,
        equipe_id: p?.equipe_id ?? null,
        type_contrat: p?.type_contrat ?? null,
        motif_absence_id: MOTIF_TP,
        debut: per.debut,
        fin: per.fin,
        jours: per.jours,
        absence_id: null,
        commentaire: "",
        declaree: false,
      });
    }
  }
  // Plus récentes d'abord (sur la date de début).
  periodes.sort((a, b) => b.debut.localeCompare(a.debut) || a.label.localeCompare(b.label));

  return (
    <>
      <AppHeader role={profile.role} active="/absences-specifiques" />
      <div className="container" style={{ maxWidth: 1500 }}>
        <div className="toolbar noprint" style={{ justifyContent: "space-between", alignItems: "center" }}>
          <h1 style={{ margin: 0 }}>Absences spécifiques</h1>
          {/* Retour Planning rendu par l'éditeur (client) pour lire les filtres
              LIVE, pas ceux d'arrivée — cf. AbsencesEditor.tsx. */}
        </div>
        <p className="muted noprint" style={{ marginBottom: 16 }}>
          Les absences de l&apos;effectif, reconstruites à partir des jours posés au planning
          (une période déclarée <strong>ou</strong> des jours saisis un à un). Filtrez par nom,
          service, équipe, type de contrat, motif ou période. Le crayon modifie, la corbeille libère les jours.
          Les <strong>temps partiels</strong> posés au Planning (pastille « Temps partiel ») s&apos;affichent aussi, en lecture seule.
        </p>
        <AbsencesEditor
          personnes={personnes}
          motifs={motifs}
          ateliers={ateliers}
          initial={periodes}
          atelierInit={atelierInit}
          nomInit={searchInit}
          motifInit={motifInit}
          equipes={equipes.map((e) => ({ id: e.id, nom: e.nom }))}
          equipeInit={equipeInit}
          contrats={contratsData ?? []}
          contratInit={contratInit}
          limite={limite}
          canEdit={canEdit}
        />
      </div>
    </>
  );
}
