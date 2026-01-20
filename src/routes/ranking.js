// backend/src/routes/ranking.js

const express = require("express");
const prisma = require("../prismaClient");
const router = express.Router();

// GET /api/ranking - Pobiera ranking użytkowników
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
      const quizAgg = await prisma.quizAttempt.aggregate({
        where: { userId: user.id },
        _sum: { score: true }
      });
      const quizPoints = quizAgg._sum.score || 0;

      // -- PUNKTY ZA FISZKI (Nauczone * 10) --
      const flashcardCount = await prisma.userFlashcard.count({
        where: { userId: user.id, learned: true }
      });

      // -- PUNKTY ZA TESTY (Poprawne * 20) --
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

    // 3. Sortujemy od największej liczby punktów
    rankingData.sort((a, b) => b.points - a.points);

    // 4. Wysyłamy gotową listę
    res.json(rankingData);

  } catch (error) {
    console.error("Błąd rankingu:", error);
    res.status(500).json({ error: "Błąd serwera przy pobieraniu rankingu" });
  }
});

module.exports = router;