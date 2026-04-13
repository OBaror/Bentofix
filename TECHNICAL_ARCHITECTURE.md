# 🏗️ Dynamic Pricing System - Technical Architecture

## System Overview

```
┌─────────────────────────────────────────────────────────────────┐
│                     BentoFix Subscription System                │
├─────────────────────────────────────────────────────────────────┤
│                                                                   │
│  ┌──────────────────┐         ┌──────────────────┐             │
│  │   Admin Panel    │         │  Landing Page    │             │
│  │ (Subscription    │────────▶│  (Dynamic        │             │
│  │  Manager)        │         │   Pricing)       │             │
│  └──────────────────┘         └──────────────────┘             │
│           │                            │                        │
│           │                            │                        │
│           ▼                            ▼                        │
│  ┌─────────────────────────────────────────────┐               │
│  │     Supabase Database (PostgreSQL)          │               │
│  │                                             │               │
│  │  subscription_plans (15 records)            │               │
│  │  user_subscriptions (join table)            │               │
│  │  promo_codes                                │               │
│  │  subscription_analytics                     │               │
│  │  subscription_feature_usage                 │               │
│  └─────────────────────────────────────────────┘               │
│           │                                                      │
│           │                                                      │
│           ▼                            ▼                        │
│  ┌──────────────────┐         ┌──────────────────┐             │
│  │ Feature Gating   │         │    User UI       │             │
│  │ System           │         │  (Billing Page + │             │
│  │ (subscriptions   │         │   FeatureGate)   │             │
│  │  Features.ts)    │         │                  │             │
│  └──────────────────┘         └──────────────────┘             │
│                                                                   │
│  ┌────────────────────────────────────────────────┐             │
│  │    Runtime Permission Enforcement              │             │
│  │    (Analytics, API, Custom Features)           │             │
│  └────────────────────────────────────────────────┘             │
│                                                                   │
└─────────────────────────────────────────────────────────────────┘
```

---

## Core Components

### 1. Data Layer: `subscription_plans` Table

```sql
CREATE TABLE subscription_plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT UNIQUE (Basic, Pro, Enterprise, Custom),
  
  -- Pricing
  price_monthly DECIMAL(10,2),    -- €2.99, €9.99, etc.
  price_yearly DECIMAL(10,2),     -- €29.99, €99.99, etc.
  
  -- Features (JSONB - dynamic)
  features JSONB,                 -- {"analytics": true, "api_access": true, ...}
  
  -- Metadata
  is_active BOOLEAN DEFAULT true,
  is_popular BOOLEAN DEFAULT false,
  display_order INTEGER,
  
  -- Timestamps
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);
```

#### Example Data
```json
{
  "id": "uuid-1",
  "name": "Pro",
  "price_monthly": 2.99,
  "price_yearly": 29.99,
  "features": {
    "max_properties": 10,
    "analytics": true,
    "support_24_7": true,
    "api_access": true,
    "custom_branding": false,
    "ticket_automation": true,
    "priority_support": true,
    "bulk_operations": true,
    "advanced_reporting": false,
    "custom_fields": true,
    "export_data": true,
    "advanced_filters": true
  },
  "is_active": true,
  "is_popular": true,
  "display_order": 2
}
```

#### Feature Value Types
```typescript
// Features can have different value types:

Boolean Features:
  "analytics": true | false
  "api_access": true | false
  "support_24_7": true | false

Numeric Quota Features:
  "max_properties": 1 | 5 | 10 | null (unlimited)
  "max_api_calls": 1000 | 10000 | null (unlimited)
  "max_custom_fields": 5 | 20 | null (unlimited)

String Enum Features:
  "support_level": "standard" | "priority" | "24-7"
  "export_format": "csv" | "pdf" | "both"
```

---

### 2. User Subscription Join Table

