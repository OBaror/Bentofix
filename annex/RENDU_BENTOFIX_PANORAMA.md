# Rendu BentoFix - Version dossier éditable

## Partie A - Dossier de spécification

### Présentation du projet

BentoFix est une solution SaaS française de gestion locative et de maintenance. Le produit centralise la réservation, la gestion documentaire, la maintenance, la messagerie, les paiements, le suivi des devis et la relation entre locataires, propriétaires, prestataires et administrateurs.

### Vision du produit

L'objectif de BentoFix est de transformer une gestion immobilière fragmentée en un parcours numérique unique, traçable et lisible. L'application ne fonctionne pas comme un simple annuaire, mais comme un cockpit de pilotage métier.

### Vision technique

- Frontend: React, TypeScript, Tailwind CSS, Shadcn UI.
- Backend: Supabase, PostgreSQL, Realtime, Storage.
- Authentification: Supabase Auth.
- Paiement: Stripe.
- Logique métier: gestion des tickets, notifications, planning, devis, factures, score et workflow maintenance.

### Design et UX

Le design de BentoFix s'appuie sur un layout de type Bento Grid, une hiérarchisation forte des cards, un dark mode exploitable, une navigation mobile cohérente, et des signaux sémantiques clairs pour la maintenance, les paiements et les statuts d'intervention.

## Visuels intégrés

- Maquette 1: accueil déconnecté.
- Maquette 2: dashboard propriétaire.
- Maquette 3: profil mobile et abonnement.
- Comparatif avant/après: planning locataire reproduit dans la page de rendu.

## Prompts documentés en français

### Prompt 1 - Authentification

Conçois un écran d'authentification premium pour BentoFix, plateforme SaaS française de gestion locative et maintenance. Crée une interface responsive de connexion et d'inscription avec séparation claire des parcours locataire, propriétaire et prestataire, champs email et mot de passe sécurisés, CTA principal visible, lien mot de passe oublié, indication de confirmation email, continuité d'onboarding prestataire, footer juridique discret, hiérarchie visuelle nette, dark mode propre, contrastes accessibles et labels en français.

### Prompt 2 - Planning maintenance

Conçois un écran de planning maintenance locataire pour BentoFix, SaaS français de gestion immobilière. Affiche un calendrier d'interventions avec états colorés, légende métier, CTA de replanification, cards de loyers et d'acomptes, wording spécifique locataire, composition haut de gamme, responsive mobile-first, dark mode fiable, densité de données réaliste, labels en français et hiérarchie visuelle cohérente avec une interface SaaS premium en production.

### Prompt 3 - Notifications et messages

Conçois un espace notifications et messages pour BentoFix avec filtres par type, badge de messages non lus, flux de notifications en cards, distinction lu / non lu, catégories maintenance, finance et messagerie, affichage mobile et desktop cohérent, dark mode accessible, labels français et rendu SaaS soigné prêt pour une démo produit.

### Prompt 4 - Onboarding prestataire

Conçois une page d'activation prestataire BentoFix après authentification, avec statut d'abonnement, progression d'onboarding, configuration du planning, préférences de missions, identité professionnelle, sections de formulaire claires, CTA cohérents, signaux de confiance et dark mode de qualité production. L'interface doit rester très lisible et fidèle à un SaaS métier français.

### Prompt 5 - Workflow API maintenance

Conçois une page de workflow maintenance prestataire pour BentoFix reflétant une logique backend réelle: affectation en attente, acceptation ou refus de mission, diagnostic, création de devis, validation par le payeur, replanification de seconde intervention, puis facture finale. Présente des status banners, des CTA hiérarchisés, une timeline d'étapes, le contexte financier et un design dark mode premium avec labels en français.

## Comparatif avant / après prompt

### Prompt avant

Conçois une page simple de gestion immobilière avec un calendrier et quelques cards de suivi.

### Prompt après

Conçois une page premium de planning maintenance locataire pour BentoFix, SaaS français de gestion immobilière, avec calendrier d'interventions coloré, légende métier, CTA de replanification, cards financières loyers et acomptes, wording locataire explicite, responsive mobile-first, dark mode fiable, densité de données réaliste, layout élégant et hiérarchie visuelle digne d'un produit SaaS en production.

### Différence attendue

- Le prompt avant produit un visuel générique, peu différencié, proche d'un template.
- Le prompt après produit un écran plus proche du site réel, plus dense, plus métier et plus crédible pour une soutenance.