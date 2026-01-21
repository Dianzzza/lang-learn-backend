/**
 * @file prisma.config.ts
 * @brief Główna konfiguracja Prisma ORM.
 *
 * Plik ten definiuje ustawienia dla CLI Prismy, wskazując lokalizację schematu,
 * konfigurację migracji (w tym skrypt seedujący) oraz źródło danych.
 * Ładuje również zmienne środowiskowe za pomocą `dotenv`.
 */

import 'dotenv/config'
import { defineConfig, env } from 'prisma/config'

/**
 * Eksportuje definicję konfiguracji przy użyciu helpera `defineConfig`.
 * Zapewnia to podpowiadanie typów (IntelliSense) w edytorach kodu.
 */
export default defineConfig({
  /**
   * Ścieżka do głównego pliku schematu bazy danych.
   * W tym pliku zdefiniowane są modele (tabele) i relacje.
   */
  schema: 'prisma/schema.prisma',

  /**
   * Konfiguracja systemu migracji bazy danych.
   */
  migrations: {
    /** Katalog, w którym przechowywane są pliki migracji SQL. */
    path: 'prisma/migrations',
    
    /** * Komenda uruchamiana po wywołaniu `npx prisma db seed`.
     * Odpowiada za wstępne wypełnienie bazy danymi (z pliku seed.js).
     */
    seed: 'node prisma/seed.js',
  },

  /**
   * Konfiguracja połączenia ze źródłem danych (bazą).
   */
  datasource: {
    /** * Adres URL bazy danych pobierany bezpiecznie ze zmiennych środowiskowych.
     * Funkcja `env()` zapewnia walidację obecności tej zmiennej.
     */
    url: env('DATABASE_URL'),
  },
})