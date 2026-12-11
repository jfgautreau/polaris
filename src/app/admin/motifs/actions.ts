"use server";

import { revalidatePath, updateTag } from "next/cache";
import { redirect } from "next/navigation";
import { requireModuleWrite } from "@/lib/permissions";
import { getCurrentSite } from "@/lib/current-site";
import { messageErreur, urlAvecErreur, type ErreurPg } from "@/lib/erreurs";
import { MOTIFS_TAG, TYPES_AGENCE_TAG } from "@/lib/refdata";
import { couleurTexteValide } from "@/lib/couleur-texte";

const PATH = "/admin/motifs";
const s = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
// Couleur du texte d'un motif (0099) : le champ n'est posté que si la colonne
// existe (cf. CouleursMotif) ; vide = automatique (NULL).
const texteMotif = (fd: FormData): { couleur_texte?: string | null } =>
  fd.has("couleur_texte") ? { couleur_texte: couleurTexteValide(s(fd, "couleur_texte")) } : {};

// Fin d'action. `err` non nul -> le message repart dans l'URL et la page
// l'affiche (BandeauErreur) : sans cela, un code court en double se solde par un
// rechargement silencieux ou rien n'a change.
//
// Invalide aussi le cache refdata des motifs (audit P2, 2026-09-10) : sans ca,
// un nouveau motif n'apparait dans les menus deroulants du planning qu'apres
// expiration du cache 30 s. On invalide sur toute action de la page (create /
// update / toggle / delete) — cout nul, gain UX immediat.
function done(err: ErreurPg = null): never {
  const msg = messageErreur(err);
  revalidatePath(PATH);
  updateTag(MOTIFS_TAG);
  // Le drapeau avec_agence (0072) vit sur type_contrat : on invalide aussi son
  // cache sur toute action de la page, coût nul, cohérence immédiate.
  updateTag(TYPES_AGENCE_TAG);
  redirect(urlAvecErreur(PATH, msg));
}

// MULTI-SITE (0053) : motif_absence, agence_interim, type_contrat sont
// site-scopés (site_id NOT NULL). Le service_role bypass la RLS, on pose
// donc site_id explicitement pour ne pas atterrir dans un autre site
// (le trigger set_site_id_from_context retomberait sur lebignon).

export async function createMotif(fd: FormData) {
  const supabase = await requireModuleWrite("motifs");
  const site = await getCurrentSite();
  const libelle = s(fd, "libelle");
  const code_court = s(fd, "code_court");
  if (!libelle || !code_court) done();
  // code_gt (0066) : code du logiciel RH rattaché au motif, sert à l'import.
  const { error } = await supabase.from("motif_absence").insert({
    libelle,
    code_court,
    code_gt: s(fd, "code_gt") || null,
    couleur: s(fd, "couleur") || "#e5e7eb",
    ...texteMotif(fd),
    site_id: site.id,
  });
  done(error);
}

export async function updateMotif(fd: FormData) {
  const supabase = await requireModuleWrite("motifs");
  const site = await getCurrentSite();
  const { error } = await supabase
    .from("motif_absence")
    .update({
      libelle: s(fd, "libelle"),
      code_court: s(fd, "code_court"),
      code_gt: s(fd, "code_gt") || null,
      couleur: s(fd, "couleur") || "#e5e7eb",
      ...texteMotif(fd),
    })
    .eq("id", s(fd, "id"))
    .eq("site_id", site.id);
  done(error);
}

export async function toggleMotif(fd: FormData) {
  const supabase = await requireModuleWrite("motifs");
  const { error } = await supabase
    .from("motif_absence")
    .update({ actif: fd.get("actif") === "true" })
    .eq("id", s(fd, "id"));
  done(error);
}

// Classification planifié / non planifié (colonne non_planifie, migration 0060).
// Le champ posté par ActifCheckbox s'appelle `actif` mais porte ici le NOUVEL
// état de non_planifie (coché = absence non planifiée : maladie, AT, injustifié).
export async function toggleNonPlanifie(fd: FormData) {
  const supabase = await requireModuleWrite("motifs");
  const { error } = await supabase
    .from("motif_absence")
    .update({ non_planifie: fd.get("actif") === "true" })
    .eq("id", s(fd, "id"));
  done(error);
}

// Affichage du motif sur le « PDF pour Affich. » du Placement (migration 0083).
// Même convention qu'au-dessus : le champ `actif` porte le NOUVEL état.
export async function toggleVisibleOperateurs(fd: FormData) {
  const supabase = await requireModuleWrite("motifs");
  const { error } = await supabase
    .from("motif_absence")
    .update({ visible_operateurs: fd.get("actif") === "true" })
    .eq("id", s(fd, "id"));
  done(error);
}

// Motif masqué sur l'Affichage (plannings TV / A3, migration 0098) : coché = la
// personne y est notée « Absence » sans motif ; décoché = le libellé du motif
// s'affiche (« Formation »). Même convention : `actif` porte le NOUVEL état.
export async function toggleMasqueAffichage(fd: FormData) {
  const supabase = await requireModuleWrite("motifs");
  const { error } = await supabase
    .from("motif_absence")
    .update({ masque_affichage: fd.get("actif") === "true" })
    .eq("id", s(fd, "id"));
  done(error);
}

// Motif affiché aux agences d'intérim (prévisionnel des Synthèses, 0101),
// indépendamment de l'Affichage TV. Même convention : `actif` porte le NOUVEL état.
export async function toggleVisibleAgences(fd: FormData) {
  const supabase = await requireModuleWrite("motifs");
  const { error } = await supabase
    .from("motif_absence")
    .update({ visible_agences: fd.get("actif") === "true" })
    .eq("id", s(fd, "id"));
  done(error);
}

