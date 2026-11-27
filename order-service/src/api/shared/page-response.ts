export function pageResponse<T>(
  items: T[],
  page: number,
  limit: number,
  total: number,
) {
  return { items, page, limit, total, totalPages: Math.ceil(total / limit) };
}
