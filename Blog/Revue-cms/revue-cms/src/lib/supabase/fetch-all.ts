const PAGE_SIZE = 1000;
const MAX_ROWS = 10_000;

/**
 * Read every row of a query, page by page. Supabase caps a single response
 * (1,000 rows by default), so long lists such as tags are silently cut off without this.
 *
 * `page` receives an inclusive row range and must apply it with `.range(from, to)`
 * on a query that has a stable `.order(...)`.
 */
export async function fetchAllRows<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null }>,
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; from < MAX_ROWS; from += PAGE_SIZE) {
    const { data } = await page(from, from + PAGE_SIZE - 1);
    if (!data?.length) break;
    rows.push(...data);
    if (data.length < PAGE_SIZE) break;
  }
  return rows;
}
