// Email: sign-up verification and password-reset codes. Nothing else is sent.
//
// Any SMTP service works (Brevo, Amazon SES, Resend, Mailgun, a mailbox
// provider…): set SMTP_HOST / SMTP_PORT / SMTP_USER / SMTP_PASS / MAIL_FROM.
// Without SMTP_HOST (local development, a first test on the server) messages
// are written to the server log instead, so codes can still be read there:
//   docker compose logs backend | grep -A6 "\[mail\]"

const nodemailer = require('nodemailer');

let transport = null;
const outbox = []; // the last messages when no SMTP is configured (tests read them)

const configured = () => !!process.env.SMTP_HOST;

function getTransport() {
  if (!transport) {
    const port = Number(process.env.SMTP_PORT || 587);
    transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: process.env.SMTP_SECURE ? process.env.SMTP_SECURE === 'true' : port === 465,
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS || '' } : undefined,
    });
  }
  return transport;
}

const escapeHtml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * A plain HTML twin of a text message. Every message goes out as text AND html:
 * some relays (INBOX, seen in testing) only handle a message properly when it
 * has an html part, and mail clients show html first anyway. Paragraphs are
 * separated by blank lines; an indented paragraph (the 6-digit code) is shown big.
 */
function htmlFromText(text) {
  const paragraphs = String(text).trim().split(/\n{2,}/).map((p) => {
    const code = /^\s{2,}\S/.test(p);
    const body = escapeHtml(p.trim()).replace(/\n/g, '<br>');
    return code
      ? `<p style="font-family:Consolas,Menlo,monospace;font-size:28px;font-weight:bold;letter-spacing:4px;margin:16px 0">${body}</p>`
      : `<p style="margin:12px 0">${body}</p>`;
  });
  return `<!doctype html><html><body style="font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.5;color:#1f2937">${paragraphs.join('')}</body></html>`;
}

/** Resolves true when handed to the mail server (or logged), false when sending failed. Never throws. */
async function sendMail({ to, subject, text, html }) {
  const from = process.env.MAIL_FROM || 'Orthena <no-reply@orthena.app>';
  if (!configured()) {
    outbox.push({ to, subject, text, at: Date.now() });
    if (outbox.length > 100) outbox.shift();
    if (process.env.NODE_ENV !== 'test') console.log(`[mail] (no SMTP configured) to ${to}\n  ${subject}\n  ${text.replace(/\n/g, '\n  ')}`);
    return true;
  }
  try {
    await getTransport().sendMail({ from, to, subject, text, html: html || htmlFromText(text) });
    return true;
  } catch (e) {
    console.error('sending mail failed:', e.message);
    return false;
  }
}

module.exports = { sendMail, outbox, configured, htmlFromText };