```sql
CREATE TABLE user_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  
  -- Foreign keys
  user_id UUID NOT NULL REFERENCES auth.users(id),
  plan_id UUID NOT NULL REFERENCES subscription_plans(id),
  
  -- Billing info
  billing_cycle TEXT,            -- 'monthly' | 'yearly'
  status TEXT,                   -- 'active' | 'paused' | 'cancelled'
  next_billing_date DATE,
  
  -- Promo tracking
  promo_code_used TEXT,          -- Reference to promo_codes.code
  discount_applied DECIMAL(10,2),
  
  -- Timestamps
  started_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW(),
  cancelled_at TIMESTAMP NULL
);

-- RLS: Users see only their subscription
-- RLS: Admins see all subscriptions
```

---

### 3. Feature System Library: `subscriptionFeatures.ts`

#### Structure
```typescript
// Feature Catalog - Single source of truth
export const FEATURE_CATALOG = {
  MAX_PROPERTIES: "max_properties",
  ANALYTICS_DASHBOARD: "analytics",
  SUPPORT_24_7: "support_24_7",
  API_ACCESS: "api_access",
  CUSTOM_BRANDING: "custom_branding",
  TICKET_AUTOMATION: "ticket_automation",
  PRIORITY_SUPPORT: "priority_support",
  BULK_OPERATIONS: "bulk_operations",
  ADVANCED_REPORTING: "advanced_reporting",
  CUSTOM_FIELDS: "custom_fields",
  EXPORT_DATA: "export_data",
  ADVANCED_FILTERS: "advanced_filters"
} as const;

export type FeatureKey = typeof FEATURE_CATALOG[keyof typeof FEATURE_CATALOG];
```

#### Core Functions

**1. Feature Checking**
```typescript
export function checkFeatureInPlan(
  plan: SubscriptionPlan | null,
  featureKey: FeatureKey
): boolean {
  if (!plan?.features) return false;
  
  const featureValue = plan.features[featureKey];
  
  // Boolean features
  if (typeof featureValue === 'boolean') {
    return featureValue;
  }
  
  // Numeric/string features = feature exists
  return Boolean(featureValue);
}

// Usage
const hasPlan = checkFeatureInPlan(userPlan, FEATURE_CATALOG.API_ACCESS);
```

**2. Feature Limit Retrieval**
```typescript
export function getFeatureLimit(
  plan: SubscriptionPlan | null,
  featureKey: FeatureKey
): number | unlimited {
  if (!plan?.features) return 0;
  
  const value = plan.features[featureKey];
  
  // Return numeric limit, or `Infinity` for unlimited (null)
  return value === null ? Infinity : Number(value);
}

// Usage
const maxProps = getFeatureLimit(plan, FEATURE_CATALOG.MAX_PROPERTIES);
// Returns: 1 (Free), 5 (Basic), 10 (Pro), Infinity (Enterprise)
```

**3. Plan Feature List**
```typescript
export function getPlanFeatures(plan: SubscriptionPlan | null): FeatureKey[] {
  if (!plan?.features) return [];
  
  return Object.keys(plan.features)
    .filter(key => {
      const value = plan.features[key];
      return value === true || Number(value) > 0;
    }) as FeatureKey[];
}

// Usage
const features = getPlanFeatures(proPlan);
// Returns: ['analytics', 'api_access', 'support_24_7', ...]
```

**4. Feature Comparison**
```typescript
export function getMissingFeatures(
  currentPlan: SubscriptionPlan,
  targetPlan: SubscriptionPlan
): FeatureKey[] {
  const current = getPlanFeatures(currentPlan);
  const target = getPlanFeatures(targetPlan);
  
  return target.filter(feature => !current.includes(feature));
}

// Usage
const unlock = getMissingFeatures(freePlan, proPlan);
// Returns: ['analytics', 'api_access', 'support_24_7']
```

**5. User-Facing Check**
```typescript
export function checkUserFeatureAccess(
  plan: SubscriptionPlan | null,
  featureKey: FeatureKey
): boolean {
  return checkFeatureInPlan(plan, featureKey);
}

// Usage - in components
const canAccessAPI = checkUserFeatureAccess(userPlan, FEATURE_CATALOG.API_ACCESS);
if (canAccessAPI) {
  return <APIConsole />;
}
```

---

### 4. Component Layer: `PricingGrid.tsx`

#### Purpose
Replaces hardcoded pricing on landing page with database-driven component.

