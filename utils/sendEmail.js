/**
 * @file emailService.js
 * @brief Moduł pomocniczy do wysyłania wiadomości e-mail.
 *
 * Wykorzystuje bibliotekę `nodemailer` do komunikacji z serwerem SMTP (w tym przypadku Gmail).
 * Moduł wymaga poprawnie skonfigurowanych zmiennych środowiskowych `EMAIL_USER` oraz `EMAIL_PASS`.
 */

const nodemailer = require("nodemailer");

/**
 * Konfiguracja transportera pocztowego.
 *
 * Obiekt ten przechowuje ustawienia połączenia z dostawcą poczty (Gmail).
 * @see https://nodemailer.com/smtp/
 */
const transporter = nodemailer.createTransport({
  service: "gmail",
  auth: {
    /** Adres e-mail nadawcy (pobierany z .env) */
    user: process.env.EMAIL_USER,
    /** Hasło aplikacji lub hasło do konta (pobierane z .env) */
    pass: process.env.EMAIL_PASS,
  },
});

/**
 * @brief Asynchroniczna funkcja wysyłająca wiadomość e-mail.
 *
 * Funkcja ta jest wrapperem na metodę `sendMail` transportera.
 *
 * @param {string} to - Adres e-mail odbiorcy.
 * @param {string} subject - Temat wiadomości.
 * @param {string} html - Treść wiadomości sformatowana jako kod HTML.
 *
 * @returns {Promise<void>} Obietnica, która rozwiązuje się po pomyślnym wysłaniu, lub rzuca błąd.
 * @throws {Error} W przypadku błędu autoryzacji SMTP lub błędu sieci.
 *
 * @example
 * try {
 * await sendEmail("user@example.com", "Witaj!", "<h1>Cześć!</h1>");
 * console.log("Wysłano");
 * } catch (e) {
 * console.error("Błąd wysyłki", e);
 * }
 */
async function sendEmail(to, subject, html) {
  await transporter.sendMail({
    from: process.env.EMAIL_USER,
    to,
    subject,
    html,
  });
}

module.exports = sendEmail;