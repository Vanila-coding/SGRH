const siteSettingsRepository = require('../repositories/siteSettingsRepository');

// Domaines reconnus comme compte de démonstration jetable : @example.test est la
// convention du projet (voir seed_dev.sql) ; @yopmail.com est accepté en plus pour
// les comptes de démo créés à la main avec une vraie adresse jetable.
const DOMAINES_DEMO = ['@example.test', '@yopmail.com'];

function estCompteDemo(email) {
  const e = (email || '').toLowerCase();
  return DOMAINES_DEMO.some((domaine) => e.includes(domaine));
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