#### Data Flow
```
useEffect()
  ▼
supabase
  .from('subscription_plans')
  .select('*')
  .eq('is_active', true)
  .order('display_order', { ascending: true })
  ▼
setPlans(data)
  ▼
Render plan cards from array
  ▼
Feature list from JSON
```

#### Component Structure
```typescript
interface Plan {
  id: string;
  name: string;
  price_monthly: number;
  price_yearly: number;
  features: Record<string, boolean | number | string>;
  is_popular: boolean;
}

export function PricingGrid() {
  const [plans, setPlans] = useState<Plan[]>([]);
  const [loading, setLoading] = useState(true);
  const [billingCycle, setBillingCycle] = useState('monthly');

  useEffect(() => {
    // Load from database
    // Filter is_active = true
    // Order by display_order
  }, []);

  return (
    <div className="grid md:grid-cols-3 gap-6">
      {plans.map(plan => (
        <PlanCard 
          key={plan.id}
          plan={plan}
          billingCycle={billingCycle}
          features={plan.features}
        />
      ))}
    </div>
  );
}
```

#### Styling Notes
```css
/* Base Card */
.plan-card {
  @apply rounded-3xl border-2 p-6 transition-all duration-300;
  @apply dark:bg-slate-800 dark:border-slate-700;
}

/* Hover Effect */
.plan-card:hover {
  @apply scale-105 shadow-xl;
}

/* Popular Badge */
.popular {
  @apply border-amber-400 bg-amber-50 dark:bg-amber-950/30;
}

/* Current Plan */
.current {
  @apply border-emerald-500 bg-emerald-50 dark:bg-emerald-950/30;
}
```

---

### 5. Component Layer: `BillingPage.tsx`

#### Purpose
User plan comparison and upgrade interface at `/settings/billing`.

#### User Journey
```
User arrives at /settings/billing
        ▼
Display current plan (emerald card)
        ▼
Display all active plans in 3-column grid
        ▼
For each plan:
  - Show features with ✓/✗ marks
  - Highlight new features (blue box)
  - Show "Passer à ce plan" button
        ▼
User clicks upgrade button
        ▼
Update user_subscriptions table
        ▼
Refresh page
        ▼
New plan is now active (emerald card)
```

#### Key Features

**Current Plan Display**
```typescript
<div className="rounded-3xl border-4 border-emerald-500 bg-emerald-50 p-6 dark:bg-emerald-950/30">
  <div className="flex items-center gap-2">
    <Check className="text-emerald-600" />
    <span className="font-bold">Plan Actuel</span>
  </div>
  <h3 className="text-2xl font-bold mt-4">{currentPlan?.name}</h3>
  <div className="text-lg font-semibold mt-2">
    €{currentPlan?.price_monthly}/mois 
    {currentPlan?.price_yearly && ` ou €${currentPlan.price_yearly}/an`}
  </div>
  <p className="text-sm text-slate-600 dark:text-slate-400 mt-2">
    Prochain renouvellement: {nextBillingDate}
  </p>
</div>
```

**Plan Comparison Grid**
```typescript
<div className="grid md:grid-cols-3 gap-6">
  {plans.map(plan => (
    <div 
      key={plan.id} 
      className={`rounded-3xl border-2 p-6 ${
        plan.id === currentPlan?.id 
          ? 'border-emerald-500 bg-emerald-50' 
          : 'border-slate-200 dark:border-slate-700'
      }`}
    >
      {/* Plan header */}
      <h3>{plan.name}</h3>
      
      {/* Feature comparison */}
      <ul className="space-y-2 my-4">
        {allFeatures.map(feature => (
          <li key={feature}>
            {getPlanFeatures(plan).includes(feature) ? (
              <Check className="inline text-emerald-500" />
            ) : (
              <X className="inline text-slate-300" />
            )}
            {FEATURE_LABELS[feature]}
          </li>
        ))}
      </ul>
      
      {/* Unlock preview */}
      {plan.id !== currentPlan?.id && (
        <div className="bg-blue-50 dark:bg-blue-950/30 rounded-lg p-3 my-4">
          <p className="text-sm font-semibold">🎁 Vous débloquerez:</p>
          {getMissingFeatures(currentPlan, plan).slice(0, 3).map(feature => (
            <p key={feature} className="text-xs mt-1">
              • {FEATURE_LABELS[feature]}
            </p>
          ))}
        </div>
      )}
      
      {/* CTA Button */}
      {plan.id === currentPlan?.id ? (
        <button disabled className="w-full btn-emerald">
          ✓ Plan Actuel
        </button>
      ) : (
        <button 
          onClick={() => upgradePlan(plan.id)}
          className="w-full btn-indigo"
        >
          Passer à ce plan →
        </button>
      )}
    </div>
  ))}
</div>
```

