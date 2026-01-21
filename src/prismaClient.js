/**
 * @file prismaClient.js
 * @brief Globalna instancja klienta Prisma (Singleton).
 *
 * Moduł ten inicjalizuje połączenie z bazą danych i eksportuje obiekt klienta.
 * Dzięki temu podejściu, w całej aplikacji używana jest ta sama instancja,
 * co zapobiega wyczerpaniu puli połączeń do bazy danych (connection pool exhaustion).
 */

const { PrismaClient } = require("@prisma/client");

/**
 * Główny obiekt klienta do komunikacji z bazą danych.
 *
 * Udostępnia metody ORM (Object-Relational Mapping) dla wszystkich modeli
 * zdefiniowanych w pliku `schema.prisma`.
 *
 * @type {PrismaClient}
 */
const prisma = new PrismaClient();

module.exports = prisma;