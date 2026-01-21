/**
 * @file categories.js
 * @brief Router zarządzający kategoriami fiszek.
 *
 * Moduł ten udostępnia endpointy pozwalające na pobieranie kategorii
 * oraz obliczanie dynamicznego postępu nauki dla zalogowanego użytkownika.
 */

const express = require("express");
// Upewniamy się, że ścieżki są poprawne (wychodzimy 2 poziomy w górę do middleware)
const authMiddleware = require("../../middleware/auth"); 
const prisma = require("../prismaClient");

const router = express.Router();

// GET /api/categories

/**
 * @brief Pobiera listę wszystkich kategorii wraz ze statystykami postępu.
 *
 * Endpoint wykonuje złożone zapytanie do bazy danych, pobierając kategorie,
 * powiązane z nimi fiszki oraz status nauki ("learned") dla konkretnego użytkownika.
 * Na tej podstawie obliczany jest procentowy postęp w danej kategorii.
 *
 * @route GET /api/categories
 * @middleware authMiddleware - Wymaga zalogowanego użytkownika (dostęp do req.user.id).
 *
 * @param {object} req - Obiekt żądania Express.
 * @param {object} res - Obiekt odpowiedzi Express.
 * * @returns {object[]} Tablica obiektów kategorii zawierająca:
 * - `id` (number): ID kategorii.
 * - `name` (string): Nazwa kategorii.
 * - `progress` (number): Postęp nauki w procentach (0-100).
 * - `totalCards` (number): Całkowita liczba fiszek w kategorii.
 *
 * @throws {500} W przypadku błędu połączenia z bazą danych.
 */
router.get("/", authMiddleware, async (req, res) => {
  try {
    const userId = req.user.id;

    /**
     * Pobranie kategorii z głębokim zagnieżdżeniem (Deep Fetch).
     * Pobieramy fiszki, a wewnątrz nich sprawdzamy tabelę `userProgress`,
     * filtrując wyniki tylko dla aktualnego użytkownika.
     */
    const categories = await prisma.category.findMany({
      include: {
        flashcards: {
          include: {
            userProgress: {
              where: { userId: userId }
            }
          }
        }
      }
    });

    /**
     * Mapowanie surowych danych na format statystyk.
     * Oblicza procent nauczonych słówek dla każdej kategorii.
     */
    const categoriesWithStats = categories.map(cat => {
      const totalCards = cat.flashcards.length;
      
      // Zabezpieczenie: jeśli brak userProgress (tablica pusta), traktuj jako nienauczone
      const learnedCards = cat.flashcards.filter(card => 
        card.userProgress && 
        card.userProgress.length > 0 && 
        card.userProgress[0].learned === true
      ).length;

      // Obliczenie procentowe z zabezpieczeniem przed dzieleniem przez zero
      const progress = totalCards > 0 ? Math.round((learnedCards / totalCards) * 100) : 0;

      return {
        id: cat.id,
        name: cat.name,
        progress: progress,
        totalCards: totalCards
      };
    });

    res.json(categoriesWithStats);
  } catch (error) {
    console.error("Błąd pobierania kategorii:", error);
    res.status(500).json({ error: "Błąd serwera" });
  }
});

module.exports = router;