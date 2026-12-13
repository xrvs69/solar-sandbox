// Test scenarios. Each one starts from today's real Solar System.
import { AU, SUN_GM } from './data.js';

const P = (api, id) => api.PRESETS.find((p) => p.id === id);
const at = (api, b) => ({ pos: api.sim.pos(b.index), vel: api.sim.vel(b.index) });
function setVel(api, b, v) { const s = api.sim, i = b.index; s.vx[i] = v[0]; s.vy[i] = v[1]; s.vz[i] = v[2]; b.vel = [...v]; }
function setPos(api, b, p) { const s = api.sim, i = b.index; s.px[i] = p[0]; s.py[i] = p[1]; s.pz[i] = p[2]; b.pos = [...p]; }
function view(api, b, dist, el = 0.35) { api.view(b, dist, el); }

export const SCENARIOS = [
  {
    name: 'Theia: zderzenie z Ziemią',
    desc: 'Planeta wielkości Marsa uderza w Ziemię pod kątem, jak w hipotezie powstania Księżyca.',
    run(api) {
      const earth = api.find('earth');
      const t = api.spawnPreset(P(api, 'mars'), [70000, 9000, 0], [-4.2, 0, 0], earth, 'Theia');
      void t; view(api, earth, 140000, 0.5); api.setWarp(90);
    },
  },
  {
    name: 'Powstanie Ziemi i Księżyca',
    desc: '4,5 mld lat temu: Theia uderza w młodą Ziemię, stopiona Ziemia otacza się dyskiem gorących odłamków, które zlepiają się w Księżyc.',
    run(api) {
      const earth = api.find('earth'), moon = api.find('moon');
      if (moon) api.removeBody(moon); // no Moon yet
      // Theia, about the size of Mars, comes in at a grazing angle a little faster than the escape speed
      const theia = api.spawnPreset(P(api, 'mars'), [42000, 9500, 1500], [-4.6, 0.25, 0], earth, 'Theia');
      view(api, earth, 160000, 0.55); api.setWarp(60);
      // once Theia is gone, the debris left in orbit becomes a hot disk of moonlets outside the Roche limit
      // (about 2.9 Earth radii). They collide slowly and merge, so within months to years of simulated time a
      // few large bodies, then one Moon, are left. Total mass: 1.25 Moon masses (part falls back on the Earth).
      const t0 = performance.now();
      const timer = setInterval(() => {
        if (api.find('earth') !== earth || performance.now() - t0 > 120000) { clearInterval(timer); return; }
        if (api.sim.bodies.includes(theia)) return;
        clearInterval(timer);
        const e = at(api, earth), N = 36, GMm = 4902.8 * 1.25 / N, R = 1737.4 * Math.cbrt(1.25 / N);
        const pre = { cat: 'x', name: 'Odłamek', GM: GMm, radius: R, color: '#a0442a', procedural: { base: '#3a2a26', light: '#ff7a2a', dark: '#140c0a', craters: 0.2, lava: 1 } };
        let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
        for (let k = 0; k < N; k++) {
          const a = 6371 * (3.1 + 3.6 * Math.pow(rnd(), 0.8)), ph = rnd() * 2 * Math.PI, inc = (rnd() - 0.5) * 0.06, ecc = 0.08 * rnd();
          const r = a * (1 - ecc * Math.cos(ph * 3)), v = Math.sqrt(earth.GM / a) * (1 + 0.5 * ecc * Math.cos(ph * 3 + 1));
          const pos = [r * Math.cos(ph), r * Math.sin(ph) * Math.cos(inc), r * Math.sin(ph) * Math.sin(inc)];
          const vel = [-v * Math.sin(ph), v * Math.cos(ph) * Math.cos(inc), v * Math.cos(ph) * Math.sin(inc)];
          api.spawnPreset(pre, pos, vel, earth, `Odłamek ${k + 1}`);
        }
        api.afterStructureChange();
        void e; view(api, earth, 260000, 0.9); api.setWarp(6 * 3600);
        api.toast('Wokół stopionej Ziemi krąży dysk odłamków. Zderzają się i zlepiają w Księżyc.');
      }, 400);
    },
  },
  {
    name: 'Księżyc spada na Ziemię',
    desc: 'Zatrzymujemy Księżyc na orbicie. Po około 5 dniach uderza w Ziemię.',
    run(api) {
      const earth = api.find('earth'), moon = api.find('moon');
      setVel(api, moon, at(api, earth).vel);
      view(api, earth, 700000, 0.6); api.setWarp(6 * 3600);
    },
  },
  {
    name: 'Rozerwanie Księżyca (granica Roche\'a)',
    desc: 'Księżyc na ciasnej orbicie mija Ziemię w odległości 8 700 km, wewnątrz granicy Roche\'a (ok. 9 500 km), i rozpada się w pierścień.',
    run(api) {
      const earth = api.find('earth'), moon = api.find('moon');
      const e = at(api, earth);
      const r = 30000, rp = 8700; // apoapsis, periapsis
      const a = (r + rp) / 2, mu = earth.GM + moon.GM;
      const v = Math.sqrt(mu * (2 / r - 1 / a));
      setPos(api, moon, [e.pos[0] + r, e.pos[1], e.pos[2]]);
      setVel(api, moon, [e.vel[0], e.vel[1] + v, e.vel[2]]);
      view(api, earth, 90000, 1.1); api.setWarp(300);
    },
  },
  {
    name: 'Czarna dziura przelatuje przez Układ',
    desc: 'Czarna dziura o masie 10 Słońc nadlatuje z zewnątrz i przechodzi blisko orbity Jowisza.',
    run(api) {
      const sun = api.find('sun');
      api.spawnPreset(P(api, 'bh'), [-40 * AU, 5 * AU, 8 * AU], [38, 0, -7], sun, 'Czarna dziura');
      view(api, sun, 90 * AU, 0.7); api.setWarp(60 * 86400);
    },
  },
  {
    name: 'Mała czarna dziura przy Ziemi',
    desc: 'Czarna dziura o masie Ziemi ma średnicę 1,8 cm. Kamera jest 15 m od niej: widać, jak zakrzywia obraz Ziemi i gwiazd.',
    run(api) {
      const earth = api.find('earth');
      const r = 40000, v = Math.sqrt(2 * earth.GM / r);
      const bh = api.spawnPreset(P(api, 'bhsmall'), [r, 0, 0], [0, v * 0.5, 0], earth, 'Mini czarna dziura');
      api.view(bh, 0.015, 0.05); api.setWarp(1);
    },
  },
  {
    name: 'Jowisz staje się gwiazdą',
    desc: 'Masa Jowisza rośnie 80 razy i zaczyna się w nim synteza wodoru. Obserwuj, co dzieje się z jego księżycami i planetami.',
    run(api) {
      const j = api.find('jupiter');
      const i = j.index;
      api.sim.gm[i] *= 80; j.GM = api.sim.gm[i];
      api.makeStar(j); api.sim.rad[i] = j.radius;
      api.rebuildVisual(j);
      view(api, j, 3e6, 0.4); api.setWarp(86400);
    },
  },
  {
    name: 'Drugie Słońce (układ podwójny)',
    desc: 'Druga gwiazda o masie Słońca na orbicie 20 AU. Orbity planet zaczynają się zmieniać.',
    run(api) {
      const sun = api.find('sun');
      const r = 20 * AU, v = Math.sqrt(2 * SUN_GM / r);
      api.spawnPreset(P(api, 'star'), [0, -r, 0], [v, 0, 0], sun, 'Drugie Słońce');
      view(api, sun, 60 * AU, 0.9); api.setWarp(30 * 86400);
    },
  },
  {
    name: 'Przelot czerwonego karła',
    desc: 'Gwiazda o masie 0,2 Słońca przelatuje 3 AU od Słońca z prędkością 30 km/s.',
    run(api) {
      const sun = api.find('sun');
      api.spawnPreset(P(api, 'reddwarf'), [-30 * AU, 3 * AU, 1 * AU], [30, 0, 0], sun, 'Wędrowiec');
      view(api, sun, 45 * AU, 0.8); api.setWarp(20 * 86400);
    },
  },
  {
    name: 'Słońce znika',
    desc: 'Usuwamy Słońce. Planety lecą dalej po liniach prostych, a księżyce zostają przy swoich planetach.',
    run(api) {
      const sun = api.find('sun');
      api.removeBody(sun);
      view(api, api.find('earth'), 4 * AU, 1.0); api.setWarp(7 * 86400);
    },
  },
  {
    name: 'Zderzenie olbrzymów: Saturn kontra Jowisz',
    desc: 'Saturn zostaje wyrzucony prosto w Jowisza z prędkością 15 km/s.',
    run(api) {
      const j = api.find('jupiter'), s = api.find('saturn');
      const e = at(api, j);
      setPos(api, s, [e.pos[0] + 2.5e6, e.pos[1] + 2e5, e.pos[2]]);
      setVel(api, s, [e.vel[0] - 15, e.vel[1], e.vel[2]]);
      view(api, j, 4e6, 0.5); api.setWarp(1800);
    },
  },
  {
    name: 'Deszcz asteroid',
    desc: '40 asteroid nadlatuje w stronę Ziemi z różnych kierunków.',
    run(api) {
      const earth = api.find('earth');
      for (let k = 0; k < 40; k++) {
        const th = Math.random() * Math.PI * 2, ph = (Math.random() - 0.5) * 1.2, r = 150000 + Math.random() * 250000;
        const dir = [Math.cos(th) * Math.cos(ph), Math.sin(th) * Math.cos(ph), Math.sin(ph)];
        const sp = 2 + Math.random() * 4;
        const miss = [(Math.random() - 0.5) * 1.2, (Math.random() - 0.5) * 1.2, (Math.random() - 0.5) * 1.2];
        api.spawnPreset(P(api, 'rock'), dir.map((x) => x * r), dir.map((x, i) => (-x + miss[i] * 0.15) * sp), earth, `Asteroida ${k + 1}`);
      }
      view(api, earth, 500000, 0.6); api.setWarp(1800);
    },
  },
  {
    name: 'Ziemia pożerana przez czarną dziurę o masie Ziemi',
    desc: 'Czarna dziura o średnicy 1,8 cm wpada powoli w Ziemię. Jej zasięg przechwytywania obejmuje całą planetę: Ziemia topnieje, wyrzuca gorącą materię i zapada się na nią w ciągu około godziny.',
    run(api) {
      const earth = api.find('earth');
      api.spawnPreset(P(api, 'bhsmall'), [26000, 1500, 0], [-2.2, 0, 0], earth, 'Czarna dziura');
      view(api, earth, 70000, 0.5); api.setWarp(120);
    },
  },
  {
    name: 'Gwiazda Hawkinga: czarna dziura w środku Słońca',
    desc: 'Pierwotna czarna dziura o masie dużej planetoidy (10²⁰ kg, mniejsza od atomu) siedzi w jądrze Słońca. Jest za mała, by coś zmienić: Słońce świeci dalej, a ona przez miliardy lat zjada je od środka.',
    run(api) {
      const sun = api.find('sun');
      const pbh = { ...P(api, 'bhsmall'), GM: 6.674e-20 * 1e20, radius: 2 * 6.674e-20 * 1e20 / 299792.458 ** 2 };
      api.spawnPreset(pbh, [0, 0, 0], [0, 0, 0], sun, 'PBH');
      view(api, sun, 2.4e6, 0.4); api.setWarp(3600);
    },
  },
  {
    name: 'Czarna dziura rozrywa Słońce',
    desc: 'Czarna dziura o masie 10 Słońc mija Słońce w odległości 0,9 mln km. Słońce zostaje rozciągnięte, traci gaz przez swój płat Roche\'a i rozpada się w strumień: rozerwanie pływowe gwiazdy (TDE).',
    run(api) {
      const sun = api.find('sun');
      const M = 11 * SUN_GM, d = 8e6, q = 0.9e6, v = Math.sqrt(2 * M / d), vt = Math.sqrt(2 * M * q) / d;
      api.spawnPreset(P(api, 'bh'), [d, 0, 0], [-Math.sqrt(v * v - vt * vt), vt, 0], sun, 'Czarna dziura');
      view(api, sun, 1.6e7, 1.2); api.setWarp(900);
    },
  },
  {
    name: 'Jowisz ociera się o Słońce',
    desc: 'Jowisz zostaje rzucony tak, że mija powierzchnię Słońca o 200 tys. km. Siły pływowe zdzierają z niego część gazu, który opada na Słońce.',
    run(api) {
      const j = api.find('jupiter'), sun = api.find('sun');
      const e = at(api, sun), M = sun.GM + j.GM, d = 4e6, q = 0.9e6, v = Math.sqrt(2 * M / d), vt = Math.sqrt(2 * M * q) / d;
      setPos(api, j, [e.pos[0] + d, e.pos[1], e.pos[2]]);
      setVel(api, j, [e.vel[0] - Math.sqrt(v * v - vt * vt), e.vel[1] + vt, e.vel[2]]);
      view(api, sun, 1.6e7, 1.3); api.setWarp(1500);
    },
  },
  {
    name: 'TON 618 obok Układu Słonecznego',
    desc: 'Najmasywniejsza znana czarna dziura (66 mld mas Słońca) 0,05 roku świetlnego od Słońca. Jej horyzont zdarzeń jest 30 razy większy niż orbita Neptuna. Oddal kamerę kółkiem.',
    run(api) {
      const sun = api.find('sun');
      const bh = api.spawnPreset(P(api, 'bhton'), [4.7e11, 0, 0], [0, 0, 0], sun, 'TON 618');
      view(api, bh, 1.6e12, 0.3); api.setWarp(86400);
    },
  },
  {
    name: 'VY Canis Majoris zamiast Słońca',
    desc: 'Jeden z największych znanych hiperolbrzymów (1420 promieni Słońca, 6,6 AU) w miejscu Słońca. Merkury, Wenus, Ziemia, Mars i pas planetoid są w jego wnętrzu.',
    run(api) {
      const sun = api.find('sun');
      const s = api.CATALOG.find((c) => c.id === 'cat_vycma');
      const star = api.spawnPreset(s, [0, 0, 0], [0, 0, 0], sun, 'VY Canis Majoris');
      api.removeBody(sun);
      view(api, star, 30 * 1.496e8, 0.6); api.setWarp(7 * 86400);
    },
  },
  {
    name: 'Planeta-włóczęga przelatuje przez Układ',
    desc: 'Samotna planeta o masie 5 Jowiszy wpada z przestrzeni międzygwiezdnej z prędkością 20 km/s i przechodzi przez pas planetoid. Obserwuj, jak zaburza orbity planet.',
    run(api) {
      const sun = api.find('sun');
      const rogue = { ...P(api, 'jupiter'), GM: 5 * 126686531.9, radius: 75000 };
      api.spawnPreset(rogue, [-25 * AU, 2.6 * AU, 1.2 * AU], [20, 0, -0.8], sun, 'Planeta-włóczęga');
      view(api, sun, 14 * AU, 1.0); api.setWarp(5 * 86400);
    },
  },
];
