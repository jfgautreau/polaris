import Link from "next/link";
import { premiereValeur } from "@/lib/planning-filtres";
import { getServerClient } from "@/lib/supabase-server";
import AppHeader from "@/components/AppHeader";
import PageTitle from "@/components/PageTitle";
import PrintButton from "@/components/PrintButton";
import { requireModule, canRead } from "@/lib/permissions";
import { getModulesMasquesC } from "@/lib/site-modules";
import { getSeuilCompetentC, getAteliersC, getQuartsC, getEquipesC } from "@/lib/refdata";
import { RAPPORTS_BILAN } from "@/lib/bilans-rapports";
import { fetchAll } from "@/lib/fetch-all";
import { chargerValidites, actifLe } from "@/lib/referentiel-validite";
import { isoDate, addDays, monthDays, monthLabel, mondayOf, isoWeekNumber } from "@/lib/week";
import { departsDeLaSemaine, type ContratFin, type DepartSemaine } from "@/lib/fins-contrat";

type Personne = {
  id: string;
  nom: string;
  prenom: string;
  statut: string;
  type_contrat: string;
  date_fin: string | null;
  equipe_id: string | null;
  sexe: string | null;
};
type LigneRow = { id: string; nom: string; poste: { id: string; nom: string; actif: boolean; remplacable: boolean; zone_attente: boolean }[] };
type Mat = { personne_id: string; poste_id: string };

// Semaine passée : départs acquis, en gris (la semaine en cours reste en rouge).
const GRIS = { background: "#e2e8f0", color: "#334155" };
const fmtDate = (d: string | null) => (d ? d.split("-").reverse().join("/") : "—");

