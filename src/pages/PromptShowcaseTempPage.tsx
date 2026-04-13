// Composant d'upload et d'affichage d'image
import React from 'react';

function ImageUploader() {
  const [image, setImage] = useState<string | null>(null);

  const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (ev) => setImage(ev.target?.result as string);
      reader.readAsDataURL(file);
    }
  };

  return (
    <div style={{ margin: '2rem 0' }}>
      <div className="no-print">
        <input type="file" accept="image/*" onChange={handleImageChange} />
      </div>
      {image && (
        <img
          src={image}
          alt="Aperçu premium du dashboard"
          style={{ width: '100%', maxWidth: 700, margin: '0 auto', display: 'block', borderRadius: '16px', boxShadow: '0 2px 16px rgba(0,0,0,0.08)' }}
          className="pdf-image-break"
        />
      )}
    </div>
  );
}
// SectionTextEditor : wrapper simple pour édition de texte multi-paragraphe
function SectionTextEditor({ value, onChange, editMode }: { value: string; onChange: (value: string) => void; editMode: boolean }) {
  return (
    <EditableText
      value={value}
      onChange={onChange}
      editMode={editMode}
      multiline={true}
      className="min-h-[72px] text-sm leading-7 text-slate-700 dark:text-slate-300"
    />
  );
}
import { useEffect, useMemo, useRef, useState } from "react";
import html2pdf from "html2pdf.js";
import PptxGenJS from "pptxgenjs";
import { useNavigate } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Rnd } from "react-rnd";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  ArrowLeft,
  ArrowDown,
  ArrowUp,
  CheckCheck,
  ExternalLink,
  FileDown,
  LayoutGrid,
  Pencil,
  Plus,
  Printer,
  ReceiptText,
  RotateCcw,
  Sparkles,
  Trash2,
  WandSparkles,
} from "lucide-react";
import { useAuth } from "@/lib/useAuth";

type EditableImage = {
  title: string;
  caption: string;
  src: string;
  alt: string;
};

type EditableSection = {
  id: string;
  kicker: string;
  title: string;
  layout: "text" | "image-left" | "image-right";
  paragraphs: string[];
  image?: EditableImage;
  bullets?: string[];
};

type WireframeItem = {
  id: string;
  pageName: string;
  vocabulary: string;
  uxJustification: string;
  image: EditableImage;
  desktopColumnStart: number;
  desktopColumnSpan: number;
  desktopRowStart: number;
  desktopRowSpan: number;
};

type PromptItem = {
  title: string;
  description: string;
  prompt: string;
  outcome: string;
  tech: string[];
};

type UserStory = {
  id: string;
  actor: string;
  goal: string;
  benefit: string;
  acceptanceCriteria: string[];
};

type BugTicket = {
  title: string;
  environment: string;
  steps: string[];
  expected: string;
  observed: string;
  priority: string;
};

type QuoteLine = {
  feature: string;
  scope: string;
  linkedStories: string;
  estimate: string;
  price: string;
};

type QuoteContent = {
  reference: string;
  issuer: string;
  recipient: string;
  status: string;
  summary: string;
  lines: QuoteLine[];
  amountHt: string;
  vat: string;
  totalTtc: string;
};

type RenderContent = {
  badgeTitle: string;
  pageTitle: string;
  pageSubtitle: string;
  projectMeta: string[];
  coverageChecklist: string[];
  sections: EditableSection[];
  designTokens: string[];
  visualReference: string;
  wireframes: WireframeItem[];
  prompts: PromptItem[];
  beforePrompt: string;
  afterPrompt: string;
  beforeResult: string;
  afterResult: string;
  comparisonHighlights: string[];
  userStories: UserStory[];
  bugTicket: BugTicket;
  quote: QuoteContent;
  exportNotes: string[];
  technologies?: string[];
};

const STORAGE_KEY = "bentofix:rendu-projet-content:v8";

const landingImage = new URL("../../Image maquette/acceuil déconnecter image 1.png", import.meta.url).href;
const dashboardImage = new URL("../../Image maquette/Dashbord owner image 2.png", import.meta.url).href;
const mobileProfileImage = new URL("../../Image maquette/profil mode mobile image 3.png", import.meta.url).href;
const VAT_RATE = 0.2;

const WIREFRAME_GRID_COLUMNS = 12;
const WIREFRAME_GRID_DEFAULT_ROW_SPAN = 4;

