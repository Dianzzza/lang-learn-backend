// backend/src/routes/auth.js - Z RESETOWANIEM HASŁA (dostosowany)

const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const prisma = require("../prismaClient");
const authMiddleware = require("../../middleware/auth");

const router = express.Router();

// --- LOGOWANIE ---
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

    // Utwórz UserStats
    await prisma.userStats.create({
      data: {
        userId: user.id,
        totalPoints: 0,
        currentStreak: 0,
        longestStreak: 0,
      },
    });

    // Utwórz UserSettings
    await prisma.userSettings.create({
      data: {
        userId: user.id,
        dailyGoal: 15,
        difficulty: "Medium",
        notificationsEnabled: true,
        emailNotifications: true,
        profilePublic: true,
        showStats: true,
      },
    });

    res.status(201).json({ message: "Zarejestrowano pomyślnie" });
  } catch (err) {
    console.error("Register error:", err);
    res.status(500).json({ message: "Błąd serwera" });
  }
});

// =========================================================
// GET CURRENT USER /me (Endpoint dla Dashboardu)
// =========================================================
router.get("/me", authMiddleware, async (req, res) => {
  try {
    if (!req.user || !req.user.id) {
      return res.status(401).json({ message: "Nieautoryzowany" });
    }

    const userId = req.user.id;

    // 1. Pobieramy Usera
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, username: true, email: true, createdAt: true, displayName: true, avatar: true, bio: true }
    });

    if (!user) return res.status(404).json({ message: "Użytkownik nie istnieje" });

    // 2. Bezpieczne liczenie statystyk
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
      displayName: user.displayName || user.username,
      avatar: user.avatar || "👤",
      bio: user.bio || "",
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

