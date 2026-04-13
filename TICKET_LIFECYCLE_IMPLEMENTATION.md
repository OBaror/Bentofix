# 🎯 Guide d'Intégration: Automatisation du Cycle de Vie des Tickets

**Date**: 28 Mars 2026  
**Version**: 1.0  
**Objectif**: Implémenter l'automatisation complète des tickets avec gatekeeper, notifications temps réel et gestion financière

---

## 📑 Table des Matières

1. [Migrations SQL](#migrations-sql)
2. [Composants React](#composants-react)
3. [Architecture du Flux](#architecture-du-flux)
4. [Guide d'Utilisation](#guide-dutilisation)
5. [Checklist d'Intégration](#checklist-dintégration)
6. [API Reference](#api-reference)

---

## 🗄️ Migrations SQL

### Fichiers créés:

#### 1. `20260328150000_ticket_lifecycle_automation.sql`
**Contenu:**
- Ajout de colonnes à la table `tickets`:
  - `billing_party` (TEXT): qui paie - 'locataire' ou 'proprietaire'
  - `requires_owner_validation` (BOOLEAN): nécessite approbation du prop
  - `status_changed_at` (TIMESTAMP): quand le statut a changé
  - `quote_ready_at` (TIMESTAMP): quand le devis est prêt
  
- Table `ticket_history` pour audit trail:
  - Enregistre chaque changement de statut automatiquement
  - Stocke la raison, qui l'a causé, et les métadonnées

- Fonctions RPC clés:
  - `transition_ticket_status()`: Transition génériques avec logs
  - `auto_transition_on_slot_booked()`: Quand provider réserve un créneau
  - `auto_transition_on_quote_ready()`: Quand devis est prêt (détermine qui paie)
  - `auto_transition_on_owner_validation()`: Quand propriétaire valide budget
  - `get_ticket_full_context()`: Récupère ticket + histoire + profils
  - `can_search_providers()`: Vérifie si user peut chercher des providers

- Vue `owner_dashboard_tickets`: Affiche tous les tickets d'un propriétaire

- Politiques RLS mises à jour pour:
  - Propriétaires: voir tickets de leurs biens
  - Prestataires: voir tickets assignés
  - Locataires: créer/modifier tickets

#### 2. `20260328160000_role_enum_and_notifications.sql`
**Contenu:**
- Ajoute 'provider' à l'enum `app_role`
- Table `budget_approvals` pour tracker les décisions du propriétaire
- Triggers de notification automatiques:
  - Notifier locataire quand statut → 'validation_requise'
  - Notifier propriétaire quand doit valider budget
  - Notifier prestataire quand assigné
- Fonctions RPC:
  - `tenant_create_and_open_ticket()`: Crée + ouvre ticket en une seule opération
  - `owner_approve_budget()`: Approuve/rejette budget

### Étapes d'application:

```bash
# 1. Appliquer les migrations
cd /path/to/project
npx supabase migration up

# 2. Vérifier que les tables sont créées
npx supabase status

# 3. Tester les RPC (optionnel)
# Via Supabase Studio → SQL Editor
```

---

## ⚛️ Composants React

### 1. **TicketGatekeeper** (`src/components/TicketGatekeeper.tsx`)

**But**: Masque le contenu jusqu'à ce que l'utilisateur ait un ticket ouvert

**Props**:
```typescript
interface GatekeeperProps {
  children: React.ReactNode;  // Contenu à protéger (marketplace, provider search, etc)
  onBlocked?: () => void;     // Callback quand accès bloqué
}
```

**Utilisation**:
```typescript
<TicketGatekeeper>
  <ProviderMarketplace />
</TicketGatekeeper>
```

**Features**:
- ✅ Vérifie automatiquement les tickets ouverts
- ✅ Souscription réaltime (Supabase) - met à jour live
- ✅ Affiche message explicatif avec icône
- ✅ Hook `useCanSearchProviders()` pour vérifications supplémentaires

### 2. **OwnerTicketDashboard** (`src/components/OwnerTicketDashboard.tsx`)

**But**: Dashboard en temps réel pour propriétaire avec gestion automatique

**Features**:
- 📊 Statistiques en direct (tickets signalés, validations, en cours)
- 🔄 Souscription réaltime - mise à jour immédiate
- 🎨 Code couleur des statuts
  - 🔵 Bleu = Signalé (action locataire)
  - 🟡 Jaune = En attente
  - 🟠 Orange = Validation requise (action propriétaire)
  - 🟢 Vert = En cours
  - ✅ Vert = Résolu
- 💰 Vue de la facturation (qui paie)
- ✅ Boutons d'approbation/rejet de budget
- 📱 Filtres par statut

**Utilisation**:
```typescript
// Dans la page dashboard propriétaire
<OwnerTicketDashboard />
```

### 3. **CreateTicketForm** (`src/components/CreateTicketForm.tsx`)

**But**: Formulaire de création de ticket avec ouverture automatique

**Features**:
- 📝 Formulaire complet avec validation
- 📷 Upload de photos (stockage Supabase)
- 🚨 Marqueur d'urgence
- ✅ Crée + ouvre ticket en une seule opération
- 📧 Notification auto au propriétaire
- ✅ Message de succès avec prochaines étapes
- 🎯 Redirection vers marketplace

**Utilisation**:
```typescript
// Dans la page de création de ticket
<CreateTicketForm />
```

---

## 🏗️ Architecture du Flux

### 1️⃣ Locataire Crée un Ticket

```
┌─────────────────────────────────────┐
│ Locataire ouvre CreateTicketForm    │
│ (src/components/CreateTicketForm)   │
└──────────────┬──────────────────────┘
               │ Soumet formulaire
               ↓
┌──────────────────────────────────────┐
│ RPC: tenant_create_and_open_ticket() │
│ - Crée ticket dans DB                │
│ - Status = 'ouvert'                  │
│ - Enregistre dans ticket_history     │
│ - Crée notification pour propriétaire │
└──────────────┬──────────────────────┘
               │
               ↓
    ┌─────────────────────┐
    │ ✅ Ticket Ouvert    │
    │ Gatekeeper débloqué │
    └─────────────────────┘
               │
               ↓
  Locataire peut maintenant:
  • Accéder à la Marketplace
  • Chercher des prestataires
  • Réserver un créneau
```

### 2️⃣ Locataire Réserve un Prestataire

```
┌──────────────────────┐
│ Slot réservé         │
│ (par locataire)      │
└──────────┬───────────┘
           │ Trigger
           ↓
┌─────────────────────────────────────┐
│ Trigger: provider_slots.booked=true  │
└──────────┬───────────────────────────┘
           │
           ↓
┌──────────────────────────────────────┐
│ RPC: auto_transition_on_slot_booked()│
│ Status: ouvert → en_attente_devis    │
│ Enregistre dans ticket_history       │
└──────────────┬──────────────────────┘
               │
               ↓
    ┌─────────────────────────────┐
    │ Ticket: En Attente de Devis │
    │ Provider notifié            │
    └─────────────────────────────┘
```

### 3️⃣ Prestataire Envoie Devis

```
┌──────────────────────┐
│ Prestataire envoie   │
│ devis (quote créée)  │
└──────────┬───────────┘
           │ Déclenche
           ↓
┌────────────────────────────────────┐
│ RPC: auto_transition_on_quote_ready│
│ - Détermine qui paie               │
│   (si proprietaire → validation)   │
│ - Enregistre statut dans history   │
│ - Crée notification si validation  │
└────────┬─────────────────────────────┘
         │
         ↓
    ┌─────────────────────────────────┐
    │ SI Locataire paie:              │
    │ Status → 'en_cours'             │
    │ (providor peut commencer)       │
    └─────────────────────────────────┘
         OU
    ┌──────────────────────────────────┐
    │ SI Propriétaire paie:            │
    │ Status → 'validation_requise'    │
    │ Notification au propriétaire     │
    │ "Budget en attente d'approbation"│
    └──────────────────────────────────┘
```

### 4️⃣ Propriétaire Valide Budget

```
┌──────────────────────────────────────┐
│ Dashboard Propriétaire               │
│ (src/components/OwnerTicketDashboard)│
│ Voir ticket "Validation Requise"     │
└──────────┬───────────────────────────┘
           │ Clique "Approuver" ou "Rejeter"
           ↓
┌────────────────────────────────────┐
│ RPC: owner_approve_budget()        │
│ p_approved = true/false             │
└────────┬─────────────────────────────┘
         │
         ├─ SI Approuvé ─────────────────────┐
         │                                    │
         ↓                                    │
    ┌──────────────────┐           ┌─────────────────┐
    │ Status → en_cours│           │ Status → annule │
    │ Provider commence│           │ Ticket fermé    │
    │ Locataire notifé│           │ Locataire notifé│
    └──────────────────┘           └─────────────────┘
```

### 5️⃣ Fin du Ticket

```
┌──────────────────────┐
│ Travail terminé      │
│ Provider marque ok   │
└──────────┬───────────┘
           │ Update status
           ↓
┌────────────────────────────────────┐
│ Status → resolu                    │
│ Enregistre dans ticket_history     │
│ Notifie locataire + propriétaire   │
└────────────────────────────────────┘
           │
           ↓
    ┌──────────────────────┐
    │ ✅ Ticket Fermé      │
    │ Cycle Complet        │
    └──────────────────────┘
```

---

## 📖 Guide d'Utilisation

### Pour le Locataire

1. **Créer un Ticket**:
   - Aller à `/tickets/create` ou cliquer "Signaler un Problème"
   - Remplir formulaire (titre, description, catégorie)
   - Optionnel: télécharger photo
   - Marquer "Urgence" si pertinent
   - Soumettre → Ticket créé avec status 'ouvert'

2. **Rechercher Prestataire** (après ticket créé):
   - Gatekeeper débloqué automatiquement
   - Aller à `/marketplace`
   - Chercher prestataire par catégorie
   - Réserver créneau → Status change à 'en_attente_devis'

3. **Attendre Devis**:
   - Reçoit notification quand devis prêt
   - Si propriétaire doit payer: attendre approbation
   - Si lui doit payer: devis accepté automatiquement

### Pour le Propriétaire

1. **Dashboard**:
   - Aller à `/owner/dashboard` ou `/owner/tickets`
   - Voir tous les tickets de ses biens
   - Statuts codés en couleurs

2. **Actions Requises**:
   - **Signalé** (Bleu): Juste info, aucune action
   - **En Attente** (Jaune): Attendre que provider confirme
   - **Validation Requise** (Orange): ⚠️ ACTION REQUISE
     - Cliquer ticket pour voir détails + devis
     - Boutons "Approuver" ou "Rejeter"
     - Si Approuvé → Status 'en_cours'
     - Si Rejeté → Status 'annule'

3. **Suivi**:
   - Dashboard met à jour en temps réel
   - Recevoir notification à chaque changement critiques
   - Voir qui paie pour chaque réparation

### Pour le Prestataire

1. **Tickets Assignés**:
   - Voir sa liste de tickets assignés
   - Statuts codés par couleur
   - Voir info locataire + propriétaire

2. **Envoyer Devis**:
   - Créer quote pour le ticket
   - Système auto-détermine qui paie
   - Status change automatiquement

3. **Exécuter Travail**:
   - Une fois budget approuvé
   - Status 'en_cours' = permission de commencer
   - Marquer 'resolu' une fois terminé

---

## ✅ Checklist d'Intégration

### Phase 1: Base de Données ✅
- [ ] Exécuter migration `20260328150000_ticket_lifecycle_automation.sql`
- [ ] Exécuter migration `20260328160000_role_enum_and_notifications.sql`
- [ ] Vérifier tables dans Supabase Studio:
  - [ ] `ticket_history` existe
  - [ ] `budget_approvals` existe
  - [ ] Colonnes `billing_party`, `requires_owner_validation` dans `tickets`

### Phase 2: Intégration React ✅
- [ ] Ajouter `TicketGatekeeper.tsx` à `src/components/`
- [ ] Ajouter `OwnerTicketDashboard.tsx` à `src/components/`
- [ ] Ajouter `CreateTicketForm.tsx` à `src/components/`

### Phase 3: Pages & Routing ⏳
- [ ] Créer/mettre à jour page `/tickets/create` → utilise `CreateTicketForm`
- [ ] Créer/mettre à jour page `/owner/tickets` → utilise `OwnerTicketDashboard`
- [ ] Envelopper marketplace avec `<TicketGatekeeper>`
- [ ] Ajouter routes dans `App.tsx` ou router config

### Phase 4: Notifications Réaltime ⏳
- [ ] Tester souscriptions Supabase:
  ```typescript
  supabase.channel('owner-dashboard')
    .on('postgres_changes', ...)
    .subscribe()
  ```
- [ ] Vérifier que notifications s'affichent
- [ ] Tester push notifications (optionnel)

### Phase 5: Styling & UX ⏳
- [ ] Adapter couleurs aux design system
- [ ] Tester responsive (mobile)
- [ ] Tester états de chargement
- [ ] Tester messages d'erreur

### Phase 6: Tests ⏳
- [ ] Test E2E: Locataire crée ticket → statut 'ouvert'
- [ ] Test E2E: Status change automatique lors réservation
- [ ] Test E2E: Propriétaire reçoit notification + peut approuver
- [ ] Test E2E: Status change après approbation
- [ ] Test audit trail: Vérifier `ticket_history` remplie

---

## 🔌 API Reference

### RPC Fonctions (Côté Supabase)

#### `tenant_create_and_open_ticket()`
Crée ticket + le met en status 'ouvert'
```typescript
const { data, error } = await supabase.rpc(
  'tenant_create_and_open_ticket',
  {
    p_title: 'Fuite d\'eau',
    p_description: 'Dans la cuisine',
    p_category: 'plomberie',
    p_property_id: '...',
    p_is_emergency: false,
    p_photo_url: null
  }
);
// Returns: { success: true, ticket_id: '...', status: 'ouvert', can_search_providers: true }
```

#### `transition_ticket_status()`
Transition génériques
```typescript
const { data, error } = await supabase.rpc(
  'transition_ticket_status',
  {
    p_ticket_id: '...',
    p_new_status: 'en_cours',
    p_triggered_by: auth.uid(),
    p_reason: 'Budget approuvé'
  }
);
// Returns: { success: true, previous_status, new_status, timestamp }
```

#### `auto_transition_on_quote_ready()`
Auto-détermine qui paie
```typescript
const { data, error } = await supabase.rpc(
  'auto_transition_on_quote_ready',
  {
    p_ticket_id: '...',
    p_quote_id: '...',
    p_quote_amount: 250.00
  }
);
// Returns: { success: true, new_status, billing_party, requires_validation }
```

#### `owner_approve_budget()`
Propriétaire approuve/rejette
```typescript
const { data, error } = await supabase.rpc(
  'owner_approve_budget',
  {
    p_ticket_id: '...',
    p_approved: true,
    p_reason: 'Approuvé'
  }
);
// Returns: { success: true, ticket_id, new_status }
```

#### `can_search_providers()`
Vérifie si user peut chercher
```typescript
const { data, error } = await supabase.rpc(
  'can_search_providers',
  { p_user_id: '...' }
);
// Returns: boolean
```

#### `get_ticket_full_context()`
Récupère tout sur un ticket
```typescript
const { data, error } = await supabase.rpc(
  'get_ticket_full_context',
  { p_ticket_id: '...' }
);
// Returns: {
//   id, title, status, category, billing_party,
//   tenant_profile, owner_profile, provider_profile,
//   property, history: [...]
// }
```

---

## 📊 Schéma Statuts

```
         ┌─────────────────────────────────────┐
         │ 🔵 OUVERT (Signalé par locataire)   │
         └──────────────┬──────────────────────┘
                        │ Locataire réserve créneau
                        ↓
         ┌──────────────────────────────────────┐
         │ 🟡 EN ATTENTE DEVIS (Provider travaille)            │
         └──────────────┬───────────────────────┘
                        │ Provider envoie devis
                        ↓
        ┌──────────────────────────────────────┐
        │ Détermine qui paie (Auto)            │
        └──┬────────────────────────────────────┘
           │
        ┌──┴────────────────────────────────────┐
        │                                       │
        ↓ Locataire paie      ↓ Propriétaire paie
    ┌──────────────┐     ┌──────────────────────┐
    │🟢 EN COURS   │     │ 🟠 VALIDATION REQUISE│
    │Travail OK    │     │ Prop doit approuver  │
    │Provider start│     └──┬───────────────────┘
    └──┬───────────┘        │ Prop approuve
       │                    ↓
       │             ┌──────────────┐
       │             │🟢 EN COURS   │
       │             │ Travail OK   │
       │             └──┬───────────┘
       │                │
       └────────┬───────┘
                │ Provider marque comme résolu
                ↓
         ┌──────────────────┐
         │ ✅ RESOLU        │
         │ Ticket fermé     │
         └──────────────────┘
```

---

## 🐛 Troubleshooting

### Gatekeeper ne déverrouille pas
- [ ] Vérifier que `transition_ticket_status` a bien changé le statut
- [ ] Vérifier que ticket est créé avec `user_id = auth.uid()`
- [ ] Vérifier souscription réaltime se déclenchent (logs)

### Notification ne s'envoie pas
- [ ] Vérifier triggers dans DB:
  ```sql
  SELECT triggername FROM information_schema.triggers 
  WHERE event_object_table='tickets';
  ```
- [ ] Vérifier colonne `status` change réellement
- [ ] Vérifier table `notifications` existe

### Statut ne change pas automatiquement
- [ ] Vérifier que RPC retourne `success: true`
- [ ] Vérifier `ticket_history` enregistre changement
- [ ] Vérifier dashboard se met à jour (F5 pour refresh)

---

## 📝 Notes d'Implémentation

### Bonnes Pratiques
1. **Always** appeler `refreshSession()` après role/auth changes
2. **Always** enregistrer dans `ticket_history` pour audit
3. **Always** notifier parties concernées sur changements importants
4. **Use** RPC pour logique métier (pas côté React)
5. **Use** Supabase realtime subscriptions pour live updates

### Sécurité
1. RLS policies automatiquement appliquées
2. RPC `SECURITY DEFINER` : exécute avec permissions élevées
3. User ne peut pas modifier ticket d'autrui
4. Propriétaire ne peut approuver que ses tickets

### Performance
1. Vue `owner_dashboard_tickets` optimisée (exclude closed tickets)
2. Index sur `user_id`, `status`, `property_id` (automatique)
3. Realtime subscriptions à gros volume → utiliser filters
4. Pagination optionnelle: `limit(20).offset(0)`

---

## 📞 Support & Questions

Pour intégrer cet feature:
1. Vérifier migrations appliquées ✅
2. Importer composants React
3. Ajouter routes pages
4. Tester flux complet end-to-end
5. Monitorer `ticket_history` pour audit

**Version**: 1.0 - Mars 28, 2026
