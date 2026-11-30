export type SeedCategory = {
  name: string
  type: string
  color: string
  icon: string
}

/**
 * Build the idempotent default-category seed statement. Kept in its own
 * module so it can be tested directly: `mock.module` is process-global in Bun,
 * and another test file mocks default-categories.js with a partial surface.
 */
export function buildDefaultCategoriesInsertQuery(
  values: unknown[],
  categories: readonly SeedCategory[],
): string {
  const valuePlaceholders = categories.map((category, index) => {
    const baseIndex = index * 4 + 2
    values.push(category.name, category.type, category.color, category.icon)
    return `($${baseIndex}, $${baseIndex + 1}, $${baseIndex + 2}, $${baseIndex + 3})`
  }).join(', ')

  return `
      INSERT INTO categories (user_id, name, type, color, icon)
      SELECT $1, defaults.name, defaults.type, defaults.color, defaults.icon
      FROM (VALUES ${valuePlaceholders}) AS defaults(name, type, color, icon)
      WHERE NOT EXISTS (
        SELECT 1 FROM categories WHERE user_id = $1 AND name = defaults.name
      )
      ON CONFLICT (user_id, name) DO NOTHING
    `
}
