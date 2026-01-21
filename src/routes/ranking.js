/**
 * @file ranking.js
 * @brief Router obsługujący system rankingowy.
 *
 * Moduł ten odpowiada za agregację danych z różnych tabel (Quizy, Fiszki, Testy),
 * przeliczenie ich na punkty i zwrócenie posortowanej listy użytkowników.
 */

const express = require("express");
const prisma = require("../prismaClient");
const router = express.Router();

// GET /api/ranking - Pobiera ranking użytkowników

/**
 * @brief Generuje globalny ranking użytkowników.
 *
 * Endpoint pobiera wszystkich użytkowników, a następnie dla każdego z nich
 * wykonuje równoległe obliczenia punktów w oparciu o ich aktywność.
 *
 * **System punktacji:**
 * - **Quizy:** Suma punktów zdobytych we wszystkich podejściach.
 * - **Fiszki:** 10 punktów za każdą nauczoną fiszkę (`learned: true`).
 * - **Testy:** 20 punktów za każdy poprawnie rozwiązany test (`isCorrect: true`).
 *
 * **Poziom (Level):**
 * Obliczany jako: `(Całkowite punkty / 1000) + 1` (zaokrąglane w dół).
 *
 * @route GET /api/ranking
 * @returns {object[]} Posortowana malejąco tablica obiektów:
 * - `id`: ID użytkownika.
 * - `username`: Nazwa użytkownika.
 * - `points`: Całkowita liczba punktów.
 * - `level`: Obliczony poziom.
 * - `avatar`: Wygenerowany awatar (pierwsza litera loginu).
 *
 * @throws {500} W przypadku błędu serwera podczas agregacji danych.
 */
router.get("/", async (req, res) => {
  try {
    // 1. Pobieramy wszystkich użytkowników (tylko ID i nazwę)
    const users = await prisma.user.findMany({
      select: {
        id: true,
        username: true,
      }
    });

    // 2. Dla każdego użytkownika liczymy punkty (tak samo jak w /me)
    // Używamy Promise.all, żeby policzyć to równolegle dla wszystkich
    const rankingData = await Promise.all(users.map(async (user) => {
      
      // -- PUNKTY ZA QUIZY --
      /**
       * Agregacja sumy punktów ze wszystkich podejść do quizów.
       */
      const quizAgg = await prisma.quizAttempt.aggregate({
        where: { userId: user.id },
        _sum: { score: true }
      });
      const quizPoints = quizAgg._sum.score || 0;

      // -- PUNKTY ZA FISZKI (Nauczone * 10) --
      /**
       * Zliczanie fiszek oznaczonych jako "learned".
       */
      const flashcardCount = await prisma.userFlashcard.count({
        where: { userId: user.id, learned: true }
      });

      // -- PUNKTY ZA TESTY (Poprawne * 20) --
      /**
       * Zliczanie poprawnie wykonanych testów (zadań z lukami).
       */
      const testCount = await prisma.test.count({
        where: { userId: user.id, isCorrect: true }
      });

      // Suma
      const totalPoints = quizPoints + (flashcardCount * 10) + (testCount * 20);

      // Obliczanie poziomu (np. co 1000 pkt)
      const level = Math.floor(totalPoints / 1000) + 1;

      return {
        id: user.id,
        username: user.username,
        points: totalPoints,
        level: level,
        // Generujemy awatar (pierwsza litera)
        avatar: user.username.charAt(0).toUpperCase()
      };
    }));

    // 3. Sortujemy od największej liczby punktów (malejąco)
    rankingData.sort((a, b) => b.points - a.points);

    // 4. Wysyłamy gotową listę
    res.json(rankingData);

  } catch (error) {
    console.error("Błąd rankingu:", error);
    res.status(500).json({ error: "Błąd serwera przy pobieraniu rankingu" });
  }
});

module.exports = router;