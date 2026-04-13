# Audit du livrable BentoFix

## Hypothese d'analyse

Ce document audite le fichier suivant, qui semble etre ton livrable principal :

- `PANORAMA  langage SaaS projet.pdf`

Si ce n'est pas le bon fichier, il faudra refaire le meme audit sur le bon document.

---

## Resume rapide

Ton livrable couvre deja une grosse partie du barème. Il n'est pas vide, il est structure, et il contient de la matiere sur :

- la vision produit
- l'architecture technique
- le design system
- plusieurs prompts
- des user stories
- un bug ticket
- une estimation de devis

Le probleme principal n'est pas l'absence totale de contenu.
Le probleme principal est que plusieurs criteres demandes par le PDF de consignes sont seulement partiellement couverts, ou pas presentes dans le bon format attendu.

En l'etat, le livrable peut viser une note correcte, mais il laisse encore des points faciles a recuperer.

---

## Ce qui est deja present

### A1. Vision technique

Present :

- distinction frontend / backend
- APIs externes citees : Supabase Auth, Stripe, Google API
- parcours utilisateur type present

### A2. Design & UX

Present :

- reference a des inspirations visuelles reelles : Linear, Vercel, Revolut, Mobbin
- design system cite : Shadcn/UI
- tokens cites : couleurs, radius, spacing
- justification UX sur la bottom bar et la structure Bento

### A3. Prompts

Present :

- plusieurs prompts detailles
- une section avant / apres

### A4. Communication PM

Present :

- 3 user stories
- 1 ticket de bug
- 1 estimation de devis

---

## Ce qui manque ou reste trop faible

## A1. Vision technique

### Manques

- Il manque un schema technique simple et visuel de l'architecture.
- Le parcours utilisateur est present, mais il reste trop generique.
- Le role exact de chaque API pourrait etre formule de maniere plus concrete et plus reliee a l'app reelle.

### Ce qu'il faut ajouter

- Un mini schema : Frontend React -> Supabase Auth -> PostgreSQL -> Storage -> Stripe -> Google Maps.
- Un parcours utilisateur complet par role, pas seulement un exemple global.
- Une phrase claire sur ce qui est execute dans le navigateur et ce qui est securise cote Supabase.

### Risque pour la note

Tu peux avoir une note correcte sur A1, mais pas la note maximale si tu ne rends pas l'architecture plus explicite et plus visuelle.

---

## A2. Design & UX

### Manques

- Les wireframes sont mentionnes, mais dans le texte extrait on ne voit pas d'annotation exploitable.
- Le barème demande des wireframes annotes avec du vocabulaire technique precise : `navbar`, `hero`, `cards`, `grid`, `footer`.
- La justification UX est presente, mais elle gagnerait a comparer plus clairement une solution choisie contre une alternative rejetee.

### Ce qu'il faut ajouter

- 3 wireframes annotés noir sur blanc avec les labels UI visibles.
- Sous chaque wireframe, une legende : `navbar`, `sidebar`, `CTA`, `cards`, `grid`, `footer`, `tabs`, `bottom bar`.
- Une comparaison courte du type :
  - bottom bar mobile choisie
  - menu hamburger non retenu
  - raison : meilleure utilisation a une main

### Risque pour la note

Le contenu UX est bon sur le fond, mais il manque probablement la forme attendue pour obtenir la note maximale.

---

## A3. Prompts documentes

### Manques

- Le PDF demande 5 meilleurs prompts annotés.
- Dans ton livrable, les prompts sont bien la, mais ils ne sont pas vraiment annotes.
- Il manque pour chaque prompt :
  - pourquoi ces mots ont ete choisis
  - ce qui etait attendu
  - ce qui a ete effectivement obtenu
- Le prompt specifique de mise en place de l'authentification n'apparait pas clairement comme une section distincte.
- Le prompt utilise pour l'integration de l'API externe n'est pas clairement isole non plus.

### Ce qu'il faut ajouter

- Garde seulement 5 prompts forts.
- Pour chacun, ajoute 3 blocs :
  - `Pourquoi ce prompt`
  - `Resultat attendu`
  - `Resultat obtenu`
- Ajoute un sous-titre explicite :
  - `Prompt d'authentification Supabase`
  - `Prompt d'integration Stripe` ou `Prompt d'integration Google Maps`
