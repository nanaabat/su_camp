const express = require('express');
const path = require('path');
const logger = require('morgan');
const cors = require('cors');
const routes = require('./routes');

const app = express();

const corsOrigin = process.env.CORS_ORIGIN;
app.use(cors(
  corsOrigin && corsOrigin !== '*'
    ? { origin: corsOrigin.split(',').map((value) => value.trim()).filter(Boolean) }
    : undefined
));

if (process.env.NODE_ENV !== 'test') {
  app.use(logger('dev'));
}

app.use(express.json({ limit: '100kb' }));
app.use(express.urlencoded({ extended: false }));
app.use((req, res, next) => {
  res.set('X-API-Version', '1');
  next();
});
app.use(express.static(path.join(__dirname, 'public')));
app.use('/', routes);

app.use((req, res) => {
  res.status(404).json({ error: 'Not found' });
});

app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err && (err.name === 'CastError' || err.name === 'BSONError')) {
    return res.status(400).json({ error: 'Invalid id' });
  }
  if (err && err.name === 'ValidationError') {
    return res.status(400).json({ error: err.message });
  }
  const status = err && err.status ? err.status : 500;
  if (status >= 500 && process.env.NODE_ENV !== 'test') {
    console.error(err);
  }
  const body = {
    error: status >= 500 ? 'Internal server error' : err.message
  };
  if (status < 500 && err.details) body.details = err.details;
  return res.status(status).json(body);
});

module.exports = app;