// ============================================
// UPDATE USER PROFILE
// ============================================
router.put("/users/me/update", authMiddleware, async (req, res) => {
  try {
    const userId = req.user.id;
    const { displayName, bio, avatar } = req.body;

    const updatedUser = await prisma.user.update({
      where: { id: userId },
      data: {
        displayName: displayName || undefined,
        bio: bio || undefined,
        avatar: avatar || undefined,
      },
      select: {
        id: true,
        email: true,
        username: true,
        displayName: true,
        bio: true,
        avatar: true,
        createdAt: true,
      },
    });

    res.json({
      message: "Profil zaktualizowany pomyślnie",
      user: updatedUser,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Błąd serwera" });
  }
});

// ============================================
// CHANGE PASSWORD
// ============================================
router.put("/users/me/password", authMiddleware, async (req, res) => {
  try {
    const userId = req.user.id;
    const { currentPassword, newPassword } = req.body;

    if (!currentPassword || !newPassword) {
      return res.status(400).json({ message: "Wszystkie pola są wymagane" });
    }

    if (newPassword.length < 6) {
      return res.status(400).json({ message: "Nowe hasło musi mieć co najmniej 6 znaków" });
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
    });

    if (!user) {
      return res.status(404).json({ message: "Użytkownik nie znaleziony" });
    }

    const validPassword = await bcrypt.compare(currentPassword, user.password);
    if (!validPassword) {
      return res.status(400).json({ message: "Bieżące hasło jest nieprawidłowe" });
    }

    const hashedPassword = await bcrypt.hash(newPassword, 10);

    await prisma.user.update({
      where: { id: userId },
      data: { password: hashedPassword },
    });

    res.json({ message: "Hasło zmienione pomyślnie" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Błąd serwera" });
  }
});

// ============================================
// GET USER SETTINGS
// ============================================
router.get("/users/:userId/settings", authMiddleware, async (req, res) => {
  try {
    const userId = parseInt(req.params.userId);

    let settings = await prisma.userSettings.findUnique({
      where: { userId },
    });

    if (!settings) {
      settings = await prisma.userSettings.create({
        data: { userId },
      });
    }

    res.json(settings);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Błąd serwera" });
  }
});

// ============================================
// UPDATE USER SETTINGS
// ============================================
router.put("/users/:userId/settings", authMiddleware, async (req, res) => {
  try {
    const userId = parseInt(req.params.userId);
    const {
      dailyGoal,
      difficulty,
      notificationsEnabled,
      emailNotifications,
      profilePublic,
      showStats,
    } = req.body;

    let settings = await prisma.userSettings.findUnique({
      where: { userId },
    });

    if (!settings) {
      settings = await prisma.userSettings.create({
        data: {
          userId,
          dailyGoal: dailyGoal || 15,
          difficulty: difficulty || "Medium",
          notificationsEnabled:
            notificationsEnabled !== undefined ? notificationsEnabled : true,
          emailNotifications:
            emailNotifications !== undefined ? emailNotifications : true,
          profilePublic: profilePublic !== undefined ? profilePublic : true,
          showStats: showStats !== undefined ? showStats : true,
        },
      });
    } else {
      settings = await prisma.userSettings.update({
        where: { userId },
        data: {
          dailyGoal: dailyGoal !== undefined ? dailyGoal : settings.dailyGoal,
          difficulty: difficulty || settings.difficulty,
          notificationsEnabled:
            notificationsEnabled !== undefined
              ? notificationsEnabled
              : settings.notificationsEnabled,
          emailNotifications:
            emailNotifications !== undefined
              ? emailNotifications
              : settings.emailNotifications,
          profilePublic:
            profilePublic !== undefined
              ? profilePublic
              : settings.profilePublic,
          showStats: showStats !== undefined ? showStats : settings.showStats,
        },
      });
    }

    res.json({
      message: "Ustawienia zaktualizowane pomyślnie",
      settings,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Błąd serwera" });
  }
});

// ============================================
// RESETOWANIE HASŁA - KROK 1: ŻĄDANIE RESETU
// ============================================
router.post("/request-password-reset", async (req, res) => {
  try {
    const { email } = req.body;

    if (!email) {
      return res.status(400).json({ message: "Email jest wymagany" });
    }

    console.log(`📧 Żądanie resetu hasła dla: ${email}`);

    // 1. Sprawdź czy użytkownik istnieje
    const user = await prisma.user.findUnique({
      where: { email }
    });

    if (!user) {
      // Ze względów bezpieczeństwa nie mówimy że użytkownik nie istnieje
      return res.json({ 
        message: "Jeśli konto istnieje, wysłaliśmy link resetowania" 
      });
    }

    // 2. Wygeneruj token resetowania (ważny 1h)
    const resetToken = jwt.sign(
      { userId: user.id, email: user.email },
      process.env.JWT_SECRET,
      { expiresIn: "1h" }
    );

    console.log(`✅ Token wygenerowany dla: ${user.email}`);

    // 3. (OPCJONALNE) Wyślij email
    // Tutaj normalnie byś wysłał email z linkiem resetowania
    // Link: http://localhost:3000/reset-password?token=${resetToken}
    console.log(`📬 Link resetowania: http://localhost:3000/reset-password?token=${resetToken}`);

    // Dla development - wyłoży token w Response (TYLKO NA DEV!)
    if (process.env.NODE_ENV === "development") {
      return res.json({
        message: "Link resetowania wysłany (DEV MODE)",
        devToken: resetToken  // TYLKO NA DEV!
      });
    }

    // Production - nie zwracaj tokena
    res.json({
      message: "Jeśli konto istnieje, wysłaliśmy link resetowania"
    });

  } catch (error) {
    console.error("❌ Błąd żądania resetu:", error);
    res.status(500).json({ message: "Błąd serwera" });
  }
});

// ============================================
// RESETOWANIE HASŁA - KROK 2: POTWIERDZENIE NOWEGO HASŁA
// ============================================
router.post("/reset-password", async (req, res) => {
  try {
    const { token, newPassword } = req.body;

    if (!token || !newPassword) {
      return res.status(400).json({ message: "Token i hasło są wymagane" });
    }

    console.log(`🔑 Weryfikacja tokena resetowania...`);

    // 1. Weryfikuj token
    let decoded;
    try {
      decoded = jwt.verify(token, process.env.JWT_SECRET);
    } catch (err) {
      return res.status(401).json({ message: "Token wygasł lub jest nieprawidłowy" });
    }

    const userId = decoded.userId;

    // 2. Sprawdź czy użytkownik istnieje
    const user = await prisma.user.findUnique({
      where: { id: userId }
    });

    if (!user) {
      return res.status(404).json({ message: "Użytkownik nie znaleziony" });
    }

    // 3. Zahaszeruj nowe hasło
    const hashedPassword = await bcrypt.hash(newPassword, 10);

    // 4. Zaktualizuj hasło w bazie
    await prisma.user.update({
      where: { id: userId },
      data: { password: hashedPassword }
    });

    console.log(`✅ Hasło zmienione dla: ${user.email}`);

    res.json({ message: "Hasło zmienione pomyślnie" });

  } catch (error) {
    console.error("❌ Błąd resetowania hasła:", error);
    res.status(500).json({ message: "Błąd serwera" });
  }
});

module.exports = router;