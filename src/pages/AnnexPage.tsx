
/* eslint-disable no-useless-escape */
import React, { useState, useRef } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FileDown, LayoutGrid, Palette, ReceiptText, Sparkles } from "lucide-react";
import { motion } from "framer-motion";

// --- Données éditables ---
const logoTitlePath = new URL("../../Image maquette/image logo titre.png", import.meta.url).href;
const logoSimplePath = new URL("../../Image maquette/image logo simple.png", import.meta.url).href;
const presentationData = {
  cover: {
    logo: logoTitlePath,
    title: "Dossier de Spécification Part A",
    badge: "Version 1.0 - Pro",
    subtitle: "Pitch Deck Produit & Architecture"
  },
  a1: {
    title: "A1. Vision Produit",
    description: "Centralisation SaaS, sécurité, paiement et géolocalisation.",
    images: [
      { src: "/supabase.svg", alt: "Supabase" },
      { src: "/stripe.svg", alt: "Stripe" },
      { src: "/maps.svg", alt: "Maps" },
    ]
  },
  a2: {
    title: "A2. Design Tokens",
    tokens: [
      { name: "Fond principal", color: "#020617", radius: "32px" },
      { name: "Bordure", color: "#1E293B", radius: "24px" },
      { name: "Accent", color: "#6366F1", radius: "16px" },
      { name: "Texte principal", color: "#F8FAFC", radius: "8px" },
      { name: "Urgent", color: "#DC2626", badge: "Urgent", radius: "8px" },
      { name: "Résolu", color: "#10B981", badge: "Résolu", radius: "8px" },
    ]
  },
  a3: {
    title: "A3. Prompts Documentés",
    prompts: [
      {
        title: "US-01 Gouvernance & Rôles",
        code: `Créer le rôle admin, renommer l'accès utilisateur en Vos Signalements, filtrer la page pour n'afficher que les signalements du créateur, ajouter une route admin-dashboard réservée à profile.role === admin, créer une sidebar admin dédiée, puis construire un onglet Gouvernance avec deux tabs : Signalements utilisateurs et Bugs plateforme, statuts investigating/closed, notifications au reporter et sécurité stricte sur la modification des statuts et du BentoScore.`
      },
      {
        title: "US-02 Recherche & Provider",
        code: `Enrichis le profil provider avec first_name, last_name, job_category, base_rate et bio. Crée une interface de recherche propriétaire avec filtres catégorie, tarif et BentoScore, cartes blanches rounded-3xl, actions Voir le profil et Contacter, puis une page publique prestataire avec colonne d'informations et calendrier de réservation provenant de provider_slots. Au clic sur un créneau, ouvrir une modale pour lier un ticket existant et créer une demande avec notifications et redirection vers la demande côté prestataire.`
      },
      {
        title: "US-03 Supervision & Audit",
        code: `Créer une vue globale des utilisateurs avec filtres de rôles, colonnes BentoScore, statut, dernière activité et recherche multicritères. Ajouter un profil 360 en drawer avec identité, rôle, KYC, reset password, activité business, abonnement et forçage de plan. Respecter la hiérarchie : seul le super_admin peut promouvoir en admin, voir les logs complets et supprimer définitivement. Ajouter un module BentoScore override avec raison, bannissement, masquage de profil, logs d'audit et actions bulk sur plusieurs utilisateurs.`
      }
    ]
  },
  a4: {
    title: "A4. Devis détaillé",
    quote: {
      lines: [
        { feature: "Architecture & sécurité", scope: "Setup Supabase, schema SQL, RLS, Stripe", estimate: "4 jours", price: "2 400 €" },
        { feature: "Coffre-fort documentaire", scope: "Upload sécurisé, KYC, PDF, Storage", estimate: "6 jours", price: "3 600 €" },
        { feature: "Moteur locatif", scope: "Recherche, listing, tunnel de réservation, scoring", estimate: "8 jours", price: "4 800 €" },
        { feature: "Supervision & Audit", scope: "Admin, logs, audit, scoring, malus", estimate: "7 jours", price: "4 200 €" },
        { feature: "UX/UI & Responsive", scope: "Design tokens, grid, print, animations", estimate: "6 jours", price: "3 600 €" },
        { feature: "Tests & Recette", scope: "Vitest, Playwright, QA", estimate: "4 jours", price: "2 400 €" },
      ],
      total: "29 400 € HT",
      totalTTC: "35 280,00 € TTC"
    }
  }
};



