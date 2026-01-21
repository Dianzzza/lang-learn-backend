/**
 * @file tests.js
 * @brief Router obsługujący moduł testów językowych ("Wypełnij lukę").
 *
 * Moduł ten zarządza pobieraniem szablonów zdań (z lukami) oraz weryfikacją
 * odpowiedzi użytkownika. Wyniki testów są zapisywane w bazie danych w celu
 * śledzenia postępów i obliczania rankingu.
 */

const express = require("express");
const router = express.Router();
const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

const auth = require("../../middleware/auth");

/**
 * Normalizuje ciąg znaków w celu "miękkiego" porównania odpowiedzi.
 *
 * Funkcja wykonuje następujące operacje:
 * 1. Konwersja na małe litery.
 * 2. Usunięcie znaków interpunkcyjnych i specjalnych (wszystko co nie jest słowem lub spacją).
 * 3. Redukcja wielokrotnych spacji do jednej.
 * 4. Usunięcie białych znaków z początku i końca.
 *
 * Dzięki temu odpowiedź "Apple!" zostanie uznana za poprawną, jeśli wzorzec to "apple".
 *
 * @param {string} s - Ciąg znaków do znormalizowania.
 * @returns {string} Znormalizowany ciąg znaków gotowy do porównania.
 */
const normalize = (s) =>
  String(s ?? "")
    .toLowerCase()
    .replace(/[^\w\s]|_/g, "") // usuń interpunkcję
    .replace(/\s{2,}/g, " ")
    .trim();

// GET /api/tests/templates?categoryId=1

/**
 * @brief Pobiera szablony testów dla określonej kategorii.
 *
 * Zwraca zdania z lukami, które użytkownik ma uzupełnić.
 *
 * @note Endpoint NIE zwraca poprawnej odpowiedzi (`answer`), aby zapobiec
 * podglądaniu rozwiązania po stronie klienta (anty-cheat).
 *
 * @route GET /api/tests/templates
 * @middleware auth - Wymaga zalogowania.
 *
 * @param {object} req - Obiekt żądania.
 * @param {number} req.query.categoryId - ID kategorii, dla której pobrać testy.
 * @returns {object} Obiekt JSON: `{ templates: [{ id, sentence, polishWord }, ...] }`.
 * @throws {400} Brak parametru categoryId.
 */
router.get("/templates", auth, async (req, res) => {
  const categoryId = Number(req.query.categoryId);
  if (!categoryId)
    return res.status(400).json({ error: "categoryId required" });

  const templates = await prisma.testTemplate.findMany({
    where: { categoryId },
    select: { id: true, sentence: true, polishWord: true },
    orderBy: { id: "asc" },
  });

  res.json({ templates });
});

// POST /api/tests/submit
// body: { testTemplateId, userAnswer }

/**
 * @brief Weryfikuje odpowiedź użytkownika i zapisuje wynik.
 *
 * Endpoint wykonuje walidację po stronie serwera:
 * 1. Pobiera poprawną odpowiedź z bazy na podstawie `testTemplateId`.
 * 2. Normalizuje odpowiedź użytkownika i wzorzec.
 * 3. Porównuje obie wartości.
 * 4. Zapisuje próbę w tabeli `Test` (dla statystyk i rankingu).
 *
 * @route POST /api/tests/submit
 * @middleware auth - Wymaga zalogowania.
 *
 * @param {object} req - Obiekt żądania.
 * @param {number} req.body.testTemplateId - ID szablonu testu.
 * @param {string} req.body.userAnswer - Odpowiedź wpisana przez użytkownika.
 * @returns {object} Wynik weryfikacji: `{ isCorrect: boolean, test: { id: number } }`.
 * @throws {400} Brak wymaganych danych w body.
 * @throws {401} Brak autoryzacji.
 * @throws {404} Szablon testu nie został znaleziony.
 */
router.post("/submit", auth, async (req, res) => {
  const userId = req.user?.id ?? req.user?.userId; // Obsługa różnych payloadów JWT
  if (!userId) return res.status(401).json({ error: "Unauthorized" });

  const testTemplateId = Number(req.body.testTemplateId);
  const userAnswer = String(req.body.userAnswer ?? "");

  if (!testTemplateId)
    return res.status(400).json({ error: "testTemplateId required" });

  const template = await prisma.testTemplate.findUnique({
    where: { id: testTemplateId },
    select: { id: true, answer: true },
  });

  if (!template) return res.status(404).json({ error: "Template not found" });

  // Porównanie znormalizowanych ciągów
  const isCorrect = normalize(userAnswer) === normalize(template.answer);

  const saved = await prisma.test.create({
    data: {
      userId,
      testTemplateId,
      userAnswer,
      isCorrect,
    },
  });

  res.status(201).json({ isCorrect, test: { id: saved.id } });
});

module.exports = router;