---

### 6. Component Layer: `FeatureGate.tsx`

#### Purpose
Runtime access control component - gates UI based on user's plan.

#### API
```typescript
interface FeatureGateProps {
  feature: FeatureKey;                    // FEATURE_CATALOG key
  plan: SubscriptionPlan | null;          // User's current plan
  children: ReactNode;                     // Component to gate
  fallback?: ReactNode;                   // Optional alternative
  tooltipLabel?: string;                  // Custom tooltip label
}

export function FeatureGate({
  feature,
  plan,
  children,
  fallback,
  tooltipLabel
}: FeatureGateProps) {
  const hasAccess = checkUserFeatureAccess(plan, feature);
  
  if (hasAccess) {
    return <>{children}</>;  // Render normally
  }
  
  if (fallback) {
    return <>{fallback}</>;  // Render custom fallback
  }
  
  // Default: render children with lock overlay
  return (
    <div className="relative group">
      <div className="opacity-50 pointer-events-none">
        {children}
      </div>
      <div className="absolute inset-0 flex items-center justify-center">
        <Lock className="h-6 w-6 text-red-500" />
      </div>
      
      {/* Tooltip on hover */}
      <div className="absolute bottom-full left-1/2 transform -translate-x-1/2 
                      bg-slate-900 dark:bg-slate-800 text-white dark:text-slate-300
                      px-3 py-2 rounded whitespace-nowrap text-sm
                      opacity-0 group-hover:opacity-100 transition z-50">
        {FEATURE_LABELS[feature]} n'est pas disponible
      </div>
    </div>
  );
}
```

#### Hook Export for Logic-Based Gating
```typescript
export function useFeatureAccess(plan: SubscriptionPlan | null, feature: FeatureKey) {
  return checkUserFeatureAccess(plan, feature);
}

// Usage in components
const { hasAnalytics } = useFeatureAccess(plan, FEATURE_CATALOG.ANALYTICS_DASHBOARD);
```

#### Usage Examples

**Example 1: Gating a Button**
```typescript
import { FeatureGate } from "@/components/FeatureGate";

<FeatureGate 
  feature="analytics"
  plan={userPlan}
>
  <button onClick={() => navigate("/owner/stats")}>
    📊 View Analytics
  </button>
</FeatureGate>

// Result for Basic plan user:
// Button appears grayed with lock icon overlay
```

**Example 2: With Custom Fallback**
```typescript
<FeatureGate 
  feature="api_access"
  plan={userPlan}
  fallback={
    <button 
      disabled 
      className="opacity-50 cursor-not-allowed"
      onClick={() => navigate("/settings/billing")}
    >
      🔒 API Console (Plan Pro+)
    </button>
  }
>
  <button onClick={() => navigate("/api-console")}>
    ⚙️ API Console
  </button>
</FeatureGate>
```

**Example 3: Page-Level Protection**
```typescript
function AnalyticsPage() {
  const { profile } = useAuth();
  const currentPlan = profile?.subscription;
  
  if (!checkUserFeatureAccess(currentPlan, FEATURE_CATALOG.ANALYTICS_DASHBOARD)) {
    return (
      <div className="text-center py-12">
        <Lock className="h-12 w-12 mx-auto text-red-500" />
        <h2>Analytics Not Available</h2>
        <p>Upgrade to Pro to access analytics</p>
        <Link to="/settings/billing" className="btn-primary mt-4">
          View Plans
        </Link>
      </div>
    );
  }
  
  return <AnalyticsDashboard />;
}
```