export default async function CockpitPage({
  searchParams,
}: {
  searchParams: Promise<{ atelier?: string; quart?: string; equipe?: string }>;
}) {
  const { profile, perms } = await requireModule("bilans", "read");

  // Filtres REPRIS de l'écran d'où l'on vient (report contextuel du menu, cf.
  // MainNav, ou retour depuis un rapport) : service + quart, transmis aux
  // rapports détaillés ; équipe, transmise aux seuls rapports qui la lisent
  // (`equipe` de RAPPORTS_BILAN). Le Cockpit lui-même n'est pas filtré.
  // Bandeau explicite + lien pour ne pas les appliquer : un rapport doit
  // s'ouvrir sur un périmètre que l'on a vu.
  const sp = await searchParams;
  const [ateliersRef, quartsRef, equipesRef] = await Promise.all([getAteliersC(), getQuartsC(), getEquipesC()]);
  const atelierRepris = ateliersRef.find((a) => a.id === premiereValeur(sp.atelier));
  const quartRepris = quartsRef.find((q) => q.code === sp.quart);
  const equipeReprise = sp.equipe ? equipesRef.find((e) => e.id === premiereValeur(sp.equipe)) : undefined;
  const qsRepris = new URLSearchParams();
  if (atelierRepris) qsRepris.set("atelier", atelierRepris.id);
  if (quartRepris) qsRepris.set("quart", quartRepris.code);
  const suffixe = qsRepris.toString() ? `?${qsRepris.toString()}` : "";
  const qsAvecEquipe = new URLSearchParams(qsRepris);
  if (equipeReprise) qsAvecEquipe.set("equipe", equipeReprise.id);
  const suffixeEquipe = qsAvecEquipe.toString() ? `?${qsAvecEquipe.toString()}` : "";
  const filtresRepris = [
    atelierRepris && `Service ${atelierRepris.nom}`,
    quartRepris && `Quart ${quartRepris.libelle}`,
    equipeReprise && `Équipe ${equipeReprise.nom}`,
  ].filter((x): x is string => !!x);

  const today = new Date();
  const todayIso = isoDate(today);
  const in30Iso = isoDate(addDays(today, 30));
  const in60Iso = isoDate(addDays(today, 60));
  const monthIsos = monthDays(today.getFullYear(), today.getMonth()).map((d) => d.iso);
  // Semaines des fins de contrat : passée (S-1) et en cours (S).
  const lundiS = mondayOf(today);
  const semaines = [
    { cle: "passee", titre: "semaine passée", lundi: addDays(lundiS, -7) },
    { cle: "courante", titre: "semaine en cours", lundi: lundiS },
  ].map((s) => ({ ...s, num: isoWeekNumber(s.lundi), debut: isoDate(s.lundi), fin: isoDate(addDays(s.lundi, 6)) }));

  const supabase = await getServerClient();
  // Seuil « compétent » paramétrable par site (0062, repli 2).
  const seuilCompetent = await getSeuilCompetentC();
  const [{ data: persD }, { data: lignesD }, ligneVal, posteVal, matD, plD, { data: eqD }, contratsD] =
    await Promise.all([
      supabase
        .from("personne")
        .select("id, nom, prenom, statut, type_contrat, date_fin, equipe_id, sexe")
        .returns<Personne[]>(),
      supabase.from("ligne").select("id, nom, poste(id, nom, actif, remplacable, zone_attente)").eq("actif", true).returns<LigneRow[]>(),
      chargerValidites(supabase, "ligne"),
      chargerValidites(supabase, "poste"),
      fetchAll<Mat>(() => supabase.from("matrice").select("personne_id, poste_id").gte("niveau_actuel", seuilCompetent).order("id").returns<Mat[]>()),
      fetchAll<{ poste_id: string | null; motif_absence_id: string | null }>(() =>
        supabase
          .from("placement")
          .select("poste_id, motif_absence_id")
          .in("jour", monthIsos)
          .order("id")
          .returns<{ poste_id: string | null; motif_absence_id: string | null }[]>()
      ),
      supabase.from("equipe").select("id, nom").returns<{ id: string; nom: string }[]>(),
      // Contrats finissant depuis le lundi de S-1, ou ouverts : de quoi juger
      // les fins de ces deux semaines ET les contrats qui prennent le relais.
      fetchAll<ContratFin>(() =>
        supabase
          .from("contrat_periode")
          .select("personne_id, type_contrat, date_debut, date_fin, motif_fin")
          .or(`date_fin.is.null,date_fin.gte.${semaines[0].debut}`)
          .order("id")
          .returns<ContratFin[]>()
      ),
    ]);

  const persons = persD ?? [];
  const active = persons.filter((p) => p.statut === "ACTIF");
  const activeIds = new Set(active.map((p) => p.id));
  const effectifActif = active.length;
  const nb = (t: string) => active.filter((p) => p.type_contrat === t).length;
  const interim = nb("INTERIM");
  const cdd = nb("CDD");
  const cdi = nb("CDI");
  const pctInterim = effectifActif ? Math.round((interim / effectifActif) * 100) : 0;

  // Repartition H / F
  const hommes = active.filter((p) => p.sexe === "H").length;
  const femmes = active.filter((p) => p.sexe === "F").length;
  const sexeRens = hommes + femmes;
  const pctH = sexeRens ? Math.round((hommes / sexeRens) * 100) : 0;
  const pctF = sexeRens ? 100 - pctH : 0;
  const sexeNr = effectifActif - sexeRens;

  // Fins de contrat a venir (CDD / interim actifs)
  const finsContrat = active
    .filter((p) => p.type_contrat !== "CDI" && p.date_fin && p.date_fin >= todayIso && p.date_fin <= in60Iso)
    .sort((a, b) => (a.date_fin ?? "").localeCompare(b.date_fin ?? ""));
  const fin30 = finsContrat.filter((p) => (p.date_fin ?? "") <= in30Iso).length;

  // Absences du mois
  const placements = plD;
  const absDays = placements.filter((r) => r.motif_absence_id).length;
  const presentDays = placements.filter((r) => r.poste_id).length;
  const tauxAbs = absDays + presentDays > 0 ? Math.round((absDays / (absDays + presentDays)) * 100) : 0;

  // Postes fragiles : nb de personnes actives competentes (niveau >= seuil) par poste
  // PTNR (non remplaçable) exclus des postes fragiles / sans relève : un seul
  // titulaire par conception n'est pas une fragilité (cf. Compétences critiques).
  // Postes « en attente » (zone_attente) exclus aussi : hors matrice.
  const postes = (lignesD ?? []).filter((l) => actifLe(ligneVal.get(l.id), todayIso)).flatMap((l) =>
    (l.poste ?? []).filter((p) => p.actif && p.remplacable !== false && !p.zone_attente && actifLe(posteVal.get(p.id), todayIso)).map((p) => ({ id: p.id, nom: p.nom, ligne: l.nom }))
  );
  const compByPoste = new Map<string, Set<string>>();
  for (const r of matD) {
    if (!activeIds.has(r.personne_id)) continue;
    (compByPoste.get(r.poste_id) ?? compByPoste.set(r.poste_id, new Set()).get(r.poste_id)!).add(r.personne_id);
  }
  const postesEval = postes.map((p) => ({ ...p, n: compByPoste.get(p.id)?.size ?? 0 }));
  const fragiles = postesEval.filter((p) => p.n <= 1).sort((a, b) => a.n - b.n);
  const sansReleve = postesEval.filter((p) => p.n === 0).length;

  const eqNom = (id: string | null) => (id ? (eqD ?? []).find((e) => e.id === id)?.nom ?? "—" : "—");

  // Fins de contrat de S-1 et S : vrais départs seulement (sans relais).
  const persParId = new Map(persons.map((p) => [p.id, p]));
  const departs = semaines.map((s) => ({
    ...s,
    liste: departsDeLaSemaine(contratsD, s.debut, s.fin).filter((d) => persParId.has(d.personne_id)),
  }));
  const JOURS_COURTS = ["dim", "lun", "mar", "mer", "jeu", "ven", "sam"];
  const jourCourt = (iso: string) => `${JOURS_COURTS[new Date(`${iso}T00:00:00`).getDay()]} ${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
  const libType = (t: string) => (t === "INTERIM" ? "Intérim" : t);
  const detailDepart = (d: DepartSemaine) =>
    [libType(d.type_contrat), eqNom(persParId.get(d.personne_id)?.equipe_id ?? null), d.motif_fin].filter(Boolean).join(" · ");

  // Rapports masqués pour ce site (piloté depuis /platform, même mécanisme que
  // les menus). Une carte masquée disparaît du Cockpit ; sa page redirige.
  const masques = await getModulesMasquesC();
  // Un rapport à droit dédié (GPEC) n’apparaît qu’à qui peut l’ouvrir : les autres
  // gardes (bilans, matrice, habilitations) gardent leur comportement historique.
  const categories = RAPPORTS_BILAN.filter((r) => !masques.has(r.key) && (r.garde !== "gpec" || canRead(perms, r.garde))).map((r) => ({
    href: r.href + (r.equipe ? suffixeEquipe : suffixe),
    ic: r.ic,
    t: r.t,
    d: r.d,
    on: true,
  }));

  return (
    <>
      <AppHeader role={profile.role} active="/bilans" />
      <div className="container" style={{ maxWidth: 1500 }}>
        <div className="report-head">
          <div>
            <PageTitle module="bilans">Cockpit — pilotage d&apos;équipe</PageTitle>
            <div className="sub">Synthèse au {fmtDate(todayIso)} · absences sur {monthLabel(today.getFullYear(), today.getMonth())}</div>
          </div>
          <PrintButton />
        </div>

        {/* KPIs */}
        <div className="kpi-grid">
          <div className="kpi">
            <div className="v">{effectifActif}</div>
            <div className="l">Effectif actif</div>
            <div className="s">{cdi} CDI · {cdd} CDD · {interim} intérim</div>
          </div>
          <div className={`kpi ${pctInterim >= 25 ? "warn" : ""}`}>
            <div className="v">{pctInterim}<small> %</small></div>
            <div className="l">Part d&apos;intérim</div>
            <div className="s">{interim} intérimaire{interim > 1 ? "s" : ""}</div>
          </div>
          <div className="kpi">
            <div className="v">
              <span style={{ color: "#1d4ed8" }}>{hommes}</span>
              <span style={{ color: "var(--muted)", fontSize: 18 }}> / </span>
              <span style={{ color: "#db2777" }}>{femmes}</span>
            </div>
            <div className="l">Hommes / Femmes</div>
            <div className="s">{pctH}% H · {pctF}% F{sexeNr > 0 ? ` · ${sexeNr} n.r.` : ""}</div>
          </div>
          <div className={`kpi ${fin30 > 0 ? "danger" : finsContrat.length > 0 ? "warn" : "ok"}`}>
            <div className="v">{fin30}</div>
            <div className="l">Contrats &lt; 30 j</div>
            <div className="s">{finsContrat.length} sur 60 jours</div>
          </div>
          <div className={`kpi ${tauxAbs >= 10 ? "danger" : tauxAbs >= 5 ? "warn" : "ok"}`}>
            <div className="v">{tauxAbs}<small> %</small></div>
            <div className="l">Taux d&apos;absence (mois)</div>
            <div className="s">{absDays} j d&apos;absence</div>
          </div>
          <div className={`kpi ${fragiles.length > 0 ? "warn" : "ok"}`}>
            <div className="v">{fragiles.length}</div>
            <div className="l">Postes fragiles</div>
            <div className="s">≤ 1 personne compétente</div>
          </div>
          <div className={`kpi ${sansReleve > 0 ? "danger" : "ok"}`}>
            <div className="v">{sansReleve}</div>
            <div className="l">Postes sans relève</div>
            <div className="s">aucune personne compétente</div>
          </div>
        </div>

        {/* Fins de contrat : semaine passée | semaine en cours (vrais départs) */}
        <div className="report-grid2" style={{ marginBottom: 16 }}>
          {departs.map((s) => (
            <div className="card" key={s.cle}>
              <h2 style={{ marginTop: 0, marginBottom: 2, fontSize: 15, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span>Fins de contrat — {s.titre}</span>
                <span className={`rbadge ${s.liste.length === 0 ? "ok" : s.cle === "courante" ? "danger" : ""}`} style={s.liste.length > 0 && s.cle !== "courante" ? GRIS : undefined}>{s.liste.length}</span>
              </h2>
              <div className="muted" style={{ fontSize: 12, marginBottom: 8 }}>
                S{s.num} · lundi {fmtDate(s.debut)} → dimanche {fmtDate(s.fin)}
              </div>
              {s.liste.length === 0 ? (
                <p className="muted">Aucun départ cette semaine.</p>
              ) : (
                <table>
                  <tbody>
                    {s.liste.map((d) => {
                      const p = persParId.get(d.personne_id)!;
                      return (
                        <tr key={d.personne_id}>
                          <td>{p.nom} {p.prenom}</td>
                          <td className="muted">{detailDepart(d)}</td>
                          <td style={{ textAlign: "right" }}>
                            <span className={`rbadge ${s.cle === "courante" ? "danger" : ""}`} style={s.cle === "courante" ? undefined : GRIS}>{jourCourt(d.date_fin)}</span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          ))}
        </div>
        <div style={{ marginBottom: 24 }}>
          <div className="card">
            <h2 style={{ marginTop: 0, fontSize: 15 }}>Postes fragiles</h2>
            {fragiles.length === 0 ? (
              <p className="muted">Aucun poste fragile : chaque poste a au moins 2 personnes compétentes.</p>
            ) : (
              <table>
                <tbody>
                  {fragiles.slice(0, 8).map((p) => (
                    <tr key={p.id}>
                      <td>{p.nom}</td>
                      <td className="muted">{p.ligne}</td>
                      <td style={{ textAlign: "right" }}>
                        <span className={`rbadge ${p.n === 0 ? "danger" : "warn"}`}>
                          {p.n === 0 ? "aucune relève" : "1 personne"}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>

        {/* Navigation par categorie */}
        <div className="report-section">
          <h2>Rapports détaillés</h2>
          {filtresRepris.length > 0 && (
            <div
              className="noprint"
              style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", margin: "0 0 12px", padding: "8px 12px", borderRadius: 8, background: "#fff7ed", border: "1px solid #fdba74", fontSize: 13 }}
            >
              <span>
                Filtres repris :{" "}
                {filtresRepris.map((f, i) => (
                  <span key={f}>
                    {i > 0 && " · "}
                    <strong>{f}</strong>
                  </span>
                ))}
                {equipeReprise && <span className="muted"> (équipe : rapports qui la proposent)</span>}
                {" "}— appliqués à l&apos;ouverture des rapports.
              </span>
              <Link href="/bilans" prefetch={false} style={{ marginLeft: "auto", fontWeight: 600 }}>
                ✕ Ne pas appliquer
              </Link>
            </div>
          )}
          <div className="navcards">
            {categories.map((c) => (
              <Link key={c.t} href={c.on ? c.href : "#"} className={`navcard ${c.on ? "" : "disabled"}`}>
                <div className="ic">{c.ic}</div>
                <div className="t">{c.t}{!c.on && " · à venir"}</div>
                <div className="d">{c.d}</div>
              </Link>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}
