import { once } from 'node:events';
import { demand, info } from '../core/format.ts';
import { application } from './http.ts';
import { dataDir } from './paths.ts';
import { openService } from './service.ts';

async function start() {
  process.umask(0o077);
  const mode = process.env.PV_MODE ?? 'fixture';
  demand(
    mode === 'fixture' || mode === 'live' || mode === 'watch',
    'PV_MODE must be fixture, live or watch.',
  );
  const payment =
    mode === 'fixture' ? 'fixture' : mode === 'watch' ? 'none' : (process.env.PV_PAYMENT ?? 'zip321');
  demand(['fixture', 'none', 'zip321', 'zecd'].includes(payment), 'PV_PAYMENT must be zip321 or zecd.');
  const dir = mode === 'watch' ? '' : dataDir(mode === 'fixture' ? 'fixture' : 'testnet');
  const port = Number(process.env.PV_PORT ?? 4312);
  demand(Number.isInteger(port) && port >= 1024 && port <= 65535, 'Choose an unprivileged local port.');
  const service = await openService({
    dir,
    mode,
    payment: payment as 'fixture' | 'none' | 'zip321' | 'zecd',
    watchManifest: process.env.PV_MANIFEST,
    watchKey: process.env.PV_VIEW_KEY_FILE,
    source: mode === 'fixture' ? undefined : process.env.PV_SOURCE,
  });
  const server = application(service, mode);
  let bound = port;
  for (;;) {
    try {
      server.listen(bound, '127.0.0.1');
      await once(server, 'listening');
      break;
    } catch (e) {
      if (
        process.env.PV_PORT ||
        bound >= port + 10 ||
        (e as NodeJS.ErrnoException).code !== 'EADDRINUSE'
      )
        throw e;
      bound++;
    }
  }
  console.log(`PredictionVault · ${mode} · http://127.0.0.1:${bound}`);
  function stop() {
    server.close(() => {
      service.close();
    });
  }
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
}
start().catch((e) => {
  console.error(info(e));
  process.exitCode = 1;
});
