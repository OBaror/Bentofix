

### 📝 STRUCTURE DE LA BASE DE DONNÉES (À donner en premier)
*Avant de commencer les prompts, assure-toi que l'agent a bien en tête ce schéma final :*
* **profiles** : `id, role (tenant/owner/provider/admin), property_id, owner_id, subscription_tier (free/premium), full_name, avatar_url`.
* **properties** : `id, owner_id, title, address, invite_code (unique)`.
* **tickets** : `id, user_id, property_id, owner_id, provider_id, status, category, is_emergency, photo_url`.
* **ticket_messages** : `id, ticket_id, sender_id, content, created_at`.
* **tenant_reports** : `id, tenant_user_id, reported_by_user_id, severity (1-5), details`.
* **reservations** : `id, tenant_user_id, service_type, reservation_date, status`.

---

### 🚀 LES 10 PROMPTS À EXÉCUTER

#### **Prompt 1 : L'Aiguillage des Profils (Dashboard Multi-Rôles)**
> "ACTION : Transforme le Dashboard principal en un système d'aiguillage dynamique.
> 1. Détecte le 'role' de l'utilisateur dans la table 'profiles'.
> 2. Crée 4 composants distincts : `TenantDashboard`, `OwnerDashboard`, `ProviderDashboard`, et `AdminDashboard`.
> 3. Affiche le bon composant selon le rôle.
> 4. Ajoute un 'Guard' : si un utilisateur tente d'accéder à une page qui n'est pas de son rôle, redirige-le vers son dashboard."

#### **Prompt 2 : Système d'Invitation et d'Affiliation**
> "ACTION : Implémentation du lien Propriétaire-Locataire via Code.
> 1. Sur le `OwnerDashboard`, crée une section 'Mes Propriétés' avec le 'invite_code' visible pour chaque bien.
> 2. Sur le `TenantDashboard`, si 'property_id' est nul, affiche un champ 'Entrez votre code d'invitation'.
> 3. Logique : Quand le locataire valide le code, mets à jour son 'property_id' et son 'owner_id' dans son profil Supabase."

#### **Prompt 3 : Ticketing Avancé (Catégories et Urgences)**
> "ACTION : Amélioration du formulaire de création de ticket pour le Locataire.
> 1. Ajoute un menu déroulant 'Catégorie' (Plomberie, Électricité, etc.).
> 2. Ajoute un switch 'Urgence' (si activé, le ticket apparaît en rouge chez le propriétaire).
> 3. Injecte automatiquement le 'owner_id' du locataire dans le ticket lors de la création pour qu'il soit affilié direct."

#### **Prompt 4 : Le Chat interne aux Tickets (Messagerie)**
> "ACTION : Création du système de messagerie en temps réel dans les tickets.
> 1. Utilise la table 'ticket_messages'.
> 2. Dans la vue détaillée d'un ticket, crée une interface de chat (bulles de message).
> 3. Assure-toi que le Propriétaire, le Locataire et le Prestataire assigné peuvent tous écrire et lire les messages."

#### **Prompt 5 : Gestion des Prestataires (Assignation)**
> "ACTION : Flux de travail pour le Propriétaire.
> 1. Sur le Dashboard Propriétaire, ajoute un bouton 'Assigner un Prestataire' sur chaque ticket ouvert.
> 2. Affiche une liste des utilisateurs ayant le rôle 'provider'.
> 3. Une fois assigné, mets à jour 'provider_id' dans le ticket et fais apparaître le ticket sur le Dashboard du Prestataire."

#### **Prompt 6 : Système de Malus (BentoScore)**
> "ACTION : Implémentation du système de réputation des locataires.
> 1. Crée la table 'tenant_reports' si elle n'existe pas.
> 2. Permets au Propriétaire et au Prestataire d'envoyer un 'Signalement' (Malus) sur un locataire depuis un ticket résolu.
> 3. Sur le profil du locataire, calcule et affiche le 'BentoScore' (une jauge qui baisse en fonction du nombre et de la gravité des rapports)."

#### **Prompt 7 : Réservations Premium (Espaces Communs)**
> "ACTION : Système de réservation pour les utilisateurs Premium.
> 1. Vérifie si 'subscription_tier' est 'premium' dans le profil locataire.
> 2. Si oui, affiche une page 'Réservations' (Parking, Salle de sport).
> 3. Utilise la table 'reservations' pour stocker les dates et créneaux. Empêche les doublons sur le même créneau."

#### **Prompt 8 : Dashboard Admin (God Mode)**
> "ACTION : Création du Centre de Contrôle Admin.
> 1. Crée une vue accessible uniquement au rôle 'admin'.
> 2. Affiche des statistiques globales : nombre de tickets total, nombre d'erreurs signalées, liste de tous les utilisateurs.
> 3. Ajoute un bouton 'Support' pour que l'Admin puisse intervenir dans n'importe quel chat de ticket pour aider."

#### **Prompt 9 : Sécurité et RLS (Verrouillage Supabase)**
> "ACTION : Sécurisation de la base de données via les Policies RLS.
> 1. Configure les politiques Supabase pour que :
>    - Un locataire ne voie que SES tickets.
>    - Un propriétaire voie les tickets de SES propriétés.
>    - Un prestataire voie les tickets qui LUI sont assignés.
> 2. Teste les accès et affiche un message d'erreur clair si l'accès est refusé."

#### **Prompt 10 : Finalisation UX et Landing Page**
> "ACTION : Polissage final et Mise à jour de la Landing Page.
> 1. Intègre les sections 'Features' (BentoScore, Ticketing, Premium) et 'Pricing' (Free, Pro, Premium) vues précédemment.
> 2. Harmonise les couleurs (Mode sombre, style Bento, animations fluides).
> 3. Vérifie que le bouton 'Voir la démo' connecte bien aux comptes de test créés."

---

### 💡 Conseil d'utilisation :
Entre chaque prompt, vérifie bien que ton application tourne toujours sans erreur. Si un bug apparaît, demande à l'agent de le corriger **avant** de passer au prompt suivant.