- Ton avant/apres existe deja, mais il faut mieux expliquer ce qui change dans le resultat concret.

### Risque pour la note

C'est un des points qui peut te faire perdre beaucoup de points alors que le contenu existe deja. Le probleme est surtout editorial.

---

## A4. Communication PM

### Manques

- Les 3 user stories sont presentes, mais sans criteres d'acceptation.
- Or le barème demande explicitement des criteres d'acceptation.
- Le ticket de bug est present et propre.
- Le devis est present, mais il gagnerait a mieux distinguer les grosses features du MVP reel.

### Ce qu'il faut ajouter

- Sous chaque user story, ajoute 3 a 5 criteres d'acceptation.

Exemple :

- L'utilisateur peut selectionner une photo depuis mobile.
- La photo est envoyee dans Supabase Storage.
- Un message d'erreur s'affiche si l'upload echoue.
- La photo est visible dans le ticket apres validation.

- Pour le devis, ajoute une phrase de methode :
  - base sur un TJM de 600 EUR
  - estimation MVP
  - hors maintenance corrective et hebergement

### Risque pour la note

A4 est proche d'etre bon, mais les criteres d'acceptation manquants sont un vrai trou par rapport au barème.

---

## B1. Application fonctionnelle

### Ce que le livrable devrait encore mieux montrer

- Le document ne semble pas montrer clairement le lien public de l'application.
- Le document ne semble pas donner une preuve simple que l'auth fonctionne reellement.
- Le document ne semble pas lister un scenario de demonstration clair avec 3 pages minimum.

### Ce qu'il faut ajouter

- Le lien public exact de l'app.
- Une mini section `Scenario de demo` avec :
  - landing page
  - login
  - dashboard
  - feature metier

### Risque pour la note

L'app peut etre bonne, mais si le livrable ne montre pas comment la verifier, tu perds de la force sur la coherence dossier/app.

---

## B2. API externe

### Manques

- Les APIs sont citees dans A1, mais la preuve de leur usage reel n'est pas assez demonstrative dans le livrable.
- On comprend que Stripe et Google sont utilises, mais pas forcement quel ecran montre quoi, ni quelle action doit etre testee.

### Ce qu'il faut ajouter

- Une sous-section `API externe en demonstration`.
- Pour Stripe :
  - page concernee
  - action utilisateur
  - resultat attendu
- Pour Google Maps / Google Places :
  - page concernee
  - champ d'adresse
  - resultat attendu

### Risque pour la note

Tu peux valider B2, mais pas maximiser sans preuve d'usage concret.

---

## B3. Design & Responsive

### Manques

- Le responsive est defendu dans le texte, mais pas prouve.
- Il manque idealement des captures desktop et mobile.
- Le livrable parle bien du dark mode, mais il manque des preuves visuelles reliees a l'app finale.

### Ce qu'il faut ajouter

- 3 captures desktop.
- 3 captures mobile.
- Une ligne `Responsive verifie sur mobile et desktop` avec exemples de pages.

### Risque pour la note

Le jury peut croire que le responsive existe, mais sans preuve il est difficile d'aller chercher la note max.

---

## B4. Coherence Spec / App

### Manques

- Le livrable ne montre pas assez une correspondance explicite entre ce qui est specifie et ce qui est reellement construit.
- Les prompts sont riches, mais ils ne sont pas relies page par page au resultat final.
- Il manque un tableau de correspondance simple.

### Ce qu'il faut ajouter

- Un tableau a 3 colonnes :
  - `Ce qui etait specifie`
  - `Prompt / choix technique`
  - `Ce qui existe dans l'app`

Exemples de lignes :

- Dashboard multi-role -> Prompt 1 -> dashboard avec role routing.
- Auth Supabase -> prompt auth -> login / signup / reset.
- Paiement Stripe -> prompt abonnement -> billing page + checkout.
- Recherche prestataire -> prompt marketplace -> ProviderSearch + PublicProviderProfile.

### Risque pour la note

C'est probablement le plus gros manque de la partie B dans le livrable actuel.

---

## Elements probablement absents ou insuffisamment visibles

Voici la liste la plus utile en mode checklist.

