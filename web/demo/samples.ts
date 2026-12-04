// Demo only: fictional sample content. No real customers, people or numbers.

const PITCH_TEXT = {
  de: {
    eyebrow: 'Beispiel AG · Vorschlag',
    title: 'Plattform-Modernisierung in drei Phasen',
    lead: 'Interaktive Fassung statt PDF: Inhalte bleiben aktuell, der Zugriff ist auf Ihre Adresse beschränkt.',
    situation: 'Ausgangslage', goal: 'Ziel', goalText: 'Release-Zyklen verkürzen, Betrieb vereinfachen.',
    approach: 'Ansatz', approachText: 'Schrittweise Migration, jede Phase für sich nutzbar.',
    team: 'Team', teamText: 'Gemischtes Team aus Architektur, Entwicklung und Betrieb.',
    phases: 'Phasen', phase: 'Phase',
    steps: [
      'Analyse und Zielbild: bestehende Systeme erfassen, Schnittstellen bewerten, Zielarchitektur festlegen.',
      'Fundament: Plattform, Pipelines und Beobachtbarkeit aufbauen; erster Dienst geht live.',
      'Migration: weitere Dienste schrittweise umziehen, Altsystem zurückbauen.',
    ],
  },
  en: {
    eyebrow: 'Example Corp · Proposal',
    title: 'Platform modernisation in three phases',
    lead: 'An interactive version instead of a PDF: always up to date, access limited to your address.',
    situation: 'Situation', goal: 'Goal', goalText: 'Shorten release cycles, simplify operations.',
    approach: 'Approach', approachText: 'Step-by-step migration, every phase usable on its own.',
    team: 'Team', teamText: 'Mixed team of architecture, engineering and operations.',
    phases: 'Phases', phase: 'Phase',
    steps: [
      'Analysis and target picture: map existing systems, assess interfaces, define the target architecture.',
      'Foundation: build platform, pipelines and observability; the first service goes live.',
      'Migration: move further services step by step, retire the legacy system.',
    ],
  },
} as const;

/** The sample pitch in German or English, laid out for desktop or for a phone. */
export function pitchHtml(language: 'de' | 'en', mobile: boolean): string {
  const x = PITCH_TEXT[language];
  const pad = mobile ? '20px' : '40px';
  const grid = mobile ? '1fr' : 'repeat(3, 1fr)';
  const heroSize = mobile ? '1.5rem' : '2.2rem';
  return `<!doctype html>
<html lang="${language}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${x.title}</title>
<style>
  body { margin: 0; font: 16px/1.6 system-ui, sans-serif; color: #2c3747; background: #fff; }
  .hero { padding: ${mobile ? '36px' : '56px'} ${pad}; background: #2c3747; color: #fff; border-bottom: 4px solid #1eaee9; }
  .hero small { color: #98cce8; letter-spacing: .12em; text-transform: uppercase; font-size: 12px; }
  .hero h1 { font-size: ${heroSize}; line-height: 1.2; margin: 8px 0 12px; }
  main { max-width: 860px; margin: 0 auto; padding: 24px ${pad} 40px; }
  .grid { display: grid; grid-template-columns: ${grid}; gap: 12px; }
  .card { border: 1px solid #dce3ec; border-top: 3px solid #1eaee9; border-radius: 3px; padding: 14px; }
  .tabs { display: flex; gap: 6px; flex-wrap: wrap; }
  .tabs button { font: inherit; padding: 6px 14px; border: 1px solid #b6c5d8; background: #fff; border-radius: 4px; cursor: pointer; }
  .tabs button.on { background: #007bb6; color: #fff; border-color: #007bb6; }
  .panel { padding: 14px 0; }
  .badge { display: inline-block; background: #e3f1fb; color: #007bb6; font-size: 12px; padding: 2px 8px; border-radius: 3px; }
</style></head>
<body>
<div class="hero"><small>${x.eyebrow}</small><h1>${x.title}</h1><p>${x.lead}</p>
<span class="badge">${language.toUpperCase()} · ${mobile ? 'Mobile' : 'Desktop'}</span></div>
<main>
  <h2>${x.situation}</h2>
  <div class="grid">
    <div class="card"><strong>${x.goal}</strong><p>${x.goalText}</p></div>
    <div class="card"><strong>${x.approach}</strong><p>${x.approachText}</p></div>
    <div class="card"><strong>${x.team}</strong><p>${x.teamText}</p></div>
  </div>
  <h2>${x.phases}</h2>
  <div class="tabs"><button class="on" data-t="0">${x.phase} 1</button><button data-t="1">${x.phase} 2</button><button data-t="2">${x.phase} 3</button></div>
  <div class="panel" id="panel"></div>
</main>
<script>
  var texts = ${JSON.stringify(x.steps)};
  var panel = document.getElementById('panel');
  function show(i) {
    panel.textContent = texts[i];
    document.querySelectorAll('.tabs button').forEach(function (b) { b.className = b.dataset.t == i ? 'on' : ''; });
  }
  document.querySelectorAll('.tabs button').forEach(function (b) { b.onclick = function () { show(+b.dataset.t); }; });
  show(0);
</script>
</body></html>`;
}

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

export const diagramSvgEn = diagramSvg.replace('Architekturskizze (Beispiel)', 'Architecture sketch (example)');

/** A draft with everything the inspection report warns about; shows the report in the demo. */
export const workshopHtml = `<!doctype html>
<html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Workshop</title>
<script src="https://widgets.example.net/chart.js"><\/script>
<style>body{font:16px/1.6 system-ui,sans-serif;max-width:760px;margin:40px auto;padding:0 24px;color:#14161a}</style></head>
<body><h1>Workshop-Unterlagen</h1><p>Entwurf mit eingebundenen fremden Inhalten.</p>
<img src="https://images.example.org/team.jpg" alt="Team" width="320">
<iframe src="https://video.example.com/embed/42" width="560" height="315"></iframe>
<script>var seen = localStorage.getItem('seen');<\/script>
</body></html>`;
