const express = require('express');

// Express 4 does not catch rejected promises, so every async handler would
// hang the request instead of reaching the error page. Router methods are
// wrapped once here instead of adding a try/catch to each route.
function wrapHandler(handler) {
  if (typeof handler !== 'function' || handler.length === 4) return handler;
  return (req, res, next) => {
    const result = handler(req, res, next);
    if (result && typeof result.catch === 'function') result.catch(next);
    return result;
  };
}

function createRouter() {
  const router = express.Router();
  for (const method of ['get', 'post', 'put', 'patch', 'delete', 'all', 'use']) {
    const original = router[method].bind(router);
    router[method] = (path, ...handlers) => original(path, ...handlers.map(wrapHandler));
  }
  return router;
}

module.exports = { createRouter, wrapHandler };
