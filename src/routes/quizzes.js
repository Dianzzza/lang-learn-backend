/**
 * @file quizzes.js
 * @brief Router do obsługi mechaniki quizów.
 *
 * Moduł odpowiedzialny za:
 * 1. Pobieranie dostępnych kategorii quizów wraz z licznikami pytań.
 * 2. Generowanie dynamicznych sesji quizowych (losowanie pytań i odpowiedzi).
 * 3. Zapisywanie wyników użytkownika (próby).
 */

const express = require("express");
const { PrismaClient } = require("@prisma/client");
const authenticateToken = require("../../middleware/auth");

const router = express.Router();
const prisma = new PrismaClient();

/**
 * Zbiór dozwolonych poziomów trudności.
 * @const {Set<string>}
 */
const ALLOWED_DIFFICULTIES = new Set(["easy", "medium", "hard"]);

// --- FUNKCJE POMOCNICZE ---

/**
 * Losuje kolejność elementów w tablicy (algorytm Fisher-Yates).
 *
 * @param {Array} arr - Tablica wejściowa.
 * @returns {Array} Nowa, przetasowana tablica.
 */
function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Bezpiecznie parsuje wartość do liczby całkowitej.
 *
 * @param {any} value - Wartość do sparsowania.
 * @returns {number|null} Liczba całkowita lub null, jeśli wartość jest nieprawidłowa.
 */
function parseIntParam(value) {
  const n = Number(value);
  return Number.isInteger(n) ? n : null;
}

/**
 * Sprawdza, czy podany poziom trudności jest obsługiwany.
 *
 * @param {string} value - Poziom trudności (np. 'easy').
 * @returns {string|null} Znormalizowany ciąg znaków lub null.
 */
function validateDifficulty(value) {
  const d = String(value || "").toLowerCase();
  return ALLOWED_DIFFICULTIES.has(d) ? d : null;
}

/**
 * Określa liczbę opcji odpowiedzi w zależności od trudności.
 *
 * @param {string} difficulty - Poziom trudności ('easy', 'medium', 'hard').
 * @returns {number} Liczba opcji (łącznie z poprawną).
 * - easy: 2 opcje
 * - medium: 3 opcje
 * - hard: 4 opcje
 */
function difficultyToOptionCount(difficulty) {
  switch (difficulty) {
    case "easy":
      return 2; // 1 dobra + 1 zła
    case "medium":
      return 3; // 1 dobra + 2 złe
    case "hard":
      return 4; // 1 dobra + 3 złe
    default:
      return 3;
  }
}

// --- ENDPOINTY ---

// GET /api/quizzes/categories

/**
 * @brief Pobiera listę kategorii wraz z liczbą dostępnych pytań quizowych.
 *
 * Używa agregacji (`groupBy`), aby wydajnie policzyć pytania przypisane do każdej kategorii.
 *
 * @route GET /api/quizzes/categories
 * @returns {object[]} Tablica obiektów zawierających id, nazwę i liczbę pytań.
 */
router.get("/categories", async (req, res) => {
  try {
    const categories = await prisma.category.findMany({
      select: { id: true, name: true },
      orderBy: { id: "asc" },
    });

    const counts = await prisma.quiz.groupBy({
      by: ["categoryId"],
      _count: { _all: true },
      where: { categoryId: { not: null } },
    });

    const map = new Map(counts.map((c) => [c.categoryId, c._count._all]));

    res.json(
      categories.map((c) => ({
        id: c.id,
        name: c.name,
        questionsCount: map.get(c.id) || 0,
      }))
    );
  } catch (e) {
    console.error("GET /api/quizzes/categories error:", e);
    res.status(500).json({ message: "Nie udało się pobrać kategorii quizów" });
  }
});

// GET /api/quizzes/session

/**
 * @brief Generuje nową sesję quizu (zestaw pytań).
 *
 * Logika generowania:
 * 1. Pobiera wszystkie pytania z danej kategorii.
 * 2. Losuje N pytań (zgodnie z `limit`).
 * 3. Dla każdego pytania generuje błędne odpowiedzi (dystraktory), pobierając
 * losowe słówka z **innych** pytań w tej samej kategorii.
 * 4. Miesza odpowiedzi i zwraca indeks poprawnej.
 *
 * @route GET /api/quizzes/session
 * @param {number} req.query.categoryId - ID kategorii.
 * @param {string} req.query.difficulty - Poziom ('easy'/'medium'/'hard').
 * @param {number} [req.query.limit=10] - Liczba pytań w sesji (max 50).
 * @returns {object} Obiekt sesji zawierający ustawienia oraz tablicę pytań (`questions`).
 * @throws {400} Błędne parametry wejściowe.
 * @throws {404} Kategoria nie istnieje.
 */
