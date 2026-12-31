import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const paperPath = fileURLToPath(new URL('./paper.css', import.meta.url));

const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}[char]));

const dateline = () => new Intl.DateTimeFormat('en-US', {
  weekday: 'long',
  month: 'long',
  day: 'numeric',
  timeZone: 'America/New_York',
}).format(new Date()).toUpperCase();

export const renderDashboard = (environment = '') => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#FBF9F5">
<meta name="color-scheme" content="light">
<title>The Daily Score</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&amp;family=JetBrains+Mono:wght@400;500;600&amp;family=Newsreader:ital,opsz,wght@0,6..72,500;0,6..72,600;0,6..72,700&amp;display=swap" rel="stylesheet">
<style>${readFileSync(paperPath, 'utf8')}</style>
</head>
<body>
<header class="edition">
  <div class="edition-inner">
    <p class="edition-line"><span class="kicker">Analytics</span><span class="bar">|</span>${esc(dateline())}</p>
    <p class="edition-mark">${esc((environment || 'local').toUpperCase())}</p>
  </div>
</header>
<main class="sheet">
  <h1>The Daily Score</h1>
  <div class="rule"></div>
  <div id="ledger"><p class="empty">Counting…</p></div>
</main>
<script src="/ledger.js"></script>
</body>
</html>`;
