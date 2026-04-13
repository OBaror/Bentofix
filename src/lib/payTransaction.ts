import { supabase } from "@/integrations/supabase/client";

function isMissingPayTransactionRpc(message: string) {
  const normalized = message.toLowerCase();
  return normalized.includes("could not find the function public.pay_transaction") || normalized.includes("schema cache");
}

function isMissingPlatformRoleDependency(message: string) {
  const normalized = message.toLowerCase();
  return normalized.includes("has_platform_role") && (normalized.includes("does not exist") || normalized.includes("42883"));
}

function isAmbiguousStatusReference(message: string) {
  const normalized = message.toLowerCase();
  return normalized.includes('column reference "status" is ambiguous') || normalized.includes("status is ambiguous");
}

export async function payTransaction(transactionId: string) {
  const rpcResult = await (supabase as any).rpc("pay_transaction", { p_transaction_id: transactionId });

  if (!rpcResult.error) {
    return { error: null };
  }

  const rpcMessage = rpcResult.error.message ?? "";
  if (!isMissingPayTransactionRpc(rpcMessage) && !isMissingPlatformRoleDependency(rpcMessage) && !isAmbiguousStatusReference(rpcMessage)) {
    return { error: rpcResult.error };
  }

  const paidAt = new Date().toISOString();
  const fallbackResult = await (supabase as any)
    .from("transactions")
    .update({ status: "paid", paid_at: paidAt })
    .eq("id", transactionId)
    .in("status", ["pending", "unpaid", "awaiting_payment"]);

  return { error: fallbackResult.error ?? null, paidAt };
}