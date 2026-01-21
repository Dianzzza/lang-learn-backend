/**
 * @file flashcards.js
 * @brief Router zarządzający fiszkami oraz postępami nauki użytkownika.
 *
 * Moduł ten udostępnia pełne API (CRUD) dla fiszek.
 * Obsługuje dwa główne konteksty:
 * 1. Zarządzanie fiszkami (tworzenie, edycja, usuwanie własnych fiszek).
 * 2. Tryb nauki (pobieranie fiszek do nauki, aktualizacja statusów "learned"/"repeat").
 */

const express = require("express");
const { PrismaClient } = require("@prisma/client");
const authMiddleware = require("../../middleware/auth");

const router = express.Router();
const prisma = new PrismaClient();

// GET /api/flashcards/user?categoryId=1 – tylko fiszki zalogowanego użytkownika

/**
 * @brief Pobiera listę fiszek stworzonych przez zalogowanego użytkownika.
 *
 * Służy do widoku "Moje Fiszki", gdzie użytkownik zarządza dodaną przez siebie treścią.
 * Nie zwraca fiszek globalnych.
 *
 * @route GET /api/flashcards/user
 * @middleware authMiddleware
 *
 * @param {object} req - Obiekt żądania.
 * @param {number} req.query.categoryId - ID kategorii, z której pobrać fiszki.
 * @param {object} res - Obiekt odpowiedzi.
 * @returns {object[]} Lista obiektów fiszek (tylko te, gdzie `ownerId` == `userId`).
 * @throws {400} Brak parametru categoryId.
 */
router.get("/user", authMiddleware, async (req, res) => {
  try {
    const { categoryId } = req.query;

    if (!categoryId) {
      return res
        .status(400)
        .json({ error: "Parametr categoryId jest wymagany" });
    }

    const userId = req.user.id;

    const flashcards = await prisma.flashcard.findMany({
      where: {
        categoryId: Number(categoryId),
        ownerId: userId,
        isGlobal: false,
      },
      orderBy: { id: "asc" },
    });

    res.json(flashcards);
  } catch (err) {
    console.error("GET /api/flashcards/user error:", err);
    res.status(500).json({ error: "Nie udało się pobrać fiszek użytkownika" });
  }
});

// GET /api/flashcards?categoryId=1&includePrivate=true – globalne + prywatne (do nauki)

/**
 * @brief Pobiera fiszki do trybu nauki.
 *
 * Endpoint ten realizuje złożoną logikę filtrowania:
 * 1. Pobiera fiszki globalne dla danej kategorii.
 * 2. Opcjonalnie dołącza fiszki prywatne użytkownika (`includePrivate=true`).
 * 3. Dołącza informacje o postępie (`userProgress`).
 * 4. **Filtruje wynik**: usuwa fiszki, które są już oznaczone jako "learned" (nauczone).
 *
 * @route GET /api/flashcards
 * @middleware authMiddleware
 *
 * @param {object} req - Obiekt żądania.
 * @param {number} req.query.categoryId - ID kategorii.
 * @param {string} [req.query.includePrivate="false"] - Czy uwzględniać prywatne fiszki ("true"/"false").
 * @returns {object[]} Lista przetworzonych fiszek ze statusem:
 * - `status`: "learned" | "repeat" | "none"
 */
router.get("/", authMiddleware, async (req, res) => {
  try {
    const { categoryId, includePrivate } = req.query;

    if (!categoryId) {
      return res
        .status(400)
        .json({ error: "Parametr categoryId jest wymagany" });
    }

    const userId = req.user?.id;

    const whereBase = {
      categoryId: Number(categoryId),
    };

    // Warunek OR: Fiszka jest globalna LUB jest własnością usera (jeśli includePrivate)
    const orConditions = [{ isGlobal: true }];

    if (includePrivate === "true" && userId) {
      orConditions.push({ ownerId: userId });
    }

    // najpierw pobierz fiszki z kategorii (globalne + prywatne użytkownika)
    const flashcards = await prisma.flashcard.findMany({
      where: {
        ...whereBase,
        OR: orConditions,
      },
      orderBy: { id: "asc" },
      include: {
        userProgress: userId
          ? {
              where: { userId },
              select: { learned: true, toReview: true },
            }
          : false,
      },
    });

    // odfiltruj fiszki, które są nauczone przez tego usera
    const filtered = flashcards.filter((card) => {
      if (!userId) return true;
      const progress = card.userProgress?.[0];
      return !(progress && progress.learned);
    });

    res.json(
      filtered.map((card) => ({
        id: card.id,
        front: card.front,
        back: card.back,
        categoryId: card.categoryId,
        // Mapowanie stanu z bazy na status dla frontendu
        status: card.userProgress?.[0]
          ? card.userProgress[0].learned
            ? "learned"
            : card.userProgress[0].toReview
            ? "repeat"
            : "none"
          : "none",
      }))
    );
  } catch (err) {
    console.error("GET /api/flashcards error:", err);
    res.status(500).json({ error: "Nie udało się pobrać fiszek" });
  }
});

