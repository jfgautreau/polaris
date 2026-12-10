import { getAdminClient } from "@/lib/supabase-server";
import { getCurrentSite } from "@/lib/current-site";
import { requireModule } from "@/lib/permissions";
import { fetchAll } from "@/lib/fetch-all";
import { getQuartsC, getLignesPostesC, getPosteQuartC, getValiditesC, getTypesAgenceC, getMotifsC, getEquipesC, getRotationRefsC } from "@/lib/refdata";
import { pqDepuisLignes, tourneSurQuart, effectifSurQuart, quartsDuPoste } from "@/lib/poste-quart";
import { rotationForWeek } from "@/lib/rotation";
import { formationsSurPoste, quartDeLEquipe, formationSurQuart } from "@/lib/formation-poste";
import { actifLe, validitesDepuisLignes } from "@/lib/referentiel-validite";
import { quartOuDefaut } from "@/lib/quarts";
import { parseNumeros, libellePlace } from "@/lib/numeros-rotation";
import { attribuerRangees, type Occupant, type Rangee } from "@/lib/planning-par-poste";
import { parseJour, mondayOf, isoWeekNumber, isoDate } from "@/lib/week";
import { semaineDe, joursAffiches, aujourdhuiDans } from "@/lib/affichage-semaine";
import { INTERIM_BG } from "@/lib/interim";
import { filtresRetour } from "@/lib/retour-planning";
import ImpressionAuto from "../impression/ImpressionAuto";

export const dynamic = "force-dynamic";

// « Affichage par poste » (2026-12-04) : impression de la vue Par poste du
// Planning, ouverte depuis le menu Affichage (services cochés + date de référence).
// Pour chaque service coché, UNE feuille A4 paysage par quart (dans l'ordre des
// quarts) : la semaine de la date de référence, lundi → vendredi, samedi /
// dimanche seulement s'ils portent une affectation dans le service ; les lignes
// en blocs, chaque poste avec une rangée par place (même attribution que l'écran,
// `attribuerRangees`), places vides comprises ; nom + prénom, intérim en jaune ;
// en bas, places tenues / besoin. Un quart sans poste qui tourne, ou inactif
// toute la semaine, n'est pas imprimé. Droit « affichage », site du compte.

type PlacementRow = {
  poste_id: string | null;
  jour: string;
  quart_code: string | null;
  personne_id: string;
  numero_rotation: string | null;
  personne: { nom: string; prenom: string; type_contrat: string } | null;
};

// `formations` (0100) : personnes en formation sur ce poste, une rangée chacune,
// jours où elles y sont ; hors places tenues / besoin.
type PosteImprime = { id: string; nom: string; attente: boolean; effectif: number; rangees: Rangee[]; formations: { pid: string; jours: boolean[] }[] };
type LigneImprimee = { id: string; nom: string; postes: PosteImprime[] };
type Feuille = {
  cle: string;
  service: string;
  quart: { libelle: string; couleur: string | null };
  jours: { iso: string; nom: string; num: string; ouvert: boolean }[];
  lignes: LigneImprimee[];
  tenues: number[];
  besoin: number[];
};

const byOrdre = <T extends { ordre_affichage?: number; nom: string }>(a: T, b: T) =>
  (a.ordre_affichage ?? 0) - (b.ordre_affichage ?? 0) || a.nom.localeCompare(b.nom);

