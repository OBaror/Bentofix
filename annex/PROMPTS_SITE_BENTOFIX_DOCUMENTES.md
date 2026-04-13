# Prompts Documentés - BentoFix

Ce document sert au rendu projet: il montre la différence entre un prompt vague et un prompt professionnel appliqué au site actuel, avec un vocabulaire technique précis, des contraintes métier, ainsi que des indications explicites sur l'authentification et les données API.

## Prompt 1 - Auth BentoFix annoté

### Objectif

Générer un écran d'authentification crédible pour BentoFix, adapté à une plateforme de gestion locative, maintenance et messagerie.

### Prompt pro

```text
Conçois un écran d'authentification premium pour BentoFix, plateforme SaaS française de gestion locative et maintenance. Crée une interface responsive de connexion et d'inscription avec séparation claire des parcours locataire, propriétaire et prestataire, champs email et mot de passe sécurisés, toggle d'affichage du mot de passe, lien mot de passe oublié, indication de confirmation email, continuité d'onboarding prestataire, footer juridique discret, dark mode propre, branding crédible, hiérarchie visuelle élégante, cards arrondies, contrastes accessibles, labels en français et états d'erreur réalistes.
```

### Pourquoi il est bon

- Il précise le contexte produit: gestion locative + maintenance + multi-rôles.
- Il impose la responsivité, le dark mode et l'accessibilité.
- Il mentionne les cas métier réels: confirmation email, onboarding prestataire, états d'erreur.

### Données / Auth à documenter

- Source auth: Supabase Auth.
- États à couvrir: connecté, non connecté, email non confirmé, erreur d'inscription, erreur de login.
- Rôles impactés: `locataire`, `proprietaire`, `provider`, `admin`.

### Version vague à éviter

```text
Conçois une page de connexion pour une application immobilière.
```

Cette version produit généralement une page générique, sans hiérarchie métier, sans signal de sécurité, et sans lien avec le flux réel BentoFix.

## Prompt 2 - Planning maintenance locataire annoté

### Objectif

Décrire précisément la page qui a le plus évolué visuellement et fonctionnellement, idéale pour illustrer la différence entre un prompt basique et un prompt pro.

### Prompt pro

```text
Conçois un écran réaliste de planning maintenance locataire pour BentoFix, SaaS français de gestion immobilière. Affiche une section de dashboard responsive avec calendrier de maintenance, états de rendez-vous à la journée, cards de paiement pour loyer et acompte, CTA de replanification, style compatible dark mode, hiérarchie d'information forte, labels français réalistes, empilement mobile compact, système de cards élégant, wording spécifique locataire, légende maintenance, ombres subtiles, espacement premium de dashboard et niveau de finition digne d'une UI en production.
```

### Pourquoi il est bon

- Il définit le rôle exact: locataire.
- Il précise les modules visibles: calendrier, légende, paiements, reprogrammation.
- Il oriente le moteur de génération vers un vrai écran SaaS, pas une simple maquette décorative.
- Il encode la contrainte responsive et dark mode, qui étaient justement sensibles sur cette page.

### API / Données à documenter

- Paiements: table `transactions`.
- RDV maintenance: table `calendar_events`.
- Tickets impactés: table `maintenance_tickets`.
- Action métier: replanification d'intervention et réouverture du ticket.

### Version vague à éviter

```text
Conçois une page calendrier pour un locataire.
```

Cette version omet le métier maintenance, les paiements, les états du rendez-vous et la logique UX tenant.

## Prompt 3 - Notifications et messagerie annoté

### Objectif

Montrer un centre de notifications et de messages cohérent avec les derniers correctifs du site.

### Prompt pro

```text
Conçois un espace notifications et messagerie raffiné pour BentoFix avec filtres de notifications segmentés, compteur de messages non lus, chips d'alertes multi-types, labels français, lecture claire côté locataire, badges compacts dans la sidebar desktop, visibilité du badge messages sur mobile, flux de notifications en cards réalistes, contraste lu / non lu, catégories maintenance, finance et messages, finition SaaS moderne et dark mode accessible.
```