// POST /api/flashcards – tworzenie fiszki w bazie

/**
 * @brief Tworzy nową fiszkę.
 *
 * Jeśli flaga `isGlobal` jest ustawiona na `true`, pole `ownerId` pozostaje `null` (fiszka publiczna).
 * W przeciwnym razie `ownerId` przyjmuje ID zalogowanego użytkownika.
 *
 * @route POST /api/flashcards
 * @param {string} req.body.front - Treść na awersie (np. słówko angielskie).
 * @param {string} req.body.back - Treść na rewersie (np. tłumaczenie).
 * @param {number} req.body.categoryId - ID kategorii.
 * @param {boolean} [req.body.isGlobal=false] - Czy fiszka ma być widoczna dla wszystkich.
 */
router.post("/", authMiddleware, async (req, res) => {
  try {
    const userId = req.user.id;
    const { front, back, categoryId, isGlobal } = req.body;

    if (!front || !back) {
      return res
        .status(400)
        .json({ message: "Pola 'front' i 'back' są wymagane" });
    }

    const categoryIdNum =
      typeof categoryId === "number"
        ? categoryId
        : categoryId
        ? Number(categoryId)
        : null;

    const flashcard = await prisma.flashcard.create({
      data: {
        front,
        back,
        categoryId: categoryIdNum,
        isGlobal: !!isGlobal,
        ownerId: isGlobal ? null : userId,
      },
    });

    return res.status(201).json(flashcard);
  } catch (err) {
    console.error("POST /api/flashcards error:", err);
    return res.status(500).json({ message: "Nie udało się utworzyć fiszki" });
  }
});

// PUT /api/flashcards/:id – aktualizacja fiszki użytkownika

/**
 * @brief Edytuje istniejącą fiszkę.
 *
 * @attention Użytkownik może edytować tylko własne fiszki (`ownerId` musi się zgadzać).
 *
 * @route PUT /api/flashcards/:id
 * @param {number} req.params.id - ID edytowanej fiszki.
 * @param {string} req.body.front - Nowa treść awersu.
 * @param {string} req.body.back - Nowa treść rewersu.
 * @returns {object} Zaktualizowany obiekt fiszki.
 * @throws {404} Jeśli fiszka nie istnieje lub nie należy do użytkownika.
 */
router.put("/:id", authMiddleware, async (req, res) => {
  try {
    const userId = req.user.id;
    const flashcardId = Number(req.params.id);
    const { front, back } = req.body;

    if (!front || !back) {
      return res
        .status(400)
        .json({ message: "Pola 'front' i 'back' są wymagane" });
    }

    const existing = await prisma.flashcard.findFirst({
      where: { id: flashcardId, ownerId: userId },
    });
    if (!existing) {
      return res.status(404).json({ message: "Nie znaleziono fiszki" });
    }

    const updated = await prisma.flashcard.update({
      where: { id: flashcardId },
      data: { front, back },
    });

    res.json(updated);
  } catch (err) {
    console.error("PUT /api/flashcards/:id error:", err);
    res.status(500).json({ message: "Nie udało się zaktualizować fiszki" });
  }
});

// DELETE /api/flashcards/:id – usunięcie fiszki użytkownika

/**
 * @brief Usuwa fiszkę.
 *
 * Operacja nieodwracalna. Wymaga, aby użytkownik był właścicielem fiszki.
 *
 * @route DELETE /api/flashcards/:id
 * @param {number} req.params.id - ID fiszki do usunięcia.
 * @returns {void} Status 204 No Content.
 */
router.delete("/:id", authMiddleware, async (req, res) => {
  try {
    const userId = req.user.id;
    const flashcardId = Number(req.params.id);

    const existing = await prisma.flashcard.findFirst({
      where: { id: flashcardId, ownerId: userId },
    });
    if (!existing) {
      return res.status(404).json({ message: "Nie znaleziono fiszki" });
    }

    await prisma.flashcard.delete({
      where: { id: flashcardId },
    });

    res.status(204).send();
  } catch (err) {
    console.error("DELETE /api/flashcards/:id error:", err);
    res.status(500).json({ message: "Nie udało się usunąć fiszki" });
  }
});

// PATCH /api/flashcards/:id/status – ustaw status fiszki dla użytkownika

