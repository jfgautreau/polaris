import Link from "next/link";
import { getServerClient } from "@/lib/supabase-server";
import AppHeader from "@/components/AppHeader";
import { requireModule } from "@/lib/permissions";
import HoraireExceptionsEditor from "./HoraireExceptionsEditor";
import { filtresRetour, lienPlanning } from "@/lib/retour-planning";

type Personne = { id: string; nom: string; prenom: string };
type ExcRow = {
  personne_id: string;
  jour: string;
  debut: string | null;
  fin: string | null;
  motif: string | null;
  personne: { nom: string; prenom: string } | null;
};

export default async function HorairesSpecifiquesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { profile } = await requireModule("planning", "read");
  // « ← Planning » reprend les filtres du Planning présents dans l'URL (mêmes
  // clés, bornées, que le retour depuis l'Affichage) ; sinon Planning nu.
  const sp = await searchParams;
  const brut = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) if (typeof v === "string") brut.set(k, v);
  const retourPlanning = lienPlanning(filtresRetour(brut.toString()));

  const supabase = await getServerClient();
  const [{ data: persData }, { data: excData }] = await Promise.all([
    supabase
      .from("personne")
      .select("id, nom, prenom")
      .eq("statut", "ACTIF")
      .order("nom")
      .returns<Personne[]>(),
    supabase
      .from("horaire_exception")
      .select("personne_id, jour, debut, fin, motif, personne:personne_id(nom, prenom)")
      .order("jour", { ascending: false })
      .returns<ExcRow[]>(),
  ]);

  const personnes = persData ?? [];
  const exceptions = (excData ?? []).map((e) => ({
    personne_id: e.personne_id,
    jour: e.jour,
    debut: e.debut ?? "",
    fin: e.fin ?? "",
    motif: e.motif ?? "",
    label: e.personne ? `${e.personne.nom} ${e.personne.prenom}` : "?",
  }));

  return (
    <>
      <AppHeader role={profile.role} active="/planning" />
      <div className="container" style={{ maxWidth: 1000 }}>
        <div className="toolbar" style={{ justifyContent: "space-between", alignItems: "center" }}>
          <h1 style={{ margin: 0 }}>Horaires spécifiques</h1>
          <Link href={retourPlanning} className="navlink" prefetch={false}>&larr; Planning</Link>
        </div>
        <p className="muted" style={{ marginBottom: 16 }}>
          Horaire ponctuel d&apos;une personne pour une date donnée. Il <strong>surcharge</strong>
          {" "}l&apos;horaire standard du poste pour ce jour (planning et écrans TV). Laisser
          début et fin vides supprime l&apos;exception. Le motif est optionnel.
        </p>
        <HoraireExceptionsEditor personnes={personnes} initial={exceptions} />
      </div>
    </>
  );
}
