import fs from "node:fs";
import path from "node:path";

function loadEnvFile(filePath) {
  const env = {};
  const content = fs.readFileSync(filePath, "utf8");

  for (const line of content.split(/\r?\n/)) {
    if (!line || line.trim().startsWith("#")) continue;
    const equalIndex = line.indexOf("=");
    if (equalIndex === -1) continue;
    const key = line.slice(0, equalIndex).trim();
    let value = line.slice(equalIndex + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    env[key] = value;
  }

  return env;
}

const envPath = path.resolve(process.cwd(), ".env");
const env = loadEnvFile(envPath);

const projectUrl = env.VITE_SUPABASE_URL;
const publishableKey = env.VITE_SUPABASE_PUBLISHABLE_KEY;
const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY;
const ownerEmail = env.VITE_DEMO_OWNER_EMAIL;
const tenantEmail = env.VITE_DEMO_TENANT_EMAIL;
const password = env.VITE_DEMO_PASSWORD;

if (!projectUrl || !publishableKey || !ownerEmail || !tenantEmail || !password) {
  throw new Error("Missing required Supabase or demo account settings in .env");
}

function logStep(label, payload) {
  const suffix = payload === undefined ? "" : ` ${typeof payload === "string" ? payload : JSON.stringify(payload)}`;
  console.log(`${label}${suffix}`);
}

async function request(url, options = {}) {
  const response = await fetch(url, options);
  const text = await response.text();
  let data = null;

  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }

  if (!response.ok) {
    const error = new Error(`HTTP ${response.status}`);
    error.status = response.status;
    error.body = data;
    throw error;
  }

  return data;
}

async function login(email) {
  return request(`${projectUrl}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: {
      apikey: publishableKey,
      Authorization: `Bearer ${publishableKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ email, password }),
  });
}

function authHeaders(token, extra = {}) {
  return {
    apikey: publishableKey,
    Authorization: `Bearer ${token}`,
    Accept: "application/json",
    ...extra,
  };
}

function serviceHeaders(extra = {}) {
  if (!serviceRoleKey) {
    throw new Error("Missing SUPABASE_SERVICE_ROLE_KEY in .env");
  }

  return {
    apikey: serviceRoleKey,
    Authorization: `Bearer ${serviceRoleKey}`,
    Accept: "application/json",
    ...extra,
  };
}

