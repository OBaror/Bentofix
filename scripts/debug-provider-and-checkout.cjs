const fs = require('node:fs');
const path = require('node:path');
const { createClient } = require('@supabase/supabase-js');

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  const raw = fs.readFileSync(filePath, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const idx = trimmed.indexOf('=');
    if (idx <= 0) continue;
    const key = trimmed.slice(0, idx).trim();
    let value = trimmed.slice(idx + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = value;
  }
}

async function main() {
  loadEnvFile(path.join(process.cwd(), '.env'));
  const url = process.env.VITE_SUPABASE_URL;
  const anon = process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const email = process.argv[2] || 'test.plombier.premium@example.com';
  const password = process.argv[3] || 'BentoFix2026!';

  const pub = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });

  const signIn = await pub.auth.signInWithPassword({ email, password });
  if (signIn.error) {
    console.error(JSON.stringify({ stage: 'signin', error: signIn.error.message }, null, 2));
    process.exit(1);
  }

  const user = signIn.data.user;
  const token = signIn.data.session?.access_token;
  const profileRes = await admin.from('profiles').select('id,role,role_text,subscription_tier,full_name').eq('id', user.id).maybeSingle();
  const checkoutRes = await fetch(`${url}/functions/v1/create-checkout`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      apikey: anon,
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ planName: 'Pro', providerIntent: true }),
  });
  const checkoutText = await checkoutRes.text();

  console.log(JSON.stringify({
    email,
    userId: user.id,
    authUserMetadata: user.user_metadata,
    profile: profileRes.data,
    checkoutStatus: checkoutRes.status,
    checkoutBody: checkoutText,
  }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
