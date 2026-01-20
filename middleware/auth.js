// backend/middleware/auth.js - NAPRAWIONY

const jwt = require("jsonwebtoken");

function authMiddleware(req, res, next) {
  try {
    // 1. Wyciągnij token z Authorization header
    const authHeader = req.headers.authorization;
    
    if (!authHeader) {
      console.warn("⚠️ Brak Authorization header");
      return res.status(401).json({ message: "Brak tokena" });
    }

    // 2. Sprawdź format: "Bearer <token>"
    const parts = authHeader.split(" ");
    
    if (parts.length !== 2 || parts[0] !== "Bearer") {
      console.warn("⚠️ Zły format Authorization header");
      return res.status(401).json({ message: "Zły format tokena" });
    }

    const token = parts[1];

    if (!token) {
      console.warn("⚠️ Token pusty");
      return res.status(401).json({ message: "Brak tokena" });
    }

    // 3. Weryfikuj token
    console.log(`🔐 Weryfikacja tokena... (fragment: ${token.substring(0, 20)}...)`);
    
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    
    console.log(`✅ Token zweryfikowany! Payload:`, payload);

    // 4. Przechowaj dane użytkownika w req.user
    // Ważne: JWT zwraca payload, który wysłaliśmy w sign()
    // W auth.js login() robimy: jwt.sign({ id: user.id }, ...)
    // Więc tutaj payload będzie: { id: user.id, iat, exp }
    req.user = payload;
    
    // Dodatkowe debugowanie
    console.log(`👤 userId w request:`, req.user.id);
    
    next();
  } catch (err) {
    console.error("❌ Auth middleware error:", err.message);
    
    if (err.name === "JsonWebTokenError") {
      return res.status(401).json({ message: "Nieprawidłowy token" });
    }
    
    if (err.name === "TokenExpiredError") {
      return res.status(401).json({ message: "Token wygasł" });
    }
    
    res.status(401).json({ message: "Błąd autoryzacji" });
  }
}

module.exports = authMiddleware;