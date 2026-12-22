// The one rule for "these two groups of visits differ", shared by site and influence.
/** Facts present in every visit of one group and in none of the other. */
export function separated(base, test) {
  const all = g => (g.length ? [...g[0]].filter(f => g.every(s => s.has(f))) : []);
  return { gone: all(base).filter(f => !test.some(s => s.has(f))), added: all(test).filter(f => !base.some(s => s.has(f))) };
}
const mask = f => f.replace(/\d+(?:[.,]\d+)*/g, "#");
/** Explains a difference in words, pairing facts that differ only in their numbers. */
export function explain({ gone, added }) {
  const rest = [...added], lines = [];
  for (const f of gone) {
    const i = /\d/.test(f) ? rest.findIndex(e => mask(e) === mask(f)) : -1;
    lines.push(i < 0 ? `Missing here: ${f}` : `A number differs. Reference "${f}", here "${rest.splice(i, 1)[0]}".`);
  }
  return [...lines, ...rest.map(f => `Only here: ${f}`)];
}