export default function AnnexPage() {
  const [editMode, setEditMode] = useState(false);
  // Pour l'éditabilité, on pourrait ajouter ici la gestion dynamique de presentationData si besoin
  const fileInputRefs = [useRef<HTMLInputElement | null>(null), useRef<HTMLInputElement | null>(null), useRef<HTMLInputElement | null>(null)];
  const [visionImages, setVisionImages] = useState<{ src: string; alt: string }[]>(presentationData.a1.images);
  const handleImageChange = (idx: number, e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target?.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (ev: ProgressEvent<FileReader>) => {
        const result = ev.target?.result as string | ArrayBuffer | null;
        if (typeof result === "string") {
          const newImages = [...visionImages];
          newImages[idx] = { src: result, alt: file.name };
          setVisionImages(newImages);
        }
      };
      reader.readAsDataURL(file);
    }
  };

  return (
    <section className="min-h-screen bg-[#020617] bg-[radial-gradient(ellipse_at_60%_40%,rgba(30,58,138,0.25)_0%,transparent_70%)] p-0 md:p-8 font-['Inter','Outfit',sans-serif]">
      {/* Cover Slide */}
      <motion.div initial={{ opacity: 0, y: 40 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ duration: 0.7 }}
        className="mx-auto max-w-5xl rounded-[40px] border border-slate-800 bg-slate-900/50 backdrop-blur-xl shadow-2xl p-12 mt-8 mb-16 flex flex-col items-center gap-6 print:break-after-page">
        <img src={presentationData.cover.logo} alt="Logo BentoFix" className="h-28 mb-4 object-contain" />
        <h1 className="text-5xl font-extrabold tracking-tight bg-gradient-to-r from-indigo-400 to-cyan-400 bg-clip-text text-transparent text-center">
          {presentationData.cover.title}
        </h1>
        <span className="inline-block mt-4 px-4 py-2 rounded-full bg-gradient-to-r from-indigo-500 to-cyan-500 text-white font-semibold text-lg shadow-lg">
          {presentationData.cover.badge}
        </span>
        <p className="mt-4 text-xl text-slate-200 text-center max-w-2xl">{presentationData.cover.subtitle}</p>
      </motion.div>

      {/* Slides Grid */}
      <div className="mx-auto max-w-7xl grid grid-cols-1 md:grid-cols-12 gap-8 items-start">
        {/* A1 */}
        <motion.div initial={{ opacity: 0, y: 40 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ duration: 0.7 }}
          className="md:col-span-6 row-span-1 flex flex-col gap-6 bg-slate-900/50 border border-slate-800 rounded-3xl p-8 min-h-[320px] shadow-xl backdrop-blur-xl print:break-after-page">
          <div className="flex items-center gap-4">
            <LayoutGrid className="h-8 w-8 text-emerald-400" />
            <h2 className="text-5xl font-extrabold tracking-tight bg-gradient-to-r from-indigo-400 to-cyan-400 bg-clip-text text-transparent">
              {presentationData.a1.title}
            </h2>
          </div>
          <div className="flex gap-6 mt-4">
            {visionImages.map((img, idx) => (
              <div key={idx} className="relative group">
                <img src={img.src} alt={img.alt} className="h-14 w-14 object-contain rounded-xl border border-slate-700 shadow-lg" />
                {editMode && (
                  <>
                    <input
                      type="file"
                      accept="image/*"
                      ref={fileInputRefs[idx]}
                      style={{ display: "none" }}
                      onChange={e => handleImageChange(idx, e)}
                    />
                    <button
                      type="button"
                      className="absolute inset-0 bg-black bg-opacity-40 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity text-white text-xs font-semibold rounded-xl"
                      onClick={() => fileInputRefs[idx].current && fileInputRefs[idx].current.click()}
                      style={{ cursor: "pointer" }}
                    >Changer</button>
                  </>
                )}
              </div>
            ))}
          </div>
          <p className="text-lg text-slate-200 mt-4">{presentationData.a1.description}</p>
        </motion.div>

        {/* A2 Token Gallery */}
        <motion.div initial={{ opacity: 0, y: 40 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ duration: 0.7 }}
          className="md:col-span-6 row-span-1 flex flex-col gap-6 bg-slate-900/50 border border-slate-800 rounded-3xl p-8 min-h-[320px] shadow-xl backdrop-blur-xl print:break-after-page">
          <div className="flex items-center gap-4">
            <Palette className="h-8 w-8 text-indigo-400" />
            <h2 className="text-5xl font-extrabold tracking-tight bg-gradient-to-r from-indigo-400 to-cyan-400 bg-clip-text text-transparent">
              {presentationData.a2.title}
            </h2>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-3 gap-6 mt-4">
            {presentationData.a2.tokens.map((token) => (
              <div key={token.name} className="flex flex-col items-start gap-2">
                <span className="text-base text-white font-semibold">{token.name}</span>
                <div className="flex items-center gap-2">
                  <span className="block w-10 h-10 rounded-full border-2 border-white shadow-lg" style={{ background: token.color }} />
                  <span className="text-xs text-slate-200">{token.color}</span>
                  <span className="ml-2 text-xs text-slate-400">{token.radius}</span>
                  {token.badge && (
                    <Badge className={`ml-2 ${token.badge === "Urgent" ? "bg-red-600" : "bg-emerald-600"}`}>{token.badge}</Badge>
                  )}
                </div>
              </div>
            ))}
          </div>
        </motion.div>

        {/* A3 Prompts - Terminal Style */}
        <motion.div initial={{ opacity: 0, y: 40 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ duration: 0.7 }}
          className="md:col-span-7 row-span-1 flex flex-col gap-6 bg-slate-900/50 border border-slate-800 rounded-3xl p-8 min-h-[320px] shadow-xl backdrop-blur-xl print:break-after-page">
          <div className="flex items-center gap-4">
            <Sparkles className="h-8 w-8 text-yellow-400" />
            <h2 className="text-5xl font-extrabold tracking-tight bg-gradient-to-r from-indigo-400 to-cyan-400 bg-clip-text text-transparent">
              {presentationData.a3.title}
            </h2>
          </div>
          <div className="space-y-6 mt-4">
            {presentationData.a3.prompts.map((prompt, idx) => (
              <div key={idx} className="rounded-2xl bg-gradient-to-br from-slate-800/80 to-slate-900/80 border border-slate-700 shadow-lg p-0 overflow-hidden">
                {/* Terminal header */}
                <div className="flex items-center gap-2 px-4 py-2 bg-slate-900/80 border-b border-slate-800">
                  <span className="w-3 h-3 rounded-full bg-red-500" />
                  <span className="w-3 h-3 rounded-full bg-yellow-400" />
                  <span className="w-3 h-3 rounded-full bg-green-500" />
                  <span className="ml-4 text-emerald-400 font-semibold text-base">{prompt.title}</span>
                </div>
                <pre className="px-6 py-4 text-slate-200 whitespace-pre-wrap text-base leading-7 font-mono bg-transparent">{prompt.code}</pre>
              </div>
            ))}
          </div>
        </motion.div>

        {/* A4 Devis détaillé */}
        <motion.div initial={{ opacity: 0, y: 40 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ duration: 0.7 }}
          className="md:col-span-5 row-span-1 flex flex-col gap-6 bg-slate-900/50 border border-slate-800 rounded-3xl p-8 min-h-[320px] shadow-xl backdrop-blur-xl print:break-after-page">
          <div className="flex items-center gap-4">
            <ReceiptText className="h-8 w-8 text-pink-400" />
            <h2 className="text-5xl font-extrabold tracking-tight bg-gradient-to-r from-indigo-400 to-cyan-400 bg-clip-text text-transparent">
              {presentationData.a4.title}
            </h2>
          </div>
          <table className="w-full mt-4 border-separate border-spacing-y-4">
            <thead>
              <tr>
                <th className="text-left text-slate-300 text-base font-semibold">Feature</th>
                <th className="text-left text-slate-300 text-base font-semibold">Scope</th>
                <th className="text-left text-slate-300 text-base font-semibold">Charge</th>
                <th className="text-left text-slate-300 text-base font-semibold">Prix</th>
              </tr>
            </thead>
            <tbody>
              {presentationData.a4.quote.lines.map((line, idx) => (
                <tr key={idx} className="bg-[#1E293B] rounded-2xl">
                  <td className="p-6 text-white font-medium rounded-l-2xl">{line.feature}</td>
                  <td className="p-6 text-slate-200">{line.scope}</td>
                  <td className="p-6 text-slate-200">{line.estimate}</td>
                  <td className="p-6 text-emerald-400 font-bold rounded-r-2xl">{line.price}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="flex flex-col gap-2 mt-6">
            <span className="text-xl font-bold text-cyan-400">Total : {presentationData.a4.quote.total}</span>
            <span className="text-lg font-semibold text-indigo-300">Total TTC : {presentationData.a4.quote.totalTTC}</span>
          </div>
        </motion.div>
      </div>

      {/* Export PDF Button */}
      {/* Tech Stack Section */}
      <motion.div initial={{ opacity: 0, y: 20 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ duration: 0.6 }} className="mx-auto max-w-5xl rounded-2xl p-8 mt-8 mb-6 bg-slate-900/40 border border-slate-800">
        <h2 className="text-3xl font-extrabold bg-clip-text text-transparent bg-gradient-to-r from-indigo-400 to-cyan-400 mb-4">Technologies utilisées</h2>
        <p className="text-sm text-slate-300 mb-6">Voici un résumé des principales technologies et bibliothèques utilisées pour ce projet.</p>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div>
            <h3 className="text-lg font-semibold text-slate-200 mb-2">Frontend</h3>
            <ul className="list-disc list-inside text-slate-300 space-y-1">
              <li>React + TypeScript</li>
              <li>Vite (dev server & build)</li>
              <li>Tailwind CSS + PostCSS</li>
              <li>shadcn-style UI primitives</li>
              <li>lucide-react (icons), framer-motion (animations)</li>
              <li>react-router (routing), @tanstack/react-query (data fetching)</li>
              <li>Playwright (E2E), Vitest (unit)</li>
            </ul>
          </div>

          <div>
            <h3 className="text-lg font-semibold text-slate-200 mb-2">Backend / Infra & Misc</h3>
            <ul className="list-disc list-inside text-slate-300 space-y-1">
              <li>Supabase (Auth, REST, Postgres, Storage)</li>
              <li>Stripe (paiements)</li>
              <li>Node/npm tooling, Git for source control</li>
              <li>Sonner for toasts, @radix-ui primitives</li>
              <li>Playwright config + test harness in /tests</li>
            </ul>
          </div>
        </div>
      </motion.div>
      <div className="flex justify-end mt-12">
        <Button
          onClick={() => window.print()}
          className="bg-emerald-600 text-white px-8 py-4 rounded-2xl text-lg font-semibold hover:bg-emerald-500 print:hidden"
        >
          <FileDown className="mr-2 h-5 w-5" />
          Télécharger PDF propre
        </Button>
      </div>

      {/* Print styles améliorés */}
      /* eslint-disable no-useless-escape */
      <style>{`
        @media print {
          html, body {
            background: #fff !important;
            color: #222 !important;
            margin: 0 !important;
            padding: 0 !important;
            font-size: 13pt !important;
            width: 100vw !important;
            height: 100vh !important;
          }
          @page {
            size: A4 landscape;
            margin: 24mm 16mm 20mm 16mm;
          }
          .bg-\[\#0F172A\], .bg-\[\#1E293B\] {
            background: #fff !important;
          }
          .border-\[\#1E293B\] {
            border-color: #e5e7eb !important;
          }
          .rounded-3xl, .rounded-2xl, .rounded-lg {
            border-radius: 16px !important;
          }
          .p-8, .p-6 {
            padding: 18px !important;
          }
          .gap-8 {
            gap: 24px !important;
          }
          .text-white, .text-slate-200, .text-slate-300, .text-emerald-400, .text-indigo-400, .text-pink-400, .text-yellow-400 {
            color: #222 !important;
          }
          .bg-indigo-600, .bg-emerald-600, .bg-red-600, .bg-pink-400, .bg-yellow-400 {
            background: #e5e7eb !important;
            color: #222 !important;
          }
          .print\:hidden {
            display: none !important;
          }
          .print\:block {
            display: block !important;
          }
          .no-break {
            page-break-inside: avoid !important;
          }
          .page-break {
            page-break-before: always !important;
          }
          /* Correction des backgrounds, bordures, et alignements pour la fidélité PDF */
          .card, .rounded-3xl, .rounded-2xl, .rounded-lg {
            border-radius: 16px !important;
            background: #fff !important;
            box-shadow: 0 0 0 1px #e5e7eb !important;
            color: #222 !important;
          }
          .border-\[\#1E293B\] {
            border-color: #e5e7eb !important;
          }
          .text-white, .text-slate-200, .text-slate-300, .text-emerald-400, .text-indigo-400, .text-pink-400, .text-yellow-400 {
            color: #222 !important;
          }
          .bg-indigo-600, .bg-emerald-600, .bg-red-600, .bg-pink-400, .bg-yellow-400 {
            background: #e5e7eb !important;
            color: #222 !important;
          }
          .print\:hidden {
            display: none !important;
          }
          .print\:block {
            display: block !important;
          }
          .no-break {
            page-break-inside: avoid !important;
          }
          .page-break {
            page-break-before: always !important;
          }
          header.print-header, footer.print-footer {
            display: block !important;
            position: fixed;
            left: 0; right: 0;
            width: 100vw;
            color: #888;
            background: #fff;
            z-index: 1000;
            font-size: 11pt;
          }
          header.print-header {
            top: 0;
            border-bottom: 1px solid #e5e7eb;
            padding: 8px 0 4px 0;
          }
          footer.print-footer {
            bottom: 0;
            border-top: 1px solid #e5e7eb;
            padding: 4px 0 8px 0;
          }
        }
          header.print-header, footer.print-footer {
            display: block !important;
            position: fixed;
            left: 0; right: 0;
            width: 100vw;
            color: #888;
            background: #fff;
            z-index: 1000;
            font-size: 11pt;
          }
          header.print-header {
            top: 0;
            border-bottom: 1px solid #e5e7eb;
            padding: 8px 0 4px 0;
          }
          footer.print-footer {
            bottom: 0;
            border-top: 1px solid #e5e7eb;
            padding: 4px 0 8px 0;
          }
      `}</style>
      /* eslint-enable no-useless-escape */
      {/* En-tête et pied de page pour le PDF */}
      <header className="print-header print:block print:fixed print:top-0 print:left-0 print:w-full print:bg-white print:z-50 print:px-8 print:py-2 print:border-b print:border-slate-200 print:text-center print:text-slate-500 print:text-sm print:font-medium print:tracking-wide print:shadow-none print:rounded-none print:mb-0 print:mt-0 print:ml-0 print:mr-0 print:visible print:opacity-100 print:static hidden">
        <span>BentoFix – Annexe Premium</span>
      </header>
      <footer className="print-footer print:block print:fixed print:bottom-0 print:left-0 print:w-full print:bg-white print:z-50 print:px-8 print:py-2 print:border-t print:border-slate-200 print:text-center print:text-slate-500 print:text-xs print:font-normal print:tracking-wide print:shadow-none print:rounded-none print:mb-0 print:mt-0 print:ml-0 print:mr-0 print:visible print:opacity-100 print:static hidden">
        <span>© {new Date().getFullYear()} BentoFix – Page <span className="pageNumber"></span></span>
      </footer>
    </section>
  );
}