### Checklist des manques a corriger

- Ajouter un schema technique visuel de l'architecture.
- Ajouter un parcours utilisateur par role.
- Ajouter 3 wireframes clairement annotés avec vocabulaire UI.
- Transformer les prompts en prompts commentes, pas juste listes.
- Ajouter un prompt auth explicite.
- Ajouter un prompt API externe explicite.
- Ajouter des criteres d'acceptation sous chaque user story.
- Ajouter le lien public exact de l'app.
- Ajouter une section de demonstration fonctionnelle de Stripe et Google Maps.
- Ajouter des captures desktop et mobile.
- Ajouter un tableau de coherence entre spec, prompts et app.

---

## Ce qui manque pour viser la note maximale

Si ton objectif est juste de ne rien oublier, les 3 ajouts les plus rentables sont :

1. Ajouter les criteres d'acceptation sous les 3 user stories.
2. Refaire la section prompts avec annotations + prompt auth + prompt API externe.
3. Ajouter un tableau final `Spec -> Prompt -> Ecran reel`.

Si tu fais seulement ces 3 corrections, ton livrable monte deja nettement.

---

## Proposition de structure finale corrigee

Tu peux reorganiser ton livrable final comme ceci :

1. Vision produit
2. A1. Vision technique
   - schema architecture
   - front / back
   - APIs externes
   - parcours par role
3. A2. Design & UX
   - references visuelles
   - 3 wireframes annotés
   - tokens
   - justification UX
4. A3. Prompts documentes
   - 5 prompts commentes
   - 1 avant / apres
   - 1 prompt auth
   - 1 prompt API externe
5. A4. Communication PM
   - 3 user stories + criteres d'acceptation
   - 1 bug ticket
   - 1 devis simplifie
6. Partie B
   - lien public
   - captures d'ecran
   - scenario de demo
   - tableau de coherence spec / app

---

## Conclusion

Ton livrable n'est pas mauvais. Il est deja plus riche que beaucoup de dossiers faibles.

Ce qui te manque, ce n'est pas tant du contenu technique supplementaire que :

- de la preuve
- de la structuration selon le barème exact
- de l'annotation explicite

Autrement dit : tu as beaucoup de matiere, mais il faut encore mieux la formater pour coller exactement a ce que le correcteur attend.

---

## Tout ce qu'il manque selon les consignes

Cette section reprend les manques de facon exhaustive, en collant au plus pres du PDF de consignes.

## Partie A - Dossier de specification

### A1. Vision technique - tout ce qu'il manque

- Un schema visuel simple de l'architecture.
- Une separation plus concrete entre frontend et backend.
- Une explication plus claire du role de chaque API externe dans l'app reelle.
- Un parcours utilisateur par role.
- Une phrase qui explique ce qui est execute dans le navigateur et ce qui est securise par Supabase.

### Ce qu'il faut ajouter dans le dossier

- Schema : `React + Tailwind + Shadcn/UI -> Supabase Auth -> PostgreSQL -> Supabase Storage -> Stripe -> Google Maps`.
- Parcours locataire.
- Parcours proprietaire.
- Parcours prestataire.
- Parcours admin.

### Texte que tu peux ajouter

`Le frontend BentoFix est developpe avec React, Tailwind CSS et Shadcn/UI. Il gere l'affichage des pages, les formulaires, les interactions utilisateur et la navigation multi-role. Le backend s'appuie sur Supabase, qui fournit l'authentification, la base PostgreSQL, le stockage des fichiers et une partie de la logique securisee via policies RLS et fonctions serveur. Stripe est utilise pour la gestion des abonnements et paiements, tandis que Google Maps / Google Places est utilise pour la saisie assistee d'adresse et la geolocalisation des biens.`

### Resultat attendu pour A1

- Le correcteur comprend en 30 secondes comment fonctionne BentoFix.
- Il voit clairement le front, le back, les APIs et le parcours principal.

### Resultat obtenu si tu ajoutes cela

- A1 devient beaucoup plus defensable et plus proche de la note maximale.

---

### A2. Design & UX - tout ce qu'il manque

- 3 wireframes reellement exploitables.
- Des annotations avec le vocabulaire UI demande dans le PDF.
- Une justification UX comparee a une alternative.
- Des references visuelles reliees a des choix concrets d'ecran.

