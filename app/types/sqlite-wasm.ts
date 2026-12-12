/**
 * TypeScript definitions for @sqlite.org/sqlite-wasm
 *
 * Re-exports and type aliases for the official SQLite WASM library,
 * plus runtime initialization options (locateFile, print, printErr)
 * supported by the underlying Emscripten loader.
 */

import type { Sqlite3Static } from '@sqlite.org/sqlite-wasm'

/**
 * The SQLite3 static object returned by sqlite3InitModule()
 */
export type SQLite3 = Sqlite3Static

/**
 * The Database class from the oo1 API
 */
export type SQLiteDatabase = InstanceType<SQLite3['oo1']['DB']>

/**
 * The C API interface
 */
export type SQLiteCAPI = SQLite3['capi']

/**
 * The WASM utilities interface
 */
export type SQLiteWASM = SQLite3['wasm']

/**
 * Initialization options accepted by sqlite3InitModule() at runtime
 */
export interface Sqlite3InitOptions {
  print?: (...args: unknown[]) => void
  printErr?: (...args: unknown[]) => void
  locateFile?: (file: string, prefix?: string) => string
}

/**
 * Typed signature for sqlite3InitModule(options)
 */
export type Sqlite3InitFn = (options?: Sqlite3InitOptions) => Promise<SQLite3>
