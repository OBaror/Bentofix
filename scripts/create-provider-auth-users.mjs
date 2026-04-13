import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { createClient } from "@supabase/supabase-js";

const DEFAULT_PASSWORD = "BentoFix2026!";
const PROVIDER_ACCOUNTS = [
  {
    email: "test.plombier.premium@example.com",
    firstName: "Nassim",
    lastName: "Belaid",
    jobCategory: "plombier",
    baseRate: 140,
    bentoScore: 94,
    bio: "Plombier premium, finitions haut de gamme et interventions complexes.",
    avatarUrl: "https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=600&q=80",
  },
  {
    email: "test.plombier.eco@example.com",
    firstName: "Yacine",
    lastName: "Mekki",
    jobCategory: "plombier",
    baseRate: 58,
    bentoScore: 76,
    bio: "Plombier economique pour depannages courants et petits budgets.",
    avatarUrl: "https://images.unsplash.com/photo-1542206395-9feb3edaa68d?w=600&q=80",
  },
  {
    email: "test.plombier.urgence@example.com",
    firstName: "Riad",
    lastName: "Zerrouk",
    jobCategory: "plombier",
    baseRate: 95,
    bentoScore: 88,
    bio: "Specialiste des urgences 24/7: fuite, debouchage, chauffe-eau.",
    avatarUrl: "https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?w=600&q=80",
  },
  {
    email: "test.electricien.premium@example.com",
    firstName: "Sofiane",
    lastName: "Amrani",
    jobCategory: "electricien",
    baseRate: 130,
    bentoScore: 92,
    bio: "Electricien premium, renovation complete et mise en securite.",
    avatarUrl: "https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?w=600&q=80",
  },
  {
    email: "test.electricien.eco@example.com",
    firstName: "Hakim",
    lastName: "Touati",
    jobCategory: "electricien",
    baseRate: 65,
    bentoScore: 69,
    bio: "Electricien fiable pour installations simples et depannages rapides.",
    avatarUrl: "https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=600&q=80",
  },
  {
    email: "test.electricien.smart@example.com",
    firstName: "Mehdi",
    lastName: "Kaci",
    jobCategory: "electricien",
    baseRate: 90,
    bentoScore: 83,
    bio: "Domotique, tableaux, prises techniques et optimisation energetique.",
    avatarUrl: "https://images.unsplash.com/photo-1504257432389-52343af06ae3?w=600&q=80",
  },
  {
    email: "test.serrurier.rapide@example.com",
    firstName: "Ilyes",
    lastName: "Boudiaf",
    jobCategory: "serrurier",
    baseRate: 85,
    bentoScore: 80,
    bio: "Serrurier rapide: ouverture de portes, cylindres, serrures securisees.",
    avatarUrl: "https://images.unsplash.com/photo-1492562080023-ab3db95bfbce?w=600&q=80",
  },
  {
    email: "test.serrurier.premium@example.com",
    firstName: "Karim",
    lastName: "Bensalem",
    jobCategory: "serrurier",
    baseRate: 120,
    bentoScore: 90,
    bio: "Serrurier premium, blindage et securisation avancee.",
    avatarUrl: "https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=600&q=80",
  },
  {
    email: "test.chauffagiste.eco@example.com",
    firstName: "Nadir",
    lastName: "Mansouri",
    jobCategory: "chauffagiste",
    baseRate: 78,
    bentoScore: 74,
    bio: "Chauffagiste economique, entretien chaudiere et radiateurs.",
    avatarUrl: "https://images.unsplash.com/photo-1504593811423-6dd665756598?w=600&q=80",
  },
  {
    email: "test.chauffagiste.expert@example.com",
    firstName: "Farid",
    lastName: "Guerfi",
    jobCategory: "chauffagiste",
    baseRate: 115,
    bentoScore: 89,
    bio: "Expert chauffage: diagnostics thermiques et regulation avancee.",
    avatarUrl: "https://images.unsplash.com/photo-1506277886164-e25aa3f4ef7f?w=600&q=80",
  },
  {
    email: "test.peintre.precision@example.com",
    firstName: "Walid",
    lastName: "Ait Ali",
    jobCategory: "peintre",
    baseRate: 82,
    bentoScore: 84,
    bio: "Peintre interieur pour finitions, reprises et rafraichissement rapide.",
    avatarUrl: "https://images.unsplash.com/photo-1504593811423-6dd665756598?w=600&q=80",
  },
  {
    email: "test.autre.multi@example.com",
    firstName: "Samir",
    lastName: "Benaissa",
    jobCategory: "autre",
    baseRate: 88,
    bentoScore: 79,
    bio: "Multi-services pour petites interventions hors categories standard.",
    avatarUrl: "https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=600&q=80",
  },
];