---

### 7. Integration Layer: `PricingSection.tsx`

#### Before (Hardcoded)
```typescript
// 186 lines of hardcoded plans
const plans = [
  {
    name: "Free",
    price: "€0",
    features: [
      "Gestion de 1 propriété",
      "Support email",
      "Tableau de bord basique"
    ]
  },
  {
    name: "Pro",
    price: "€2.99/mois",
    features: [...]
  },
  // ... more hardcoded plans
];

// Each plan manually rendered
plans.map(plan => (
  <PlanCard key={plan.name}>
    {/* Hardcoded feature list */}
  </PlanCard>
))
```

#### After (Database-Driven)
```typescript
import { PricingGrid } from "@/components/PricingGrid";

export function PricingSection() {
  return (
    <section className="py-24 bg-gradient-to-b from-slate-50">
      <div className="container mx-auto px-4">
        <h2>Tarifs Transparents</h2>
        <p>Choisissez le plan qui vous convient</p>
        
        {/* Dynamic component - auto-loads from DB */}
        <PricingGrid />
        
        {/* Footer section - unchanged */}
        <div className="mt-12 text-center text-sm text-slate-600">
          Hébergement EU • Conformité RGPD • RLS sécurisé
        </div>
      </div>
    </section>
  );
}
```

---

### 8. Route Registration: `App.tsx`

#### Before
```typescript
<Route path="settings" element={<ProtectedRoute><Settings /></ProtectedRoute>} />
```

#### After
```typescript
<Route path="settings" element={<ProtectedRoute><Settings /></ProtectedRoute>} />
<Route path="settings/billing" element={<ProtectedRoute><BillingPage /></ProtectedRoute>} />
```

#### Route Hierarchy
```
/settings
  ├─ /settings/billing  ← NEW: Plan management
  └─ (other settings tabs)

/admin
  └─ → SubscriptionManager tab exists (from Phase 2)

/                       (Landing page)
  └─ Pricing Section    ← Now uses PricingGrid
```

---

## Data Flow Diagrams

### Flow 1: Admin Modifies Plan Pricing

```
Admin opens /admin
       ▼
Clicks "Abonnements" tab
       ▼
SubscriptionManager loads plans from DB
       ▼
Clicks [Modifier] on "Pro" plan
       ▼
Modal opens with:
  - Plan name field (editable)
  - price_monthly input (€2.99 → €3.99)
  - price_yearly input
  - Features checkboxes
  - Popular badge toggle
       ▼
Admin clicks [Sauvegarder]
       ▼
UPDATE subscription_plans
SET price_monthly = 3.99
WHERE id = 'uuid-xxx'
       ▼
Supabase updates immediately
       ▼
PricingGrid component listens to subscription_plans (real-time)
       ▼
Landing page card updates (€2.99 → €3.99)
       ▼
BillingPage card updates instantly
       ▼
All users see new price (no page refresh needed)
```

### Flow 2: User Upgrades Subscription

```
User at /settings/billing
       ▼
Sees current plan: "Free"
       ▼
Sees all available plans in grid
       ▼
Sees features they would unlock
       ▼
Clicks "Passer à ce plan" on "Pro"
       ▼
onClick handler executes:
  INSERT INTO user_subscriptions (user_id, plan_id, ...))
  VALUES (auth.uid(), 'pro-plan-id', ...)
       ▼
Database updates immediately
       ▼
Page refresh OR real-time subscription listener updates
       ▼
Current plan card now shows "Pro" in emerald
       ▼
"Passer à ce plan" button disabled on Pro plan
       ▼
Feature gates throughout app unlock (lock icons disappear)
       ▼
User navigates to analytics → no longer locked
```

### Flow 3: Runtime Feature Gate

