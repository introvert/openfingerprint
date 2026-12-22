// One file per command. Each exports { help, run(ctx) }; run returns { data, sections } or an exit code.
const load = name => async () => (await import(`./${name}.mjs`)).default;
export const builtIn = Object.fromEntries(["leaks", "capture", "compare", "score", "suggest", "site", "influence", "run", "proxy", "serve", "selftest"].map(n => [n, load(n)]));
