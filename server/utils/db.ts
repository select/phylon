import { resolve } from 'node:path'
import Database from 'better-sqlite3'

let db: Database.Database | undefined

/** Shared read-only connection to data/genomes.db. */
export function useGenomesDb(): Database.Database {
  if (!db) {
    db = new Database(resolve(process.cwd(), 'data/genomes.db'), {
      readonly: true,
      fileMustExist: true,
    })
  }
  return db
}

/**
 * NCBI groups map cleanly onto the four top-level domains, including the
 * handful of species whose `domain` column is NULL and the viral realms.
 */
export const DOMAIN_SQL = `CASE ncbi_group
  WHEN 'bacteria' THEN 'Bacteria'
  WHEN 'archaea' THEN 'Archaea'
  WHEN 'viral' THEN 'Viruses'
  ELSE 'Eukaryota'
END`

export const DOMAIN_GROUPS: Record<string, string[]> = {
  Bacteria: ['bacteria'],
  Archaea: ['archaea'],
  Viruses: ['viral'],
  Eukaryota: [
    'fungi',
    'invertebrate',
    'plant',
    'protozoa',
    'vertebrate_mammalian',
    'vertebrate_other',
  ],
}
