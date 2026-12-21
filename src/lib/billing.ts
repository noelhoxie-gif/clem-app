import { useCallback, useEffect, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { supabase, type SupabaseUser } from "@/lib/supabase";

/** 7-day no-card free trial from account signup, then $9.99/month via RevenueCat (Apple IAP). */
export const TRIAL_DAYS = 7;
export const ENTITLEMENT_ID = "pro";
export const PRICE_LABEL = "$9.99 / month";

const IOS_API_KEY = import.meta.env.VITE_REVENUECAT_IOS_KEY as string | undefined;

export interface SubscriptionRow {
  user_id: string;
  status: string;
  entitlement_id: string | null;
  product_id: string | null;
  store: string | null;
  expires_at: string | null;
  grandfathered: boolean;
}

export type AccessReason = "grandfathered" | "subscribed" | "trial" | "trial_expired";

export interface BillingAccess {
  allowed: boolean;
  reason: AccessReason;
  trialDaysLeft: number;
  trialEndsAt: Date | null;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export function computeAccess(
  user: SupabaseUser | null,
  sub: SubscriptionRow | null,
  now = Date.now(),
): BillingAccess {
  if (!user) {
    return { allowed: true, reason: "trial", trialDaysLeft: TRIAL_DAYS, trialEndsAt: null };
  }

  if (sub?.grandfathered || sub?.status === "grandfathered") {
    return { allowed: true, reason: "grandfathered", trialDaysLeft: 0, trialEndsAt: null };
  }

  const activeStatus =
    sub?.status === "active" || sub?.status === "trialing" || sub?.status === "grace_period";
  const notExpired = !sub?.expires_at || new Date(sub.expires_at).getTime() > now;
  if (activeStatus && notExpired) {
    return { allowed: true, reason: "subscribed", trialDaysLeft: 0, trialEndsAt: null };
  }

  // No-card 7-day trial measured from Supabase account creation timestamp.
  const createdMs = user.created_at ? new Date(user.created_at).getTime() : now;
  const trialEndsMs = createdMs + TRIAL_DAYS * MS_PER_DAY;
  const remainingMs = trialEndsMs - now;
  if (remainingMs > 0) {
    return {
      allowed: true,
      reason: "trial",
      trialDaysLeft: Math.max(1, Math.ceil(remainingMs / MS_PER_DAY)),
      trialEndsAt: new Date(trialEndsMs),
    };
  }

  return {
    allowed: false,
    reason: "trial_expired",
    trialDaysLeft: 0,
    trialEndsAt: new Date(trialEndsMs),
  };
}

let _rcConfiguredFor: string | null = null;

interface NativePurchasesApi {
  configure(opts: { apiKey: string; appUserID: string }): Promise<void>;
  logIn(opts: { appUserID: string }): Promise<void>;
  getOfferings(): Promise<{
    current?: {
      monthly?: { product: { identifier: string } };
      availablePackages?: Array<{ product: { identifier: string } }>;
    };
  }>;
  purchasePackage(opts: { aPackage: unknown }): Promise<{
    customerInfo?: { entitlements?: { active?: Record<string, unknown> } };
  }>;
  restorePurchases(): Promise<{
    customerInfo?: { entitlements?: { active?: Record<string, unknown> } };
  }>;
}

async function getNativePurchases(): Promise<NativePurchasesApi | null> {
  if (!Capacitor.isNativePlatform()) return null;
  if (!IOS_API_KEY) return null;
  const pkgName = "@revenuecat/purchases-capacitor";
  const mod = (await import(/* @vite-ignore */ pkgName)) as { Purchases: NativePurchasesApi };
  return mod.Purchases;
}

export async function initRevenueCat(userId: string): Promise<void> {
  if (_rcConfiguredFor === userId) return;
  const Purchases = await getNativePurchases();
  if (!Purchases) return;
  try {
    if (_rcConfiguredFor === null) {
      await Purchases.configure({ apiKey: IOS_API_KEY!, appUserID: userId });
    } else {
      await Purchases.logIn({ appUserID: userId });
    }
    _rcConfiguredFor = userId;
  } catch (err) {
    console.warn("RevenueCat init failed:", err);
  }
}

async function fetchSubscriptionRow(userId: string): Promise<SubscriptionRow | null> {
  try {
    const { data, error } = await supabase
      .from("subscriptions")
      .select("user_id,status,entitlement_id,product_id,store,expires_at,grandfathered")
      .eq("user_id", userId);
    if (error || !Array.isArray(data) || data.length === 0) return null;
    return data[0] as SubscriptionRow;
  } catch {
    return null;
  }
}

export function useBilling(user: SupabaseUser | null) {
  const [subscription, setSubscription] = useState<SubscriptionRow | null>(null);
  const [loading, setLoading] = useState(Boolean(user));
  const [purchasing, setPurchasing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!user?.id) {
      setSubscription(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    const row = await fetchSubscriptionRow(user.id);
    setSubscription(row);
    setLoading(false);
  }, [user?.id]);

  useEffect(() => {
    void refresh();
    if (user?.id) void initRevenueCat(user.id);
  }, [user?.id, refresh]);

  const subscribe = useCallback(async (): Promise<boolean> => {
    if (!user?.id) return false;
    setError(null);

    if (!Capacitor.isNativePlatform()) {
      setError("Subscriptions are managed in the Clem iOS app.");
      return false;
    }
    if (!IOS_API_KEY) {
      setError("Billing isn't configured in this build yet.");
      return false;
    }

    setPurchasing(true);
    try {
      await initRevenueCat(user.id);
      const Purchases = await getNativePurchases();
      if (!Purchases) throw new Error("In-app purchases unavailable.");

      const offerings = await Purchases.getOfferings();
      const pkg =
        offerings.current?.monthly ?? offerings.current?.availablePackages?.[0] ?? null;
      if (!pkg) throw new Error("No subscription plan is available right now.");

      const result = await Purchases.purchasePackage({ aPackage: pkg });
      const active = Boolean(result.customerInfo?.entitlements?.active?.[ENTITLEMENT_ID]);
      if (active) {
        setSubscription({
          user_id: user.id,
          status: "active",
          entitlement_id: ENTITLEMENT_ID,
          product_id: pkg.product.identifier,
          store: "app_store",
          expires_at: null,
          grandfathered: false,
        });
      }
      void refresh();
      return active;
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Purchase could not be completed.";
      // User canceling the Apple sheet shouldn't show an error banner.
      if (!/cancel/i.test(msg)) setError(msg);
      return false;
    } finally {
      setPurchasing(false);
    }
  }, [user?.id, refresh]);

  const restore = useCallback(async (): Promise<boolean> => {
    if (!user?.id) return false;
    setError(null);

    if (!Capacitor.isNativePlatform() || !IOS_API_KEY) {
      setError("Restore purchases is available in the Clem iOS app.");
      return false;
    }

    setPurchasing(true);
    try {
      await initRevenueCat(user.id);
      const Purchases = await getNativePurchases();
      if (!Purchases) throw new Error("In-app purchases unavailable.");
      const { customerInfo } = await Purchases.restorePurchases();
      const active = Boolean(customerInfo?.entitlements?.active?.[ENTITLEMENT_ID]);
      if (!active) {
        setError("No active Clem subscription was found for this Apple ID.");
      } else {
        await refresh();
      }
      return active;
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not restore purchases.");
      return false;
    } finally {
      setPurchasing(false);
    }
  }, [user?.id, refresh]);

  const access = computeAccess(user, subscription);

  return { loading, access, subscription, purchasing, error, subscribe, restore, refresh };
}
