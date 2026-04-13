const OWNER_APPLICATIONS_LAST_VIEWED_KEY = "bentofix_owner_applications_last_viewed_at";
const OWNER_APPLICATIONS_SEEN_DETAILS_KEY = "bentofix_owner_applications_seen_details";

type ApplicationLike = {
  id: string;
  created_at: string;
};

function canUseStorage() {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

export function getOwnerApplicationsLastViewedAt() {
  if (!canUseStorage()) return 0;

  const raw = window.localStorage.getItem(OWNER_APPLICATIONS_LAST_VIEWED_KEY);
  const parsed = Number(raw ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function markOwnerApplicationsListViewed(timestamp = Date.now()) {
  if (!canUseStorage()) return;
  window.localStorage.setItem(OWNER_APPLICATIONS_LAST_VIEWED_KEY, String(timestamp));
}

export function getSeenOwnerApplicationIds() {
  if (!canUseStorage()) return [] as string[];

  try {
    const raw = window.localStorage.getItem(OWNER_APPLICATIONS_SEEN_DETAILS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((value): value is string => typeof value === "string") : [];
  } catch {
    return [];
  }
}

export function markOwnerApplicationSeen(applicationId: string) {
  if (!canUseStorage() || !applicationId) return;

  const nextIds = Array.from(new Set([...getSeenOwnerApplicationIds(), applicationId]));
  window.localStorage.setItem(OWNER_APPLICATIONS_SEEN_DETAILS_KEY, JSON.stringify(nextIds));
}

export function getUnreadOwnerApplicationsSinceLastView<T extends ApplicationLike>(applications: T[]) {
  const lastViewedAt = getOwnerApplicationsLastViewedAt();
  return applications.filter((application) => {
    const createdAt = new Date(application.created_at).getTime();
    return Number.isFinite(createdAt) && createdAt > lastViewedAt;
  });
}

export function getUnseenOwnerApplicationIds<T extends Pick<ApplicationLike, "id">>(applications: T[]) {
  const seenIds = new Set(getSeenOwnerApplicationIds());
  return applications.filter((application) => !seenIds.has(application.id)).map((application) => application.id);
}