// Demo only: fictional sample content. No real customers, people or numbers.

export const pitchHtml = `<!doctype html>
<html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Plattform-Modernisierung</title>
<style>
  body { margin: 0; font: 16px/1.6 system-ui, sans-serif; color: #14161a; background: #fff; }
  .hero { padding: 56px 40px; background: linear-gradient(135deg, #0b1f3a, #1f4fa8); color: #fff; }
  .hero small { opacity: .75; letter-spacing: .08em; text-transform: uppercase; }
  .hero h1 { font-size: 2.2rem; margin: 8px 0 12px; }
  main { max-width: 860px; margin: 0 auto; padding: 32px 40px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 16px; }
  .card { border: 1px solid #e3e6eb; border-radius: 10px; padding: 16px; }
  .tabs button { font: inherit; padding: 6px 14px; border: 1px solid #c9d2e3; background: #fff; border-radius: 6px; cursor: pointer; }
  .tabs button.on { background: #1f4fa8; color: #fff; border-color: #1f4fa8; }
  .panel { padding: 16px 0; }
</style></head>
<body>
<div class="hero"><small>Beispiel AG · Vorschlag</small><h1>Plattform-Modernisierung in drei Phasen</h1>
<p>Interaktive Fassung statt PDF: Inhalte bleiben aktuell, der Zugriff ist auf Ihre Adresse beschränkt.</p></div>
<main>
  <h2>Ausgangslage</h2>
  <div class="grid">
    <div class="card"><strong>Ziel</strong><p>Release-Zyklen verkürzen, Betrieb vereinfachen.</p></div>
    <div class="card"><strong>Ansatz</strong><p>Schrittweise Migration, jede Phase für sich nutzbar.</p></div>
    <div class="card"><strong>Team</strong><p>Gemischtes Team aus Architektur, Entwicklung und Betrieb.</p></div>
  </div>
  <h2>Phasen</h2>
  <div class="tabs"><button class="on" data-t="0">Phase 1</button> <button data-t="1">Phase 2</button> <button data-t="2">Phase 3</button></div>
  <div class="panel" id="panel"></div>
  <h2>Zeitplan (Beispiel)</h2>
  <svg viewBox="0 0 600 120" width="100%" role="img" aria-label="Zeitplan">
    <rect x="0" y="20" width="180" height="24" rx="4" fill="#1f4fa8"/><text x="8" y="37" fill="#fff" font-size="13">Phase 1</text>
    <rect x="160" y="52" width="240" height="24" rx="4" fill="#3b73d9"/><text x="168" y="69" fill="#fff" font-size="13">Phase 2</text>
    <rect x="380" y="84" width="220" height="24" rx="4" fill="#7aa2ea"/><text x="388" y="101" fill="#fff" font-size="13">Phase 3</text>
  </svg>
</main>
<script>
  var texts = [
    'Analyse und Zielbild: bestehende Systeme erfassen, Schnittstellen bewerten, Zielarchitektur festlegen.',
    'Fundament: Plattform, Pipelines und Beobachtbarkeit aufbauen; erster Dienst geht live.',
    'Migration: weitere Dienste schrittweise umziehen, Altsystem zurückbauen.'
  ];
  var panel = document.getElementById('panel');
  function show(i) {
    panel.textContent = texts[i];
    document.querySelectorAll('.tabs button').forEach(function (b) { b.className = b.dataset.t == i ? 'on' : ''; });
  }
  document.querySelectorAll('.tabs button').forEach(function (b) { b.onclick = function () { show(+b.dataset.t); }; });
  show(0);
</script>
</body></html>`;

export const offerHtml = `<!doctype html>
<html lang="de"><head><meta charset="utf-8"><title>Angebot</title>
<style>body{font:16px/1.6 system-ui,sans-serif;max-width:760px;margin:40px auto;padding:0 24px;color:#14161a}
table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #e3e6eb;padding:8px;text-align:left}</style></head>
<body><h1>Angebot – Übersicht</h1><p>Beispielhafte Zusammenfassung eines Angebots als Webseite.</p>
<table><tr><th>Leistung</th><th>Umfang</th></tr>
<tr><td>Discovery-Workshop</td><td>2 Tage</td></tr><tr><td>Architektur-Review</td><td>1 Woche</td></tr>
<tr><td>Umsetzung Phase 1</td><td>nach Aufwand</td></tr></table></body></html>`;

export const diagramSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 300" font-family="system-ui, sans-serif">
<rect width="640" height="300" fill="#fff"/>
<rect x="30" y="110" width="150" height="70" rx="8" fill="#e8eefb" stroke="#1f4fa8"/><text x="105" y="150" text-anchor="middle" font-size="15">Web-App</text>
<rect x="245" y="110" width="150" height="70" rx="8" fill="#e8eefb" stroke="#1f4fa8"/><text x="320" y="150" text-anchor="middle" font-size="15">API-Gateway</text>
<rect x="460" y="40" width="150" height="60" rx="8" fill="#eef7f1" stroke="#067647"/><text x="535" y="75" text-anchor="middle" font-size="15">Dienst A</text>
<rect x="460" y="190" width="150" height="60" rx="8" fill="#eef7f1" stroke="#067647"/><text x="535" y="225" text-anchor="middle" font-size="15">Dienst B</text>
<path d="M180 145 H245 M395 135 L460 75 M395 155 L460 215" stroke="#5d6470" stroke-width="2" fill="none"/>
<text x="320" y="285" text-anchor="middle" font-size="12" fill="#5d6470">Architekturskizze (Beispiel)</text></svg>`;
