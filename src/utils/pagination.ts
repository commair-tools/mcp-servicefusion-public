import type { ServiceFusionClient } from "../client.js";

export interface PaginationParams {
  page?: number;
  perPage?: number;
}

/**
 * Fetches all pages of results for a given endpoint.
 * Uses per-page=50 (API max) to minimize calls against the 60/min rate limit.
 * Pages are fetched sequentially to cooperate with the rate limiter.
 */
export async function fetchAllPages<T>(
  client: ServiceFusionClient,
  path: string,
  params?: Record<string, string>,
): Promise<{ items: T[]; totalCount: number }> {
  const allItems: T[] = [];
  const baseParams = { ...params, "per-page": "50" };

  const firstResponse = await client.get<T[]>(path, {
    ...baseParams,
    page: "1",
  });

  const firstData = firstResponse.data;
  if (Array.isArray(firstData)) {
    allItems.push(...firstData);
  }

  const pagination = firstResponse.pagination;
  if (!pagination || pagination.pageCount <= 1) {
    return {
      items: allItems,
      totalCount: pagination?.totalCount ?? allItems.length,
    };
  }

  for (let page = 2; page <= pagination.pageCount; page++) {
    const response = await client.get<T[]>(path, {
      ...baseParams,
      page: String(page),
    });
    if (Array.isArray(response.data)) {
      allItems.push(...response.data);
    }
  }

  return {
    items: allItems,
    totalCount: pagination.totalCount,
  };
}