/**
 * @brief Aktualizuje status nauki dla konkretnej fiszki (UserFlashcard).
 *
 * Endpoint tworzy (jeśli nie istnieje) lub aktualizuje wpis w tabeli `UserFlashcard`.
 * Pozwala oznaczyć fiszkę jako:
 * - `learned`: Fiszka nauczona.
 * - `repeat`: Fiszka do powtórki.
 * - `none`: Reset statusu (usuwa wpis `UserFlashcard`).
 *
 * @route PATCH /api/flashcards/:id/status
 * @param {number} req.params.id - ID fiszki.
 * @param {string} req.body.status - Nowy status ("repeat" | "learned" | "none").
 */
router.patch("/:id/status", authMiddleware, async (req, res) => {
  try {
    const userId = req.user.id;
    const flashcardId = Number(req.params.id);
    const { status } = req.body; // 'repeat' | 'learned' | 'none'

    if (!["repeat", "learned", "none"].includes(status)) {
      return res.status(400).json({ message: "Nieprawidłowy status" });
    }

    // znajdź fiszkę, musi istnieć
    const flashcard = await prisma.flashcard.findUnique({
      where: { id: flashcardId },
    });
    if (!flashcard) {
      return res.status(404).json({ message: "Nie znaleziono fiszki" });
    }

    if (status === "none") {
      // usuwamy status dla tej fiszki
      await prisma.userFlashcard.deleteMany({
        where: { userId, flashcardId },
      });
      return res.status(204).send();
    }

    const learned = status === "learned";
    const toReview = status === "repeat";

    const existing = await prisma.userFlashcard.findUnique({
      where: {
        userId_flashcardId: {
          userId,
          flashcardId,
        },
      },
    });

    let result;
    if (existing) {
      result = await prisma.userFlashcard.update({
        where: { id: existing.id },
        data: { learned, toReview },
      });
    } else {
      result = await prisma.userFlashcard.create({
        data: {
          userId,
          flashcardId,
          learned,
          toReview,
        },
      });
    }

    res.json(result);
  } catch (err) {
    console.error("PATCH /api/flashcards/:id/status error:", err);
    res
      .status(500)
      .json({ message: "Nie udało się zaktualizować statusu fiszki" });
  }
});

// POST /api/flashcards/reset – zresetuj statusy w danej kategorii dla użytkownika

/**
 * @brief Resetuje postęp nauki w całej kategorii.
 *
 * Usuwa wszystkie rekordy `UserFlashcard` powiązane z daną kategorią dla zalogowanego użytkownika.
 *
 * @route POST /api/flashcards/reset
 * @param {number} req.body.categoryId - ID kategorii do zresetowania.
 */
router.post("/reset", authMiddleware, async (req, res) => {
  try {
    const userId = req.user.id;
    const { categoryId } = req.body;

    if (!categoryId) {
      return res
        .status(400)
        .json({ message: "Parametr categoryId jest wymagany" });
    }

    await prisma.userFlashcard.deleteMany({
      where: {
        userId,
        flashcard: {
          categoryId: Number(categoryId),
        },
      },
    });

    res.status(204).send();
  } catch (err) {
    console.error("POST /api/flashcards/reset error:", err);
    res
      .status(500)
      .json({ message: "Nie udało się zresetować statusów fiszek" });
  }
});

// GET /api/flashcards/stats?categoryId=1

/**
 * @brief Pobiera proste statystyki dla kategorii.
 *
 * Zwraca ogólną liczbę dostępnych fiszek (globalne + prywatne) oraz liczbę unikalnych użytkowników,
 * którzy podjęli naukę w tej kategorii.
 *
 * @route GET /api/flashcards/stats
 * @param {number} req.query.categoryId - ID kategorii.
 * @returns {object} Obiekt { totalCards, uniqueUsers }.
 */
router.get("/stats", authMiddleware, async (req, res) => {
  try {
    const { categoryId } = req.query;
    const userId = req.user.id;

    if (!categoryId) {
      return res
        .status(400)
        .json({ message: "Parametr categoryId jest wymagany" });
    }

    // globalne + prywatne aktualnego użytkownika
    const totalCards = await prisma.flashcard.count({
      where: {
        categoryId: Number(categoryId),
        OR: [{ isGlobal: true }, { ownerId: userId }],
      },
    });

    const uniqueUsersRaw = await prisma.userFlashcard.findMany({
      where: {
        flashcard: {
          categoryId: Number(categoryId),
        },
      },
      select: { userId: true },
      distinct: ["userId"],
    });

    const uniqueUsers = uniqueUsersRaw.length;

    res.json({ totalCards, uniqueUsers });
  } catch (err) {
    console.error("GET /api/flashcards/stats error:", err);
    res.status(500).json({ message: "Nie udało się pobrać statystyk fiszek" });
  }
});

module.exports = router;