// Formation sur poste (0100) : coché = la pendule du Planning propose un poste
// pour ce motif ; la personne apparaît alors dans la tuile de ce poste au
// Placement et à l'Affichage par poste, marquée « formation », hors effectif.
// Même convention : `actif` porte le NOUVEL état.
export async function toggleFormationPoste(fd: FormData) {
  const supabase = await requireModuleWrite("motifs");
  const site = await getCurrentSite();
  const { error } = await supabase
    .from("motif_absence")
    .update({ formation_poste: fd.get("actif") === "true" })
    .eq("id", s(fd, "id"))
    .eq("site_id", site.id);
  done(error);
}

// ----- Agences d'interim -----
// Liste fermee alimentant le menu deroulant « Agence » des periodes de contrat
// (cf. src/app/personnel/PeriodesEditor.tsx). Desactiver plutot que supprimer :
// les periodes passees referencent l'agence par son NOM, en texte libre.

export async function createAgence(fd: FormData) {
  const supabase = await requireModuleWrite("motifs");
  const site = await getCurrentSite();
  const nom = s(fd, "nom");
  if (!nom) done();
  const { error } = await supabase.from("agence_interim").insert({ nom, site_id: site.id });
  done(error);
}

export async function updateAgence(fd: FormData) {
  const supabase = await requireModuleWrite("motifs");
  const nom = s(fd, "nom");
  if (!nom) done();
  const { error } = await supabase.from("agence_interim").update({ nom }).eq("id", s(fd, "id"));
  done(error);
}

export async function toggleAgence(fd: FormData) {
  const supabase = await requireModuleWrite("motifs");
  const { error } = await supabase
    .from("agence_interim")
    .update({ actif: fd.get("actif") === "true" })
    .eq("id", s(fd, "id"));
  done(error);
}

// ----- Accueils des nouveaux (0096) -----
// Libellés des colonnes « Accueil » du Personnel (Hélène y valide chaque accueil
// réalisé). Désactiver masque la colonne sans effacer les OK déjà posés.

const libelleAccueil = (fd: FormData) => s(fd, "libelle").slice(0, 20);
const ordreAccueil = (fd: FormData) => Math.max(0, Math.floor(Number(s(fd, "ordre")) || 0));

export async function createAccueil(fd: FormData) {
  const supabase = await requireModuleWrite("motifs");
  const site = await getCurrentSite();
  const libelle = libelleAccueil(fd);
  if (!libelle) done();
  const { error } = await supabase.from("accueil").insert({ libelle, ordre: ordreAccueil(fd), site_id: site.id });
  done(error);
}

export async function updateAccueil(fd: FormData) {
  const supabase = await requireModuleWrite("motifs");
  const site = await getCurrentSite();
  const libelle = libelleAccueil(fd);
  if (!libelle) done();
  const { error } = await supabase
    .from("accueil")
    .update({ libelle, ordre: ordreAccueil(fd) })
    .eq("id", s(fd, "id"))
    .eq("site_id", site.id);
  done(error);
}

export async function toggleAccueil(fd: FormData) {
  const supabase = await requireModuleWrite("motifs");
  const site = await getCurrentSite();
  const { error } = await supabase
    .from("accueil")
    .update({ actif: fd.get("actif") === "true" })
    .eq("id", s(fd, "id"))
    .eq("site_id", site.id);
  done(error);
}

// ----- Types de contrat (migration 0040) -----
// Alimente le menu Contrat dans Personnel et dans les periodes de contrat. Le
// `code` est le texte stocke dans `personne.type_contrat` : ajouter un code ici,
// c'est aussitot le voir dans le menu ; retirer un code n'efface pas l'historique.

export async function createTypeContrat(fd: FormData) {
  const supabase = await requireModuleWrite("motifs");
  const site = await getCurrentSite();
  const code = s(fd, "code").toUpperCase();
  const libelle = s(fd, "libelle");
  const ordre = Number(s(fd, "ordre") || "0");
  if (!code || !libelle) done();
  const { error } = await supabase.from("type_contrat").insert({ code, libelle, ordre, site_id: site.id });
  done(error);
}

// La PK depuis 0053 est (code, site_id) : on ajoute le filtre site.
export async function updateTypeContrat(fd: FormData) {
  const supabase = await requireModuleWrite("motifs");
  const site = await getCurrentSite();
  const { error } = await supabase
    .from("type_contrat")
    .update({ libelle: s(fd, "libelle"), ordre: Number(s(fd, "ordre") || "0") })
    .eq("code", s(fd, "code"))
    .eq("site_id", site.id);
  done(error);
}

export async function toggleTypeContrat(fd: FormData) {
  const supabase = await requireModuleWrite("motifs");
  const site = await getCurrentSite();
  const { error } = await supabase
    .from("type_contrat")
    .update({ actif: fd.get("actif") === "true" })
    .eq("code", s(fd, "code"))
    .eq("site_id", site.id);
  done(error);
}

// Drapeau « piloté par agence » (0072) : coché = ce type active le champ Agence
// (Personnel / Cycle de vie), est surligné en jaune et remonte dans les
// Synthèses hebdomadaires. Le champ posté par ActifCheckbox s'appelle `actif`
// mais porte ici le nouvel état de avec_agence.
export async function toggleTypeContratAgence(fd: FormData) {
  const supabase = await requireModuleWrite("motifs");
  const site = await getCurrentSite();
  const { error } = await supabase
    .from("type_contrat")
    .update({ avec_agence: fd.get("actif") === "true" })
    .eq("code", s(fd, "code"))
    .eq("site_id", site.id);
  done(error);
}
