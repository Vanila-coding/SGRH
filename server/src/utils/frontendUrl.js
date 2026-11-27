// FRONTEND_URL peut contenir plusieurs origines séparées par des virgules (dev avec
// plusieurs ports Vite, par ex. "http://localhost:5173,http://localhost:5174") — utile
// pour CORS (app.js la découpe déjà), mais invalide si on la colle telle quelle dans un
// lien envoyé à un utilisateur (email, QR code...). Cette fonction renvoie toujours une
// seule origine utilisable dans une URL : la première de la liste.
function frontendUrl() {
  const premiere = String(process.env.FRONTEND_URL || '').split(',')[0].trim();
  return premiere;
}

module.exports = { frontendUrl };