### Ce qu'il faut ajouter dans le dossier

- Wireframe 1 : Landing Page.
- Wireframe 2 : Dashboard principal.
- Wireframe 3 : Page metier forte, par exemple marketplace prestataire ou billing.
- Pour chaque wireframe, annoter : `navbar`, `hero`, `CTA`, `cards`, `grid`, `sidebar`, `footer`, `bottom bar`, `tabs`.

### Ce qu'il faut ecrire en plus

`La navigation mobile a privilegie une bottom bar plutot qu'un menu hamburger. Ce choix a ete retenu car il permet une utilisation a une seule main, plus adaptee au contexte terrain des locataires et prestataires. A l'inverse, un menu hamburger aurait augmente le nombre de taps et ralenti l'acces aux actions principales.`

### Resultat attendu pour A2

- Le correcteur voit que les choix visuels ne sont pas decoratifs mais justifies.

### Resultat obtenu si tu ajoutes cela

- A2 passe d'une bonne intuition UX a une vraie section academiquement solide.

---

### A3. Prompts documentes - tout ce qu'il manque

- 5 prompts selectionnes et non une liste trop large.
- Une annotation pour chaque prompt.
- Le prompt d'authentification.
- Le prompt d'integration API externe.
- Un vrai avant / apres commenté.
- Le lien entre prompt et resultat visible dans l'app.

### Structure ideale pour chaque prompt

Pour chaque prompt, il faut ajouter :

- `Prompt`
- `Pourquoi ce prompt`
- `Resultat attendu`
- `Resultat obtenu`

### 5 prompts que tu peux garder

1. Dashboard multi-role.
2. Marketplace prestataires.
3. Gestion abonnements.
4. Messagerie temps reel.
5. Securite et RLS.

### Prompt manquant 1 - integration authentification

Tu m'as dit qu'il manque aussi les 2 prompts d'integration d'API. Le premier a ajouter est celui-ci.

#### Prompt d'authentification Supabase

`ACTION : Mets en place une authentification complete avec Supabase Auth sur BentoFix.
1. Cree une page /auth avec deux modes : connexion et inscription.
2. Utilise Supabase Auth en email / password.
3. Gere les cas suivants : inscription, connexion, mot de passe oublie, reset password, email non confirme.
4. Une fois connecte, redirige l'utilisateur vers /dashboard.
5. Protege toutes les pages internes avec un guard si la session n'existe pas.
6. Si l'utilisateur tente d'acceder a une page reservee a un autre role, redirige-le vers son dashboard.
7. Ajoute des messages toast clairs pour succes, erreur et verification d'email.
8. Respecte le design existant en Shadcn/UI avec version desktop et mobile.`

#### Pourquoi ce prompt

- Il utilise le vocabulaire technique attendu : route protegee, session, redirection, Supabase Auth, reset password.
- Il couvre une fonctionnalite obligatoire du sujet.
- Il demande des comportements mesurables.

#### Resultat attendu

- Une page de login / inscription fonctionnelle.
- Un reset password exploitable.
- Une redirection apres connexion.
- Des pages protegees.
- Une gestion multi-role cohérente.

#### Resultat obtenu

Tu peux ecrire ceci dans ton livrable :

`Ce prompt a permis de mettre en place une authentification complete avec Supabase. L'application dispose d'une page d'authentification avec connexion, inscription, verification d'email et reinitialisation du mot de passe. Une fois connecte, l'utilisateur est redirige vers son dashboard et les pages internes sont protegees par des guards de route.`

---

### Prompt manquant 2 - integration API externe

Comme le sujet impose au moins une API externe, tu dois isoler un prompt d'integration d'API.

Tu peux en mettre deux dans le dossier pour etre plus fort : Stripe et Google Maps.

#### Prompt d'integration Stripe

`ACTION : Integre Stripe dans BentoFix pour gerer les abonnements payants et l'acces aux fonctionnalites premium.
1. Cree une page Billing permettant d'afficher les plans disponibles depuis la base.
2. Ajoute un bouton de souscription qui declenche un checkout Stripe securise.
3. Une fois le paiement confirme, mets a jour le plan de l'utilisateur et ses droits d'acces.
4. Ajoute un acces au portail client Stripe pour gerer l'abonnement.
5. Affiche des messages de succes, erreur et statut d'abonnement dans l'interface.
6. Conserve le design BentoFix existant avec composants Shadcn/UI.`

