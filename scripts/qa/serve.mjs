/**
 * The finished build in dist/ without a server behind it, for pictures and checks by hand:
 *   node scripts/qa/serve.mjs [port]     then QA_BASE=http://localhost:4173 node scripts/qa/gallery.mjs ...
 */
import { preview } from 'vite';

const port = Number(process.argv[2] ?? 4173);
await preview({ preview: { port, strictPort: true, proxy: {} }, logLevel: 'error' });
console.log(`http://localhost:${port}`);
