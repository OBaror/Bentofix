const TICKET_READ_STATE_KEY = "bentofix_ticket_chat_last_read";

type ReadStateMap = Record<string, string>;

export function getTicketReadState(): ReadStateMap {
  try {
    const raw = localStorage.getItem(TICKET_READ_STATE_KEY);
    if (!raw) {
      return {};
    }

    const parsed = JSON.parse(raw) as ReadStateMap;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function markTicketAsRead(ticketId: string, atIso: string) {
  const current = getTicketReadState();
  current[ticketId] = atIso;
  localStorage.setItem(TICKET_READ_STATE_KEY, JSON.stringify(current));
}

export function getTicketLastReadAt(ticketId: string): string | null {
  const map = getTicketReadState();
  return map[ticketId] ?? null;
}
