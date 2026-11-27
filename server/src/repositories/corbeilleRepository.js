const pool = require('../config/db');

async function add(typeElement, donnees, supprimePar) {
  const result = await pool.query(
    `INSERT INTO corbeille (type_element, donnees, supprime_par) VALUES ($1, $2, $3) RETURNING *`,
    [typeElement, JSON.stringify(donnees), supprimePar]
  );
  return result.rows[0];
}

async function listAll() {
  const result = await pool.query(
    `SELECT c.*, ud.email AS supprime_par_email
     FROM corbeille c
     LEFT JOIN user_details ud ON ud.id = c.supprime_par
     ORDER BY c.supprime_le DESC`
  );
  return result.rows;
}

async function findById(id) {
  const result = await pool.query(`SELECT * FROM corbeille WHERE id = $1`, [id]);
  return result.rows[0] || null;
}

async function removeFromCorbeille(id) {
  await pool.query(`DELETE FROM corbeille WHERE id = $1`, [id]);
}

async function removeAll() {
  const result = await pool.query(`DELETE FROM corbeille`);
  return result.rowCount;
}

// Supprime un compte de façon réversible : capture dans la corbeille le compte ET
// toutes les lignes qui lui appartiennent substantiellement (congés, historique de
// fonction, notifications reçues), puis le supprime — le tout dans une transaction.
// Les autres tables (activity_log, carriere_evenements, documents_generes, diplômes,
// situations administratives...) ne référencent l'utilisateur que comme "auteur" :
// leur colonne passe à NULL automatiquement (migration 002) et leurs lignes, qui
// appartiennent au dossier personnel, restent intactes.
async function archiveAndDeleteCompte(userId, supprimePar) {
  return pool.withTransaction(async (client) => {
    const userResult = await client.query(`SELECT * FROM users WHERE id = $1 FOR UPDATE`, [userId]);
    const user = userResult.rows[0];
    if (!user) return null;

    const congesResult = await client.query(`SELECT * FROM conges WHERE user_id = $1`, [userId]);
    const fonctionHistoryResult = await client.query(`SELECT * FROM fonction_history WHERE user_id = $1`, [userId]);
    const notificationsResult = await client.query(`SELECT * FROM notifications WHERE recipient_id = $1`, [userId]);
    const imputationsResult = await client.query(
      `SELECT ci.* FROM conges_imputations ci JOIN conges c ON c.id = ci.conge_id WHERE c.user_id = $1`, [userId]
    );

    const donnees = {
      user,
      conges: congesResult.rows,
      fonctionHistory: fonctionHistoryResult.rows,
      notifications: notificationsResult.rows,
      imputations: imputationsResult.rows,
    };

    const corbeilleResult = await client.query(
      `INSERT INTO corbeille (type_element, donnees, supprime_par) VALUES ($1, $2, $3) RETURNING *`,
      ['compte', JSON.stringify(donnees), supprimePar]
    );

    // Les congés / historique de fonction / notifications viennent d'être
    // sauvegardés ci-dessus : ON DELETE CASCADE (migration 002) peut les
    // supprimer sans perte, ils seront recréés par restoreCompte().
    await client.query(`DELETE FROM users WHERE id = $1`, [userId]);

    return corbeilleResult.rows[0];
  });
}

