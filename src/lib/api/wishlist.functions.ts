import { apiErrorMessage, authedFetch } from "@/lib/api/ai";

export interface ScrapedItem {
  url: string;
  title: string;
  image?: string;
  brand?: string;
  description?: string;
  price?: string;
}

async function post<T>(action: string, data: Record<string, unknown>): Promise<T> {
  const res = await authedFetch(
    "/api/wishlist",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, ...data }),
    },
    // search (Gemini) and identify (photo to Gemini) use AI; scrape (link preview) does not.
    { aiConsent: action === "search" || action === "identify" },
  );
  if (!res.ok) {
    const err = await res.json().catch(() => null);
    throw new Error(apiErrorMessage(err, `HTTP ${res.status}`));
  }
  return res.json() as Promise<T>;
}

export const scrapeProduct = async ({ data }: { data: { url: string } }): Promise<ScrapedItem> => {
  return post<ScrapedItem>("scrape", { url: data.url });
};

export const searchProducts = async ({
  data,
}: {
  data: { query: string; temperature?: number; imageLimit?: number };
}): Promise<ScrapedItem[]> => {
  return post<ScrapedItem[]>("search", {
    query: data.query,
    ...(data.temperature != null ? { temperature: data.temperature } : {}),
    ...(data.imageLimit != null ? { imageLimit: data.imageLimit } : {}),
  });
};

export const identifyFromImage = async ({ data }: { data: { image: string } }): Promise<{ query: string; description: string }> => {
  return post<{ query: string; description: string }>("identify", { image: data.image });
};
