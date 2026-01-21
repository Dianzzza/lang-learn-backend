/**
 * @file server.js
 * @brief Główny punkt wejścia serwera backendowego.
 *
 * Plik ten konfiguruje i uruchamia serwer HTTP przy użyciu Express.js.
 * Odpowiada za:
 * 1. Konfigurację middleware (CORS, parsowanie JSON).
 * 2. Agregację i podpięcie wszystkich ścieżek API (Routes).
 * 3. Inicjalizację serwera WebSocket (Socket.IO) do komunikacji w czasie rzeczywistym.
 * 4. Uruchomienie nasłuchiwania na określonym porcie.
 */

const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const cors = require("cors");
require("dotenv").config();

// Import routerów
const authRoutes = require("./routes/auth"); // <--- import routes auth
const categoriesRoutes = require("./routes/categories");
const flashcardsRoutes = require("./routes/flashcards");
const quizzesRoutes = require("./routes/quizzes");
//const { test } = require("./prismaClient");
const testsRoutes = require("./routes/tests");
const rankingRoutes = require("./routes/ranking");

/**
 * Inicjalizacja instancji aplikacji Express.
 */
const app = express();

/**
 * Port, na którym serwer będzie nasłuchiwał.
 * Pobierany ze zmiennych środowiskowych lub domyślnie 4000.
 * @const {number}
 */
const port = process.env.PORT || 4000;

// --------------------
// Konfiguracja Middleware
// --------------------

/**
 * Konfiguracja CORS (Cross-Origin Resource Sharing).
 * Zezwala na zapytania z frontendowego adresu (domyślnie http://localhost:3000)
 * oraz przesyłanie ciasteczek/nagłówków autoryzacyjnych.
 */
app.use(
  cors({
    origin: "http://localhost:3000",
    credentials: true,
  })
);

/**
 * Middleware do parsowania ciała zapytań w formacie JSON.
 * Niezbędne do odczytywania danych z `req.body`.
 */
app.use(express.json());

// --------------------
// Mapowanie Ścieżek (Routing)
// --------------------

/**
 * Ścieżki autoryzacji (login, rejestracja, profil).
 * @see module:routes/auth
 */
app.use("/api/auth", authRoutes);

/**
 * Ścieżki zarządzania kategoriami.
 * @see module:routes/categories
 */
app.use("/api/categories", categoriesRoutes);

/**
 * Ścieżki zarządzania fiszkami.
 * @see module:routes/flashcards
 */
app.use("/api/flashcards", flashcardsRoutes);

/**
 * Ścieżki obsługi quizów.
 * @see module:routes/quizzes
 */
app.use("/api/quizzes", quizzesRoutes);

/**
 * Ścieżki obsługi testów z lukami.
 * @see module:routes/tests
 */
app.use("/api/tests", testsRoutes);

/**
 * Ścieżki rankingu użytkowników.
 * @see module:routes/ranking
 */
app.use("/api/ranking", rankingRoutes);

// --------------------
// Test zdrowia serwera
// --------------------

/**
 * @brief Prosty endpoint diagnostyczny (Health Check).
 * Pozwala sprawdzić, czy serwer działa i odpowiada na żądania.
 * @route GET /health
 */
app.get("/health", (req, res) => {
  res.json({ status: "ok", ts: Date.now() });
});

// --------------------
// Konfiguracja Socket.IO
// --------------------

/**
 * Utworzenie serwera HTTP owijającego aplikację Express.
 * Jest to wymagane do poprawnego działania Socket.IO obok Expressa.
 */
const httpServer = http.createServer(app);

/**
 * Instancja serwera Socket.IO.
 * Skonfigurowana z tymi samymi zasadami CORS co Express.
 */
const io = new Server(httpServer, {
  cors: {
    origin: "http://localhost:3000",
    methods: ["GET", "POST"],
    credentials: true,
  },
});

/**
 * Obsługa połączeń WebSocket.
 *
 * @event connection - Wywoływane przy każdym nowym połączeniu klienta.
 * @param {Socket} socket - Obiekt reprezentujący połączenie z konkretnym klientem.
 */
io.on("connection", (socket) => {
  console.log("New socket connected:", socket.id);

  /**
   * @event welcome - Wysyła powitanie do nowo połączonego klienta.
   */
  socket.emit("welcome", { msg: "Witaj z backendu Socket.IO!" });

  /**
   * @event client:hello - Nasłuchuje wiadomości od klienta.
   * Rozsyła (broadcast) otrzymaną wiadomość do wszystkich innych podłączonych klientów.
   */
  socket.on("client:hello", (data) => {
    console.log("client:hello =>", data);
    socket.broadcast.emit("broadcast:message", {
      from: socket.id,
      text: data.text,
    });
  });

  /**
   * @event disconnect - Wywoływane, gdy klient zrywa połączenie.
   */
  socket.on("disconnect", (reason) => {
    console.log(`Socket ${socket.id} disconnected:`, reason);
  });
});

// --------------------
// Start serwera
// --------------------

/**
 * Uruchomienie nasłuchiwania serwera HTTP.
 */
httpServer.listen(port, () => {
  console.log(`Backend listening on http://localhost:${port}`);
});