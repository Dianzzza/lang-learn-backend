/**
 * @file auth.js
 * @brief Router obsługujący autentykację i profil użytkownika.
 *
 * Moduł zawiera endpointy do logowania, rejestracji oraz pobierania
 * danych o aktualnie zalogowanym użytkowniku (w tym statystyk).
 * Wykorzystuje JWT do zabezpieczania tras.
 */

const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");

// 👇 POPRAWIONA ŚCIEŻKA: Wychodzimy dwa razy w górę (../../)
const prisma = require("../prismaClient"); 
const authMiddleware = require("../../middleware/auth"); 

const router = express.Router();

// --- LOGOWANIE ---

/**
 * @brief Loguje użytkownika i zwraca token JWT.
 * * Weryfikuje dane logowania (email i hasło). Jeśli są poprawne, generuje
 * token JWT ważny przez 7 dni.
 * * @route POST /api/auth/login
 * @param {object} req - Obiekt żądania Express.
 * @param {string} req.body.email - Adres email użytkownika.
 * @param {string} req.body.password - Hasło użytkownika (tekst jawny).
 * @param {object} res - Obiekt odpowiedzi Express.
 * @returns {object} JSON zawierający token oraz podstawowe dane użytkownika.
 * @throws {400} Jeśli dane są błędne lub użytkownik nie istnieje.
 * @throws {500} W przypadku błędu serwera.
 */
router.post("/login", async (req, res) => {
  try {
    const { email, password } = req.body;
    
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) return res.status(400).json({ message: "Błędne dane logowania" });

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) return res.status(400).json({ message: "Błędne dane logowania" });

    const token = jwt.sign({ id: user.id }, process.env.JWT_SECRET, { expiresIn: "7d" });

    res.json({
      token,
      user: { id: user.id, username: user.username, email: user.email }
    });
  } catch (err) {
    console.error("Login error:", err);
    res.status(500).json({ message: "Błąd serwera" });
  }
});

// --- REJESTRACJA ---

/**
 * @brief Rejestruje nowego użytkownika w systemie.
 * * Sprawdza, czy użytkownik o podanym emailu lub nazwie już istnieje.
 * Hashuje hasło przed zapisaniem do bazy danych.
 * * @route POST /api/auth/register
 * @param {object} req - Obiekt żądania Express.
 * @param {string} req.body.username - Unikalna nazwa użytkownika.
 * @param {string} req.body.email - Unikalny adres email.
 * @param {string} req.body.password - Hasło do konta.
 * @param {object} res - Obiekt odpowiedzi Express.
 * @returns {object} Komunikat o sukcesie (Status 201).
 * @throws {400} Jeśli brakuje danych lub użytkownik już istnieje.
 * @throws {500} W przypadku błędu serwera.
 */
router.post("/register", async (req, res) => {
  try {
    const { username, email, password } = req.body;
    
    if (!username || !email || !password) return res.status(400).json({ message: "Brak danych" });

    const existing = await prisma.user.findFirst({ where: { OR: [{ email }, { username }] } });
    if (existing) return res.status(400).json({ message: "Użytkownik już istnieje" });

    const hashedPassword = await bcrypt.hash(password, 10);
    
    const user = await prisma.user.create({
      data: { username, email, password: hashedPassword }
    });

    res.status(201).json({ message: "Zarejestrowano pomyślnie" });
  } catch (err) {
    console.error("Register error:", err);
    res.status(500).json({ message: "Błąd serwera" });
  }
});

// =========================================================
// PANCERNY ENDPOINT /ME (Dla Dashboardu)
// =========================================================

/**
 * @brief Pobiera dane profilowe i statystyki zalogowanego użytkownika.
 * * Endpoint chroniony middlewarem autentykacji. Oblicza statystyki użytkownika
 * (punkty, dni z rzędu, dzisiejsze lekcje) na podstawie danych z powiązanych tabel
 * (QuizAttempt, UserFlashcard, Test). Zawiera mechanizm "fail-safe", który
 * zwraca dane użytkownika nawet jeśli obliczanie statystyk się nie powiedzie.
 * * @route GET /api/auth/me
 * @middleware authMiddleware - Wymaga poprawnego tokena JWT.
 * @param {object} req - Obiekt żądania (zdekodowany user w req.user).
 * @param {object} res - Obiekt odpowiedzi.
 * @returns {object} Obiekt zawierający:
 * - id, username, email
 * - points (suma punktów)
 * - streak_days (dni nauki z rzędu)
 * - today_lessons (liczba dzisiejszych aktywności)
 * - level (wyliczony poziom)
 * @throws {401} Jeśli brak autoryzacji.
 * @throws {404} Jeśli użytkownik nie istnieje w bazie.
 * @throws {500} W przypadku krytycznego błędu serwera.
 */
router.get("/me", authMiddleware, async (req, res) => {
  try {
    if (!req.user || !req.user.id) {
      return res.status(401).json({ message: "Nieautoryzowany" });
    }

    const userId = req.user.id;

    // 1. Pobieramy Usera
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, username: true, email: true, createdAt: true }
    });

    if (!user) return res.status(404).json({ message: "Użytkownik nie istnieje" });

    // 2. Bezpieczne liczenie statystyk
    /**
     * @typedef {object} Stats
     * @property {number} points - Całkowita liczba punktów.
     * @property {number} today_lessons - Liczba lekcji wykonanych dzisiaj.
     * @property {number} streak_days - Aktualna seria dni (mockowana na 1).
     */
    let stats = {
      points: 0,
      today_lessons: 0,
      streak_days: 1
    };

    try {
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      
      let quizPoints = 0;
      let flashcardCount = 0;
      let testCount = 0;
      let todayQuizzes = 0;
      let todayFlashcards = 0;
      let todayTests = 0;

      // -- QUIZY --
      if (prisma.quizAttempt) {
        const quizAgg = await prisma.quizAttempt.aggregate({
          where: { userId },
          _sum: { score: true }
        });
        quizPoints = quizAgg._sum.score || 0;
        
        todayQuizzes = await prisma.quizAttempt.count({
            where: { userId, createdAt: { gte: today } }
        });
      }

      // -- FISZKI --
      if (prisma.userFlashcard) {
        flashcardCount = await prisma.userFlashcard.count({
          where: { userId, learned: true }
        });
        todayFlashcards = await prisma.userFlashcard.count({
            where: { userId, learned: true, updatedAt: { gte: today } }
        });
      }

      // -- TESTY --
      if (prisma.test) {
        testCount = await prisma.test.count({
          where: { userId, isCorrect: true }
        });
        todayTests = await prisma.test.count({
            where: { userId, createdAt: { gte: today } }
        });
      }

      stats.points = quizPoints + (flashcardCount * 10) + (testCount * 20);
      stats.today_lessons = todayQuizzes + todayTests + Math.ceil(todayFlashcards / 5);

    } catch (calcError) {
      console.warn("⚠️ Błąd obliczania statystyk (ale user działa):", calcError.message);
    }

    // 3. Wysyłamy odpowiedź
    res.json({
      id: user.id,
      username: user.username,
      email: user.email,
      points: stats.points,
      streak_days: stats.streak_days,
      today_lessons: stats.today_lessons,
      target_lessons: 5,
      level: Math.floor(stats.points / 1000) + 1,
      global_rank: 0,
      total_users: 0
    });

  } catch (err) {
    console.error("❌ KRYTYCZNY BŁĄD /me:", err);
    res.status(500).json({ message: "Błąd serwera" });
  }
});

module.exports = router;