```
User renders AppSidebar
       ▼
useAuth() hook provides userPlan
       ▼
AppSidebar attempts to render "Analytics" button
       ▼
<FeatureGate feature="analytics" plan={userPlan}>
  <AnalyticsButton />
</FeatureGate>
       ▼
checkUserFeatureAccess(userPlan, "analytics")
       ▼
Looks up userPlan.features.analytics
       ▼
Returns true (Pro plan) or false (Free plan)
       ▼
If true: Render button normally
If false: Render button with lock icon overlay
       ▼
User hovers over lock icon
       ▼
Tooltip appears: "Analytics Dashboard n'est pas disponible"
       ▼
User can click or navigate to /settings/billing
```

---

## Caching & Performance

### Optimization Strategy

**1. PricingGrid Caching**
```typescript
// Cache plan list with 5-minute TTL
const plansCacheKey = "subscription_plans";
const CACHE_DURATION = 5 * 60 * 1000; // 5 minutes

useEffect(() => {
  const cached = localStorage.getItem(plansCacheKey);
  const timestamp = localStorage.getItem(`${plansCacheKey}_at`);
  
  // Use cache if fresh (within 5 minutes)
  if (cached && Date.now() - parseInt(timestamp) < CACHE_DURATION) {
    setPlans(JSON.parse(cached));
    return;
  }
  
  // Fetch fresh from DB
  supabase...
});
```

**2. Real-Time Subscriptions (Optional)**
```typescript
// Listen for plan changes
const subscription = supabase
  .channel('subscription_plans')
  .on('postgres_changes', 
    { event: '*', schema: 'public', table: 'subscription_plans' },
    (payload) => {
      // User plans update in real-time
      refetchPlans();
    }
  )
  .subscribe();

return () => subscription.unsubscribe();
```

**3. User Plan Caching**
```typescript
// Cache user's current plan in Auth context
const [userPlan, setUserPlan] = useState(null);
const planCacheRef = useRef(Date.now());

useEffect(() => {
  // Refresh every 10 minutes OR on explicit update
  if (Date.now() - planCacheRef.current > 10 * 60 * 1000) {
    refetchUserPlan();
  }
}, [userId]);
```

---

## Security Considerations

### Row-Level Security (RLS)

```sql
-- Plans: Anyone can SELECT active plans (public pricing)
CREATE POLICY public_select_active_plans ON subscription_plans
  FOR SELECT
  USING (is_active = true OR auth.uid() in (SELECT user_id FROM user_profiles WHERE role = 'admin'));

-- User subscriptions: Users see only their own
CREATE POLICY users_select_own_subscription ON user_subscriptions
  FOR SELECT
  USING (auth.uid() = user_id OR auth.uid() in (...admin_ids));

-- Promo codes: Visible to all (code checking is server-side)
CREATE POLICY public_select_active_codes ON promo_codes
  FOR SELECT
  USING (is_active = true);
```

### Server-Side Validation

```typescript
// On backend (Edge Function or API route):
// 1. Verify user owns subscription
// 2. Verify plan exists and is_active
// 3. Verify promo code is valid (if provided)
// 4. Calculate actual price (not from client)

async function upgradePlan(userId, planId, promoCode) {
  // Verify plan exists
  const plan = await supabase
    .from('subscription_plans')
    .select('*')
    .eq('id', planId)
    .single();
  
  if (!plan.is_active) {
    throw new Error('Plan not available');
  }
  
  // Verify user exists
  const user = await supabase.auth.admin.getUserById(userId);
  
  // Calculate price
  let price = plan.price_monthly;
  if (promoCode) {
    const promo = await validatePromoCode(promoCode);
    price = applyDiscount(price, promo);
  }
  
  // Create subscription
  await supabase
    .from('user_subscriptions')
    .insert({ user_id: userId, plan_id, ...});
}
```

---

## Database Relationships

```
auth.users
    │
    ├──→ user_profiles
    │        │
    │        └──→ user_subscriptions
    │                  │
    │                  └──→ subscription_plans
    │
    └──→ subscription_feature_usage
           │
           └──→ features (derived from plan.features JSON)

subscription_plans
    │
    ├──→ user_subscriptions (many-to-many via plan_id)
    │
    ├──→ promo_codes (used in user_subscriptions.promo_code)
    │
    └──→ subscription_analytics (tracks metrics per plan)

promo_codes
    └──→ user_subscriptions.promo_code_used (one-to-many)
```

