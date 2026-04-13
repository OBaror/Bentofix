-- Subscription Management System for BentoFix Admin
-- Includes: Plans, Promo Codes, User Subscriptions & Analytics

-- Table: subscription_plans
-- Stores available subscription tiers with features matrix
CREATE TABLE IF NOT EXISTS public.subscription_plans (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  
  name TEXT NOT NULL UNIQUE, -- 'Basic', 'Pro', 'Enterprise'
  description TEXT,
  
  -- Pricing
  price_monthly DECIMAL(10,2) NOT NULL DEFAULT 0,
  price_yearly DECIMAL(10,2) NOT NULL DEFAULT 0,
  
  -- Features as JSON for flexibility
  features JSONB DEFAULT '{}'::jsonb, -- {"max_properties": 10, "analytics": true, "support_24_7": true}
  
  -- Admin configuration
  is_active BOOLEAN DEFAULT true,
  display_order INT DEFAULT 0,
  is_popular BOOLEAN DEFAULT false,
  
  -- Tracking
  created_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT now()
);

-- Table: promo_codes
-- Discount codes for marketing campaigns
CREATE TABLE IF NOT EXISTS public.promo_codes (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  
  code TEXT NOT NULL UNIQUE, -- e.g., 'BENTO20', 'EARLY2026'
  description TEXT,
  
  -- Discount type
  discount_type TEXT DEFAULT 'percent', -- 'percent' or 'fixed'
  discount_amount DECIMAL(10,2) NOT NULL,
  
  -- Limitations
  max_uses INT DEFAULT NULL, -- NULL = unlimited
  usage_count INT DEFAULT 0,
  
  expiration_date DATE DEFAULT NULL,
  is_active BOOLEAN DEFAULT true,
  
  -- Tracking
  created_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT now()
);

-- Table: user_subscriptions
-- Track which user is on which plan
CREATE TABLE IF NOT EXISTS public.user_subscriptions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  plan_id UUID REFERENCES public.subscription_plans(id) ON DELETE SET NULL,
  
  -- Pricing details
  amount_monthly DECIMAL(10,2),
  amount_yearly DECIMAL(10,2),
  
  -- Billing cycle
  billing_cycle TEXT DEFAULT 'monthly', -- 'monthly' or 'yearly'
  next_billing_date DATE,
  
  -- Promo / Grandfathering
  promo_code_id UUID REFERENCES public.promo_codes(id) ON DELETE SET NULL,
  is_grandfathered BOOLEAN DEFAULT false, -- old price lock
  original_monthly_price DECIMAL(10,2), -- for grandfathering tracking
  
  -- Status
  status TEXT DEFAULT 'active', -- 'active', 'paused', 'cancelled'
  stripe_subscription_id TEXT, -- for Stripe sync
  
  created_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
  started_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
  ends_at TIMESTAMP WITH TIME ZONE,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT now()
);

-- Table: subscription_analytics
-- Track MRR, conversions, and usage patterns
CREATE TABLE IF NOT EXISTS public.subscription_analytics (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  
  -- Daily snapshot
  snapshot_date DATE NOT NULL UNIQUE,
  
  -- Metrics
  total_active_subscribers INT DEFAULT 0,
  total_active_users INT DEFAULT 0,
  monthly_recurring_revenue DECIMAL(12,2) DEFAULT 0, -- MRR
  yearly_recurring_revenue DECIMAL(12,2) DEFAULT 0, -- YRR
  
  -- Conversion tracking
  free_to_paid_conversions INT DEFAULT 0,
  churn_rate DECIMAL(5,2) DEFAULT 0, -- percentage
  
  -- Plan distribution
  plan_distribution JSONB DEFAULT '{}'::jsonb, -- {"basic": 10, "pro": 25, "enterprise": 5}
  
  created_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT now()
);

-- Table: subscription_feature_usage
-- Track which features are being used (for analytics)
CREATE TABLE IF NOT EXISTS public.subscription_feature_usage (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  feature_key TEXT NOT NULL, -- e.g., 'analytics_dashboard', 'api_access'
  
  usage_count INT DEFAULT 0,
  last_used_at TIMESTAMP WITH TIME ZONE,
  
  created_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
  
  UNIQUE(user_id, feature_key)
);

-- Indexes for performance
CREATE INDEX IF NOT EXISTS idx_user_subscriptions_user_id ON public.user_subscriptions(user_id);
CREATE INDEX IF NOT EXISTS idx_user_subscriptions_plan_id ON public.user_subscriptions(plan_id);
CREATE INDEX IF NOT EXISTS idx_user_subscriptions_status ON public.user_subscriptions(status);
CREATE INDEX IF NOT EXISTS idx_promo_codes_code ON public.promo_codes(code);
CREATE INDEX IF NOT EXISTS idx_subscription_analytics_date ON public.subscription_analytics(snapshot_date DESC);
CREATE INDEX IF NOT EXISTS idx_subscription_feature_usage_user ON public.subscription_feature_usage(user_id);