function clampWireframeValue(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

function createWireframeLayout(index: number) {
  const rowBase = Math.floor(index / 2) * WIREFRAME_GRID_DEFAULT_ROW_SPAN + 1;
  const columnBase = index % 2 === 0 ? 1 : 7;

  return {
    desktopColumnStart: columnBase,
    desktopColumnSpan: 6,
    desktopRowStart: rowBase,
    desktopRowSpan: WIREFRAME_GRID_DEFAULT_ROW_SPAN,
  };
}

function getPresetWireframeLayout(id: string, index: number) {
  switch (id) {
    case "wireframe-landing":
      return {
        desktopColumnStart: 1,
        desktopColumnSpan: 6,
        desktopRowStart: 1,
        desktopRowSpan: 4,
      };
    case "wireframe-owner":
      return {
        desktopColumnStart: 7,
        desktopColumnSpan: 6,
        desktopRowStart: 1,
        desktopRowSpan: 4,
      };
    case "wireframe-mobile":
      return {
        desktopColumnStart: 1,
        desktopColumnSpan: 4,
        desktopRowStart: 5,
        desktopRowSpan: 5,
      };
    case "wireframe-maintenance":
      return {
        desktopColumnStart: 5,
        desktopColumnSpan: 8,
        desktopRowStart: 5,
        desktopRowSpan: 5,
      };
    default:
      return createWireframeLayout(index);
  }
}

function migrateStoredWireframeLayout(item: Partial<WireframeItem>, index: number) {
  const id = item.id ?? `wireframe-${index}`;
  const nextLayout = getPresetWireframeLayout(id, index);

  if (
    id === "wireframe-owner" &&
    item.desktopColumnStart === 7 &&
    item.desktopColumnSpan === 6 &&
    item.desktopRowStart === 1 &&
    item.desktopRowSpan === 5
  ) {
    return { ...item, ...nextLayout };
  }

  if (
    id === "wireframe-mobile" &&
    item.desktopColumnStart === 1 &&
    item.desktopColumnSpan === 4 &&
    item.desktopRowStart === 5 &&
    item.desktopRowSpan === 4
  ) {
    return { ...item, ...nextLayout };
  }

  if (
    id === "wireframe-maintenance" &&
    item.desktopColumnStart === 5 &&
    item.desktopColumnSpan === 8 &&
    item.desktopRowStart === 6 &&
    item.desktopRowSpan === 3
  ) {
    return { ...item, ...nextLayout };
  }

  return item;
}

function normalizeWireframeItem(item: Partial<WireframeItem>, index: number): WireframeItem {
  const id = item.id ?? `wireframe-${index}`;
  const fallback = getPresetWireframeLayout(id, index);
  const columnSpan = clampWireframeValue(Number(item.desktopColumnSpan ?? fallback.desktopColumnSpan), 3, WIREFRAME_GRID_COLUMNS);
  const columnStart = clampWireframeValue(Number(item.desktopColumnStart ?? fallback.desktopColumnStart), 1, WIREFRAME_GRID_COLUMNS - columnSpan + 1);
  const rowSpan = clampWireframeValue(Number(item.desktopRowSpan ?? fallback.desktopRowSpan), 2, 8);
  const rowStart = clampWireframeValue(Number(item.desktopRowStart ?? fallback.desktopRowStart), 1, 24);

  return {
    id,
    pageName: item.pageName ?? "Page editable",
    vocabulary: item.vocabulary ?? "",
    uxJustification: item.uxJustification ?? "",
    image: item.image ?? {
      src: landingImage,
      alt: "Wireframe BentoFix",
      title: "Visuel de la page",
      caption: "Description du visuel",
    },
    desktopColumnStart: columnStart,
    desktopColumnSpan: columnSpan,
    desktopRowStart: rowStart,
    desktopRowSpan: rowSpan,
  };
}

const defaultContent: RenderContent = {
  badgeTitle: "PARTIE A - DOSSIER DE SPECIFICATION",
  pageTitle: "BentoFix",
  pageSubtitle: "Dossier editable complet aligne sur la structure de Consignes (1).pdf et enrichi avec la majorite des informations metier, UX, prompts et planning presentes dans PANORAMA langage SaaS projet.",
  projectMeta: [
    "Produit : SaaS immobilier prive centralisant reservation, maintenance, documents, paiements, messagerie et pilotage proprietaire dans une seule interface.",
    "Contraintes couvertes : Supabase Auth, PostgreSQL, Storage, Stripe, Google Maps ou geolocalisation, plus de 3 vues, responsive mobile/desktop, dark mode et design system coherent.",
    "Objectif du dossier : livrer une version exportable en PDF qui reprend la structure demandee par la consigne tout en reutilisant les informations metier, techniques et UX formalisees dans le panorama projet.",
  ],
  coverageChecklist: [
    "A1 Vision technique : presentation, objectif, justification, architecture, APIs externes et parcours utilisateur type documentes.",
    "A2 Design & UX : wireframes annotes, tokens, palette chromatique, references SaaS et justification responsive/mobile reellement explicites.",
    "A3 Prompts documentes : cinq prompts metier issus du panorama, plus un avant/apres visible avec resultat pauvre versus resultat actuel credibilise.",
    "A4 Communication PM : user stories professionnelles, ticket de bug detaille, et devis de phases plus proche d'un cadrage projet complet.",
  ],
  technologies: [
    "React + TypeScript",
    "Vite (dev server & build)",
    "Tailwind CSS + PostCSS",
    "shadcn-style UI primitives",
    "lucide-react, framer-motion",
    "react-router, @tanstack/react-query",
    "Supabase (Auth, Postgres, Storage)",
    "Stripe (paiements)",
    "Playwright (E2E), Vitest (unit)"
  ],
  sections: [
    {
      id: "a1-overview",
      kicker: "A1 - Vision technique",
      title: "Positionnement du produit et architecture generale",
      layout: "image-right",
      paragraphs: [
        "BentoFix centralise dans une seule application la reservation immobiliere, la maintenance, le coffre documentaire, la messagerie, les paiements et les parcours proprietaire, locataire, prestataire et administration. Le produit vise a remplacer les appels, messages epars et tableaux manuels par une logique de pilotage traçable.",
        "Le frontend est construit avec React, TypeScript, Tailwind et Shadcn UI pour proposer une experience unifiee selon le role actif. Le backend repose sur Supabase pour l'authentification, PostgreSQL, le storage, le temps reel et des regles d'acces RLS compatibles avec plusieurs profils metier.",
        "Stripe joue le role d'API externe critique pour les abonnements et la monetisation, tandis que la geolocalisation type Google Maps ou Mapbox complete les usages de recherche d'adresse, de positionnement des actifs et de visualisation des interventions.",
      ],
      bullets: [
        "Frontend : pages publiques, dashboards Bento, formulaires, cartes, tableaux et flux role-par-role.",
        "Backend : profils, tickets, candidatures, devis, factures, roles, notifications, documents et regles de securite.",
        "API externes : Stripe pour les flux financiers et Google Maps/Mapbox pour la geolocalisation des actifs et interventions.",
      ],
      image: {
        title: "Accueil public et point d'entree produit",
        caption: "La landing sert d'entree commune avant authentification et oriente vers les parcours publics, de demo et de souscription.",
        src: landingImage,
        alt: "Accueil public BentoFix",
      },
    },
    {
      id: "a1-journey",
      kicker: "A1 - Parcours utilisateur",
      title: "Parcours d'un utilisateur type de l'arrivee a l'action principale",
      layout: "text",
      paragraphs: [
        "Un utilisateur arrive sur la landing, comprend la proposition de valeur, puis choisit un parcours : inscription, connexion ou demonstration. Apres authentification, l'application charge le profil, applique le role effectif et ouvre le bon espace metier sans casser la coherence de navigation.",
        "Le locataire peut reserver, centraliser ses documents, signaler un incident avec preuves visuelles, payer loyer et caution et suivre les statuts. Le proprietaire pilote les interventions, les candidatures, les biens, les rapports et ses fluctuations financieres. Le prestataire gere planning, affectations, devis, facturation et rayon d'action.",
        "La logique produit reste coherente car chaque role travaille dans un meme systeme de donnees et de statuts : un ticket peut devenir mission, devis, validation, facture, notification et historique consultable.",
      ],
      bullets: [
        "Arrivee sur le site et comprehension de l'offre.",
        "Connexion ou inscription via Supabase Auth.",
        "Selection automatique du role et ouverture du dashboard adapte.",
        "Execution de l'action principale : signaler, arbitrer, intervenir ou facturer.",
      ],
    },
    {
      id: "a1-justification",
      kicker: "A1 - Justification de la solution",
      title: "Pourquoi BentoFix repond a une vraie problematique metier",
      layout: "text",
      paragraphs: [
        "Le panorama insiste sur quatre piliers : resolution d'une douleur metier reelle, optimisation de la communication, viabilite d'un MVP SaaS moderne et capacite a gerer un bien de A a Z. Le sujet n'est donc pas un simple annuaire immobilier mais une chaine operationnelle complete.",
        "Le coeur de la valeur est la reduction des frictions autour des pannes, des preuves visuelles, des validations et des paiements. BentoFix cherche a rendre les incidents lisibles en temps reel et a conserver un historique complet de l'etat des logements et des actions menees.",
      ],
      bullets: [
        "Problematique metier : sinistres, suivi d'intervention, preuve visuelle et perte d'information.",
        "Optimisation de la communication : notifications et statuts centralises plutot que messages disperses.",
        "Viabilite technique du MVP : auth, base relationnelle, storage, paiements et workflows metier.",
        "Gestion complete : reservation, maintenance, documents, candidatures, finances et gouvernance.",
      ],
    },
    {
      id: "a2-design",
      kicker: "A2 - Design & UX",
      title: "Design system, vocabulaire visuel et choix de navigation",
      layout: "image-left",
      paragraphs: [
        "Le systeme visuel s'appuie sur un langage de cartes, badges, tableaux, sidebars et CTA persistants. L'objectif est de conserver une lecture nette dans des interfaces denses, sans masquer les priorites metier comme le statut, l'urgence, la prochaine action ou la charge financiere.",
        "Le choix UX principal est une navigation par role avec un shell applicatif stable et une lecture mobile praticable a une main. Cette approche est meilleure qu'une navigation brute par fonctionnalite car elle reduit la charge cognitive et respecte l'usage terrain des techniciens comme des locataires.",
        "La reference visuelle est un melange d'interface SaaS premium type Linear ou Vercel pour la lisibilite, Stripe pour la clarte des etats financiers, Mobbin et Airbnb pour la navigation mobile, et Revolut pour la lecture rapide des cartes d'etat.",
      ],
      bullets: [
        "Hero, navbar, cards, grid, sidebar et footer sont identifies explicitement dans les wireframes.",
        "Les composants Shadcn garantissent des interactions coherentes sur toutes les vues.",
        "Le responsive est pense des maquettes desktop vers les cartes compactes mobile et bottom bar d'action.",
        "Le dark mode profond et les couleurs semantiques du panorama sont respectes dans le dossier.",
      ],
      image: {
        title: "Dashboard proprietaire",
        caption: "Exemple de vue dense avec KPI, cards, bloc ticketing et hiarchie de decisions pour l'arbitrage d'interventions.",
        src: dashboardImage,
        alt: "Dashboard proprietaire BentoFix",
      },
    },
  ],
  designTokens: [
    "Couleurs : fond principal #020617, cartes #0F172A, accent #6366F1, bordures #1E293B, texte principal #F8FAFC, texte secondaire #94A3B8.",
    "Semantique : urgent rouge, en cours amber, resolu emerald pour une lecture instinctive des incidents.",
    "Border radius : usage majoritaire de rounded-2xl a rounded-3xl pour installer un langage premium et coherent.",
    "Spacing et structure : p-6 et gap-4 a gap-6 pour conserver un Bento lisible en desktop et mobile.",
  ],
  visualReference: "References visuelles : Linear et Vercel pour la sobriete technique, Stripe pour la lisibilite des parcours financiers, Airbnb et Mobbin pour les patterns mobile, Revolut pour la clarte dashboard.",
  wireframes: [
    {
      id: "wireframe-landing",
      pageName: "Page 1 - Landing / accueil public",
      vocabulary: "Navbar, hero, CTA principal, cards de fonctionnalites, bento grid, footer.",
      uxJustification: "La landing rassure vite, segmente les cibles et oriente soit vers l'auth soit vers la demo. C'est preferable a une page produit trop longue sans point d'entree role.",
      image: {
        title: "Wireframe annote - accueil public",
        caption: "Hero, arguments de confiance, cartes de fonctionnalites et orientation rapide vers le bon parcours.",
        src: landingImage,
        alt: "Wireframe accueil BentoFix",
      },
      ...createWireframeLayout(0),
    },
    {
      id: "wireframe-owner",
      pageName: "Page 2 - Onglet stats proprietaire (desktop)",
      vocabulary: "Sidebar, header analytique, filtres par bien, KPI cards, graphiques, synthese laterale, badges de statuts.",
      uxJustification: "L'onglet stats doit tenir sur un ecran PC avec un pilotage rapide. Les filtres restent visibles, les cartes cle occupent le premier regard et les blocs secondaires descendent dans la grille sans casser la lecture.",
      image: {
        title: "Wireframe annote - stats proprietaire desktop",
        caption: "Vue PC structuree pour comparer l'ancien onglet stats trop pauvre et la version actuelle plus exploitable.",
        src: dashboardImage,
        alt: "Wireframe stats proprietaire BentoFix",
      },
      ...getPresetWireframeLayout("wireframe-owner", 1),
    },
    {
      id: "wireframe-mobile",
      pageName: "Page 3 - Profil mobile / abonnement",
      vocabulary: "Header mobile, cards, list item, CTA secondaire, resume de plan.",
      uxJustification: "Le mobile concentre les informations utiles sans dupliquer tout le desktop. Le profil et l'abonnement restent lisibles grace a des cartes compactes et des CTA courts.",
      image: {
        title: "Wireframe annote - profil mobile",
        caption: "Le visuel mobile prouve la couverture responsive et la lisibilite du parcours abonnement en petit format.",
        src: mobileProfileImage,
        alt: "Wireframe profil mobile BentoFix",
      },
      ...getPresetWireframeLayout("wireframe-mobile", 2),
    },
    {
      id: "wireframe-maintenance",
      pageName: "Page 4 - Hub tickets et maintenance",
      vocabulary: "Liste de tickets, statuts, priorites, timeline, action panel, preuves photo, assignation prestataire.",
      uxJustification: "Cette carte complete la lecture du produit avec un ecran plus operationnel. Elle montre comment l'ecosysteme BentoFix enchaine incident, priorite, assignation et suivi sans sortir du meme shell applicatif.",
      image: {
        title: "Wireframe annote - hub maintenance",
        caption: "Quatrieme carte editable pour composer librement la planche A2 avec un ecran plus oriente exploitation.",
        src: dashboardImage,
        alt: "Wireframe maintenance BentoFix",
      },
      ...getPresetWireframeLayout("wireframe-maintenance", 3),
    },
  ],
  prompts: [
    {
      title: "Prompt back-office admin et gouvernance",
      description: "Prompt panorama pour creer un vrai back-office admin, renommer les signalements et centraliser moderation, statuts et notifications.",
      prompt: "Creer le role admin, renommer l'acces utilisateur en Vos Signalements, filtrer la page pour n'afficher que les signalements du createur, ajouter une route admin-dashboard reservee a profile.role === admin, creer une sidebar admin dediee, puis construire un onglet Gouvernance avec deux tabs : Signalements utilisateurs et Bugs plateforme, statuts investigating/closed, notifications au reporter et securite stricte sur la modification des statuts et du BentoScore.",
      outcome: "Le prompt force une logique metier complete : UX, securite RLS, moderation, notifications et separation nette entre usages utilisateurs et back-office.",
      tech: ["reports", "RLS Supabase", "notifications", "admin dashboard"],
    },
    {
      title: "Prompt marketplace prestataires et reservation",
      description: "Prompt panorama pour enrichir le profil provider, construire la recherche immobiliere de prestataires et permettre la demande d'intervention directe.",
      prompt: "Enrichis le profil provider avec first_name, last_name, job_category, base_rate et bio. Cree une interface de recherche proprietaire avec filtres categorie, tarif et BentoScore, cartes blanches rounded-3xl, actions Voir le profil et Contacter, puis une page publique prestataire avec colonne d'informations et calendrier de reservation provenant de provider_slots. Au clic sur un creneau, ouvrir une modale pour lier un ticket existant et creer une demande avec notifications et redirection vers la demande cote prestataire.",
      outcome: "Le prompt couvre le chainage complet entre onboarding, marketplace, profil public, reservation, notification et conversion en mission.",
      tech: ["profiles", "provider_slots", "messagerie", "requests"],
    },
    {
      title: "Prompt CRUD plans d'abonnement",
      description: "Prompt panorama pour le module admin de gestion des abonnements avec tableau avance, formulaire unique et UX pro.",
      prompt: "Construis un module back-office de gestion des plans d'abonnement : lecture avancee avec recherche, tri, filtres de statut et skeleton loaders, formulaire unique creation/modification avec liste dynamique de fonctionnalites en JSONB, toggles is_active et is_popular, validation React Hook Form + Zod, confirmation modale pour suppression ou soft delete, toasts Sonner, optimistic UI et synchronisation de la landing page Tarifs.",
      outcome: "Le prompt impose un vrai CRUD d'administration de niveau production au lieu d'un simple formulaire statique mal relie au produit public.",
      tech: ["subscription_plans", "React Hook Form", "Zod", "optimistic UI"],
    },
    {
      title: "Prompt God Mode admin et hierarchie super admin",
      description: "Prompt panorama pour un controle total des utilisateurs, du BentoScore et des privileges admin/super_admin.",
      prompt: "Creer une vue globale des utilisateurs avec filtres de roles, colonnes BentoScore, statut, derniere activite et recherche multicriteres. Ajouter un profil 360 en drawer avec identite, role, KYC, reset password, activite business, abonnement et forçage de plan. Respecter la hierarchie : seul le super_admin peut promouvoir en admin, voir les logs complets et supprimer definitivement. Ajouter un module BentoScore override avec raison, bannissement, masquage de profil, logs d'audit et actions bulk sur plusieurs utilisateurs.",
      outcome: "Le prompt structure clairement les limites de pouvoir, la moderation et la supervision attendues d'un back-office mature.",
      tech: ["profiles", "RBAC", "audit logs", "BentoScore"],
    },
    {
      title: "Prompt Bento-Chat et hub d'action directe",
      description: "Prompt panorama pour une messagerie mobile-style en temps reel reliee a la recherche email et a la creation de tickets.",
      prompt: "Construis une messagerie BentoFix type mobile reposant sur conversations et messages en temps reel, avec recherche par email via RPC securisee, liste laterale avec avatars et non lus, bulles alignees droite/gauche, scroll auto, empty state propre, indicateur d'ecriture, support fichiers/photos, dark mode lisible et, pour le locataire, un bouton cle a molette qui ouvre une modale de ticket puis injecte automatiquement le message de creation de ticket dans le chat.",
      outcome: "Le prompt relie realtime, recherche, securite, UX mobile et ticketing, ce qui produit une interface beaucoup plus convaincante qu'un simple chat generique.",
      tech: ["Supabase Realtime", "messages", "RPC recherche email", "Storage"],
    },
    {
      title: "Prompt d'intégration Stripe (pro)",
      description: "Prompt technique détaillé pour intégrer Stripe en mode production : abonnements, Connect, webhooks et portail client.",
      prompt: "Met en place l'intégration complète Stripe pour BentoFix : configuration des produits et plans (tiers free/pro/premium), intégration de Stripe Checkout pour paiements one-shot et abonnements récurrents, mise en place de Stripe Connect pour la répartition des commissions prestataires, gestion des webhooks sécurisés (checkout.session.completed, invoice.payment_succeeded, customer.subscription.updated) et logique serveur pour reconciler les événements avec Supabase (transactions, factures, statut d'abonnement). Ajoute le Stripe Customer Portal pour la gestion par l'utilisateur, des fonctions de facturation côté admin (création/modification de plans via l'admin), et la gestion des essais gratuits et promotions. Documente aussi les bonnes pratiques de sécurité (secret keys, signing secret, idempotency keys) et les tests end-to-end en sandbox.",
      outcome: "Intégration Stripe prête pour production : flux d'abonnement fiables, gestion des commissions prestataires via Connect, webhooks idempotents et synchronisation des statuts d'abonnement avec la base produit.",
      tech: ["Stripe", "Stripe Connect", "Webhooks", "Billing", "Server-side reconciliation"],
    },
    {
      title: "Prompt d'intégration Google Maps / Places (pro)",
      description: "Prompt technique pour intégrer l'API Google Maps & Places en production avec fallback et bonnes pratiques.",
      prompt: "Intègre Google Maps JavaScript API et Places API pour l'autocomplétion d'adresses, géocodage et affichage de cartes : loader dynamique côté client avec gestion des quotas, vérification de la clé API et activation automatique des libraries nécessaires. Implémente Autocomplete (Places) pour les champs d'adresse, fetch des détails du lieu (place details) pour récupérer lat/lng, adresse structurée et composantes (postal_code, locality), et affichage d'une carte compacte avec marker. Prévois un fallback serveur (geocoding via Google Geocoding API) ou alternative Mapbox si la bibliothèque client échoue. Documente la gestion des erreurs (quota, denied), la sécurisation de la clé via restrictions d'origines, et le comportement offline / saisie manuelle quand l'API n'est pas disponible.",
      outcome: "Intégration Maps robuste en production : autocomplétion précise, fallback résilient, sécurisation des clés et UX mobile-friendly pour la saisie/adresse et géocodage des actifs.",
      tech: ["Google Maps JS", "Places API", "Geocoding", "Fallback Mapbox"],
    },
  ],
  beforePrompt: "Refais vite un onglet stats proprietaire en desktop, en mode clair, avec 4 cards, un graphique simple et quelques infos generales. Pas besoin de reprendre precisement la structure BentoFix.",
  afterPrompt: "Reprends la vraie page proprietaire /owner/stats en format PC et transforme l'ancien onglet stats faible en tableau analytique exploitable. Garde la sidebar et le header BentoFix, ajoute des filtres par bien et par dates, une grille desktop lisible, des KPI moins gadgets, des blocs de statuts utiles, une synthese laterale d'exploitation, un rendu credible en light et dark mode, et une hierarchie visuelle qui montre clairement la progression entre l'ancien onglet stats et la version actuelle.",
  beforeResult: "L'ancien rendu ressemble a une maquette hors-sol: quatre cartes generiques, un graphique vide, des informations decoratives et aucun vrai lien avec la page stats proprietaire du produit. La comparaison avant/apres n'est donc pas convaincante.",
  afterResult: "Le rendu actuel colle enfin a la vraie page stats proprietaire en desktop: filtres de lecture, indicateurs d'exploitation utiles, synthese laterale, graphiques relies aux tickets et meilleure priorisation des informations. On compare bien l'ancien onglet stats au nouveau, pas un dashboard sans rapport.",
  comparisonHighlights: [
    "Avant : la demande reste vague et ne cite meme pas l'onglet stats proprietaire cible.",
    "Apres : le prompt pointe explicitement /owner/stats et impose un rendu desktop aligne sur BentoFix.",
    "Avant : les 4 cards servent de decoration et melangent des infos peu utiles.",
    "Apres : les cartes remontent surtout les tickets, l'occupation et la lecture d'exploitation immediate.",
    "Avant : le rendu pourrait appartenir a n'importe quel template immobilier.",
    "Apres : la page ressemble a une vraie evolution du produit existant.",
  ],
  userStories: [
    {
      id: "US-01",
      actor: "locataire",
      goal: "uploader une photo de mon incident",
      benefit: "permettre au reparateur de diagnostiquer le probleme avant de se deplacer",
      acceptanceCriteria: [
        "Le locataire peut joindre une photo depuis son ticket ou son echange de support.",
        "Le fichier est stocke correctement et reste consultable par les parties autorisees.",
        "Le technicien ou gestionnaire peut exploiter la preuve visuelle avant l'intervention.",
      ],
    },
    {
      id: "US-02",
      actor: "gestionnaire",
      goal: "changer le statut d'un ticket",
      benefit: "tenir le locataire informe en temps reel et maintenir le suivi operationnel",
      acceptanceCriteria: [
        "Le gestionnaire voit les tickets et leurs statuts depuis son espace de suivi.",
        "Chaque changement de statut est journalise et visible pour le locataire.",
        "Une notification est emise lors d'un changement critique du workflow.",
      ],
    },
    {
      id: "US-03",
      actor: "proprietaire",
      goal: "payer mon abonnement via Stripe",
      benefit: "debloquer la gestion illimitee et acceder a toutes les fonctionnalites metier",
      acceptanceCriteria: [
        "Le parcours de paiement ouvre un checkout ou un portail fiable.",
        "Le statut d'abonnement est mis a jour apres paiement reussi.",
        "Les fonctionnalites verrouillees deviennent accessibles apres activation.",
      ],
    },
  ],
  bugTicket: {
    title: "Erreur d'upload photo sur iOS Safari",
    environment: "iPhone 15, iOS 17.4, Safari mobile, formulaire de nouveau ticket relie a Supabase Storage.",
    steps: [
      "Ouvrir Nouveau ticket depuis Safari iOS.",
      "Selectionner une photo depuis la galerie.",
      "Valider la creation du ticket.",
    ],
    expected: "La photo doit etre envoyee dans Supabase Storage et liee au ticket cree sans erreur utilisateur.",
    observed: "Un message 403 Forbidden bloque la validation et la photo n'est pas enregistree.",
    priority: "Haute",
  },
  quote: {
    reference: "DEVIS-BFX-2026-04-A4",
    issuer: "Studio produit / integration BentoFix",
    recipient: "Equipe projet BentoFix",
    status: "Pret a valider",
    summary: "Estimation structuree par phases issue du panorama, basee sur un cadrage produit plus proche d'un chiffrage SaaS complet que d'un simple lot d'ecrans.",
    lines: [
      {
        feature: "Architecture & securite",
        scope: "Setup Supabase, schema SQL, Auth RBAC et policies de securite pour les 4 roles.",
        linkedStories: "Transverse",
        estimate: "4 jours",
        price: "2400 EUR",
      },
      {
        feature: "Coffre-fort documentaire",
        scope: "Upload securise, KYC, validation admin et gestion des documents justificatifs.",
        linkedStories: "US-01",
        estimate: "6 jours",
        price: "3600 EUR",
      },
      {
        feature: "Moteur locatif",
        scope: "Recherche, listing, tunnel de reservation, planning, gestion de disponibilites et flux locatifs.",
        linkedStories: "US-01",
        estimate: "8 jours",
        price: "4800 EUR",
      },
      {
        feature: "Hub maintenance",
        scope: "Systeme de tickets, marketplace pros, synchronisation du planning et gestion des interventions.",
        linkedStories: "US-01 / US-02",
        estimate: "7 jours",
        price: "4200 EUR",
      },
      {
        feature: "Integration Stripe",
        scope: "Stripe Connect, commissions, paiements, abonnements, portals et activation des offres.",
        linkedStories: "US-03",
        estimate: "5 jours",
        price: "3000 EUR",
      },
      {
        feature: "Gouvernance & scoring",
        scope: "Dashboard admin, moderation, BentoScore, logs, rapports et vues de supervision.",
        linkedStories: "US-02",
        estimate: "4 jours",
        price: "2400 EUR",
      },
      {
        feature: "QA & deploiement",
        scope: "Tests, recette, stabilisation et mise en production du socle web.",
        linkedStories: "Transverse",
        estimate: "2 jours",
        price: "1200 EUR",
      },
      {
        feature: "Logiciel de candidature",
        scope: "Gestion des statuts de dossiers, evaluation, validation et suivi des candidatures locatives.",
        linkedStories: "US-01 / US-02",
        estimate: "5 jours",
        price: "3000 EUR",
      },
      {
        feature: "Generateur de bail numerique et paiements recurrents",
        scope: "Generation PDF dynamique des baux et mise en place des paiements recurrents type SEPA pour le loyer.",
        linkedStories: "US-01 / US-03",
        estimate: "8 jours",
        price: "4800 EUR",
      },
    ],
    amountHt: "29400.00",
    vat: "5880.00",
    totalTtc: "35280.00",
  },
  exportNotes: [
    "Cette page est pensee pour etre imprimee en PDF sans retouche lourde et pour reprendre le squelette A1 a A4 attendu dans la consigne.",
    "Le mode edition permet de corriger texte, images, sections, wireframes, prompts, comparatif avant/apres, user stories et devis depuis le navigateur.",
    "Le nouveau bloc avant/apres sert a montrer explicitement la difference entre prompt pauvre, rendu pauvre et prompt structure proche du resultat actuel BentoFix.",
  ],
};

function mergeStoredContent(parsed: Partial<RenderContent>): RenderContent {
  const parsedQuoteLines = Array.isArray(parsed.quote?.lines) ? parsed.quote.lines : [];
  // Merge prompts: if the user has stored prompts, append any new default prompts that are missing
  const parsedPrompts = Array.isArray(parsed.prompts) ? parsed.prompts : [];
  const defaultPrompts = defaultContent.prompts ?? [];
  const mergedPrompts = (parsedPrompts.length
    ? [...parsedPrompts, ...defaultPrompts.filter((p) => !parsedPrompts.some((pp) => pp.title === p.title))]
    : defaultPrompts
  );

  // Retirer explicitement les sections Prompt 8 à 11 (si elles existent)
  // L'utilisateur a demandé de supprimer ces sections en rendu public.
  const finalPrompts = mergedPrompts.filter((p, idx) => !(idx >= 7 && idx <= 10));

  return {
    ...defaultContent,
    ...parsed,
    projectMeta: Array.isArray(parsed.projectMeta) ? parsed.projectMeta : defaultContent.projectMeta,
    coverageChecklist: Array.isArray(parsed.coverageChecklist) ? parsed.coverageChecklist : defaultContent.coverageChecklist,
    sections: Array.isArray(parsed.sections) ? parsed.sections : defaultContent.sections,
    designTokens: Array.isArray(parsed.designTokens) ? parsed.designTokens : defaultContent.designTokens,
    wireframes: Array.isArray(parsed.wireframes)
      ? parsed.wireframes.map((item, index) => normalizeWireframeItem(migrateStoredWireframeLayout(item, index), index))
      : defaultContent.wireframes,
    prompts: finalPrompts,
    technologies: Array.isArray(parsed.technologies) ? parsed.technologies : defaultContent.technologies,
    beforePrompt: typeof parsed.beforePrompt === "string" ? parsed.beforePrompt : defaultContent.beforePrompt,
    afterPrompt: typeof parsed.afterPrompt === "string" ? parsed.afterPrompt : defaultContent.afterPrompt,
    beforeResult: typeof parsed.beforeResult === "string" ? parsed.beforeResult : defaultContent.beforeResult,
    afterResult: typeof parsed.afterResult === "string" ? parsed.afterResult : defaultContent.afterResult,
    comparisonHighlights: Array.isArray(parsed.comparisonHighlights) ? parsed.comparisonHighlights : defaultContent.comparisonHighlights,
    userStories: Array.isArray(parsed.userStories) ? parsed.userStories : defaultContent.userStories,
    exportNotes: Array.isArray(parsed.exportNotes) ? parsed.exportNotes : defaultContent.exportNotes,
    bugTicket: {
      ...defaultContent.bugTicket,
      ...(parsed.bugTicket ?? {}),
      steps: Array.isArray(parsed.bugTicket?.steps) ? parsed.bugTicket.steps : defaultContent.bugTicket.steps,
    },
    quote: {
      ...defaultContent.quote,
      ...(parsed.quote ?? {}),
      lines: parsedQuoteLines.length >= defaultContent.quote.lines.length ? parsedQuoteLines : defaultContent.quote.lines,
    },
  };
}

function parseEuroAmount(value: string) {
  const normalized = value.replace(/[^\d,.-]/g, "").replace(/,/g, ".");
  const amount = Number.parseFloat(normalized);
  return Number.isFinite(amount) ? amount : 0;
}

function formatEuroAmount(value: number) {
  return new Intl.NumberFormat("fr-FR", {
    style: "currency",
    currency: "EUR",
    minimumFractionDigits: 2,
  }).format(value);
}

function loadStoredContent(): RenderContent {
  if (typeof window === "undefined") {
    return defaultContent;
  }

  const raw = window.localStorage.getItem(STORAGE_KEY);
  if (!raw) {
    return defaultContent;
  }

  try {
    return mergeStoredContent(JSON.parse(raw) as Partial<RenderContent>);
  } catch {
    return defaultContent;
  }
}

function EditableText({
  value,
  onChange,
  editMode,
  className,
  multiline = false,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  editMode: boolean;
  className: string;
  multiline?: boolean;
  placeholder?: string;
}) {
  if (editMode) {
    if (multiline) {
      return <Textarea value={value} onChange={(event) => onChange(event.target.value)} className={className} placeholder={placeholder} />;
    }

    return <Input value={value} onChange={(event) => onChange(event.target.value)} className={className} placeholder={placeholder} />;
  }

  return <div className={className}>{value}</div>;
}

function EditableList({
  items,
  editMode,
  onChange,
  addLabel,
  multiline = true,
}: {
  items: string[];
  editMode: boolean;
  onChange: (items: string[]) => void;
  addLabel: string;
  multiline?: boolean;
}) {
  const updateItem = (index: number, value: string) => {
    const next = [...items];
    next[index] = value;
    onChange(next);
  };

  const removeItem = (index: number) => {
    onChange(items.filter((_, currentIndex) => currentIndex !== index));
  };

  return (
    <div className="space-y-3">
      {items.map((item, index) => (
        <div key={`${item}-${index}`} className="flex gap-2">
          <EditableText
            value={item}
            onChange={(value) => updateItem(index, value)}
            editMode={editMode}
            multiline={multiline}
            className="min-h-[72px] text-sm leading-7 text-slate-700 dark:text-slate-300"
          />
          {editMode ? (
            <Button type="button" variant="outline" size="icon" onClick={() => removeItem(index)} className="shrink-0 rounded-2xl">
              <Trash2 className="h-4 w-4" />
            </Button>
          ) : null}
        </div>
      ))}
      {editMode ? (
        <Button type="button" variant="outline" onClick={() => onChange([...items, "Nouveau contenu a completer."])} className="rounded-full">
          <Plus className="mr-2 h-4 w-4" />
          {addLabel}
        </Button>
      ) : null}
    </div>
  );
}

function SectionImageEditor({
  image,
  editMode,
  onChange,
  compact = false,
  fit = "cover",
  viewportClassName,
}: {
  image: EditableImage;
  editMode: boolean;
  onChange: (image: EditableImage) => void;
  compact?: boolean;
  fit?: "cover" | "contain";
  viewportClassName?: string;
}) {
  const defaultViewportClass = compact ? "h-[280px] md:h-[340px]" : "h-[320px] md:h-[400px]";

  return (
    <div className="overflow-hidden rounded-[1.75rem] border border-slate-200 bg-slate-50 shadow-sm dark:border-slate-700 dark:bg-slate-900/60">
      <div className={`overflow-hidden ${viewportClassName ?? defaultViewportClass}`}>
        <img
          src={image.src}
          alt={image.alt}
          className={`h-full w-full ${fit === "contain" ? "object-contain bg-white p-3 dark:bg-slate-950/40" : "object-cover"}`}
        />
      </div>
      <div className="space-y-3 border-t border-slate-200 p-4 dark:border-slate-700">
        <EditableText value={image.title} onChange={(value) => onChange({ ...image, title: value })} editMode={editMode} className="text-base font-semibold text-slate-900 dark:text-slate-100" />
        <EditableText value={image.caption} onChange={(value) => onChange({ ...image, caption: value })} editMode={editMode} multiline className="text-sm text-slate-600 dark:text-slate-300" />
        {editMode ? (
          <div className="space-y-2">
            <Input value={image.src} onChange={(event) => onChange({ ...image, src: event.target.value })} placeholder="URL ou chemin image" />
            <Input value={image.alt} onChange={(event) => onChange({ ...image, alt: event.target.value })} placeholder="Texte alternatif" />
          </div>
        ) : null}
      </div>
    </div>
  );
}

function BadPromptStatsMockup() {
  return (
    <div className="print-avoid-break overflow-hidden rounded-[1.75rem] border border-rose-200 bg-white shadow-sm">
      <div className="border-b border-rose-100 bg-gradient-to-r from-rose-50 to-orange-50 px-4 py-3">
        <p className="text-xs font-semibold uppercase tracking-[0.22em] text-rose-700">Resultat IA generique</p>
        <h3 className="mt-2 text-lg font-semibold text-slate-900">Ancien onglet stats proprietaire trop faible</h3>
        <p className="mt-1 text-sm text-slate-500">Version desktop mal cadree: 4 cards trop generiques, un seul graphique vide et des infos peu utilisees pour un proprietaire.</p>
      </div>
      <div className="space-y-4 bg-[#f5f7fb] p-4 md:p-5">
        <div className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white px-4 py-3">
          <div>
            <p className="text-xs uppercase tracking-[0.22em] text-slate-400">Onglet stats proprietaire</p>
            <h4 className="mt-1 text-lg font-semibold text-slate-900">Vue stats ancienne generation</h4>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-500">Desktop PC</div>
        </div>
        <div className="grid gap-3 sm:grid-cols-4">
          {[
            { label: "Biens", value: "12" },
            { label: "Occup. moyenne", value: "84%" },
            { label: "Tickets ouverts", value: "3" },
            { label: "Contrats a revoir", value: "2" },
          ].map((item) => (
            <div key={item.label} className="rounded-2xl border border-slate-200 bg-white p-4">
              <p className="text-xs text-slate-500">{item.label}</p>
              <p className="mt-2 text-xl font-semibold text-slate-900">{item.value}</p>
              <p className="mt-1 text-[11px] text-slate-400">Derniere mise a jour aujourd'hui</p>
            </div>
          ))}
        </div>
        <div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-medium text-slate-500">Graphique principal</p>
                <h5 className="mt-1 text-base font-semibold text-slate-900">Tickets par mois</h5>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-500">Vue unique</div>
            </div>
            <div className="mt-4 rounded-2xl border border-slate-100 bg-slate-50 p-3">
              <div className="flex h-[190px] items-end gap-3 rounded-2xl bg-white px-4 pb-4 pt-6">
                {[18, 36, 24, 44, 29, 40].map((height, index) => (
                  <div key={index} className="flex-1 rounded-t-xl bg-sky-200" style={{ height: `${height * 2.6}px` }} />
                ))}
              </div>
            </div>
            <p className="mt-3 text-[11px] text-slate-400">Graphique tres standard, sans filtre par bien, sans priorite tickets et sans synthese laterale exploitable.</p>
          </div>
        </div>
        <div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <h5 className="text-base font-semibold text-slate-900">Dernieres activites</h5>
            <div className="mt-3 space-y-2 text-sm text-slate-600">
              <div className="rounded-xl bg-slate-50 px-3 py-2.5">Paiement recu pour Appartement A.</div>
              <div className="rounded-xl bg-slate-50 px-3 py-2.5">Nouvelle demande de maintenance.</div>
              <div className="rounded-xl bg-slate-50 px-3 py-2.5">Visite planifiee mercredi.</div>
            </div>
          </div>
        </div>
        <div className="rounded-2xl border border-dashed border-rose-300 bg-rose-50 px-4 py-3 text-xs text-rose-700">
          Ancienne page stats peu convaincante: format PC respecté mais lecture superficielle, cartes decoratives et informations secondaires plus visibles que les vrais leviers d'exploitation.
        </div>
      </div>
    </div>
  );
}

function CurrentStatsPrintSnapshot() {
  return (
    <div className="print-avoid-break rounded-[1.5rem] border border-slate-200 bg-white p-4 text-slate-900">
      <div className="grid gap-4 xl:grid-cols-[1.55fr_0.95fr]">
        <div className="space-y-4">
          <div className="rounded-[1.4rem] border border-sky-100 bg-gradient-to-br from-sky-50 via-white to-emerald-50 p-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="inline-flex items-center rounded-full border border-sky-200 bg-white px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.22em] text-sky-700">
                  Stats proprietaire
                </p>
                <h4 className="mt-3 text-xl font-semibold">Vue d'exploitation du parc</h4>
                <p className="mt-1 text-xs text-slate-500">
                  Version impression du rendu public avec cartes KPI, graphique rempli et synthese laterale.
                </p>
              </div>
              <div className="rounded-[1.2rem] border border-sky-100 bg-white px-4 py-3 text-right shadow-sm">
                <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-sky-700">Tickets actifs</p>
                <p className="mt-2 text-3xl font-semibold">4</p>
                <p className="mt-2 rounded-full bg-amber-100 px-3 py-1 text-[10px] font-medium text-amber-800">2 urgences</p>
              </div>
            </div>

            <div className="mt-4 grid gap-3 md:grid-cols-4">
              {[
                ["Biens", "3"],
                ["Occupes", "2"],
                ["Total tickets", "10"],
                ["Resolus", "3"],
              ].map(([label, value]) => (
                <div key={label} className="rounded-2xl border border-slate-200 bg-white px-4 py-3">
                  <p className="text-[10px] uppercase tracking-[0.18em] text-slate-500">{label}</p>
                  <p className="mt-2 text-2xl font-semibold">{value}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-[1.4rem] border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-slate-500">Flux d'activite</p>
                <h5 className="mt-1 text-base font-semibold">Evolution des tickets sur 6 mois</h5>
              </div>
              <div className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-[10px] uppercase tracking-[0.18em] text-slate-500">
                Graphique rempli
              </div>
            </div>

            <div className="mt-4 rounded-[1.3rem] border border-slate-100 bg-slate-50 p-3">
              <svg viewBox="0 0 720 260" className="h-[220px] w-full overflow-visible rounded-[1rem] bg-white" role="img" aria-label="Graphique de progression rempli">
                <defs>
                  <linearGradient id="printAreaFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.45" />
                    <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.04" />
                  </linearGradient>
                </defs>
                <line x1="48" y1="24" x2="48" y2="220" stroke="#cbd5e1" strokeWidth="1.5" />
                <line x1="48" y1="220" x2="684" y2="220" stroke="#cbd5e1" strokeWidth="1.5" />
                {[60, 104, 148, 192].map((y) => (
                  <line key={y} x1="48" y1={y} x2="684" y2={y} stroke="#e2e8f0" strokeDasharray="5 5" />
                ))}
                <path
                  d="M 60 220 L 60 172 C 104 164 126 160 164 136 C 210 110 246 120 286 96 C 332 68 374 80 414 100 C 460 122 496 116 536 84 C 576 54 618 58 672 44 L 672 220 Z"
                  fill="url(#printAreaFill)"
                />
                <path
                  d="M 60 172 C 104 164 126 160 164 136 C 210 110 246 120 286 96 C 332 68 374 80 414 100 C 460 122 496 116 536 84 C 576 54 618 58 672 44"
                  fill="none"
                  stroke="#0284c7"
                  strokeWidth="5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                {[172, 136, 96, 100, 84, 44].map((y, index) => (
                  <circle
                    key={index}
                    cx={[60, 164, 286, 414, 536, 672][index]}
                    cy={y}
                    r="6"
                    fill="#ffffff"
                    stroke="#0284c7"
                    strokeWidth="4"
                  />
                ))}
                {[
                  [60, "Jan"],
                  [164, "Fev"],
                  [286, "Mar"],
                  [414, "Avr"],
                  [536, "Mai"],
                  [672, "Juin"],
                ].map(([x, label]) => (
                  <text key={label} x={Number(x)} y="244" textAnchor="middle" fontSize="13" fill="#64748b">
                    {label}
                  </text>
                ))}
              </svg>
            </div>
          </div>
        </div>

        <div className="space-y-4">
          <div className="rounded-[1.4rem] border border-slate-200 bg-white p-4 shadow-sm">
            <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-slate-500">Synthese</p>
            <h5 className="mt-2 text-base font-semibold">Charge d'exploitation</h5>
            <div className="mt-4 grid gap-3">
              {[
                ["Taux d'occupation", "67%", "bg-slate-50 text-slate-900"],
                ["Tickets actifs", "4", "bg-amber-50 text-amber-900"],
                ["Tickets resolus", "3", "bg-emerald-50 text-emerald-900"],
                ["Urgences", "2", "bg-rose-50 text-rose-900"],
              ].map(([label, value, tone]) => (
                <div key={label} className={`rounded-2xl px-4 py-3 ${tone}`}>
                  <p className="text-[10px] uppercase tracking-[0.18em]">{label}</p>
                  <p className="mt-2 text-2xl font-semibold">{value}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-[1.4rem] border border-slate-200 bg-white p-4 shadow-sm">
            <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-slate-500">Recents</p>
            <h5 className="mt-2 text-base font-semibold">Dernieres interventions</h5>
            <div className="mt-4 space-y-3">
              {[
                ["Degat des eaux palier", "En cours"],
                ["Interphone defectueux", "Replanification"],
                ["Revision VMC", "Validation"],
              ].map(([label, status]) => (
                <div key={label} className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
                  <p className="text-sm font-semibold text-slate-900">{label}</p>
                  <p className="mt-1 text-xs text-slate-500">{status}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function CurrentStatsLivePreview() {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const previewWidth = 1440;
  const minimumPreviewHeight = 1320;
  const screenScale = 0.62;
  const [previewHeight, setPreviewHeight] = useState(minimumPreviewHeight);

  useEffect(() => {
    let cancelled = false;
    let retries = 0;
    let timeoutId: number | null = null;

    const measurePreview = () => {
      if (cancelled) return;

      const iframe = iframeRef.current;
      const doc = iframe?.contentDocument;
      const body = doc?.body;
      const html = doc?.documentElement;

      if (!doc || !body || !html) {
        if (retries < 12) {
          retries += 1;
          timeoutId = window.setTimeout(measurePreview, 250);
        }
        return;
      }

      const nextHeight = Math.max(
        minimumPreviewHeight,
        body.scrollHeight,
        body.offsetHeight,
        html.scrollHeight,
        html.offsetHeight,
        html.clientHeight,
      );

      setPreviewHeight((current) => (Math.abs(current - nextHeight) > 4 ? nextHeight : current));

      if (retries < 12) {
        retries += 1;
        timeoutId = window.setTimeout(measurePreview, 350);
      }
    };

    const handleWindowResize = () => {
      measurePreview();
    };

    measurePreview();
    window.addEventListener("resize", handleWindowResize);

    return () => {
      cancelled = true;
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId);
      }
      window.removeEventListener("resize", handleWindowResize);
    };
  }, []);

  const printScale = Math.min(0.45, 1120 / previewWidth, 760 / previewHeight);

  return (
    <div className="print-avoid-break overflow-hidden rounded-[1.75rem] border border-emerald-200 bg-white shadow-sm">
      <div className="flex items-center justify-between gap-4 border-b border-emerald-100 bg-gradient-to-r from-emerald-50 to-sky-50 px-5 py-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.22em] text-emerald-700">Page actuelle en HTML</p>
          <h3 className="mt-2 text-lg font-semibold text-slate-900">Prévisualisation réelle de /owner/stats en format desktop</h3>
          <p className="mt-1 text-sm text-slate-500">La prévisualisation mesure maintenant la vraie hauteur de la page stats pour que le PDF reprenne tout le contenu, y compris les blocs visibles seulement après scroll.</p>
        </div>
        <a
          href="/rendu-projet/stats-public"
          target="_blank"
          rel="noreferrer"
          className="inline-flex shrink-0 items-center gap-2 rounded-full border border-emerald-200 bg-white px-4 py-2 text-sm font-semibold text-emerald-700 transition hover:bg-emerald-50"
        >
          <ExternalLink className="h-4 w-4" />
          Ouvrir la vraie page
        </a>
      </div>
      <div className="bg-slate-50 p-5 print:p-3 md:p-6">
        <div className="print-only-block">
          <CurrentStatsPrintSnapshot />
        </div>
        <div
          className="screen-only-block current-stats-preview-frame overflow-hidden rounded-[1.5rem] border border-slate-200 bg-white"
          style={{
            height: `${Math.round(previewHeight * screenScale)}px`,
            ['--preview-scale' as string]: String(screenScale),
            ['--preview-width' as string]: `${previewWidth}px`,
            ['--preview-height' as string]: `${previewHeight}px`,
            ['--preview-print-scale' as string]: String(printScale),
          }}
        >
          <div
            className="current-stats-preview-inner"
            style={{
              width: `${previewWidth}px`,
              height: `${previewHeight}px`,
            }}
          >
            <iframe
              ref={iframeRef}
              title="Prévisualisation de la page owner stats"
              src="/rendu-projet/stats-public"
              className="h-full w-full bg-white"
              onLoad={() => {
                const iframe = iframeRef.current;
                const doc = iframe?.contentDocument;
                const body = doc?.body;
                const html = doc?.documentElement;

                if (!body || !html) return;

                const nextHeight = Math.max(
                  minimumPreviewHeight,
                  body.scrollHeight,
                  body.offsetHeight,
                  html.scrollHeight,
                  html.offsetHeight,
                  html.clientHeight,
                );

                setPreviewHeight(nextHeight);
              }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

function SectionCard({
  section,
  editMode,
  onChange,
  onRemove,
  onMoveUp,
  onMoveDown,
}: {
  section: EditableSection;
  editMode: boolean;
  onChange: (section: EditableSection) => void;
  onRemove: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
}) {
  // Déclaration des blocs avant l'utilisation
  const layoutClasses =
    section.layout === "image-left" || section.layout === "image-right"
      ? "grid-cols-2"
      : section.layout === "text"
        ? "grid-cols-1"
        : "";

  // Si layout image-* et pas d'image, injecte une image par défaut
  const defaultImage = {
    title: "Image par défaut",
    caption: "Aucune image fournie",
    src: "https://placehold.co/600x400?text=Image+par+defaut",
    alt: "Image par défaut"
  };
  const imageBlock = (section.layout === "image-left" || section.layout === "image-right") ? (
    <SectionImageEditor
      image={section.image || defaultImage}
      editMode={editMode}
      onChange={(image) => onChange({ ...section, image })}
      compact={section.id === "a2-design"}
    />
  ) : null;

  // Correction : EditableSection utilise paragraphs: string[]
  const textBlock = (
    <SectionTextEditor
      value={section.paragraphs?.join('\n\n') || ''}
      editMode={editMode}
      onChange={(text) => onChange({ ...section, paragraphs: text.split(/\n\n+/) })}
    />
  );

  const cardContent = (
    <Card className="print-page print-avoid-break rounded-[2rem] border border-slate-200 bg-white p-8 shadow-sm dark:border-slate-700 dark:bg-slate-900/70">
      {editMode ? (
        <div className="print-hide mb-5 flex flex-wrap items-center justify-between gap-3 rounded-[1.5rem] border border-dashed border-slate-300 bg-slate-50 px-4 py-3 dark:border-slate-700 dark:bg-slate-950/40">
          <div className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
            <LayoutGrid className="h-4 w-4" />
            <span>Disposition de section</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={section.layout}
              onChange={(event) => onChange({ ...section, layout: event.target.value as EditableSection["layout"] })}
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
            >
              <option value="text">Texte seul</option>
              <option value="image-left">Image a gauche</option>
              <option value="image-right">Image a droite</option>
            </select>
            <Button type="button" variant="outline" size="icon" onClick={onMoveUp} className="rounded-xl">
              <ArrowUp className="h-4 w-4" />
            </Button>
            <Button type="button" variant="outline" size="icon" onClick={onMoveDown} className="rounded-xl">
              <ArrowDown className="h-4 w-4" />
            </Button>
            <Button type="button" variant="outline" size="icon" onClick={onRemove} className="rounded-xl text-red-600 dark:text-red-400">
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        </div>
      ) : null}
      <div className={`grid gap-6 ${layoutClasses}`}>
        {section.layout === "image-left" ? (
          <>
            {imageBlock}
            {textBlock}
          </>
        ) : section.layout === "image-right" ? (
          <>
            {textBlock}
            {imageBlock}
          </>
        ) : (
          textBlock
        )}
      </div>
    </Card>
  );

  return editMode ? (
    <Rnd
      default={{ x: 0, y: 0, width: 800, height: 'auto' }}
      bounds="parent"
      minWidth={400}
      enableResizing={{ bottom: true, right: true, bottomRight: true }}
      style={{ margin: '0 auto 32px auto', background: 'none' }}
    >
      {cardContent}
    </Rnd>
  ) : cardContent;
}

function WireframeCard({
  item,
  editMode,
  stackedMode = false,
  imageLeft = false,
  onChange,
  onMoveUp,
  onMoveDown,
  onRemove,
}: {
  item: WireframeItem;
  editMode: boolean;
  stackedMode?: boolean;
  imageLeft?: boolean;
  onChange: (item: WireframeItem) => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onRemove: () => void;
}) {
  const useCompactLayout = !stackedMode && (item.desktopColumnSpan <= 4 || item.desktopRowSpan <= 4);
  const previewViewportClass = stackedMode
    ? "h-[320px] md:h-[420px] lg:h-[500px]"
    : item.desktopColumnSpan <= 4
    ? "h-[360px] md:h-[460px]"
    : item.desktopRowSpan <= 4
    ? "h-[280px] md:h-[340px]"
    : "h-[320px] md:h-[400px]";

  const updateLayoutValue = (field: "desktopColumnStart" | "desktopColumnSpan" | "desktopRowStart" | "desktopRowSpan", value: string) => {
    const numericValue = Number.parseInt(value, 10);
    if (!Number.isFinite(numericValue)) {
      return;
    }

    const nextItem = { ...item, [field]: numericValue } as WireframeItem;
    onChange(normalizeWireframeItem(nextItem, 0));
  };

  return (
    <div
      className="print-avoid-break overflow-hidden rounded-[1.75rem] border border-slate-200 bg-slate-50 shadow-sm dark:border-slate-700 dark:bg-slate-950/40 lg:min-h-full"
      style={stackedMode ? undefined : {
        gridColumn: `span ${item.desktopColumnSpan} / span ${item.desktopColumnSpan}`,
        gridColumnStart: item.desktopColumnStart,
        gridRow: `span ${item.desktopRowSpan} / span ${item.desktopRowSpan}`,
        gridRowStart: item.desktopRowStart,
      }}
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-700">
        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-[0.22em] text-slate-500 dark:text-slate-400">Page editable</p>
          <EditableText value={item.pageName} onChange={(value) => onChange({ ...item, pageName: value })} editMode={editMode} className="text-xl font-semibold text-slate-900 dark:text-slate-100" />
        </div>
        {editMode ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="outline" size="icon" onClick={onMoveUp} className="rounded-xl">
              <ArrowUp className="h-4 w-4" />
            </Button>
            <Button type="button" variant="outline" size="icon" onClick={onMoveDown} className="rounded-xl">
              <ArrowDown className="h-4 w-4" />
            </Button>
            <Button type="button" variant="outline" size="icon" onClick={onRemove} className="rounded-xl text-red-600 dark:text-red-400">
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        ) : null}
      </div>
      {editMode && !stackedMode ? (
        <div className="grid gap-3 border-b border-slate-200 bg-white/70 px-5 py-4 dark:border-slate-700 dark:bg-slate-900/40 md:grid-cols-4">
          <label className="space-y-2 text-xs font-semibold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">
            Colonne
            <Input type="number" min={1} max={10} value={item.desktopColumnStart} onChange={(event) => updateLayoutValue("desktopColumnStart", event.target.value)} className="h-10 rounded-xl border-slate-200 bg-white text-sm dark:border-slate-700 dark:bg-slate-900" />
          </label>
          <label className="space-y-2 text-xs font-semibold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">
            Largeur
            <Input type="number" min={3} max={12} value={item.desktopColumnSpan} onChange={(event) => updateLayoutValue("desktopColumnSpan", event.target.value)} className="h-10 rounded-xl border-slate-200 bg-white text-sm dark:border-slate-700 dark:bg-slate-900" />
          </label>
          <label className="space-y-2 text-xs font-semibold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">
            Ligne
            <Input type="number" min={1} max={24} value={item.desktopRowStart} onChange={(event) => updateLayoutValue("desktopRowStart", event.target.value)} className="h-10 rounded-xl border-slate-200 bg-white text-sm dark:border-slate-700 dark:bg-slate-900" />
          </label>
          <label className="space-y-2 text-xs font-semibold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">
            Hauteur
            <Input type="number" min={2} max={8} value={item.desktopRowSpan} onChange={(event) => updateLayoutValue("desktopRowSpan", event.target.value)} className="h-10 rounded-xl border-slate-200 bg-white text-sm dark:border-slate-700 dark:bg-slate-900" />
          </label>
        </div>
      ) : null}
      <div className={`grid gap-5 p-5 ${stackedMode ? "grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(360px,0.95fr)] lg:items-start" : useCompactLayout ? "grid-cols-1" : "xl:grid-cols-[minmax(0,1.2fr)_minmax(280px,0.85fr)] xl:items-start"}`}>
        <div className={`space-y-4 ${stackedMode && imageLeft ? "lg:order-2" : ""}`}>
          <div className="rounded-[1.5rem] border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">Vocabulaire UI</p>
            <EditableText value={item.vocabulary} onChange={(value) => onChange({ ...item, vocabulary: value })} editMode={editMode} multiline className="mt-3 text-sm leading-7 text-slate-700 dark:text-slate-300" />
          </div>
          <div className="rounded-[1.5rem] border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">Justification UX</p>
            <EditableText value={item.uxJustification} onChange={(value) => onChange({ ...item, uxJustification: value })} editMode={editMode} multiline className="mt-3 text-sm leading-7 text-slate-700 dark:text-slate-300" />
          </div>
        </div>
        <div className={stackedMode && imageLeft ? "lg:order-1" : ""}>
          <SectionImageEditor
            image={item.image}
            editMode={editMode}
            onChange={(image) => onChange({ ...item, image })}
            fit="contain"
            viewportClassName={previewViewportClass}
          />
        </div>
      </div>
    </div>
  );
}

function UserStoryCard({
  story,
  editMode,
  onChange,
  onRemove,
}: {
  story: UserStory;
  editMode: boolean;
  onChange: (story: UserStory) => void;
  onRemove: () => void;
}) {
  return (
    <div className="print-avoid-break rounded-[1.75rem] border border-slate-200 bg-slate-50 p-5 dark:border-slate-700 dark:bg-slate-950/40">
      <div className="flex items-start justify-between gap-3">
        <EditableText value={story.id} onChange={(value) => onChange({ ...story, id: value })} editMode={editMode} className="w-full max-w-[180px] text-sm font-semibold uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400" />
        {editMode ? (
          <Button type="button" variant="outline" size="icon" onClick={onRemove} className="rounded-xl text-red-600 dark:text-red-400">
            <Trash2 className="h-4 w-4" />
          </Button>
        ) : null}
      </div>
      <div className="mt-4 rounded-[1.5rem] border border-slate-200 bg-white p-4 text-sm leading-7 dark:border-slate-700 dark:bg-slate-900">
        <span className="font-semibold text-slate-900 dark:text-slate-100">En tant que </span>
        <EditableText value={story.actor} onChange={(value) => onChange({ ...story, actor: value })} editMode={editMode} className="inline text-slate-700 dark:text-slate-300" />
        <span className="font-semibold text-slate-900 dark:text-slate-100">, je veux </span>
        <EditableText value={story.goal} onChange={(value) => onChange({ ...story, goal: value })} editMode={editMode} className="inline text-slate-700 dark:text-slate-300" />
        <span className="font-semibold text-slate-900 dark:text-slate-100"> afin de </span>
        <EditableText value={story.benefit} onChange={(value) => onChange({ ...story, benefit: value })} editMode={editMode} className="inline text-slate-700 dark:text-slate-300" />
        <span className="text-slate-700 dark:text-slate-300">.</span>
      </div>
      <div className="mt-4 space-y-3">
        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">Criteres d'acceptation</p>
        <EditableList items={story.acceptanceCriteria} editMode={editMode} onChange={(acceptanceCriteria) => onChange({ ...story, acceptanceCriteria })} addLabel="Ajouter un critere" multiline={false} />
      </div>
    </div>
  );
}

function QuoteTable({
  quote,
  editMode,
  onChange,
}: {
  quote: QuoteContent;
  editMode: boolean;
  onChange: (quote: QuoteContent) => void;
}) {
  const totals = useMemo(() => {
    const amountHt = quote.lines.reduce((sum, line) => sum + parseEuroAmount(line.price), 0);
    const vat = amountHt * VAT_RATE;
    const totalTtc = amountHt + vat;

    return {
      amountHt,
      vat,
      totalTtc,
    };
  }, [quote.lines]);

  const updateLine = (index: number, field: keyof QuoteLine, value: string) => {
    const nextLines = [...quote.lines];
    nextLines[index] = { ...nextLines[index], [field]: value };
    onChange({ ...quote, lines: nextLines });
  };

  return (
    <Card className="print-page print-avoid-break rounded-[2rem] border border-slate-200 bg-white p-8 shadow-sm dark:border-slate-700 dark:bg-slate-900/70">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-3">
          <div className="flex items-center gap-3">
            <ReceiptText className="h-5 w-5 text-emerald-500" />
            <h2 className="text-2xl font-semibold text-slate-900 dark:text-slate-100">A4 - Devis simplifie et detaille</h2>
          </div>
          <EditableText value={quote.summary} onChange={(value) => onChange({ ...quote, summary: value })} editMode={editMode} multiline className="max-w-3xl text-sm leading-7 text-slate-700 dark:text-slate-300" />
        </div>
        <Badge className="border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-700/40 dark:bg-emerald-950/30 dark:text-emerald-300">
          {quote.status}
        </Badge>
      </div>

      <div className="mt-6 grid gap-4 md:grid-cols-3">
        <EditableText value={quote.reference} onChange={(value) => onChange({ ...quote, reference: value })} editMode={editMode} className="text-sm font-semibold text-slate-600 dark:text-slate-300" />
        <EditableText value={quote.issuer} onChange={(value) => onChange({ ...quote, issuer: value })} editMode={editMode} className="text-sm font-semibold text-slate-900 dark:text-slate-100" />
        <EditableText value={quote.recipient} onChange={(value) => onChange({ ...quote, recipient: value })} editMode={editMode} className="text-sm text-slate-700 dark:text-slate-300" />
      </div>

      <div className="mt-6 overflow-x-auto rounded-[1.75rem] border border-slate-200 dark:border-slate-700">
        <table className="min-w-full divide-y divide-slate-200 text-sm dark:divide-slate-700">
          <thead className="bg-slate-50 dark:bg-slate-950/40">
            <tr>
              <th className="px-4 py-3 text-left font-semibold text-slate-700 dark:text-slate-200">Feature</th>
              <th className="px-4 py-3 text-left font-semibold text-slate-700 dark:text-slate-200">Scope</th>
              <th className="px-4 py-3 text-left font-semibold text-slate-700 dark:text-slate-200">User stories</th>
              <th className="px-4 py-3 text-left font-semibold text-slate-700 dark:text-slate-200">Charge</th>
              <th className="px-4 py-3 text-left font-semibold text-slate-700 dark:text-slate-200">Prix</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 bg-white dark:divide-slate-800 dark:bg-slate-900/30">
            {quote.lines.map((line, index) => (
              <tr key={`${line.feature}-${index}`}>
                <td className="px-4 py-4 align-top">
                  <EditableText value={line.feature} onChange={(value) => updateLine(index, "feature", value)} editMode={editMode} className="text-sm font-medium text-slate-900 dark:text-slate-100" />
                </td>
                <td className="px-4 py-4 align-top">
                  <EditableText value={line.scope} onChange={(value) => updateLine(index, "scope", value)} editMode={editMode} multiline className="text-sm text-slate-700 dark:text-slate-300" />
                </td>
                <td className="px-4 py-4 align-top">
                  <EditableText value={line.linkedStories} onChange={(value) => updateLine(index, "linkedStories", value)} editMode={editMode} className="text-sm text-slate-700 dark:text-slate-300" />
                </td>
                <td className="px-4 py-4 align-top">
                  <EditableText value={line.estimate} onChange={(value) => updateLine(index, "estimate", value)} editMode={editMode} className="text-sm text-slate-700 dark:text-slate-300" />
                </td>
                <td className="px-4 py-4 align-top">
                  <EditableText value={line.price} onChange={(value) => updateLine(index, "price", value)} editMode={editMode} className="text-sm font-semibold text-slate-900 dark:text-slate-100" />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {editMode ? (
        <Button
          type="button"
          variant="outline"
          onClick={() => onChange({
            ...quote,
            lines: [...quote.lines, { feature: "Nouvelle feature", scope: "Description du scope", linkedStories: "US-XX", estimate: "0,5 jour", price: "0 EUR" }],
          })}
          className="mt-4 rounded-full"
        >
          <Plus className="mr-2 h-4 w-4" />
          Ajouter une ligne de devis
        </Button>
      ) : null}

      <div className="mt-6 grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-950/40">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">Montant HT</p>
          <p className="mt-2 text-xl font-semibold text-slate-900 dark:text-slate-100">{formatEuroAmount(totals.amountHt)}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-950/40">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">TVA</p>
          <p className="mt-2 text-xl font-semibold text-slate-900 dark:text-slate-100">{formatEuroAmount(totals.vat)}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-950/40">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">Total TTC</p>
          <p className="mt-2 text-xl font-semibold text-slate-900 dark:text-slate-100">{formatEuroAmount(totals.totalTtc)}</p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Calcul automatique a partir des lignes de devis.</p>
        </div>
      </div>
    </Card>
  );
}

export default function PromptShowcaseTempPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [content, setContent] = useState<RenderContent>(defaultContent);
  const [editMode, setEditMode] = useState(false);
  const primaryWireframes = content.wireframes.slice(0, 3);
  const extraWireframes = content.wireframes.slice(3);
  const returnLabel = user ? "Retour au dashboard" : "Retour au site";

  useEffect(() => {
    setContent(loadStoredContent());
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(content));
  }, [content]);

  const updateSection = (index: number, nextSection: EditableSection) => {
    const nextSections = [...content.sections];
    nextSections[index] = nextSection;
    setContent({ ...content, sections: nextSections });
  };

  const moveSection = (index: number, direction: -1 | 1) => {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= content.sections.length) {
      return;
    }

    const nextSections = [...content.sections];
    const [currentSection] = nextSections.splice(index, 1);
    nextSections.splice(targetIndex, 0, currentSection);
    setContent({ ...content, sections: nextSections });
  };

  return (
    <section className="min-h-[calc(100vh-3.5rem)] overflow-x-hidden bg-[linear-gradient(180deg,#f8fafc_0%,#eef2ff_100%)] p-4 text-slate-900 dark:bg-[linear-gradient(180deg,#020617_0%,#0f172a_100%)] dark:text-slate-100 print:bg-white print:p-0 md:p-8">
      <style>{`
        @media print {
          @page {
            size: A4 landscape;
            margin: 8mm 8mm 8mm 6mm;
          }

          body {
            background: white !important;
          }

          html,
          body {
            overflow: visible !important;
          }

          .print-hide {
            display: none !important;
          }

          .no-print {
            display: none !important;
          }

          .print-only-block {
            display: block !important;
          }

          .screen-only-block {
            display: none !important;
          }

          .print-document-root {
            width: 100% !important;
            max-width: 280mm !important;
            margin: 0 auto !important;
            padding: 0 !important;
          }

          .print-page {
            box-shadow: none !important;
            break-inside: avoid;
              page-break-inside: avoid;
            width: 100% !important;
            max-width: none !important;
            margin-left: 0 !important;
            margin-right: 0 !important;
            box-sizing: border-box !important;
            padding: 12px !important;
            border-radius: 16px !important;
            overflow: hidden !important;
          }

          .print-page,
          .print-avoid-break,
          .print-page * {
            overflow-wrap: anywhere !important;
            word-break: break-word !important;
          }

          .print-avoid-break {
            break-inside: avoid !important;
            page-break-inside: avoid !important;
            -webkit-column-break-inside: avoid !important;
          }

          .print-page table {
            table-layout: fixed !important;
            width: 100% !important;
          }

          .print-page th,
          .print-page td {
            padding: 8px !important;
            font-size: 11px !important;
            vertical-align: top !important;
          }

          .print-page .text-4xl {
            font-size: 24px !important;
            line-height: 1.2 !important;
          }

          .print-page .text-3xl {
            font-size: 21px !important;
            line-height: 1.2 !important;
          }

          .print-page .text-2xl {
            font-size: 18px !important;
            line-height: 1.25 !important;
          }

          .print-page .text-xl,
          .print-page .text-lg,
          .print-page .text-base {
            line-height: 1.3 !important;
          }

          .print-page .p-8,
          .print-page .p-6,
          .print-page .p-5,
          .print-page .p-4 {
            padding: 12px !important;
          }

          .print-page .px-5,
          .print-page .px-4,
          .print-page .px-3,
          .print-page .py-4,
          .print-page .py-3 {
            padding-left: 10px !important;
            padding-right: 10px !important;
            padding-top: 8px !important;
            padding-bottom: 8px !important;
          }

          .current-stats-preview-frame {
            width: min(100%, calc(var(--preview-width) * var(--preview-print-scale))) !important;
            max-width: 100% !important;
            height: calc(var(--preview-height) * var(--preview-print-scale)) !important;
            margin-inline: auto !important;
              break-inside: avoid !important;
              page-break-inside: avoid !important;
          }

          .current-stats-preview-inner {
            transform: scale(var(--preview-print-scale)) !important;
          }
        }

        .current-stats-preview-frame {
          width: min(100%, calc(var(--preview-width) * var(--preview-scale)));
          max-width: 100%;
          margin-inline: auto;
        }

        .print-only-block {
          display: none;
        }

        .screen-only-block {
          display: block;
        }

        .current-stats-preview-inner {
          transform: scale(var(--preview-scale));
          transform-origin: top left;
        }
      `}</style>

      <div className="print-document-root mx-auto max-w-6xl space-y-6 print:mx-0 print:max-w-none print:space-y-4">
        <style>{`
          .print-pdf-export .print-hide,
          .print-pdf-export .screen-only-block {
            display: none !important;
          }
          .print-pdf-export .print-page,
          .print-pdf-export .print-avoid-break {
            page-break-inside: avoid !important;
            break-inside: avoid !important;
          }
          .print-pdf-export .print-page {
            page-break-after: always !important;
          }
        `}</style>
        <div className="print-hide flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:justify-between">
          <Button
            variant="outline"
            onClick={() => navigate(user ? "/dashboard" : "/")}
            className="w-full rounded-full sm:w-auto"
          >
            <ArrowLeft className="mr-2 h-4 w-4" />
            {returnLabel}
          </Button>
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:justify-end">
          <Button variant="outline" onClick={() => setEditMode((value) => !value)} className="w-full rounded-full sm:w-auto">
            <Pencil className="mr-2 h-4 w-4" />
            {editMode ? "Fermer l'edition" : "Mode edition"}
          </Button>
          <Button variant="outline" onClick={() => setContent({
            ...content,
            sections: [...content.sections, { id: `custom-${Date.now()}`, kicker: "Section complementaire", title: "Nouveau bloc du dossier", layout: "text", paragraphs: ["Ajoutez ici une precision supplementaire pour le rendu final."], bullets: ["Exemple de point cle"] }],
          })} className="w-full rounded-full sm:w-auto">
            <Plus className="mr-2 h-4 w-4" />
            Ajouter une section
          </Button>
          <Button variant="outline" onClick={() => {
            setContent(defaultContent);
            if (typeof window !== "undefined") {
              window.localStorage.removeItem(STORAGE_KEY);
            }
          }} className="w-full rounded-full sm:w-auto">
            <RotateCcw className="mr-2 h-4 w-4" />
            Reinitialiser
          </Button>
          <Button onClick={() => window.print()} className="w-full rounded-full bg-slate-900 text-white hover:bg-slate-700 dark:bg-emerald-600 dark:hover:bg-emerald-500 sm:w-auto">
            <Printer className="mr-2 h-4 w-4" />
            Imprimer
          </Button>
          {/* PDF download button removed by request */}
          </div>
        </div>

        {editMode ? (
          <div className="print-hide rounded-[1.75rem] border border-indigo-200 bg-indigo-50 px-5 py-4 text-sm text-indigo-800 dark:border-indigo-500/30 dark:bg-indigo-500/10 dark:text-indigo-200">
            Cette version rend editable le texte, les visuels, les wireframes, les user stories, le ticket de bug, le devis et l'ordre des sections. Les wireframes A2 peuvent aussi etre places librement sur une grille desktop et redimensionnes carte par carte.
          </div>
        ) : null}

        <Card className="print-page print-avoid-break rounded-[2rem] border border-slate-200 bg-white p-8 shadow-sm print:p-6 dark:border-slate-700 dark:bg-slate-900/70">
          <div className="flex flex-wrap items-start justify-between gap-4 print:flex-col print:items-start">
            <div className="space-y-3">
              <div className="inline-flex items-center gap-2 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-semibold uppercase tracking-[0.18em] text-indigo-700 dark:border-indigo-400/30 dark:bg-indigo-500/10 dark:text-indigo-200">
                <WandSparkles className="h-3.5 w-3.5" />
                {content.badgeTitle}
              </div>
              <EditableText value={content.pageTitle} onChange={(value) => setContent({ ...content, pageTitle: value })} editMode={editMode} className="text-4xl font-semibold tracking-tight" />
              <EditableText value={content.pageSubtitle} onChange={(value) => setContent({ ...content, pageSubtitle: value })} editMode={editMode} multiline className="max-w-3xl text-lg text-slate-600 dark:text-slate-300" />
            </div>
            <div className="space-y-2 text-right text-sm text-slate-500 print:w-full print:text-left dark:text-slate-400">
              <p>Livrable : dossier Part A exportable</p>
              <p>Couverture : A1, A2, A3 et A4</p>
              <p>Support : edition locale avant rendu final</p>
            </div>
          </div>
          <div className="mt-6 grid gap-4 lg:grid-cols-2">
            <EditableList items={content.projectMeta} editMode={editMode} onChange={(projectMeta) => setContent({ ...content, projectMeta })} addLabel="Ajouter un element de contexte" multiline />
            <div className="rounded-[1.75rem] border border-emerald-200 bg-emerald-50 p-5 dark:border-emerald-500/30 dark:bg-emerald-500/10">
              <div className="flex items-center gap-2 text-sm font-semibold text-emerald-800 dark:text-emerald-200">
                <CheckCheck className="h-4 w-4" />
                Controle de couverture des consignes
              </div>
              <div className="mt-4">
                <EditableList items={content.coverageChecklist} editMode={editMode} onChange={(coverageChecklist) => setContent({ ...content, coverageChecklist })} addLabel="Ajouter un point de couverture" multiline={false} />
              </div>
            </div>
            {/* Technologies utilisées */}
            <div className="rounded-[1.75rem] border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900/60">
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">Technologies utilisées</p>
              <p className="mt-2 text-xs text-slate-500">Principales bibliothèques et stacks utilisés dans le projet.</p>
              <div className="mt-4">
                <EditableList items={content.technologies ?? []} editMode={editMode} onChange={(technologies) => setContent({ ...content, technologies })} addLabel="Ajouter une techno" multiline={false} />
              </div>
            </div>
          </div>
        </Card>

        {content.sections.map((section, index) => (
          <SectionCard
            key={section.id}
            section={section}
            editMode={editMode}
            onChange={(nextSection) => updateSection(index, nextSection)}
            onMoveUp={() => moveSection(index, -1)}
            onMoveDown={() => moveSection(index, 1)}
            onRemove={() => setContent({ ...content, sections: content.sections.filter((_, currentIndex) => currentIndex !== index) })}
          />
        ))}

        <Card className="print-page print-avoid-break rounded-[2rem] border border-slate-200 bg-white p-8 shadow-sm dark:border-slate-700 dark:bg-slate-900/70">
          <div className="flex items-center gap-3">
            <LayoutGrid className="h-5 w-5 text-indigo-500" />
            <h2 className="text-2xl font-semibold text-slate-900 dark:text-slate-100">A2 - Wireframes annotes et design tokens</h2>
          </div>
          <div className="mt-5 space-y-6">
            <div className="space-y-3 rounded-[1.75rem] border border-slate-200 bg-slate-50 p-5 dark:border-slate-700 dark:bg-slate-950/40">
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">Tokens de design</p>
              <EditableList items={content.designTokens} editMode={editMode} onChange={(designTokens) => setContent({ ...content, designTokens })} addLabel="Ajouter un token" multiline={false} />
              <EditableText value={content.visualReference} onChange={(value) => setContent({ ...content, visualReference: value })} editMode={editMode} multiline className="text-sm text-slate-700 dark:text-slate-300" />
            </div>
            {editMode ? (
              <div className="rounded-[1.5rem] border border-dashed border-slate-300 bg-slate-50 px-4 py-3 text-sm text-slate-600 dark:border-slate-700 dark:bg-slate-950/40 dark:text-slate-300">
                Les 3 panneaux A2 principaux restent en haut. Les actions CRUD sont toujours la : modifier le texte et l'image dans chaque carte, changer l'ordre avec les fleches, supprimer une carte ou en ajouter une nouvelle.
              </div>
            ) : null}
            <div className="space-y-5">
              {primaryWireframes.map((item, index) => (
                <WireframeCard
                  key={item.id}
                  item={item}
                  editMode={editMode}
                  stackedMode
                  imageLeft={index % 3 === 2}
                  onChange={(nextItem) => {
                    const nextWireframes = [...content.wireframes];
                    nextWireframes[index] = normalizeWireframeItem(nextItem, index);
                    setContent({ ...content, wireframes: nextWireframes });
                  }}
                  onMoveUp={() => {
                    if (index === 0) return;
                    const nextWireframes = [...content.wireframes];
                    const [currentItem] = nextWireframes.splice(index, 1);
                    nextWireframes.splice(index - 1, 0, currentItem);
                    setContent({ ...content, wireframes: nextWireframes });
                  }}
                  onMoveDown={() => {
                    if (index >= content.wireframes.length - 1) return;
                    const nextWireframes = [...content.wireframes];
                    const [currentItem] = nextWireframes.splice(index, 1);
                    nextWireframes.splice(index + 1, 0, currentItem);
                    setContent({ ...content, wireframes: nextWireframes });
                  }}
                  onRemove={() => {
                    setContent({
                      ...content,
                      wireframes: content.wireframes.filter((_, currentIndex) => currentIndex !== index),
                    });
                  }}
                />
              ))}
              {extraWireframes.length > 0 ? (
                <div className="space-y-4 rounded-[1.75rem] border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-950/40">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-[0.22em] text-slate-500 dark:text-slate-400">Maquettes additionnelles</p>
                      <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
                        Les cartes au-dela des 3 panneaux principaux restent disponibles ici sans ecraser la lecture de la planche A2.
                      </p>
                    </div>
                    <Badge variant="secondary" className="rounded-full px-3 py-1 text-xs">
                      {extraWireframes.length} carte{extraWireframes.length > 1 ? "s" : ""}
                    </Badge>
                  </div>
                  <div className="space-y-4">
                    {extraWireframes.map((item, extraIndex) => {
                      const index = extraIndex + 3;
                      return (
                        <WireframeCard
                          key={item.id}
                          item={item}
                          editMode={editMode}
                          stackedMode
                          imageLeft={index % 3 === 2}
                          onChange={(nextItem) => {
                            const nextWireframes = [...content.wireframes];
                            nextWireframes[index] = normalizeWireframeItem(nextItem, index);
                            setContent({ ...content, wireframes: nextWireframes });
                          }}
                          onMoveUp={() => {
                            if (index === 0) return;
                            const nextWireframes = [...content.wireframes];
                            const [currentItem] = nextWireframes.splice(index, 1);
                            nextWireframes.splice(index - 1, 0, currentItem);
                            setContent({ ...content, wireframes: nextWireframes });
                          }}
                          onMoveDown={() => {
                            if (index >= content.wireframes.length - 1) return;
                            const nextWireframes = [...content.wireframes];
                            const [currentItem] = nextWireframes.splice(index, 1);
                            nextWireframes.splice(index + 1, 0, currentItem);
                            setContent({ ...content, wireframes: nextWireframes });
                          }}
                          onRemove={() => {
                            setContent({
                              ...content,
                              wireframes: content.wireframes.filter((_, currentIndex) => currentIndex !== index),
                            });
                          }}
                        />
                      );
                    })}
                  </div>
                </div>
              ) : null}
              {editMode ? (
                <Button
                  type="button"
                  variant="outline"
                  className="rounded-full"
                  onClick={() => setContent({
                    ...content,
                    wireframes: [
                      ...content.wireframes,
                      normalizeWireframeItem({
                        id: `wireframe-${Date.now()}`,
                        pageName: "Nouvelle page editable",
                        vocabulary: "Décrivez ici les composants, la hiérarchie visuelle et les blocs fonctionnels de cette page.",
                        uxJustification: "Expliquez pourquoi cette mise en page est utile, lisible et adaptée au parcours utilisateur.",
                        image: {
                          src: landingImage,
                          alt: "Nouvelle maquette BentoFix",
                          title: "Visuel de la page",
                          caption: "Remplacez l'image, le titre et la description pour documenter une autre page.",
                        },
                      }, content.wireframes.length),
                    ],
                  })}
                >
                  <Plus className="mr-2 h-4 w-4" />
                  Ajouter une page de maquette
                </Button>
              ) : null}
            </div>
          </div>
        </Card>

        <Card className="print-page rounded-[2rem] border border-slate-200 bg-white p-8 shadow-sm dark:border-slate-700 dark:bg-slate-900/70">
          <div className="flex items-center gap-3">
            <Sparkles className="h-5 w-5 text-indigo-500" />
            <h2 className="text-2xl font-semibold text-slate-900 dark:text-slate-100">A3 - Prompts documentes</h2>
          </div>
          <p className="mt-3 text-sm leading-7 text-slate-700 dark:text-slate-300">
            Les prompts ci-dessous sont annotes pour expliquer ce qui etait attendu, le vocabulaire volontairement choisi et le resultat vise dans l'application.
          </p>
          <div className="mt-6 space-y-5">
            {content.prompts.map((item, index) => (
              <div key={`${item.title}-${index}`} className="print-avoid-break rounded-[1.75rem] border border-slate-200 bg-slate-50/70 p-6 dark:border-slate-700 dark:bg-slate-950/40">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-3">
                    <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">Prompt {index + 1}</p>
                    <EditableText value={item.title} onChange={(value) => {
                      const nextPrompts = [...content.prompts];
                      nextPrompts[index] = { ...item, title: value };
                      setContent({ ...content, prompts: nextPrompts });
                    }} editMode={editMode} className="text-xl font-semibold text-slate-900 dark:text-slate-100" />
                    <EditableText value={item.description} onChange={(value) => {
                      const nextPrompts = [...content.prompts];
                      nextPrompts[index] = { ...item, description: value };
                      setContent({ ...content, prompts: nextPrompts });
                    }} editMode={editMode} multiline className="text-sm text-slate-600 dark:text-slate-300" />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {item.tech.map((tech) => (
                      <Badge key={tech} className="border-slate-200 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
                        {tech}
                      </Badge>
                    ))}
                  </div>
                </div>
                <EditableText value={item.prompt} onChange={(value) => {
                  const nextPrompts = [...content.prompts];
                  nextPrompts[index] = { ...item, prompt: value };
                  setContent({ ...content, prompts: nextPrompts });
                }} editMode={editMode} multiline className="mt-4 whitespace-pre-wrap rounded-2xl bg-white p-4 text-sm leading-7 text-slate-700 dark:bg-slate-900 dark:text-slate-300" />
                <EditableText value={item.outcome} onChange={(value) => {
                  const nextPrompts = [...content.prompts];
                  nextPrompts[index] = { ...item, outcome: value };
                  setContent({ ...content, prompts: nextPrompts });
                }} editMode={editMode} multiline className="mt-4 text-sm text-slate-700 dark:text-slate-300" />
              </div>
            ))}
          </div>
          <div className="mt-6 space-y-8">
            <div className="print-avoid-break rounded-[1.75rem] border border-slate-200 bg-slate-50 p-6 dark:border-slate-700 dark:bg-slate-950/40">
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">Prompt avant</p>
              <EditableText value={content.beforePrompt} onChange={(value) => setContent({ ...content, beforePrompt: value })} editMode={editMode} multiline className="mt-4 whitespace-pre-wrap rounded-2xl bg-white p-4 text-sm leading-7 text-slate-700 dark:bg-slate-900 dark:text-slate-300" />
              <p className="mt-5 text-sm font-semibold text-slate-900 dark:text-slate-100">Maquette obtenue avec ce prompt faible</p>
              <div className="mt-4">
                <BadPromptStatsMockup />
              </div>
              {editMode ? (
                <EditableText value={content.beforeResult} onChange={(value) => setContent({ ...content, beforeResult: value })} editMode={editMode} multiline className="mt-4 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm leading-7 text-rose-800 dark:border-rose-500/20 dark:bg-rose-950/20 dark:text-rose-200" />
              ) : null}
            </div>
            <div className="print-avoid-break rounded-[1.75rem] border border-slate-200 bg-slate-50 p-6 dark:border-slate-700 dark:bg-slate-950/40">
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">Prompt apres</p>
              <EditableText value={content.afterPrompt} onChange={(value) => setContent({ ...content, afterPrompt: value })} editMode={editMode} multiline className="mt-4 whitespace-pre-wrap rounded-2xl bg-white p-4 text-sm leading-7 text-slate-700 dark:bg-slate-900 dark:text-slate-300" />
              <ImageUploader />
              {editMode ? (
                <EditableText value={content.afterResult} onChange={(value) => setContent({ ...content, afterResult: value })} editMode={editMode} multiline className="mt-4 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm leading-7 text-emerald-800 dark:border-emerald-500/20 dark:bg-emerald-950/20 dark:text-emerald-200" />
              ) : null}
            </div>
          </div>
          <div className="print-avoid-break mt-6 rounded-[1.75rem] border border-indigo-200 bg-indigo-50 p-6 dark:border-indigo-500/20 dark:bg-indigo-950/20">
            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">Pourquoi l'apres est meilleur</p>
            <div className="mt-4">
              <EditableList items={content.comparisonHighlights} editMode={editMode} onChange={(comparisonHighlights) => setContent({ ...content, comparisonHighlights })} addLabel="Ajouter un point de comparaison" multiline={false} />
            </div>
          </div>
        </Card>

        <Card className="print-page print-avoid-break rounded-[2rem] border border-slate-200 bg-white p-8 shadow-sm dark:border-slate-700 dark:bg-slate-900/70">
          <h2 className="text-2xl font-semibold text-slate-900 dark:text-slate-100">A4 - Communication PM</h2>
          <div className="mt-6 grid gap-6 xl:grid-cols-[1.25fr_0.95fr]">
            <div className="space-y-5">
              <div className="print-avoid-break space-y-4 rounded-[1.75rem] border border-slate-200 bg-slate-50 p-5 dark:border-slate-700 dark:bg-slate-950/40">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-lg font-semibold text-slate-900 dark:text-slate-100">3 user stories minimum</p>
                  {editMode ? (
                    <Button type="button" variant="outline" onClick={() => setContent({
                      ...content,
                      userStories: [...content.userStories, { id: `US-0${content.userStories.length + 1}`, actor: "acteur", goal: "action", benefit: "valeur metier", acceptanceCriteria: ["Critere a completer"] }],
                    })} className="rounded-full">
                      <Plus className="mr-2 h-4 w-4" />
                      Ajouter une user story
                    </Button>
                  ) : null}
                </div>
                <div className="space-y-4">
                  {content.userStories.map((story, index) => (
                    <UserStoryCard key={story.id} story={story} editMode={editMode} onChange={(nextStory) => {
                      const nextStories = [...content.userStories];
                      nextStories[index] = nextStory;
                      setContent({ ...content, userStories: nextStories });
                    }} onRemove={() => setContent({ ...content, userStories: content.userStories.filter((_, currentIndex) => currentIndex !== index) })} />
                  ))}
                </div>
              </div>
            </div>
            <div className="print-avoid-break space-y-5 rounded-[1.75rem] border border-slate-200 bg-slate-50 p-5 dark:border-slate-700 dark:bg-slate-950/40">
              <p className="text-lg font-semibold text-slate-900 dark:text-slate-100">Ticket de bug professionnel</p>
              <EditableText value={content.bugTicket.title} onChange={(value) => setContent({ ...content, bugTicket: { ...content.bugTicket, title: value } })} editMode={editMode} className="text-base font-semibold text-slate-900 dark:text-slate-100" />
              <EditableText value={content.bugTicket.environment} onChange={(value) => setContent({ ...content, bugTicket: { ...content.bugTicket, environment: value } })} editMode={editMode} multiline className="text-sm text-slate-700 dark:text-slate-300" />
              <div>
                <p className="mb-3 text-sm font-semibold text-slate-900 dark:text-slate-100">Etapes de reproduction</p>
                <EditableList items={content.bugTicket.steps} editMode={editMode} onChange={(steps) => setContent({ ...content, bugTicket: { ...content.bugTicket, steps } })} addLabel="Ajouter une etape" multiline={false} />
              </div>
              <EditableText value={content.bugTicket.expected} onChange={(value) => setContent({ ...content, bugTicket: { ...content.bugTicket, expected: value } })} editMode={editMode} multiline className="text-sm text-slate-700 dark:text-slate-300" />
              <EditableText value={content.bugTicket.observed} onChange={(value) => setContent({ ...content, bugTicket: { ...content.bugTicket, observed: value } })} editMode={editMode} multiline className="text-sm text-slate-700 dark:text-slate-300" />
              <EditableText value={content.bugTicket.priority} onChange={(value) => setContent({ ...content, bugTicket: { ...content.bugTicket, priority: value } })} editMode={editMode} className="text-sm font-semibold text-amber-700 dark:text-amber-300" />
            </div>
          </div>
        </Card>

        <QuoteTable quote={content.quote} editMode={editMode} onChange={(quote) => setContent({ ...content, quote })} />

      </div>

      <Button
        type="button"
        size="icon"
        onClick={() => setEditMode((value) => !value)}
        className="print-hide fixed bottom-6 right-6 z-50 h-14 w-14 rounded-full bg-slate-900 text-white shadow-xl hover:bg-slate-700 dark:bg-emerald-600 dark:hover:bg-emerald-500"
        aria-label={editMode ? "Fermer l'edition" : "Ouvrir le mode edition"}
      >
        <Pencil className="h-5 w-5" />
      </Button>
    </section>
  );
}

