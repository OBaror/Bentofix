import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

type ActiveBookingState = {
  bookingId: string | null;
  applicationId: string | null;
  pendingApplicationId: string | null;
  propertyId: string | null;
  pendingPropertyId: string | null;
  ownerId: string | null;
  startDate: string | null;
  endDate: string | null;
  depositTransactionId: string | null;
  depositAmount: number | null;
  isUpcoming: boolean;
  hasActiveBooking: boolean;
  hasSignedLease: boolean;
  hasPendingLeaseSignature: boolean;
  hasPendingDepositPayment: boolean;
  hasPaidDeposit: boolean;
  hasDepositRequirement: boolean;
  hasLeaseAccess: boolean;
  loading: boolean;
};

type ActiveBookingResult = ActiveBookingState & {
  refresh: () => Promise<void>;
};

const EMPTY_STATE: ActiveBookingState = {
  bookingId: null,
  applicationId: null,
  pendingApplicationId: null,
  propertyId: null,
  pendingPropertyId: null,
  ownerId: null,
  startDate: null,
  endDate: null,
  depositTransactionId: null,
  depositAmount: null,
  isUpcoming: false,
  hasActiveBooking: false,
  hasSignedLease: false,
  hasPendingLeaseSignature: false,
  hasPendingDepositPayment: false,
  hasPaidDeposit: false,
  hasDepositRequirement: false,
  hasLeaseAccess: false,
  loading: false,
};

type TenantLeaseRow = {
  id: string | null;
  property_id: string | null;
  owner_id: string | null;
  status: string | null;
  lease_start_date: string | null;
  lease_end_date: string | null;
  created_at: string | null;
};

type BookingRow = {
  id: string | null;
  property_id: string | null;
  owner_id: string | null;
  start_date: string | null;
  end_date: string | null;
};

type DepositTransactionRow = {
  id: string;
  amount: number | null;
  status: string | null;
  type: string | null;
};

function pickBestLeaseRow(rows: TenantLeaseRow[], today: string) {
  const current = rows.find((row) => {
    if (!row.lease_start_date || !row.lease_end_date) {
      return false;
    }

    return row.lease_start_date <= today && row.lease_end_date >= today;
  });

  if (current) {
    return current;
  }

  return rows[0] ?? null;
}

export function useTenantActiveBooking(userId?: string): ActiveBookingResult {
  const [state, setState] = useState<ActiveBookingState>({
    ...EMPTY_STATE,
    loading: Boolean(userId),
  });

  const load = useCallback(async () => {
    if (!userId) {
      setState(EMPTY_STATE);
      return;
    }

    setState((prev) => ({ ...prev, loading: true }));

    const today = new Date().toISOString().split("T")[0];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data, error } = await (supabase as any)
      .from("applications")
      .select("id, property_id, owner_id, status, lease_start_date, lease_end_date, created_at")
      .eq("tenant_id", userId)
      .in("status", ["fully_accepted", "lease_signed"])
      .order("lease_start_date", { ascending: true, nullsFirst: false })
      .order("created_at", { ascending: false })
      .limit(20);

    if (error || !data || data.length === 0) {
      setState({ ...EMPTY_STATE, loading: false });
      return;
    }

    const rows = ((data ?? []) as TenantLeaseRow[]).filter((row) => !row.lease_end_date || row.lease_end_date >= today);
    const signedRows = rows.filter((row) => row.status === "lease_signed");
    const pendingRows = rows.filter((row) => row.status === "fully_accepted");
    const signedLease = pickBestLeaseRow(signedRows, today);
    const pendingLease = pickBestLeaseRow(pendingRows, today);
    const selectedLease = signedLease ?? pendingLease;

    if (!selectedLease) {
      setState({ ...EMPTY_STATE, loading: false });
      return;
    }

    let bookingId: string | null = null;
    let depositTransactionId: string | null = null;
    let depositAmount: number | null = null;
    let hasPendingDepositPayment = false;
    let hasPaidDeposit = false;
    let hasDepositRequirement = false;

    if (signedLease?.property_id) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const bookingsRes = await (supabase as any)
        .from("bookings")
        .select("id, property_id, owner_id, start_date, end_date")
        .eq("tenant_user_id", userId)
        .eq("status", "confirmed")
        .gte("end_date", today)
        .order("start_date", { ascending: true })
        .limit(10);

      if (!bookingsRes.error) {
        const bookingRows = (bookingsRes.data ?? []) as BookingRow[];
        const selectedBooking = bookingRows.find((row) => row.property_id === signedLease.property_id) ?? bookingRows[0] ?? null;

        if (selectedBooking?.id) {
          bookingId = selectedBooking.id;

          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const txRes = await (supabase as any)
            .from("transactions")
            .select("id, amount, status, type")
            .eq("booking_id", selectedBooking.id)
            .in("type", ["acompte", "caution"])
            .in("status", ["pending", "unpaid", "awaiting_payment", "paid"]);

          if (!txRes.error) {
            const depositRows = (txRes.data ?? []) as DepositTransactionRow[];
            const paidDeposit = depositRows.find((row) => row.status === "paid") ?? null;
            const pendingDeposit = depositRows.find((row) => row.status !== "paid") ?? null;

            hasDepositRequirement = depositRows.length > 0;
            hasPaidDeposit = Boolean(paidDeposit);
            hasPendingDepositPayment = Boolean(!paidDeposit && pendingDeposit);
            depositTransactionId = pendingDeposit?.id ?? paidDeposit?.id ?? null;
            depositAmount = pendingDeposit?.amount ?? paidDeposit?.amount ?? null;
          }
        }
      }
    }

    const hasLeaseAccess = Boolean(signedLease?.id && signedLease.property_id && (!hasDepositRequirement || hasPaidDeposit));
    const startDate = signedLease?.lease_start_date ?? pendingLease?.lease_start_date ?? null;
    const endDate = signedLease?.lease_end_date ?? pendingLease?.lease_end_date ?? null;

    setState({
      bookingId,
      applicationId: selectedLease.id ?? null,
      pendingApplicationId: pendingLease?.id ?? null,
      propertyId: signedLease?.property_id ?? null,
      pendingPropertyId: pendingLease?.property_id ?? null,
      ownerId: signedLease?.owner_id ?? pendingLease?.owner_id ?? null,
      startDate,
      endDate,
      depositTransactionId,
      depositAmount,
      isUpcoming: Boolean(startDate && startDate > today),
      hasActiveBooking: Boolean(bookingId),
      hasSignedLease: Boolean(signedLease?.id),
      hasPendingLeaseSignature: Boolean(pendingLease?.id),
      hasPendingDepositPayment,
      hasPaidDeposit,
      hasDepositRequirement,
      hasLeaseAccess,
      loading: false,
    });
  }, [userId]);

  useEffect(() => {
    if (!userId) {
      setState(EMPTY_STATE);
      return;
    }

    let isCancelled = false;

    const safeLoad = async () => {
      await load();
      if (isCancelled) {
        return;
      }
    };

    void safeLoad();

    const channel = supabase
      .channel(`tenant-active-booking-${userId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "applications",
          filter: `tenant_id=eq.${userId}`,
        },
        () => {
          void safeLoad();
        },
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "bookings",
          filter: `tenant_user_id=eq.${userId}`,
        },
        () => {
          void safeLoad();
        },
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "transactions",
        },
        () => {
          void safeLoad();
        },
      )
      .subscribe();

    return () => {
      isCancelled = true;
      void supabase.removeChannel(channel);
    };
  }, [load, userId]);

  return {
    ...state,
    refresh: load,
  };
}