-- Enable RLS (Row Level Security)
ALTER TABLE public.subscription_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promo_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_analytics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_feature_usage ENABLE ROW LEVEL SECURITY;

-- RLS Policies: subscription_plans (readable by all, writable by admin only)
CREATE POLICY "subscription_plans_public_read" ON public.subscription_plans
  FOR SELECT USING (is_active = true);

CREATE POLICY "subscription_plans_admin_write" ON public.subscription_plans
  FOR ALL USING (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE (
          profiles.id = auth.uid()
          OR coalesce(to_jsonb(profiles)->>'user_id', '') = auth.uid()::text
        )
        AND lower(coalesce(to_jsonb(profiles)->>'role_text', '')) = 'admin'
    )
  );

-- RLS Policies: promo_codes (admin only)
CREATE POLICY "promo_codes_admin_all" ON public.promo_codes
  FOR ALL USING (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE (
          profiles.id = auth.uid()
          OR coalesce(to_jsonb(profiles)->>'user_id', '') = auth.uid()::text
        )
        AND lower(coalesce(to_jsonb(profiles)->>'role_text', '')) = 'admin'
    )
  );

-- RLS Policies: user_subscriptions (users see their own, admin sees all)
CREATE POLICY "user_subscriptions_own_read" ON public.user_subscriptions
  FOR SELECT USING (user_id = auth.uid());

CREATE POLICY "user_subscriptions_admin_all" ON public.user_subscriptions
  FOR ALL USING (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE (
          profiles.id = auth.uid()
          OR coalesce(to_jsonb(profiles)->>'user_id', '') = auth.uid()::text
        )
        AND lower(coalesce(to_jsonb(profiles)->>'role_text', '')) = 'admin'
    )
  );

-- RLS Policies: subscription_analytics (admin only)
CREATE POLICY "subscription_analytics_admin_only" ON public.subscription_analytics
  FOR ALL USING (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE (
          profiles.id = auth.uid()
          OR coalesce(to_jsonb(profiles)->>'user_id', '') = auth.uid()::text
        )
        AND lower(coalesce(to_jsonb(profiles)->>'role_text', '')) = 'admin'
    )
  );

-- RLS Policies: subscription_feature_usage (users see their own, admin sees all)
CREATE POLICY "feature_usage_own_read" ON public.subscription_feature_usage
  FOR SELECT USING (user_id = auth.uid());

CREATE POLICY "feature_usage_own_write" ON public.subscription_feature_usage
  FOR ALL USING (user_id = auth.uid());

CREATE POLICY "feature_usage_admin_all" ON public.subscription_feature_usage
  FOR ALL USING (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE (
          profiles.id = auth.uid()
          OR coalesce(to_jsonb(profiles)->>'user_id', '') = auth.uid()::text
        )
        AND lower(coalesce(to_jsonb(profiles)->>'role_text', '')) = 'admin'
    )
  );

-- Seed: Default Plans
INSERT INTO public.subscription_plans (name, description, price_monthly, price_yearly, features, display_order, is_popular)
VALUES 
  (
    'Basic',
    'Perfect for individuals',
    0.00,
    0.00,
    '{"max_properties": 1, "max_tickets": 10, "analytics": false, "support_24_7": false, "api_access": false}'::jsonb,
    1,
    false
  ),
  (
    'Pro',
    'For growing businesses',
    2.99,
    29.99,
    '{"max_properties": 10, "max_tickets": 100, "analytics": true, "support_24_7": true, "api_access": false}'::jsonb,
    2,
    true
  ),
  (
    'Enterprise',
    'Full power unlocked',
    9.99,
    99.99,
    '{"max_properties": null, "max_tickets": null, "analytics": true, "support_24_7": true, "api_access": true, "custom_branding": true}'::jsonb,
    3,
    false
  )
ON CONFLICT (name) DO NOTHING;

-- Trigger: Update subscription timestamps
CREATE OR REPLACE FUNCTION update_subscription_timestamp()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER subscription_plans_timestamp BEFORE UPDATE ON public.subscription_plans
  FOR EACH ROW EXECUTE FUNCTION update_subscription_timestamp();

CREATE TRIGGER promo_codes_timestamp BEFORE UPDATE ON public.promo_codes
  FOR EACH ROW EXECUTE FUNCTION update_subscription_timestamp();

CREATE TRIGGER user_subscriptions_timestamp BEFORE UPDATE ON public.user_subscriptions
  FOR EACH ROW EXECUTE FUNCTION update_subscription_timestamp();

CREATE TRIGGER subscription_analytics_timestamp BEFORE UPDATE ON public.subscription_analytics
  FOR EACH ROW EXECUTE FUNCTION update_subscription_timestamp();

CREATE TRIGGER feature_usage_timestamp BEFORE UPDATE ON public.subscription_feature_usage
  FOR EACH ROW EXECUTE FUNCTION update_subscription_timestamp();
