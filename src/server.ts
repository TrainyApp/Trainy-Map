import {
  AngularNodeAppEngine,
  createNodeRequestHandler,
  isMainModule,
  writeResponseToNodeResponse,
} from '@angular/ssr/node';
import express from 'express';
import {dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {sessionRouter} from './session';

const __dirname = dirname(fileURLToPath(import.meta.url));
const browserDistFolder = resolve(__dirname, '../browser');
const app = express();
const angularApp = new AngularNodeAppEngine({allowedHosts: ['trainy.app', '*.trainy.app', 'localhost']});

app.use(sessionRouter());

app.use(express.static(browserDistFolder, {
  maxAge: '1y',
  index: false,
  redirect: false,
}));

app.get('/{*splat}', (req, res, next) => {
  angularApp
    .handle(req)
    .then(response =>
      response
        ? writeResponseToNodeResponse(response, res)
        : next()
    )
    .catch(next);
});

if (isMainModule(import.meta.url)) {
  const port = Number(process.env['PORT'] ?? 80);
  app.listen(port, () => console.log(`Listening on http://localhost:${port}`));
}

export const reqHandler = createNodeRequestHandler(app);