---

## Error Handling

### Client-Side Error Handling

```typescript
export function BillingPage() {
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleUpgrade = async (planId: string) => {
    try {
      setLoading(true);
      setError(null);
      
      const { error: supabaseError } = await supabase
        .from('user_subscriptions')
        .upsert({ plan_id, user_id: userId });
      
      if (supabaseError) {
        throw supabaseError;
      }
      
      // Success
      toast.success("Upgrade successful!");
      refetchPlan();
    } catch (err) {
      setError(err.message);
      toast.error(`Failed to upgrade: ${err.message}`);
    } finally {
      setLoading(false);
    }
  };
}
```

### Display Strategies

```
Error Type              Display Location      Default Message
────────────────────────────────────────────────────────────
Network Error          Toast (top-right)     "Connection failed..."
Auth Error             Modal                 "Please log in again"
Plan Not Found         Page banner           "Plan no longer available"
Upgrade Failed         Inline error          "Upgrade failed, try again"
Feature Unavailable    Tooltip               "Feature not in plan"
```

---

## Testing Strategy

### Unit Tests - `subscriptionFeatures.ts`

```typescript
describe('checkUserFeatureAccess', () => {
  it('should return true for enabled boolean features', () => {
    const plan = { features: { analytics: true } };
    expect(checkUserFeatureAccess(plan, 'analytics')).toBe(true);
  });

  it('should return false for disabled boolean features', () => {
    const plan = { features: { analytics: false } };
    expect(checkUserFeatureAccess(plan, 'analytics')).toBe(false);
  });

  it('should handle numeric quota features', () => {
    const plan = { features: { max_properties: 5 } };
    expect(getFeatureLimit(plan, 'max_properties')).toBe(5);
  });

  it('should handle null/unlimited values', () => {
    const plan = { features: { max_properties: null } };
    expect(getFeatureLimit(plan, 'max_properties')).toBe(Infinity);
  });
});

describe('getMissingFeatures', () => {
  it('should return features in target not in current', () => {
    const current = { features: { analytics: true } };
    const target = { features: { analytics: true, api_access: true } };
    const missing = getMissingFeatures(current, target);
    expect(missing).toContain('api_access');
    expect(missing).not.toContain('analytics');
  });
});
```

### Integration Tests - Components

```typescript
describe('BillingPage', () => {
  it('should load plans from database', async () => {
    render(<BillingPage />);
    await waitFor(() => {
      expect(screen.getByText('Free')).toBeInTheDocument();
      expect(screen.getByText('Pro')).toBeInTheDocument();
    });
  });

  it('should highlight current plan', async () => {
    render(<BillingPage />);
    const currentCard = screen.getByText('✓ Plan Actuel');
    expect(currentCard.closest('[class*="emerald"]')).toBeInTheDocument();
  });

  it('should disable button on current plan', async () => {
    render(<BillingPage />);
    const currentButton = screen.getByText('✓ Plan Actuel').closest('button');
    expect(currentButton).toBeDisabled();
  });

  it('should upgrade plan on click', async () => {
    const { mockSupabaseUpsert } = require('@/__mocks__/supabase');
    render(<BillingPage />);
    
    const upgradeButton = screen.getAllByText(/Passer à ce plan/)[0];
    fireEvent.click(upgradeButton);
    
    expect(mockSupabaseUpsert).toHaveBeenCalledWith(
      expect.objectContaining({ plan_id: 'pro-id' })
    );
  });
});
```

---

## Deployment Checklist

- [ ] All migrations applied to production DB
- [ ] RLS policies enforced
- [ ] Real-time subscriptions (if using) configured
- [ ] Cache TTL configured appropriately
- [ ] Admin credentials secured
- [ ] Error monitoring set up (Sentry, etc.)
- [ ] Load tests on pricing pages
- [ ] Feature gates tested in all plan tiers
- [ ] Mobile responsive verified
- [ ] Dark mode tested
- [ ] Analytics tracking configured
- [ ] Upgrade notification emails set up

