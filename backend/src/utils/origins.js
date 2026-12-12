const LOCAL_FRONTEND_ORIGINS = new Set([
  'http://localhost:5173',
  'http://127.0.0.1:5173'
]);

export function isAllowedFrontendOrigin(origin, config) {
  return origin === config.FRONTEND_ORIGIN ||
    (config.NODE_ENV !== 'production' && LOCAL_FRONTEND_ORIGINS.has(origin));
}