#### Pourquoi ce prompt

- Il relie directement l'API Stripe a une feature visible.
- Il couvre un vrai besoin metier.
- Il reste mesurable dans la demo.

#### Resultat attendu

- Page billing.
- Checkout Stripe.
- Retour utilisateur apres paiement.
- Portail client.
- Mise a jour de l'abonnement.

#### Resultat obtenu

`Ce prompt a permis d'integrer Stripe dans BentoFix pour les abonnements et paiements. L'utilisateur peut consulter les offres, lancer un checkout Stripe, puis gerer son abonnement depuis un portail client. Le systeme prend en compte l'etat de l'abonnement pour debloquer certaines fonctionnalites, notamment l'activation de l'espace prestataire.`

#### Prompt d'integration Google Maps / Google Places

`ACTION : Integre Google Places et Google Maps dans BentoFix pour fiabiliser la saisie d'adresse et enrichir les parcours immobiliers.
1. Ajoute un champ d'adresse avec autocompletion Google Places dans le formulaire de creation de bien.
2. Force l'utilisateur a choisir une suggestion reelle plutot qu'un texte libre.
3. Recupere l'adresse formatee et les coordonnees associees.
4. Affiche un apercu cartographique sur la fiche du bien.
5. Utilise les coordonnees pour faciliter la recherche et la visualisation des biens ou prestataires.
6. Prevois un message d'erreur si la cle API Google est absente ou si le service est indisponible.`

#### Pourquoi ce prompt

- Il montre une deuxieme API externe concrète.
- Il relie l'integration technique a une vraie valeur UX.

#### Resultat attendu

- Saisie d'adresse assistee.
- Adresse verifiee.
- Coordonnees exploitables.
- Carte ou apercu visuel.

#### Resultat obtenu

`Ce prompt a permis d'integrer Google Places dans les formulaires de biens pour fiabiliser la saisie d'adresse et recuperer des coordonnees exploitables. Le resultat visible est une adresse verifiee, plus coherente pour les fiches de biens et plus exploitable pour les parcours immobiliers et la geolocalisation.`

---

### Avant / apres - ce qu'il manque reellement

Le PDF demande un avant / apres convaincant.

### Ce que tu peux ajouter

#### Avant

`Cree une page de statistiques pour les proprietaires.`

#### Apres

`Ameliore la page Stats proprietaire pour la transformer en dashboard analytique interactif.
1. Conserve la sidebar et le header existants.
2. Ajoute un selecteur de bien pour filtrer les donnees.
3. Affiche 3 blocs KPI : biens, tickets, taux de resolution.
4. Ajoute un graphique incidents par categorie et un graphique flux financier.
5. Mets a jour les requetes pour filtrer les donnees par property_id.
6. Respecte le design Pure Light en desktop et dark mode en mobile.`

#### Pourquoi la version amelioree est meilleure

- Elle precise les composants.
- Elle nomme les donnees attendues.
- Elle contraint la structure.
- Elle reduit l'ambiguite du rendu.

#### Resultat attendu

- Un dashboard mesurable.
- Des cartes KPI.
- Des graphiques filtres par bien.

#### Resultat obtenu

`Le prompt ameliore produit une page plus proche d'un dashboard SaaS professionnel, avec objectifs fonctionnels clairs, structure predefinie et traitement de vraies donnees.`

---

### A4. Communication PM - tout ce qu'il manque

- Les criteres d'acceptation sous les user stories.
- Une meilleure qualification du devis.

### 3 user stories completees avec criteres d'acceptation

#### User Story 1

`En tant que locataire, je veux uploader une photo de mon incident afin que le reparateur diagnostique le probleme avant de se deplacer.`

Critères d'acceptation :

- Le locataire peut ajouter une image depuis la page de creation de ticket.
- Le fichier est envoye vers le stockage Supabase.
- Si l'upload echoue, un message d'erreur apparait.
- La photo reste associee au ticket apres validation.

#### User Story 2