// Restaure un compte archivé par archiveAndDeleteCompte : recrée la ligne users,
// puis — s'ils n'existent pas déjà — ses congés, son historique de fonction et
// ses notifications, avec leurs identifiants d'origine.
async function restoreCompte(donnees) {
  return pool.withTransaction(async (client) => {
    const u = donnees.user;
    const userResult = await client.query(
      `INSERT INTO users (id, role, email, password_hash, personnel_id, status, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (id) DO NOTHING
       RETURNING *`,
      [u.id, u.role, u.email, u.password_hash, u.personnel_id, u.status, u.created_at]
    );
    const restoredUser = userResult.rows[0];
    if (!restoredUser) return null;

    for (const c of donnees.conges || []) {
      await client.query(
        `INSERT INTO conges (
           id, user_id, type_conge, date_debut, date_fin, motif, status, reviewed_by, reviewed_at,
           created_at, avis_chef_service, lieu_jouissance, date_reprise_service, remplacant,
           validateur_id, decision_intermediaire, decision_intermediaire_le,
           justificatif_filename, justificatif_path, solde_avant, solde_apres
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)
         ON CONFLICT (id) DO NOTHING`,
        [
          c.id, c.user_id, c.type_conge, c.date_debut, c.date_fin, c.motif, c.status, c.reviewed_by, c.reviewed_at,
          c.created_at, c.avis_chef_service, c.lieu_jouissance, c.date_reprise_service, c.remplacant,
          c.validateur_id, c.decision_intermediaire, c.decision_intermediaire_le,
          c.justificatif_filename, c.justificatif_path, c.solde_avant ?? null, c.solde_apres ?? null,
        ]
      );
    }

    // Imputations des jours de congé annuel par année (supprimées avec les congés par cascade).
    for (const i of donnees.imputations || []) {
      await client.query(
        `INSERT INTO conges_imputations (id, conge_id, annee, jours) VALUES ($1,$2,$3,$4) ON CONFLICT (id) DO NOTHING`,
        [i.id, i.conge_id, i.annee, i.jours]
      );
    }

    for (const f of donnees.fonctionHistory || []) {
      await client.query(
        `INSERT INTO fonction_history (id, user_id, ancienne_fonction, nouvelle_fonction, changed_by, changed_at)
         VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (id) DO NOTHING`,
        [f.id, f.user_id, f.ancienne_fonction, f.nouvelle_fonction, f.changed_by, f.changed_at]
      );
    }

    for (const n of donnees.notifications || []) {
      await client.query(
        `INSERT INTO notifications (id, sender_id, recipient_id, title, message, type, is_read, created_at, lien)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         ON CONFLICT (id) DO NOTHING`,
        [n.id, n.sender_id, n.recipient_id, n.title, n.message, n.type, n.is_read, n.created_at, n.lien || null]
      );
    }

    return restoredUser;
  });
}

// Insère toutes les lignes de `rows` dans `table`, colonne par colonne d'après les clés
// JSON déjà présentes (issues d'un SELECT * capturé avant suppression) : évite de
// retaper à la main la liste des colonnes de chaque table. `conflictCol` est la colonne
// (ou les colonnes) sur laquelle porter le ON CONFLICT DO NOTHING (déjà existant = on
// n'écrase rien). Les sous-objets/tableaux JSON (colonnes JSONB) sont réencodés en texte,
// comme le fait déjà archiveAndDeleteCompte pour `corbeille.donnees`.
async function reinsertRows(client, table, rows, conflictCol = 'id') {
  for (const row of rows) {
    const keys = Object.keys(row);
    const columns = keys.map((k) => `"${k}"`).join(', ');
    const placeholders = keys.map((_, i) => `$${i + 1}`).join(', ');
    const values = keys.map((k) => {
      const v = row[k];
      return v !== null && typeof v === 'object' ? JSON.stringify(v) : v;
    });
    await client.query(
      `INSERT INTO ${table} (${columns}) VALUES (${placeholders}) ON CONFLICT (${conflictCol}) DO NOTHING`,
      values
    );
  }
}

