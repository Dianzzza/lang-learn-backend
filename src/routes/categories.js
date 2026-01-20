// backend/src/routes/categories.js
const express = require("express");
// Upewniamy się, że ścieżki są poprawne (wychodzimy 2 poziomy w górę do middleware)
const authMiddleware = require("../../middleware/auth"); 
const prisma = require("../prismaClient");

const router = express.Router();

// GET /api/categories
router.get("/", authMiddleware, async (req, res) => {
  try {
    const userId = req.user.id;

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

    const categoriesWithStats = categories.map(cat => {
      const totalCards = cat.flashcards.length;
      // Zabezpieczenie: jeśli brak userProgress, traktuj jako nienauczone
      const learnedCards = cat.flashcards.filter(card => 
        card.userProgress && card.userProgress.length > 0 && card.userProgress[0].learned === true
      ).length;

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