function inferProviderSubscriptionTier(email) {
  const normalized = String(email || "").trim().toLowerCase();
  if (!normalized) return "pro";
  if (normalized.includes(".premium@") || normalized.includes(".expert@") || normalized.includes("enterprise")) {
    return "premium";
  }
  return "pro";
}

function standardServicePrice(jobCategory, serviceLabel) {
  const prices = {
    plombier: {
      "Intervention standard": 70,
      "Depannage express": 95,
      "Installation / remplacement": 140,
    },
    electricien: {
      "Intervention standard": 75,
      "Depannage express": 110,
      "Installation / remplacement": 160,
    },
    serrurier: {
      "Intervention standard": 85,
      "Depannage express": 120,
      "Installation / remplacement": 180,
    },
    chauffagiste: {
      "Intervention standard": 80,
      "Depannage express": 100,
      "Installation / remplacement": 170,
    },
    peintre: {
      "Intervention standard": 68,
      "Depannage express": 92,
      "Installation / remplacement": 150,
    },
    autre: {
      "Intervention standard": 72,
      "Depannage express": 96,
      "Installation / remplacement": 135,
    },
  };

  return prices[jobCategory]?.[serviceLabel] ?? 65;
}

function providerServicesForProfile(providerProfileId, jobCategory) {
  const categoryLabel = jobCategory.charAt(0).toUpperCase() + jobCategory.slice(1);

  return [
    {
      provider_id: providerProfileId,
      service_label: "Intervention standard",
      category: categoryLabel,
      price: standardServicePrice(jobCategory, "Intervention standard"),
      is_standard: true,
    },
    {
      provider_id: providerProfileId,
      service_label: "Depannage express",
      category: categoryLabel,
      price: standardServicePrice(jobCategory, "Depannage express"),
      is_standard: true,
    },
    {
      provider_id: providerProfileId,
      service_label: "Installation / remplacement",
      category: categoryLabel,
      price: standardServicePrice(jobCategory, "Installation / remplacement"),
      is_standard: true,
    },
    {
      provider_id: providerProfileId,
      service_label: "Projet specifique",
      category: categoryLabel,
      price: null,
      is_standard: false,
    },
  ];
}

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) {
    return;
  }

  const raw = fs.readFileSync(filePath, "utf8");
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      continue;
    }

    const separatorIndex = trimmed.indexOf("=");
    if (separatorIndex <= 0) {
      continue;
    }

    const key = trimmed.slice(0, separatorIndex).trim();
    if (!key || process.env[key] !== undefined) {
      continue;
    }

    let value = trimmed.slice(separatorIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    process.env[key] = value;
  }
}

function resolveEnv() {
  const cwd = process.cwd();
  loadEnvFile(path.join(cwd, ".env"));
  loadEnvFile(path.join(cwd, ".env.local"));

  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const publishableKey = process.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_PUBLISHABLE_KEY;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_SERVICE_ROLE_KEY;
  const password = process.env.PROVIDER_TEST_PASSWORD || DEFAULT_PASSWORD;

  return { url, publishableKey, serviceRoleKey, password };
}

function isAlreadyExistsError(message) {
  const value = String(message || "").toLowerCase();
  return value.includes("already") || value.includes("exists") || value.includes("registered");
}

function getMissingColumnFromError(message) {
  const text = String(message || "");
  const postgrestMatch = text.match(/Could not find the '([^']+)' column/i);
  if (postgrestMatch?.[1]) {
    return postgrestMatch[1];
  }

  const pgMatch = text.match(/column\s+([\w\.]+)\s+does not exist/i);
  if (pgMatch?.[1]) {
    const raw = pgMatch[1];
    const column = raw.includes(".") ? raw.split(".").at(-1) : raw;
    return column ?? null;
  }

  return null;
}

function pick(obj, keys) {
  const out = {};
  for (const key of keys) {
    if (obj[key] !== undefined) {
      out[key] = obj[key];
    }
  }
  return out;
}

async function upsertProfilesWithFallback(supabase, rows) {
  let identityKey = "user_id";
  let allowedKeys = [
    "user_id",
    "first_name",
    "last_name",
    "full_name",
    "role",
    "role_text",
    "subscription_tier",
    "job_category",
    "base_rate",
    "bento_score",
    "bio",
    "avatar_url",
  ];

  for (let attempt = 1; attempt <= 8; attempt += 1) {
    const payload = rows.map((row) => {
      const base = pick(row, allowedKeys);
      if (identityKey === "id") {
        base.id = row.user_id;
        delete base.user_id;
      }
      return base;
    });

    const { error } = await supabase.from("profiles").upsert(payload, { onConflict: identityKey });

    if (!error) {
      return { ok: true, usedKeys: allowedKeys, identityKey };
    }

    const missingColumn = getMissingColumnFromError(error.message);
    if (missingColumn && allowedKeys.includes(missingColumn)) {
      if (missingColumn === "user_id") {
        identityKey = "id";
        allowedKeys = allowedKeys.filter((k) => k !== "user_id");
        console.log("- profiles fallback: using id as auth reference column instead of user_id.");
        continue;
      }
      allowedKeys = allowedKeys.filter((k) => k !== missingColumn);
      console.log(`- profiles fallback: dropping missing column '${missingColumn}' and retrying...`);
      continue;
    }

    return { ok: false, error };
  }

  return { ok: false, error: { message: "Profiles upsert fallback retries exhausted." } };
}