router.get("/session", async (req, res) => {
  try {
    const categoryId = parseIntParam(req.query.categoryId);
    if (!categoryId) {
      return res.status(400).json({
        message: "Nieprawidłowe categoryId (musi być liczbą całkowitą).",
      });
    }

    const difficulty = validateDifficulty(req.query.difficulty);
    if (!difficulty) {
      return res.status(400).json({
        message: "Nieprawidłowa difficulty (dozwolone: easy, medium, hard).",
      });
    }

    const rawLimit = req.query.limit ?? 10;
    const limitParsed = parseIntParam(rawLimit);
    if (!limitParsed) {
      return res.status(400).json({
        message: "Nieprawidłowy limit (musi być liczbą całkowitą).",
      });
    }
    const limit = Math.max(1, Math.min(limitParsed, 50));

    const categoryExists = await prisma.category.findUnique({
      where: { id: categoryId },
      select: { id: true },
    });
    if (!categoryExists) {
      return res.status(404).json({ message: "Nie znaleziono kategorii." });
    }

    const optionCount = difficultyToOptionCount(difficulty);
    const wrongNeeded = optionCount - 1;

    // Pobranie bazy pytań dla kategorii
    const all = await prisma.quiz.findMany({
      where: { categoryId },
      select: {
        id: true,
        question: true,
        correctWord: true,
        polishWord: true,
      },
    });

    if (all.length === 0) {
      return res.json({ categoryId, difficulty, optionCount, questions: [] });
    }

    // Losowanie pytań do sesji
    const picked = shuffle(all).slice(0, Math.min(limit, all.length));

    // Generowanie odpowiedzi (poprawna + losowe błędne z tej samej puli)
    const questions = picked.map((q) => {
      const pool = all
        .filter((x) => x.id !== q.id)
        .map((x) => x.correctWord)
        .filter(Boolean);

      const uniquePool = Array.from(new Set(pool)).filter(
        (w) => w !== q.correctWord
      );

      const wrong = shuffle(uniquePool).slice(
        0,
        Math.min(wrongNeeded, uniquePool.length)
      );

      const options = shuffle([q.correctWord, ...wrong]);
      const correctIndex = options.findIndex((x) => x === q.correctWord);

      return {
        id: q.id,
        sentence: q.question,
        polishWord: q.polishWord,
        options,
        correctIndex,
      };
    });

    res.json({ categoryId, difficulty, optionCount, questions });
  } catch (e) {
    console.error("GET /api/quizzes/session error:", e);
    res.status(500).json({ message: "Nie udało się wygenerować sesji quizu" });
  }
});

// POST /api/quizzes/attempts

/**
 * @brief Zapisuje wynik zakończonego quizu.
 *
 * Tworzy rekord w tabeli `QuizAttempt`. Służy do śledzenia postępów
 * i obliczania statystyk (punkty, ranking).
 *
 * @route POST /api/quizzes/attempts
 * @middleware authenticateToken
 * @param {object} req.body
 * @param {number} req.body.categoryId - ID kategorii.
 * @param {string} req.body.difficulty - Poziom trudności.
 * @param {number} req.body.score - Uzyskany wynik.
 * @param {number} req.body.maxScore - Maksymalny możliwy wynik.
 * @param {number} [req.body.durationSec] - Czas trwania quizu w sekundach.
 * @returns {object} ID utworzonej próby { id: number }.
 */
router.post("/attempts", authenticateToken, async (req, res) => {
  try {
    const userId = req.user?.id;
    if (!userId) return res.status(401).json({ message: "Brak autoryzacji" });

    const { categoryId, difficulty, score, maxScore, durationSec } =
      req.body || {};

    const catId = Number(categoryId);
    const sc = Number(score);
    const mx = Number(maxScore);

    if (!Number.isInteger(catId)) {
      return res.status(400).json({ message: "Nieprawidłowe categoryId" });
    }

    const diff = validateDifficulty(difficulty);
    if (!diff) {
      return res.status(400).json({ message: "Nieprawidłowa difficulty" });
    }

    if (
      !Number.isInteger(sc) ||
      !Number.isInteger(mx) ||
      sc < 0 ||
      mx <= 0 ||
      sc > mx
    ) {
      return res.status(400).json({ message: "Nieprawidłowy score/maxScore" });
    }

    const dur =
      durationSec === null || durationSec === undefined
        ? null
        : Number(durationSec);

    const attempt = await prisma.quizAttempt.create({
      data: {
        userId,
        categoryId: catId,
        difficulty: diff,
        score: sc,
        maxScore: mx,
        durationSec: Number.isFinite(dur) && dur >= 0 ? Math.floor(dur) : null,
      },
    });

    res.status(201).json({ id: attempt.id });
  } catch (e) {
    console.error("POST /api/quizzes/attempts error:", e);
    res.status(500).json({ message: "Nie udało się zapisać wyniku quizu" });
  }
});

module.exports = router;