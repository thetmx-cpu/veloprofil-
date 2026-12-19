export interface SampleRouteMeta {
  id: string;
  title: string;
  subtitle: string;
  region: string;
  difficulty: 'Łatwa' | 'Średnia' | 'Trudna';
  gpxXml: string;
}

interface AnchorPoint {
  lat: number;
  lon: number;
  ele: number;
}

function buildInterpolatedGpx(
  name: string,
  desc: string,
  anchors: AnchorPoint[],
  waypoints: { name: string; lat: number; lon: number; ele: number; type: string; desc?: string }[],
  substeps = 14
): string {
  const trkpts: string[] = [];
  for (let i = 0; i < anchors.length - 1; i++) {
    const a = anchors[i];
    const b = anchors[i + 1];
    for (let s = 0; s < substeps; s++) {
      const t = s / substeps;
      // Smooth cosine ease for elevation so transitions feel natural
      const smoothT = (1 - Math.cos(t * Math.PI)) / 2;
      const lat = a.lat + (b.lat - a.lat) * t;
      const lon = a.lon + (b.lon - a.lon) * t;
      const ele = a.ele + (b.ele - a.ele) * (0.35 * t + 0.65 * smoothT);
      trkpts.push(
        `      <trkpt lat="${lat.toFixed(6)}" lon="${lon.toFixed(6)}"><ele>${ele.toFixed(1)}</ele></trkpt>`
      );
    }
  }
  const last = anchors[anchors.length - 1];
  trkpts.push(
    `      <trkpt lat="${last.lat.toFixed(6)}" lon="${last.lon.toFixed(6)}"><ele>${last.ele.toFixed(1)}</ele></trkpt>`
  );

  const wpts = waypoints
    .map(
      (w) =>
        `  <wpt lat="${w.lat.toFixed(6)}" lon="${w.lon.toFixed(6)}">\n    <ele>${w.ele}</ele>\n    <name>${w.name}</name>\n    <type>${w.type}</type>${w.desc ? `\n    <desc>${w.desc}</desc>` : ''}\n  </wpt>`
    )
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Veloprofil" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata>
    <name>${name}</name>
    <desc>${desc}</desc>
  </metadata>
${wpts}
  <trk>
    <name>${name}</name>
    <desc>${desc}</desc>
    <trkseg>
${trkpts.join('\n')}
    </trkseg>
  </trk>
</gpx>`;
}

export const SAMPLE_ROUTES: SampleRouteMeta[] = [
  {
    id: 'beskid-salmopol',
    title: 'Pętla Beskidzka: Wisła – Przełęcz Salmopolska – Szczyrk',
    subtitle: 'Klasyczny górski podjazd przez Biały Krzyż i zjazd do Szczyrku',
    region: 'Beskid Śląski',
    difficulty: 'Trudna',
    gpxXml: buildInterpolatedGpx(
      'Pętla Beskidzka: Wisła – Przełęcz Salmopolska',
      'Kultowa szosowa pętla w Beskidzie Śląskim z podjazdem na Przełęcz Salmopolską (Biały Krzyż).',
      [
        { lat: 49.6548, lon: 18.8588, ele: 432 }, // Wisła Centrum
        { lat: 49.6584, lon: 18.8812, ele: 475 }, // Wisła Malinka dół
        { lat: 49.6625, lon: 18.9090, ele: 540 }, // Skocznia Malinka
        { lat: 49.6652, lon: 18.9310, ele: 650 },
        { lat: 49.6678, lon: 18.9520, ele: 790 },
        { lat: 49.6708, lon: 18.9690, ele: 934 }, // Przełęcz Salmopolska (Biały Krzyż)
        { lat: 49.6852, lon: 18.9835, ele: 780 }, // Szczyrk Salmopol
        { lat: 49.7010, lon: 19.0010, ele: 615 }, // Szczyrk Solisko
        { lat: 49.7175, lon: 19.0265, ele: 495 }, // Szczyrk Centrum
        { lat: 49.7320, lon: 19.0480, ele: 438 }, // Buczkowice
        { lat: 49.7380, lon: 19.0050, ele: 470 },
        { lat: 49.7310, lon: 18.9520, ele: 620 }, // Przełęcz Karkoszczonka / przejazd
        { lat: 49.7240, lon: 18.9120, ele: 510 }, // Brenna
        { lat: 49.7145, lon: 18.8760, ele: 420 },
        { lat: 49.6920, lon: 18.8310, ele: 365 }, // Ustroń
        { lat: 49.6730, lon: 18.8420, ele: 398 },
        { lat: 49.6548, lon: 18.8588, ele: 432 }, // Wisła
      ],
      [
        { name: 'Wisła', lat: 49.6548, lon: 18.8588, ele: 432, type: 'town', desc: 'Start i meta pętli w centrum Wisły' },
        { name: 'Skocznia im. A. Małysza', lat: 49.6625, lon: 18.9090, ele: 540, type: 'viewpoint' },
        { name: 'Przełęcz Salmopolska', lat: 49.6708, lon: 18.9690, ele: 934, type: 'peak', desc: 'Biały Krzyż — najwyższy punkt trasy' },
        { name: 'Szczyrk', lat: 49.7175, lon: 19.0265, ele: 495, type: 'town' },
        { name: 'Brenna', lat: 49.7240, lon: 18.9120, ele: 510, type: 'village' },
        { name: 'Ustroń', lat: 49.6920, lon: 18.8310, ele: 365, type: 'town' },
      ],
      16
    ),
  },
  {
    id: 'podhale-zab',
    title: 'Podhale: Zakopane – Gubałówka – Ząb – Poronin',
    subtitle: 'Panoramiczna trasa widokowa na Tatry przez najwyżej położoną wieś w Polsce',
    region: 'Podhale / Tatry',
    difficulty: 'Średnia',
    gpxXml: buildInterpolatedGpx(
      'Podhale: Zakopane – Gubałówka – Ząb',
      'Widokowa pętla podhalańska przez Pasmo Gubałowskie i Ząb z panoramą Tatr Wysokich.',
      [
        { lat: 49.2992, lon: 19.9496, ele: 835 }, // Zakopane
        { lat: 49.3055, lon: 19.9365, ele: 920 },
        { lat: 49.3075, lon: 19.9345, ele: 1123 }, // Gubałówka
        { lat: 49.3185, lon: 19.9540, ele: 1095 }, // Furmanowa
        { lat: 49.3335, lon: 19.9740, ele: 1013 }, // Ząb
        { lat: 49.3420, lon: 20.0020, ele: 890 }, // Bustryk / Sierockie
        { lat: 49.3360, lon: 20.0110, ele: 745 }, // Poronin
        { lat: 49.3180, lon: 19.9850, ele: 790 }, // Olcza
        { lat: 49.2992, lon: 19.9496, ele: 835 }, // Zakopane
      ],
      [
        { name: 'Zakopane', lat: 49.2992, lon: 19.9496, ele: 835, type: 'town' },
        { name: 'Gubałówka', lat: 49.3075, lon: 19.9345, ele: 1123, type: 'peak', desc: 'Panorama na Giewont i Tatry' },
        { name: 'Ząb', lat: 49.3335, lon: 19.9740, ele: 1013, type: 'village', desc: 'Najwyżej położona miejscowość w Polsce' },
        { name: 'Poronin', lat: 49.3360, lon: 20.0110, ele: 745, type: 'village' },
      ],
      18
    ),
  },
  {
    id: 'jura-ojcow',
    title: 'Jura: Dolina Prądnika – Ojców – Pieskowa Skała',
    subtitle: 'Malownicze wapienne doliny, zamki Orlich Gniazd i łagodne podjazdy',
    region: 'Jura Krakowsko-Częstochowska',
    difficulty: 'Łatwa',
    gpxXml: buildInterpolatedGpx(
      'Jura: Ojców – Pieskowa Skała',
      'Trasa rowerowa przez Ojcowski Park Narodowy i Zamek w Pieskowej Skale.',
      [
        { lat: 50.1945, lon: 19.8325, ele: 295 }, // Prądnik Korzkiewski
        { lat: 50.2112, lon: 19.8285, ele: 325 }, // Ojców
        { lat: 50.2280, lon: 19.8140, ele: 350 }, // Brama Krakowska
        { lat: 50.2442, lon: 19.7805, ele: 382 }, // Zamek Pieskowa Skała
        { lat: 50.2565, lon: 19.7660, ele: 425 }, // Sułoszowa góra
        { lat: 50.2410, lon: 19.7420, ele: 448 }, // Skała widokowa
        { lat: 50.2190, lon: 19.7680, ele: 410 }, // Jerzmanowice okolice
        { lat: 50.2030, lon: 19.8050, ele: 345 },
        { lat: 50.1945, lon: 19.8325, ele: 295 },
      ],
      [
        { name: 'Ojców', lat: 50.2112, lon: 19.8285, ele: 325, type: 'village' },
        { name: 'Zamek Pieskowa Skała', lat: 50.2442, lon: 19.7805, ele: 382, type: 'viewpoint' },
        { name: 'Maczuga Herkulesa', lat: 50.2448, lon: 19.7815, ele: 380, type: 'viewpoint' },
      ],
      16
    ),
  },
  {
    id: 'czechy-lysa-hora',
    title: 'Czechy: Ostravice – Lysá hora – Visalaje',
    subtitle: 'Najwyższy szczyt Beskidu Morawsko-Śląskiego i słynny czeski podjazd szosowy',
    region: 'Czechy / Beskydy',
    difficulty: 'Trudna',
    gpxXml: buildInterpolatedGpx(
      'Czechy: Ostravice – Lysá hora – Visalaje',
      'Trasa rowerowa po czeskiej stronie Beskidów przez Ostravice, Krásną i Lysą horę.',
      [
        { lat: 49.5378, lon: 18.3905, ele: 415 }, // Ostravice
        { lat: 49.5555, lon: 18.4205, ele: 510 }, // Ostravice dolina
        { lat: 49.5750, lon: 18.4420, ele: 650 }, // Papežov
        { lat: 49.5590, lon: 18.4495, ele: 960 },
        { lat: 49.5460, lon: 18.4472, ele: 1323 }, // Lysá hora
        { lat: 49.5315, lon: 18.4810, ele: 920 },
        { lat: 49.5190, lon: 18.5195, ele: 780 }, // Visalaje
        { lat: 49.5415, lon: 18.5080, ele: 630 }, // Krásná
        { lat: 49.5760, lon: 18.4710, ele: 485 }, // Pražmo
        { lat: 49.5755, lon: 18.4110, ele: 435 }, // Frýdlant / Malenovice okolice
        { lat: 49.5378, lon: 18.3905, ele: 415 }, // Ostravice
      ],
      [],
      14
    ),
  },
];