async function fetchProfileRowsByAuthIds(supabase, authUserIds) {
  const firstTry = await supabase
    .from("profiles")
    .select("id,user_id")
    .in("user_id", authUserIds);

  if (!firstTry.error) {
    return {
      rows: (firstTry.data ?? []).map((row) => ({ id: row.id, user_id: row.user_id })),
      mode: "user_id",
    };
  }

  const missingUserId = getMissingColumnFromError(firstTry.error.message) === "user_id";
  if (!missingUserId) {
    throw new Error(`Failed to fetch provider profile IDs: ${firstTry.error.message}`);
  }

  const secondTry = await supabase
    .from("profiles")
    .select("id")
    .in("id", authUserIds);

  if (secondTry.error) {
    throw new Error(`Failed to fetch provider profile IDs: ${secondTry.error.message}`);
  }

  return {
    rows: (secondTry.data ?? []).map((row) => ({ id: row.id, user_id: row.id })),
    mode: "id",
  };
}

async function resolveAuthUserIds({ authClient, accounts, password, initialMap }) {
  const resolvedMap = new Map(initialMap);

  for (const account of accounts) {
    const emailKey = account.email.toLowerCase();
    if (resolvedMap.has(emailKey)) {
      continue;
    }

    const { data, error } = await authClient.auth.signInWithPassword({
      email: account.email,
      password,
    });

    if (!error && data.user?.id) {
      resolvedMap.set(emailKey, data.user.id);
      await authClient.auth.signOut();
      continue;
    }
  }

  return resolvedMap;
}

