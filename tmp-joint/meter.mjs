// Loaded into the host before its own code. A timer every 10 ms; whenever it comes over 50 ms late, the main thread stood
// still for that long, and one line says when it ended and how long it was.
import { appendFileSync } from 'node:fs';
appendFileSync(process.env.ZZ_METER, `${JSON.stringify([Date.now(), 0])}\n`); // it runs: no line at all would look like no pause at all
let last = performance.now();
setInterval(() => {
  const t = performance.now(), late = t - last - 10;
  last = t;
  if (late > 50) appendFileSync(process.env.ZZ_METER, `${JSON.stringify([Date.now(), Math.round(late)])}\n`);
}, 10).unref();