`En tant que gestionnaire, je veux changer le statut d'un ticket afin de tenir le locataire informe en temps reel.`

Critères d'acceptation :

- Le proprietaire peut modifier le statut depuis son interface.
- Le nouveau statut est sauvegarde en base.
- Le locataire voit le changement sans ambiguité.
- Une notification ou un indicateur de mise a jour est visible.

#### User Story 3

`En tant que proprietaire, je veux payer mon abonnement via Stripe afin de debloquer la gestion illimitee.`

Critères d'acceptation :

- Le proprietaire voit les plans disponibles.
- Il peut cliquer sur un bouton d'abonnement.
- Il est redirige vers Stripe Checkout.
- A son retour, le statut d'abonnement est mis a jour.
- Les fonctionnalites payantes deviennent accessibles.

---

## Partie B - Application fonctionnelle

### B1. Tout ce qu'il manque dans le livrable

- Le lien public de l'application.
- Une preuve simple que l'auth est fonctionnelle.
- Un scenario de demo en 4 ou 5 etapes.

### Scenario de demo que tu peux ajouter

`1. Ouverture de la landing page publique.
2. Connexion avec un compte de demonstration.
3. Redirection automatique vers le dashboard adapte au role.
4. Demonstration d'une action metier principale.
5. Affichage d'une page protegee inaccessible sans session.`

### Resultat attendu

- Le correcteur sait quoi tester.

### Resultat obtenu

- Le livrable devient plus credibile car il montre comment verifier l'application.

---

### B2. Tout ce qu'il manque sur l'API externe

- Une vraie section `API externe en demonstration`.
- Une preuve fonctionnelle par ecran.
- Une action utilisateur et un resultat attendu.

### Texte que tu peux ajouter

#### Demonstration Stripe

- Page : Billing.
- Action : l'utilisateur choisit un plan payant puis clique sur le bouton de souscription.
- Resultat attendu : redirection vers Stripe Checkout puis retour avec mise a jour de l'etat d'abonnement.

#### Demonstration Google Places / Maps

- Page : creation ou edition d'un bien.
- Action : l'utilisateur saisit une adresse et selectionne une suggestion Google Places.
- Resultat attendu : adresse formatee, coordonnees recuperees, et apercu cartographique exploitable.

---

### B3. Tout ce qu'il manque sur le responsive

- Captures desktop.
- Captures mobile.
- Une phrase de validation responsive.

### Texte que tu peux ajouter

`Le responsive a ete verifie sur desktop et mobile. La landing page, l'authentification, le dashboard et la page Billing conservent une navigation fluide, avec adaptation des cartes, de la sidebar et de la bottom bar selon la taille d'ecran.`

---

### B4. Tout ce qu'il manque sur la coherence spec / app

- Un tableau de correspondance clair.

### Tableau que tu peux ajouter

| Ce qui etait specifie | Prompt / choix technique | Ce qui existe dans l'app |
| --- | --- | --- |
| Dashboard multi-role | Prompt aiguillage des profils | Dashboard avec rendu par role |
| Authentification Supabase | Prompt d'authentification | Login, signup, reset, routes protegees |
| Paiement d'abonnement | Prompt Stripe | Billing page + checkout + portal |
| Recherche prestataire | Prompt marketplace | Recherche, profil public, disponibilites |
| Securite des acces | Prompt RLS | Policies Supabase + guards de routes |

---

## Version courte de tout ce qu'il te manque

Si tu veux la version la plus directe possible, il te manque exactement :

1. Un schema d'architecture.
2. Un parcours utilisateur par role.
3. Trois wireframes annotés.
4. Une comparaison UX explicite.
5. Cinq prompts commentes.
6. Le prompt d'authentification.
7. Le prompt d'integration Stripe.
8. Le prompt d'integration Google Maps ou Google Places.
9. Un avant / apres mieux explique.
10. Les criteres d'acceptation des user stories.
11. Le lien public de l'application.
12. Un scenario de demonstration.
13. Une preuve visuelle du responsive.
14. Une section `API externe en demonstration`.
15. Un tableau `spec -> prompt -> resultat dans l'app`.

---

## Les ajouts les plus rentables pour gagner vite des points