// Nettoyage en masse d'une liste PE ou PAT : capture l'intégralité des fiches
// concernées (et tout ce qui en dépend : compte, congés, carrière, diplômes, situations
// administratives, contrats, documents) dans un seul élément de corbeille, puis supprime
// les lignes réelles. Restauration en un clic via restorePersonnelMasse. Les tables qui
// ne référencent le personnel que comme "responsable" (directions, services) sont
// détachées (mises à NULL) plutôt que supprimées, et réattachées à la restauration.
async function archiveAndDeletePersonnelMasse(rolePersonnel, supprimePar) {
  return pool.withTransaction(async (client) => {
    const idsResult = await client.query(
      `SELECT DISTINCT p.id FROM personnel p
       JOIN personnel_roles pr ON pr.personnel_id = p.id
       WHERE pr.role = $1`,
      [rolePersonnel]
    );
    const ids = idsResult.rows.map((r) => r.id);
    if (ids.length === 0) return null;

    const personnelRows = (await client.query(`SELECT * FROM personnel WHERE id = ANY($1)`, [ids])).rows;
    const rolesRows = (await client.query(`SELECT * FROM personnel_roles WHERE personnel_id = ANY($1)`, [ids])).rows;
    const peInfosRows = (await client.query(`SELECT * FROM personnel_pe_infos WHERE personnel_id = ANY($1)`, [ids])).rows;
    const directionsRows = (await client.query(`SELECT * FROM directions WHERE responsable_personnel_id = ANY($1)`, [ids])).rows;
    const servicesRows = (await client.query(`SELECT * FROM services WHERE responsable_personnel_id = ANY($1)`, [ids])).rows;

    const usersRows = (await client.query(`SELECT * FROM users WHERE personnel_id = ANY($1)`, [ids])).rows;
    const userIds = usersRows.map((u) => u.id);
    const congesRows = userIds.length ? (await client.query(`SELECT * FROM conges WHERE user_id = ANY($1)`, [userIds])).rows : [];
    const congeIds = congesRows.map((c) => c.id);
    const imputationsRows = congeIds.length ? (await client.query(`SELECT * FROM conges_imputations WHERE conge_id = ANY($1)`, [congeIds])).rows : [];
    const fonctionHistoryRows = userIds.length ? (await client.query(`SELECT * FROM fonction_history WHERE user_id = ANY($1)`, [userIds])).rows : [];
    const notificationsRows = userIds.length ? (await client.query(`SELECT * FROM notifications WHERE recipient_id = ANY($1)`, [userIds])).rows : [];

    const carriereRows = (await client.query(`SELECT * FROM carriere_evenements WHERE personnel_id = ANY($1)`, [ids])).rows;
    const alertesRows = (await client.query(`SELECT * FROM alertes_avancement WHERE personnel_id = ANY($1)`, [ids])).rows;
    const diplomesRows = (await client.query(`SELECT * FROM personnel_diplomes WHERE personnel_id = ANY($1)`, [ids])).rows;
    const situationsRows = (await client.query(`SELECT * FROM situations_administratives WHERE personnel_id = ANY($1)`, [ids])).rows;
    const contratsRows = (await client.query(`SELECT * FROM contrats WHERE personnel_id = ANY($1)`, [ids])).rows;
    const contratIds = contratsRows.map((c) => c.id);
    const documentsContratRows = contratIds.length ? (await client.query(`SELECT * FROM documents_contrat WHERE contrat_id = ANY($1)`, [contratIds])).rows : [];
    const congesDroitsRows = (await client.query(`SELECT * FROM conges_droits_annuels WHERE personnel_id = ANY($1)`, [ids])).rows;
    const congesHistRows = (await client.query(`SELECT * FROM conges_historiques WHERE personnel_id = ANY($1)`, [ids])).rows;
    const documentsGenRows = (await client.query(`SELECT * FROM documents_generes WHERE personnel_id = ANY($1)`, [ids])).rows;
    const demandesDocRows = (await client.query(`SELECT * FROM demandes_documents WHERE personnel_id = ANY($1)`, [ids])).rows;

    const donnees = {
      role: rolePersonnel,
      personnel: personnelRows,
      personnelRoles: rolesRows,
      peInfos: peInfosRows,
      directions: directionsRows,
      services: servicesRows,
      users: usersRows,
      conges: congesRows,
      imputations: imputationsRows,
      fonctionHistory: fonctionHistoryRows,
      notifications: notificationsRows,
      carriere: carriereRows,
      alertes: alertesRows,
      diplomes: diplomesRows,
      situations: situationsRows,
      contrats: contratsRows,
      documentsContrat: documentsContratRows,
      congesDroits: congesDroitsRows,
      congesHist: congesHistRows,
      documentsGeneres: documentsGenRows,
      demandesDocuments: demandesDocRows,
    };

    const corbeilleResult = await client.query(
      `INSERT INTO corbeille (type_element, donnees, supprime_par) VALUES ($1, $2, $3) RETURNING *`,
      ['personnel_masse', JSON.stringify(donnees), supprimePar]
    );

    // Détacher avant de supprimer : directions/services ne référencent le personnel que
    // comme responsable, sans ON DELETE CASCADE.
    await client.query(`UPDATE directions SET responsable_personnel_id = NULL WHERE responsable_personnel_id = ANY($1)`, [ids]);
    await client.query(`UPDATE services SET responsable_personnel_id = NULL WHERE responsable_personnel_id = ANY($1)`, [ids]);

    // Ordre dicté par les FK sans ON DELETE CASCADE (demandes_documents référence
    // documents_generes, qui doit donc être vidé après).
    await client.query(`DELETE FROM demandes_documents WHERE personnel_id = ANY($1)`, [ids]);
    await client.query(`DELETE FROM documents_generes WHERE personnel_id = ANY($1)`, [ids]);
    await client.query(`DELETE FROM contrats WHERE personnel_id = ANY($1)`, [ids]); // cascade: documents_contrat
    await client.query(`DELETE FROM situations_administratives WHERE personnel_id = ANY($1)`, [ids]);
    await client.query(`DELETE FROM personnel_diplomes WHERE personnel_id = ANY($1)`, [ids]);
    await client.query(`DELETE FROM carriere_evenements WHERE personnel_id = ANY($1)`, [ids]); // alertes_avancement.evenement_resultant_id -> NULL
    if (userIds.length) {
      // cascade: conges (+ conges_imputations), fonction_history, notifications, password_reset_tokens
      await client.query(`DELETE FROM users WHERE id = ANY($1)`, [userIds]);
    }
    // cascade personnel -> personnel_roles, personnel_pe_infos, alertes_avancement,
    // conges_droits_annuels, conges_historiques
    await client.query(`DELETE FROM personnel WHERE id = ANY($1)`, [ids]);

    return corbeilleResult.rows[0];
  });
}