async function syncProviderAuthMetadata({ supabase, userIdByEmail, accounts }) {
  for (const account of accounts) {
    const userId = userIdByEmail.get(account.email.toLowerCase());
    if (!userId) {
      continue;
    }

    const { error } = await supabase.auth.admin.updateUserById(userId, {
      user_metadata: {
        first_name: account.firstName,
        last_name: account.lastName,
        full_name: `${account.firstName} ${account.lastName}`,
        role: "provider",
        role_text: "provider",
        roles: ["provider"],
        subscription_tier: inferProviderSubscriptionTier(account.email),
        provider_onboarding_completed: false,
      },
    });

    if (error) {
      throw new Error(`Failed to sync auth metadata for ${account.email}: ${error.message}`);
    }
  }
}

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const withData = process.argv.includes("--with-data");
  const { url, publishableKey, serviceRoleKey, password } = resolveEnv();

  if (!url) {
    console.error("Missing SUPABASE_URL (or VITE_SUPABASE_URL) in environment.");
    process.exit(1);
  }

  if (!serviceRoleKey && !dryRun) {
    console.error("Missing SUPABASE_SERVICE_ROLE_KEY (or VITE_SUPABASE_SERVICE_ROLE_KEY) in environment.");
    process.exit(1);
  }

  if (withData && !publishableKey && !dryRun) {
    console.error("Missing VITE_SUPABASE_PUBLISHABLE_KEY (or SUPABASE_PUBLISHABLE_KEY) in environment.");
    process.exit(1);
  }

  console.log("Provider auth bootstrap");
  console.log(`- Project URL: ${url}`);
  console.log(`- Accounts: ${PROVIDER_ACCOUNTS.length}`);
  console.log(`- Password: ${password}`);
  console.log(`- Dry run: ${dryRun ? "yes" : "no"}`);
  console.log(`- Seed profiles/services: ${withData ? "yes" : "no"}`);

  if (dryRun) {
    console.log("\nAccounts to create:");
    for (const account of PROVIDER_ACCOUNTS) {
      console.log(`- ${account.email}`);
    }
    if (withData) {
      console.log("\nProfiles/services upsert will run after auth user creation.");
    }
    return;
  }

  const supabase = createClient(url, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });

  const authClient = createClient(url, publishableKey ?? serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });

  const results = [];

  for (const account of PROVIDER_ACCOUNTS) {
    const { data, error } = await supabase.auth.admin.createUser({
      email: account.email,
      password,
      email_confirm: true,
      user_metadata: {
        first_name: account.firstName,
        last_name: account.lastName,
        role: "provider",
        role_text: "provider",
        roles: ["provider"],
        subscription_tier: inferProviderSubscriptionTier(account.email),
      },
    });

    if (error) {
      if (isAlreadyExistsError(error.message)) {
        results.push({ email: account.email, status: "already-exists", userId: "-" });
      } else {
        results.push({ email: account.email, status: `error: ${error.message}`, userId: "-" });
      }
      continue;
    }

    results.push({
      email: account.email,
      status: "created",
      userId: data.user?.id ?? "-",
    });
  }

  console.log("\nCreation summary:");
  for (const row of results) {
    console.log(`- ${row.email} | ${row.status} | ${row.userId}`);
  }

  const createdCount = results.filter((r) => r.status === "created").length;
  const existingCount = results.filter((r) => r.status === "already-exists").length;
  const errorCount = results.length - createdCount - existingCount;

  console.log("\nTotals:");
  console.log(`- created: ${createdCount}`);
  console.log(`- already-exists: ${existingCount}`);
  console.log(`- errors: ${errorCount}`);

  if (!withData) {
    console.log("\nNext step:");
    console.log("- Run the SQL seed: supabase/seeds/20260327_provider_test_data.sql");
    return;
  }

  const userIdByEmail = await resolveAuthUserIds({
    authClient,
    accounts: PROVIDER_ACCOUNTS,
    password,
    initialMap: new Map(
      results
        .filter((row) => row.userId && row.userId !== "-")
        .map((row) => [row.email.toLowerCase(), row.userId]),
    ),
  });

  const unresolvedAccounts = PROVIDER_ACCOUNTS.filter((account) => !userIdByEmail.has(account.email.toLowerCase()));
  if (unresolvedAccounts.length > 0) {
    throw new Error(
      `Unable to resolve auth IDs for provider accounts: ${unresolvedAccounts.map((account) => account.email).join(", ")}. ` +
      `Verify the shared password (${password}) or reset these users before re-running.`,
    );
  }

  await syncProviderAuthMetadata({
    supabase,
    userIdByEmail,
    accounts: PROVIDER_ACCOUNTS,
  });

  const profilesPayload = PROVIDER_ACCOUNTS.map((account) => {
    const userId = userIdByEmail.get(account.email.toLowerCase());
    if (!userId) {
      return null;
    }

    return {
      user_id: userId,
      first_name: account.firstName,
      last_name: account.lastName,
      full_name: `${account.firstName} ${account.lastName}`,
      role: "locataire",
      role_text: "provider",
      subscription_tier: inferProviderSubscriptionTier(account.email),
      job_category: account.jobCategory,
      base_rate: account.baseRate,
      bento_score: account.bentoScore,
      bio: account.bio,
      avatar_url: account.avatarUrl,
    };
  }).filter(Boolean);

  if (profilesPayload.length !== PROVIDER_ACCOUNTS.length) {
    throw new Error("Some provider users are missing; cannot upsert all profiles.");
  }

  const profileUpsert = await upsertProfilesWithFallback(supabase, profilesPayload);
  if (!profileUpsert.ok) {
    throw new Error(`Failed to upsert provider profiles: ${profileUpsert.error.message}`);
  }

  const userIds = profilesPayload.map((p) => p.user_id);
  const profileFetch = await fetchProfileRowsByAuthIds(supabase, userIds);
  const profileIdByUserId = new Map(profileFetch.rows.map((row) => [row.user_id, row.id]));
  const servicesPayload = [];

  for (const account of PROVIDER_ACCOUNTS) {
    const userId = userIdByEmail.get(account.email.toLowerCase());
    const profileId = userId ? profileIdByUserId.get(userId) : null;
    if (!profileId) {
      throw new Error(`Missing profile id for ${account.email}`);
    }
    servicesPayload.push(...providerServicesForProfile(profileId, account.jobCategory));
  }

  const { error: servicesError } = await supabase
    .from("provider_services")
    .upsert(servicesPayload, { onConflict: "provider_id,service_label,is_standard" });

  if (servicesError) {
    const tableMissing = String(servicesError.message || "").toLowerCase().includes("provider_services");
    if (tableMissing) {
      console.log("\nWarning:");
      console.log("- provider_services table not found on remote DB. Apply migration 20260327042000_create_provider_services.sql then re-run with --with-data.");
      console.log("- Auth users and profiles are already created/upserted.");
      return;
    }
    throw new Error(`Failed to upsert provider services: ${servicesError.message}`);
  }

  console.log("\nData seed summary:");
  console.log(`- provider profiles upserted: ${profilesPayload.length}`);
  console.log(`- provider services upserted: ${servicesPayload.length}`);
}

main().catch((error) => {
  console.error("Unhandled error:", error);
  process.exit(1);
});
