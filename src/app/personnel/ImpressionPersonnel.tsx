"use client";

import { useEffect, type RefObject } from "react";
import { PrintIcon } from "@/components/icons";

// Impression du tableau Personnel tel qu'il est filtré (2026-12-04).
//
// Les cases sont des champs de saisie (input / select) : imprimés tels quels, un
// texte plus long que la case est rogné. Au `beforeprint`, chaque champ du corps
// est doublé d'un TEXTE (attribut `data-pp-texte` sur sa cellule, affiché par
// `::after` en CSS d'impression) qui, lui, passe à la ligne ; le champ est masqué
// sur papier seulement. Ses couleurs (sexe, équipe) sont reprises par variables
// CSS. L'en-tête des colonnes (tableau séparé à l'écran, figé) est recopié dans
// le tableau du corps pour se répéter en haut de chaque page. `afterprint` défait
// tout. Rien n'est jamais réécrit dans les champs : l'écran reste intact.

function formaterDate(iso: string) {
  const [a, m, j] = iso.split("-");
  return a && m && j ? `${j}/${m}/${a}` : iso;
}

function preparer(cadre: HTMLElement) {
  const tables = cadre.querySelectorAll<HTMLTableElement>("table.pers-table");
  const entete = tables[0]?.tHead;
  const corps = tables[1];
  if (!corps) return;
  if (entete) {
    const copie = entete.cloneNode(true) as HTMLTableSectionElement;
    copie.classList.add("pp-clone");
    corps.insertBefore(copie, corps.tBodies[0] ?? null);
  }
  // Chaque cellule reçoit la clé de sa colonne (classe `pc-<clé>` du <col> de même
  // rang) : le CSS d'impression centre les colonnes courtes et règle les pastilles
  // sans dépendre de l'ordre des colonnes (Accueil est facultative).
  const cols = Array.from(corps.querySelectorAll<HTMLTableColElement>("colgroup > col"));
  for (const td of corps.querySelectorAll<HTMLTableCellElement>("tbody td")) {
    const col = cols[td.cellIndex];
    if (col?.className) td.dataset.ppCol = col.className;
  }
  const champs = corps.querySelectorAll<HTMLInputElement | HTMLSelectElement>(
    "tbody input:not([type=checkbox]):not([type=radio]), tbody select",
  );
  for (const el of champs) {
    const td = el.closest("td");
    if (!td) continue;
    let texte = el instanceof HTMLSelectElement ? (el.selectedOptions[0]?.text ?? "") : el.value;
    if (el instanceof HTMLInputElement && el.type === "date" && texte) texte = formaterDate(texte);
    if (texte === "-") texte = "";
    const cs = getComputedStyle(el);
    td.dataset.ppTexte = texte;
    td.classList.add("pp-txt");
    // Fond blanc d'un champ ordinaire = pas de fond (sinon une case blanche
    // tranche sur les lignes alternées) ; seules les pastilles colorées le gardent.
    const bg = cs.backgroundColor;
    const neutre = bg === "rgb(255, 255, 255)" || bg === "rgba(0, 0, 0, 0)" || bg === "transparent";
    td.style.setProperty("--pp-bg", neutre ? "transparent" : bg);
    td.style.setProperty("--pp-fg", cs.color);
    td.style.setProperty("--pp-fw", cs.fontWeight);
  }
  const maintenant = new Date();
  const edition = `Édité le ${maintenant.toLocaleDateString("fr-FR")} à ${maintenant.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}`;
  cadre.querySelectorAll<HTMLElement>(".pp-edition").forEach((e) => (e.textContent = edition));
}

function defaire(cadre: HTMLElement) {
  cadre.querySelectorAll(".pp-clone").forEach((e) => e.remove());
  for (const td of cadre.querySelectorAll<HTMLElement>("td[data-pp-col]")) delete td.dataset.ppCol;
  for (const td of cadre.querySelectorAll<HTMLElement>("td.pp-txt")) {
    delete td.dataset.ppTexte;
    td.classList.remove("pp-txt");
    td.style.removeProperty("--pp-bg");
    td.style.removeProperty("--pp-fg");
    td.style.removeProperty("--pp-fw");
  }
}

/** Bouton imprimante + préparation du tableau autour de l'impression. */
export default function ImpressionPersonnel({ cadre }: { cadre: RefObject<HTMLDivElement | null> }) {
  useEffect(() => {
    const avant = () => {
      if (cadre.current) preparer(cadre.current);
    };
    const apres = () => {
      if (cadre.current) defaire(cadre.current);
    };
    window.addEventListener("beforeprint", avant);
    window.addEventListener("afterprint", apres);
    return () => {
      window.removeEventListener("beforeprint", avant);
      window.removeEventListener("afterprint", apres);
    };
  }, [cadre]);

  return (
    <button
      type="button"
      onClick={() => window.print()}
      title="Imprimer le tableau tel qu'il est filtré"
      aria-label="Imprimer le tableau"
      style={{
        width: 30,
        height: 30,
        boxSizing: "border-box",
        flex: "none",
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        margin: 0,
        padding: 0,
        lineHeight: 1,
        border: "1px solid var(--border)",
        borderRadius: 8,
        background: "#fff",
        color: "#1d4ed8",
        cursor: "pointer",
      }}
    >
      <PrintIcon size={18} />
    </button>
  );
}