// Restaure un nettoyage en masse archivé par archiveAndDeletePersonnelMasse : réinsère
// tout dans l'ordre imposé par les clés étrangères (parents avant enfants), puis
// réattache les directions/services qui référençaient ce personnel comme responsable.
async function restorePersonnelMasse(donnees) {
  return pool.withTransaction(async (client) => {
    await reinsertRows(client, 'personnel', donnees.personnel);
    await reinsertRows(client, 'personnel_roles', donnees.personnelRoles);
    await reinsertRows(client, 'personnel_pe_infos', donnees.peInfos, 'personnel_id');
    await reinsertRows(client, 'users', donnees.users);
    await reinsertRows(client, 'conges', donnees.conges);
    await reinsertRows(client, 'conges_imputations', donnees.imputations);
    await reinsertRows(client, 'fonction_history', donnees.fonctionHistory);
    await reinsertRows(client, 'notifications', donnees.notifications);
    await reinsertRows(client, 'carriere_evenements', donnees.carriere);
    await reinsertRows(client, 'alertes_avancement', donnees.alertes);
    await reinsertRows(client, 'personnel_diplomes', donnees.diplomes);
    await reinsertRows(client, 'situations_administratives', donnees.situations);
    await reinsertRows(client, 'contrats', donnees.contrats);
    await reinsertRows(client, 'documents_contrat', donnees.documentsContrat);
    await reinsertRows(client, 'conges_droits_annuels', donnees.congesDroits);
    await reinsertRows(client, 'conges_historiques', donnees.congesHist);
    await reinsertRows(client, 'documents_generes', donnees.documentsGeneres);
    await reinsertRows(client, 'demandes_documents', donnees.demandesDocuments);

    for (const d of donnees.directions || []) {
      await client.query(
        `UPDATE directions SET responsable_personnel_id = $1 WHERE id = $2 AND responsable_personnel_id IS NULL`,
        [d.responsable_personnel_id, d.id]
      );
    }
    for (const s of donnees.services || []) {
      await client.query(
        `UPDATE services SET responsable_personnel_id = $1 WHERE id = $2 AND responsable_personnel_id IS NULL`,
        [s.responsable_personnel_id, s.id]
      );
    }

    return { count: (donnees.personnel || []).length };
  });
}

module.exports = {
  add, listAll, findById, removeFromCorbeille, removeAll, archiveAndDeleteCompte, restoreCompte,
  archiveAndDeletePersonnelMasse, restorePersonnelMasse,
};