export default async function AffichageParPoste({
  searchParams,
}: {
  searchParams: Promise<{ date?: string; atelier?: string | string[]; retour?: string }>;
}) {
  await requireModule("affichage", "read");
  const sp = await searchParams;
  const site = await getCurrentSite();
  // Sans date : la semaine d'aujourd'hui, dans le fuseau du site.
  const pivot = parseJour(sp.date ?? aujourdhuiDans(site.fuseau));
  const lundi = mondayOf(pivot);
  const semaine = semaineDe(pivot);
  const isos = semaine.map((d) => d.iso);
  const admin = getAdminClient();

  const [quarts, lignesRef, pqRows, valL, valP, typesAgence, ateliersR, jqR, placements, motifs, equipes, rotRefs] = await Promise.all([
    getQuartsC(),
    getLignesPostesC(),
    getPosteQuartC(),
    getValiditesC("ligne"),
    getValiditesC("poste"),
    getTypesAgenceC(),
    // MULTI-SITE : service_role, borné au site.
    admin
      .from("atelier")
      .select("id, nom, ordre_affichage")
      .eq("site_id", site.id)
      .eq("actif", true)
      .order("ordre_affichage")
      .order("nom")
      .returns<{ id: string; nom: string; ordre_affichage: number }[]>(),
    admin
      .from("jour_quart")
      .select("jour, quart_code, actif")
      .eq("site_id", site.id)
      .in("jour", isos)
      .returns<{ jour: string; quart_code: string; actif: boolean }[]>(),
    // Placements du site sur la semaine (> 1000 lignes possibles : fetchAll).
    fetchAll<PlacementRow>(() =>
      admin
        .from("placement")
        .select("poste_id, jour, quart_code, personne_id, numero_rotation, personne:personne_id(nom, prenom, type_contrat)")
        .eq("site_id", site.id)
        .in("jour", isos)
        .not("poste_id", "is", null)
        .order("id")
        .returns<PlacementRow[]>()
    ),
    getMotifsC(),
    getEquipesC(),
    getRotationRefsC(),
  ]);

  // Formation sur poste (0100) : case du jour à motif « Formation sur poste » ET
  // pendule désignant un poste. Lectures bornées au site et à la semaine ; la liste
  // de motifs et celle des personnes trouvées restent courtes.
  const motifsFormation = new Set(motifs.filter((m) => m.formation_poste).map((m) => m.id));
  const formationParJour = new Map<string, string>(); // « personne:jour » -> poste
  const persFormation = new Map<string, { nom: string; interim: boolean; equipe_id: string | null }>();
  if (motifsFormation.size) {
    const [absR, excR] = await Promise.all([
      admin
        .from("placement")
        .select("personne_id, jour, motif_absence_id")
        .eq("site_id", site.id)
        .in("jour", isos)
        .in("motif_absence_id", [...motifsFormation])
        .returns<{ personne_id: string; jour: string; motif_absence_id: string | null }[]>(),
      admin
        .from("horaire_exception")
        .select("personne_id, jour, poste_id")
        .eq("site_id", site.id)
        .in("jour", isos)
        .not("poste_id", "is", null)
        .returns<{ personne_id: string; jour: string; poste_id: string | null }[]>(),
    ]);
    if (absR.error) throw new Error(`placement (formations) : ${absR.error.message}`);
    if (excR.error) throw new Error(`horaire_exception : ${excR.error.message}`);
    for (const [k, v] of formationsSurPoste(absR.data ?? [], excR.data ?? [], motifsFormation)) formationParJour.set(k, v);
    const ids = [...new Set([...formationParJour.keys()].map((k) => k.slice(0, k.indexOf(":"))))];
    if (ids.length) {
      const { data, error } = await admin
        .from("personne")
        .select("id, nom, prenom, type_contrat, equipe_id")
        .eq("site_id", site.id)
        .in("id", ids)
        .returns<{ id: string; nom: string; prenom: string; type_contrat: string; equipe_id: string | null }[]>();
      if (error) throw new Error(`personne (formations) : ${error.message}`);
      for (const p of data ?? [])
        persFormation.set(p.id, { nom: `${p.nom} ${p.prenom}`.trim(), interim: typesAgence.includes(p.type_contrat), equipe_id: p.equipe_id });
    }
  }
  const quartsFixes = new Map(equipes.map((e) => [e.id, e.quart_fixe ?? null]));
  const rotSemaine = rotationForWeek(rotRefs, isoDate(lundi));
  const quartCodes = quarts.map((q) => q.code);

  const pq = pqDepuisLignes(pqRows);
  const validL = validitesDepuisLignes(valL);
  const validP = validitesDepuisLignes(valP);
  const agence = new Set(typesAgence);
  const actif = new Set((jqR.data ?? []).filter((r) => r.actif).map((r) => `${r.quart_code}:${r.jour}`));
  const quartsTries = [...quarts].sort((a, b) => (a.ordre ?? 0) - (b.ordre ?? 0));

  // Services cochés : les identifiants venus de l'URL ne servent qu'à FILTRER la
  // liste du site (jamais lus tels quels).
  const choisis = new Set([sp.atelier ?? []].flat().filter(Boolean));
  const ateliers = (ateliersR.data ?? []).filter((a) => choisis.size === 0 || choisis.has(a.id));

  // Noms des personnes placées, et intérim (contrat avec agence).
  const nomDe = new Map<string, { nom: string; interim: boolean }>();
  for (const r of placements)
    if (r.personne && !nomDe.has(r.personne_id))
      nomDe.set(r.personne_id, { nom: `${r.personne.nom} ${r.personne.prenom}`.trim(), interim: agence.has(r.personne.type_contrat) });

  const visibleSemaine = (e: { actif?: boolean | null }, v: { date_ouverture: string | null; date_fermeture: string | null } | undefined) =>
    isos.some((iso) => actifLe({ actif: e.actif, ...(v ?? {}) }, iso));

  const feuilles: Feuille[] = [];
  for (const a of ateliers) {
    const lignes = lignesRef
      .filter((l) => l.atelier_id === a.id && visibleSemaine(l, validL.get(l.id)))
      .map((l) => ({ ...l, poste: l.poste.filter((p) => visibleSemaine(p, validP.get(p.id))).sort(byOrdre) }))
      .filter((l) => l.poste.length > 0)
      .sort(byOrdre);
    const postesIci = new Set(lignes.flatMap((l) => l.poste.map((p) => p.id)));
    if (!postesIci.size) continue;

    // Samedi / dimanche : seulement s'ils portent une affectation dans le service.
    const joursAffectes = new Set(placements.filter((r) => r.poste_id && postesIci.has(r.poste_id)).map((r) => r.jour));
    const jours = joursAffiches(semaine, joursAffectes);

    for (const q of quartsTries) {
      const ouverts = jours.map((d) => actif.has(`${q.code}:${d.iso}`));
      if (!ouverts.some(Boolean)) continue;
      // Occupants par poste et par jour (jour fermé : personne).
      const occ = new Map<string, Occupant[][]>();
      for (const r of placements) {
        if (!r.poste_id || !postesIci.has(r.poste_id)) continue;
        if (quartOuDefaut(r.quart_code, quarts) !== q.code) continue;
        const d = jours.findIndex((j) => j.iso === r.jour);
        if (d < 0 || !ouverts[d]) continue;
        const parJour = occ.get(r.poste_id) ?? occ.set(r.poste_id, jours.map(() => [])).get(r.poste_id)!;
        parJour[d].push({ pid: r.personne_id, numero: r.numero_rotation });
      }
      const tenues = jours.map(() => 0);
      const besoin = jours.map(() => 0);
      const lignesQ: LigneImprimee[] = [];
      for (const l of lignes) {
        const postes: PosteImprime[] = [];
        for (const p of l.poste) {
          if (!tourneSurQuart(pq, p.id, q.code, p.effectif_requis)) continue;
          const effectif = effectifSurQuart(pq, p.id, q.code, p.effectif_requis);
          const rangees = attribuerRangees(
            { effectif, numeros: parseNumeros(p.numero_rotation), attente: p.zone_attente },
            occ.get(p.id) ?? jours.map(() => []),
            jours.length,
          );
          if (!p.zone_attente)
            jours.forEach((_, d) => {
              if (!ouverts[d]) return;
              besoin[d] += effectif;
              tenues[d] += rangees.filter((rg) => !rg.sur && rg.jours[d]).length;
            });
          // Formation sur poste : jours où chaque personne est en formation ici, sur ce quart.
          const cycle = quartsDuPoste(pq, p.id, quartCodes);
          const formations: { pid: string; jours: boolean[] }[] = [];
          for (const [pid, pf] of persFormation) {
            if (!formationSurQuart(q.code, quartDeLEquipe(pf.equipe_id, quartsFixes, rotSemaine), cycle)) continue;
            const js = jours.map((d, i) => ouverts[i] && formationParJour.get(`${pid}:${d.iso}`) === p.id);
            if (js.some(Boolean)) formations.push({ pid, jours: js });
          }
          formations.sort((x, y) => (persFormation.get(x.pid)?.nom ?? "").localeCompare(persFormation.get(y.pid)?.nom ?? ""));
          postes.push({ id: p.id, nom: p.nom, attente: p.zone_attente, effectif, rangees, formations });
        }
        if (postes.length) lignesQ.push({ id: l.id, nom: l.nom, postes });
      }
      if (!lignesQ.length) continue;
      feuilles.push({
        cle: `${a.id}:${q.code}`,
        service: a.nom,
        quart: { libelle: q.libelle, couleur: q.couleur },
        jours: jours.map((d, i) => ({ iso: d.iso, nom: d.nom, num: d.num, ouvert: ouverts[i] })),
        lignes: lignesQ,
        tenues,
        besoin,
      });
    }
  }

  const maintenant = new Date();
  const edition = `Édité le ${maintenant.toLocaleDateString("fr-FR", { timeZone: "Europe/Paris" })} à ${maintenant.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" })}`;
  const titreSemaine = (jours: { num: string }[]) => `Semaine ${isoWeekNumber(lundi)} · du ${jours[0].num} au ${jours[jours.length - 1].num}`;
  const cell = "1px solid #cbd5e1";

  return (
    <div>
      <ImpressionAuto retour={filtresRetour(sp.retour)} />
      <style>{`
        @media print {
          @page { size: A4 landscape; margin: 8mm; }
          .pp-feuille + .pp-feuille { break-before: page; page-break-before: always; }
          .pp-feuille { padding: 0 !important; }
        }
        .pp-feuille { padding: 16px 24px; }
        .pp-feuille table { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: 10px; }
        .pp-feuille th, .pp-feuille td { border: ${cell}; padding: 2px 4px; vertical-align: middle; }
        .pp-feuille thead th { background: #f1f5f9; font-weight: 700; }
        .pp-feuille tbody { break-inside: avoid; page-break-inside: avoid; }
        .pp-feuille td.pp-nom { overflow-wrap: anywhere; }
        .pp-feuille tfoot { display: table-row-group; }
        .pp-feuille * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      `}</style>

      {feuilles.length === 0 ? (
        <p className="muted" style={{ padding: 24 }}>Aucun poste qui tourne cette semaine pour les services choisis.</p>
      ) : (
        feuilles.map((f) => (
          <section key={f.cle} className="pp-feuille">
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginBottom: 6 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <strong style={{ fontSize: 18 }}>{f.service}</strong>
                <span style={{ background: f.quart.couleur ?? "#475569", color: "#fff", fontWeight: 700, fontSize: 13, padding: "2px 10px", borderRadius: 999 }}>
                  {f.quart.libelle}
                </span>
                <span style={{ fontSize: 14, fontWeight: 600 }}>{titreSemaine(f.jours)}</span>
              </div>
              <span style={{ fontSize: 11, color: "#475569" }}>
                {site.nom} · {edition}
              </span>
            </div>
            <table>
              <colgroup>
                <col style={{ width: "16%" }} />
                <col style={{ width: "8%" }} />
                {f.jours.map((d) => <col key={d.iso} />)}
              </colgroup>
              <thead>
                <tr>
                  <th style={{ textAlign: "left" }}>Poste</th>
                  <th>Place</th>
                  {f.jours.map((d) => (
                    <th key={d.iso} style={{ background: d.ouvert ? undefined : "#e2e8f0" }}>
                      {d.nom} {d.num}
                    </th>
                  ))}
                </tr>
              </thead>
              {f.lignes.map((l) => (
                <tbody key={l.id}>
                  <tr>
                    <td colSpan={2 + f.jours.length} style={{ background: "#e2e8f0", fontWeight: 700 }}>{l.nom}</td>
                  </tr>
                  {l.postes.map((p) => {
                    // Un poste sans place ni personne (tourne à 0, ou zone d'attente
                    // vide) garde une rangée : il figure sur la feuille.
                    const rangees = p.rangees.length ? p.rangees : [{ sur: false, numero: null, jours: f.jours.map(() => null) } as Rangee];
                    const nbRangs = rangees.length + p.formations.length;
                    return [...rangees.map((rg, i) => (
                      <tr key={`${p.id}:${i}`}>
                        {i === 0 && (
                          <td rowSpan={nbRangs} style={{ fontWeight: 600 }}>
                            {p.nom}
                            {p.attente && <div style={{ fontWeight: 400, fontSize: 9, color: "#6d28d9" }}>à répartir</div>}
                          </td>
                        )}
                        <td style={{ textAlign: "center", color: "#475569", fontSize: 9 }}>
                          {rg.numero ? libellePlace(rg.numero) : rg.sur && !p.attente ? "en plus" : ""}
                        </td>
                        {f.jours.map((d, j) => {
                          if (!d.ouvert) return <td key={d.iso} style={{ background: "#f1f5f9", textAlign: "center", color: "#94a3b8" }}>–</td>;
                          const pid = rg.jours[j];
                          const pers = pid ? nomDe.get(pid) : null;
                          return (
                            <td key={d.iso} className="pp-nom" style={{ background: pers?.interim ? INTERIM_BG : undefined }}>
                              {pers?.nom ?? ""}
                            </td>
                          );
                        })}
                      </tr>
                    )),
                    // Formation sur poste : une rangée par personne, hors places tenues / besoin.
                    ...p.formations.map((fo) => {
                      const pf = persFormation.get(fo.pid);
                      return (
                        <tr key={`${p.id}:f:${fo.pid}`}>
                          <td style={{ textAlign: "center", color: "#6d28d9", fontSize: 9, fontStyle: "italic" }}>formation</td>
                          {f.jours.map((d, j) => {
                            if (!d.ouvert) return <td key={d.iso} style={{ background: "#f1f5f9", textAlign: "center", color: "#94a3b8" }}>–</td>;
                            return (
                              <td key={d.iso} className="pp-nom" style={{ fontStyle: "italic", borderStyle: fo.jours[j] ? "dashed" : undefined, background: fo.jours[j] && pf?.interim ? INTERIM_BG : undefined }}>
                                {fo.jours[j] ? `${pf?.nom ?? ""} (formation)` : ""}
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })];
                  })}
                </tbody>
              ))}
              <tfoot>
                <tr>
                  <td colSpan={2} style={{ fontWeight: 700, textAlign: "right" }}>Places tenues / besoin</td>
                  {f.jours.map((d, j) => (
                    <td
                      key={d.iso}
                      style={{
                        textAlign: "center",
                        fontWeight: 700,
                        color: !d.ouvert ? "#94a3b8" : f.tenues[j] < f.besoin[j] ? "#b91c1c" : "#15803d",
                      }}
                    >
                      {d.ouvert ? `${f.tenues[j]} / ${f.besoin[j]}` : "–"}
                    </td>
                  ))}
                </tr>
              </tfoot>
            </table>
          </section>
        ))
      )}
    </div>
  );
}
