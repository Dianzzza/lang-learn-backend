// backend/src/routes/ranking.js - NAPRAWIONY (POBIERA AVATAR Z BAZY)

const express = require("express");
const prisma = require("../prismaClient");
const router = express.Router();

// GET /api/ranking - Pobiera ranking użytkowników
router.get("/", async (req, res) => {
  try {
    console.log('📊 GET /api/ranking - pobieranie rankingu...');
    
    // 1. Pobieramy wszystkich użytkowników (z avatarem!)
    const users = await prisma.user.findMany({
      select: {
        id: true,
        username: true,
        avatar: true,  // 🔑 KLUCZOWE - pobierz avatar z bazy!
      }
    });

    console.log(`✅ Pobrano ${users.length} użytkowników`);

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
        avatar: user.avatar || user.username.charAt(0).toUpperCase()  // 🔑 Z BAZY, fallback na inicjał
      };
    }));

    // 3. Sortujemy od największej liczby punktów
    rankingData.sort((a, b) => b.points - a.points);

    console.log(`✅ Ranking wyliczony. Top 3:`);
    rankingData.slice(0, 3).forEach((u, idx) => {
      console.log(`  ${idx + 1}. ${u.username} - ${u.points} pkt, avatar: "${u.avatar}"`);
    });

    // 4. Wysyłamy gotową listę
    res.json(rankingData);

  } catch (error) {
    console.error("❌ Błąd rankingu:", error);
    res.status(500).json({ error: "Błąd serwera przy pobieraniu rankingu" });
  }
});

module.exports = router;
