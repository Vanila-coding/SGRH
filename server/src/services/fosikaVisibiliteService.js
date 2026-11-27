const siteSettingsRepository = require('../repositories/siteSettingsRepository');

// Convention du projet pour un compte de démonstration jetable (voir seed_dev.sql).
function estCompteDemo(email) {
  return (email || '').includes('@example.test');
}

async function estCoupee() {
  const settings = await siteSettingsRepository.getAll();
  return settings.liaison_fosika_coupee === 'true';
}

// Un PE réel (pas un compte de démo) doit être masqué quand la liaison FOSIKA est coupée.
function estPeReelMasque(estPE, email) {
  return !!estPE && !estCompteDemo(email);
}

module.exports = { estCoupee, estPeReelMasque, estCompteDemo };