async function rpc(name, token, body) {
  return request(`${projectUrl}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: authHeaders(token, { "Content-Type": "application/json" }),
    body: JSON.stringify(body ?? {}),
  });
}

async function restGet(resource, token) {
  return request(`${projectUrl}/rest/v1/${resource}`, {
    method: "GET",
    headers: authHeaders(token),
  });
}

async function restPatch(resource, token, body) {
  return request(`${projectUrl}/rest/v1/${resource}`, {
    method: "PATCH",
    headers: authHeaders(token, {
      "Content-Type": "application/json",
      Prefer: "return=representation",
    }),
    body: JSON.stringify(body),
  });
}

async function restInsert(resource, token, body) {
  return request(`${projectUrl}/rest/v1/${resource}`, {
    method: "POST",
    headers: authHeaders(token, {
      "Content-Type": "application/json",
      Prefer: "return=representation",
    }),
    body: JSON.stringify(body),
  });
}

async function serviceGet(resource) {
  return request(`${projectUrl}/rest/v1/${resource}`, {
    method: "GET",
    headers: serviceHeaders(),
  });
}

async function servicePost(resource, body, prefer = "return=representation") {
  return request(`${projectUrl}/rest/v1/${resource}`, {
    method: "POST",
    headers: serviceHeaders({
      "Content-Type": "application/json",
      Prefer: prefer,
    }),
    body: JSON.stringify(body),
  });
}

async function servicePatch(resource, body) {
  return request(`${projectUrl}/rest/v1/${resource}`, {
    method: "PATCH",
    headers: serviceHeaders({
      "Content-Type": "application/json",
      Prefer: "return=representation",
    }),
    body: JSON.stringify(body),
  });
}

function isoDate(daysFromNow = 0) {
  const value = new Date();
  value.setDate(value.getDate() + daysFromNow);
  return value.toISOString().split("T")[0];
}

async function ensureScenarioProperty(ownerUserId) {
  const existing = await serviceGet(
    `properties?select=id,title,address,owner_id,monthly_rent,deposit_amount&owner_id=eq.${ownerUserId}&title=eq.Residence%20Panorama&limit=1`,
  );

  if (existing?.length) {
    const current = existing[0];
    const patchPayload = {
      monthly_rent: current.monthly_rent ?? 950,
      deposit_amount: current.deposit_amount ?? 950,
    };

    try {
      await servicePatch(`properties?id=eq.${current.id}`, patchPayload);
    } catch (error) {
      logStep("PROPERTY_PATCH_WARNING", error.body ?? error.message);
      await servicePatch(`properties?id=eq.${current.id}`, { monthly_rent: current.monthly_rent ?? 950 });
    }

    return current;
  }

  const propertyId = crypto.randomUUID();
  const basePayload = {
    id: propertyId,
    owner_id: ownerUserId,
    title: "Residence Panorama",
    address: "28 Avenue des Cerisiers, 69000 Lyon",
    units: 24,
    invite_code: "BTX246",
    monthly_rent: 950,
    deposit_amount: 950,
  };

  try {
    const created = await servicePost("properties", basePayload);
    return created[0];
  } catch (error) {
    logStep("PROPERTY_CREATE_WARNING", error.body ?? error.message);
    const fallbackPayload = {
      id: propertyId,
      owner_id: ownerUserId,
      title: "Residence Panorama",
      address: "28 Avenue des Cerisiers, 69000 Lyon",
      units: 24,
      monthly_rent: 950,
    };
    const created = await servicePost("properties", fallbackPayload);
    return created[0];
  }
}

async function main() {
  if (process.argv.includes("--probe")) {
    if (!serviceRoleKey) {
      throw new Error("Missing SUPABASE_SERVICE_ROLE_KEY in .env");
    }

    const probeHeaders = {
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
      "Content-Type": "application/json",
    };

    const probes = [
      { name: "bookings.application_id", path: "/rest/v1/bookings?select=id,application_id&limit=1", method: "GET" },
      { name: "applications.lease_dates", path: "/rest/v1/applications?select=id,status,lease_start_date,lease_end_date&limit=1", method: "GET" },
      { name: "rpc.bootstrap_demo_showcase", path: "/rest/v1/rpc/bootstrap_demo_showcase", method: "POST" },
      { name: "rpc.create_rental_document_entry", path: "/rest/v1/rpc/create_rental_document_entry", method: "POST" },
      { name: "rpc.create_application_with_documents", path: "/rest/v1/rpc/create_application_with_documents", method: "POST" },
      { name: "rpc.resolve_expired_retractions", path: "/rest/v1/rpc/resolve_expired_retractions", method: "POST" },
      { name: "rpc.owner_finalize_application_acceptance", path: "/rest/v1/rpc/owner_finalize_application_acceptance", method: "POST" },
    ];

    for (const probe of probes) {
      const response = await fetch(`${projectUrl}${probe.path}`, {
        method: probe.method,
        headers: probeHeaders,
        body: probe.method === "POST" ? "{}" : undefined,
      });
      const text = await response.text();
      logStep("PROBE", { name: probe.name, status: response.status, body: text });
    }

    return;
  }

  logStep("LOGIN_OWNER");
  const owner = await login(ownerEmail);
  logStep("LOGIN_TENANT");
  const tenant = await login(tenantEmail);

  logStep("BOOTSTRAP_DEMO");
  try {
    await rpc("bootstrap_demo_showcase", tenant.access_token, {});
  } catch (error) {
    logStep("BOOTSTRAP_WARNING", error.body ?? error.message);
  }

  const scenarioProperty = await ensureScenarioProperty(owner.user.id);
  logStep("SCENARIO_PROPERTY_READY", { id: scenarioProperty.id, title: scenarioProperty.title });

  const ownerProperties = await restGet(
    `properties?select=id,title,address,owner_id&owner_id=eq.${owner.user.id}`,
    owner.access_token,
  );

  if (!ownerProperties?.length) {
    throw new Error("No owner property available after bootstrap");
  }

  const property = ownerProperties.find((item) => item.id === scenarioProperty.id) ?? ownerProperties[0];
  logStep("OWNER_PROPERTY", { id: property.id, title: property.title });

  const docPayloads = [
    {
      p_doc_type: "identity",
      p_document_type: "identite",
      p_file_path: `vault/${Date.now()}-identity.pdf`,
      p_property_id: null,
      p_application_id: null,
      p_status: null,
      p_source_document_id: null,
    },
    {
      p_doc_type: "payslip",
      p_document_type: "revenus",
      p_file_path: `vault/${Date.now()}-payslip.pdf`,
      p_property_id: null,
      p_application_id: null,
      p_status: null,
      p_source_document_id: null,
    },
    {
      p_doc_type: "tax_notice",
      p_document_type: "quittance",
      p_file_path: `vault/${Date.now()}-tax.pdf`,
      p_property_id: null,
      p_application_id: null,
      p_status: null,
      p_source_document_id: null,
    },
  ];

  for (const payload of docPayloads) {
    const docId = await rpc("create_rental_document_entry", tenant.access_token, payload);
    logStep("VAULT_DOC_CREATED", { type: payload.p_doc_type, id: docId });
  }

  const entryDate = isoDate(35);
  let applicationId;

  try {
    applicationId = await rpc("create_application_with_documents", tenant.access_token, {
      p_property_id: property.id,
      p_owner_id: owner.user.id,
      p_entry_date: entryDate,
      p_duration_months: 12,
      p_notes: "Scenario automatisé API",
    });
    logStep("APPLICATION_CREATED", applicationId);
  } catch (error) {
    logStep("APPLICATION_CREATE_ERROR", error.body ?? error.message);
    const existing = await restGet(
      `applications?select=id,status,property_id&tenant_id=eq.${tenant.user.id}&property_id=eq.${property.id}&status=not.eq.rejected&order=created_at.desc&limit=1`,
      tenant.access_token,
    );

    if (!existing?.length) {
      throw error;
    }

    applicationId = existing[0].id;
    logStep("APPLICATION_REUSED", applicationId);
  }

  const applicationDocs = await restGet(
    `rental_documents?select=id,application_id,doc_type,status&application_id=eq.${applicationId}&doc_type=neq.lease`,
    owner.access_token,
  );
  logStep("APPLICATION_DOC_COUNT", applicationDocs.length);

  for (const doc of applicationDocs) {
    await restPatch(`rental_documents?id=eq.${doc.id}`, owner.access_token, {
      status: "verified",
      reviewed_by: owner.user.id,
      reviewed_at: new Date().toISOString(),
      rejection_reason: null,
    });
    logStep("DOC_VERIFIED", doc.id);
  }

  await restPatch(`applications?id=eq.${applicationId}`, owner.access_token, {
    status: "accepted",
  });
  logStep("STEP1_ACCEPTED", applicationId);

  const handoverDate = isoDate(0);
  await rpc("owner_finalize_application_acceptance", owner.access_token, {
    p_application_id: applicationId,
    p_key_handover_date: handoverDate,
  });
  logStep("FULLY_ACCEPTED", applicationId);

  await restPatch(`applications?id=eq.${applicationId}`, owner.access_token, {
    retraction_deadline: new Date(Date.now() - 5 * 60 * 1000).toISOString(),
  });
  logStep("RETRACTION_FORCED_EXPIRED", applicationId);

  const resolved = await rpc("resolve_expired_retractions", owner.access_token, {});
  logStep("RESOLVE_EXPIRED_RETRACTIONS", resolved);

  const finalApplication = await restGet(
    `applications?select=id,status,key_handover_date,retraction_deadline,lease_start_date,lease_end_date&id=eq.${applicationId}`,
    tenant.access_token,
  );
  logStep("FINAL_APPLICATION", finalApplication[0] ?? null);

  const bookings = await restGet(
    `bookings?select=id,application_id,property_id,tenant_user_id,owner_id,status,start_date,end_date,monthly_rent,deposit_amount&tenant_user_id=eq.${tenant.user.id}`,
    tenant.access_token,
  );
  logStep("BOOKINGS", bookings);

  const transactions = await restGet(
    `transactions?select=id,booking_id,type,amount,status,due_date`,
    tenant.access_token,
  );
  logStep("TRANSACTIONS", transactions);

  const tenantProperty = await restGet(
    `properties?select=id,title,address,owner_id,monthly_rent&id=eq.${property.id}`,
    tenant.access_token,
  );
  logStep("TENANT_DASHBOARD_PROPERTY", tenantProperty[0] ?? null);

  const ticketTitle = `Scenario ticket ${Date.now()}`;
  const createdTicket = await restInsert("tickets", tenant.access_token, {
    user_id: tenant.user.id,
    property_id: property.id,
    owner_id: owner.user.id,
    title: ticketTitle,
    description: "Ticket de validation automatisée du flux locataire.",
    category: "autre",
    is_emergency: false,
    status: "reported",
  });
  logStep("TENANT_TICKET_CREATED", createdTicket[0] ?? null);

  const tenantTickets = await restGet(
    `tickets?select=id,title,status,property_id,user_id&user_id=eq.${tenant.user.id}&order=created_at.desc&limit=5`,
    tenant.access_token,
  );
  logStep("TENANT_TICKETS", tenantTickets);

  const maintenanceTitle = `Scenario maintenance ${Date.now()}`;
  const maintenanceTicket = await restInsert("maintenance_tickets", tenant.access_token, {
    tenant_id: tenant.user.id,
    property_id: property.id,
    title: maintenanceTitle,
    description: "Ticket maintenance de validation automatisée.",
    category: "Autre",
    status: "Ouvert",
    priority: "Normale",
  });
  logStep("TENANT_MAINTENANCE_TICKET_CREATED", maintenanceTicket[0] ?? null);

  const maintenanceTickets = await restGet(
    `maintenance_tickets?select=id,title,status,property_id,tenant_id&tenant_id=eq.${tenant.user.id}&order=created_at.desc&limit=5`,
    tenant.access_token,
  );
  logStep("TENANT_MAINTENANCE_TICKETS", maintenanceTickets);

  const supportThreadId = `support-${crypto.randomUUID()}`;
  const supportMessage = await restInsert("support_messages", tenant.access_token, {
    sender_user_id: tenant.user.id,
    ticket_id: supportThreadId,
    message: "Message support de validation automatisée.",
  });
  logStep("TENANT_SUPPORT_MESSAGE_CREATED", supportMessage[0] ?? null);
}

main().catch((error) => {
  console.error("SCENARIO_FAILED", error.body ?? error.message ?? error);
  process.exitCode = 1;
});