### Pourquoi il est bon

- Il capture les vraies améliorations apportées récemment: filtres, badges, multi-types.
- Il décrit la lecture UX attendue: non lu, lu, catégories, mobile + desktop.
- Il reste orienté produit réel, pas simple galerie de composants.

### API / Données à documenter

- Notifications: table `notifications`.
- Messages: tables `direct_messages` et `conversation_participants`.
- États critiques: `is_read`, filtres par `type`, compteur de non lus.

## Prompt 4 - Auth + onboarding prestataire annoté

### Objectif

Décrire un écran d'entrée dans l'espace prestataire qui montre la maturité produit et les contraintes d'abonnement.

### Prompt pro

```text
Conçois un écran premium d'accès prestataire et de continuité d'onboarding pour BentoFix. Affiche une interface SaaS française où un utilisateur professionnel authentifié est guidé vers l'activation prestataire, le statut d'abonnement, la complétion du profil, la configuration du planning, les préférences de missions et l'identité professionnelle. Utilise une UI claire de niveau dashboard, des repères billing réalistes, des indicateurs de progression d'onboarding, un langage visuel rassurant, des sections de formulaire soignées et un dark mode de qualité production.
```

### Pourquoi il est bon

- Il relie auth, billing et onboarding, au lieu de les traiter comme trois écrans sans lien.
- Il encode les dépendances métier du vrai produit.
- Il pousse vers un rendu crédible pour une soutenance produit.

### Auth / API à documenter

- Authentification Supabase.
- État d'abonnement prestataire.
- Profil `profiles` avec compatibilité `id` / `user_id`.
- Préférences de missions et disponibilité prestataire.

## Prompt 5 - API métier maintenance annoté

### Objectif

Décrire un écran métier à forte valeur démonstrative, utile pour expliquer que l'interface dépend d'un workflow backend précis.

### Prompt pro

```text
Conçois un écran de workflow de mission pour un prestataire de maintenance dans BentoFix. L'interface doit refléter une vraie machine d'états pilotée par le backend: affectation prestataire en attente de confirmation, actions d'acceptation ou de refus, visite de diagnostic, création de devis, validation du devis par le payeur, planification d'une seconde intervention et envoi de la facture finale. Présente le tout comme une page de mission SaaS française de niveau production, avec status banners, logique de timeline, actions conditionnelles, contexte billing, priorité claire des CTA et UI élégante compatible dark mode.
```

### Pourquoi il est bon

- Il décrit explicitement la machine d'états.
- Il relie interface, notifications, devis, facture et scheduling.
- Il donne au générateur assez de contexte pour produire une interface métier crédible.

### API métier à documenter

- Ticket maintenance: `maintenance_tickets`.
- Créneaux: `provider_slots`.
- Planning: `calendar_events`.
- Notifications: `notifications`.
- RPC métier: acceptation/refus affectation, validation devis, replanification.

## Prompt avant / après convaincant

### Avant - vague et basique

```text
Conçois une page de dashboard pour une application de gestion immobilière avec un calendrier et quelques cards.
```

### Après - pro, convaincant, fidèle au site actuel

```text
Conçois un dashboard premium français de planning maintenance locataire pour BentoFix, SaaS de gestion immobilière de niveau production. L'écran doit inclure un calendrier d'interventions responsive avec états colorés, une légende maintenance, un flux de replanification actionnable, des cards de paiement loyer et acompte, un wording explicite côté locataire, une composition haut de gamme, une profondeur subtile, une densité de données réaliste, des labels français, une UI prête pour notifications, une compatibilité dark mode, un empilement mobile-first et une hiérarchie visuelle alignée sur un produit SaaS moderne.
```

### Ce que montre la différence

- Le prompt avant décrit une forme, pas un produit.
- Le prompt après décrit le rôle utilisateur, les composants métier, la logique UX, la densité réelle et le niveau de finition.
- Le rendu avant sera souvent interchangeable avec n'importe quel template.
- Le rendu après est beaucoup plus proche de l'interface actuelle de BentoFix.
