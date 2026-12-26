'use strict';

const path = require('path');
const fs = require('fs');
const express = require('express');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const config = require('./config');
const { notFoundHandler, errorHandler } = require('./middleware/error-handler');

function createApp() {
  const app = express();
  fs.mkdirSync(config.uploads.dir, { recursive: true });

  app.set('trust proxy', config.trustProxy);
  app.use(helmet({
    // El proxy que termina HTTPS decide si aplica HSTS.
    strictTransportSecurity: false,
    contentSecurityPolicy: {
      directives: {
        imgSrc: ["'self'", 'data:', 'blob:'],
        upgradeInsecureRequests: null,
      },
    },
  }));

  app.use('/health', require('./routes/health'));
  app.use(
    '/vendor/bootstrap',
    express.static(path.join(config.rootDir, 'node_modules', 'bootstrap', 'dist'), { maxAge: '1d' })
  );
  for (const folder of ['css', 'webfonts']) {
    app.use(
      `/vendor/fontawesome/${folder}`,
      express.static(
        path.join(config.rootDir, 'node_modules', '@fortawesome', 'fontawesome-free', folder),
        { maxAge: '1d' }
      )
    );
  }
  app.use('/uploads', express.static(config.uploads.dir, { index: false, maxAge: '1d' }));
  app.use(express.static(path.join(config.rootDir, 'public')));

  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());
  app.use('/v1', require('./routes'));

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

module.exports = createApp;