1. Ajouter les 3 user stories avec criteres d'acceptation.
2. Ajouter les 2 prompts manquants : authentification et integration API.
3. Ajouter pour chaque prompt le bloc `Resultat attendu` et `Resultat obtenu`.
4. Ajouter 3 wireframes annotes.
5. Ajouter le tableau final de coherence spec / app.

---

## Devis simplifie pret a utiliser

Cette section est ecrite dans le bon esprit pour la partie A4 du sujet.

## Hypothese de chiffrage

- Base de calcul : TJM freelance de `600 EUR / jour`
- Perimetre : MVP web SaaS BentoFix
- Inclus : conception, developpement, integration, tests, mise en ligne initiale
- Non inclus : maintenance corrective apres livraison, hebergement, support long terme, couts Stripe / Google / Supabase

---

## Devis simplifie BentoFix

| Feature majeure | Contenu technique | Charge estimee | Cout estime |
| --- | --- | --- | --- |
| Authentification et gestion des roles | Inscription, connexion, reset password, protections de routes, redirections par role | 3 jours | 1 800 EUR |
| Dashboard multi-role | Dashboard locataire, proprietaire, prestataire, admin + logique d'aiguillage | 4 jours | 2 400 EUR |
| Gestion des biens immobiliers | CRUD biens, adresse, details du logement, liaison proprietaire / locataire | 4 jours | 2 400 EUR |
| Candidatures locatives et dossier | Depot de dossier, suivi des statuts, documents, validation proprietaire | 5 jours | 3 000 EUR |
| Ticketing maintenance | Creation ticket, statut, priorite, photo, detail ticket, suivi | 5 jours | 3 000 EUR |
| Marketplace prestataires | Recherche, filtres, profils publics, disponibilites, prise de contact | 5 jours | 3 000 EUR |
| Messagerie temps reel | Conversations privees, chat ticket, notifications non lues, temps reel | 4 jours | 2 400 EUR |
| BentoScore et signalements | Gestion des reports, score, moderation de base, historique | 3 jours | 1 800 EUR |
| Abonnements et paiements Stripe | Billing page, checkout, portail client, synchronisation abonnement | 4 jours | 2 400 EUR |
| Integration Google Maps / Places | Autocompletion adresse, geolocalisation, affichage carte | 2 jours | 1 200 EUR |
| Interface admin | Gestion utilisateurs, supervision, vues globales, controle des roles | 4 jours | 2 400 EUR |
| Tests et recette | Verification des parcours critiques, corrections, stabilisation | 3 jours | 1 800 EUR |
| Deploiement initial | Configuration environnement, build, mise en ligne, verification finale | 2 jours | 1 200 EUR |

| **Total** |  | **48 jours** | **28 800 EUR** |

---

## Version plus courte si le correcteur veut un format tres simple

| Feature | Temps | Cout |
| --- | --- | --- |
| Authentification + roles | 3 jours | 1 800 EUR |
| Dashboard multi-role | 4 jours | 2 400 EUR |
| Gestion locative et candidatures | 9 jours | 5 400 EUR |
| Maintenance et tickets | 5 jours | 3 000 EUR |
| Marketplace prestataires | 5 jours | 3 000 EUR |
| Messagerie | 4 jours | 2 400 EUR |
| Stripe + abonnements | 4 jours | 2 400 EUR |
| Google Maps / Places | 2 jours | 1 200 EUR |
| Admin + moderation | 4 jours | 2 400 EUR |
| Tests + deploiement | 5 jours | 3 000 EUR |

| **Total** | **45 jours** | **27 000 EUR** |

---

## Texte explicatif a coller sous le devis

`L'estimation a ete realisee comme si le projet etait confie a un freelance fullstack en charge du MVP complet. Le chiffrage repose sur un TJM de 600 EUR et couvre la conception technique, l'implementation, les integrations externes, les tests et la mise en ligne initiale. Le budget varie selon le niveau de finition souhaite, mais cette fourchette correspond a un produit SaaS fonctionnel et presentable en demonstration.`

---

## Quelle version choisir dans ton rendu

- Si tu veux faire simple : prends la `Version plus courte`.
- Si tu veux faire plus professionnel : prends le `Devis simplifie BentoFix` complet.
- Si tu veux maximiser la note : garde le tableau complet et ajoute juste en dessous le texte explicatif.