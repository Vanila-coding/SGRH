require('dns').setDefaultResultOrder('ipv4first');
require('dotenv').config();
const nodemailer = require('nodemailer');
const { frontendUrl } = require('../utils/frontendUrl');

const transporter = nodemailer.createTransport({
  service: 'gmail',
  auth: {
    user: process.env.GMAIL_USER,
    pass: process.env.GMAIL_APP_PASSWORD,
  },
});

transporter.verify((error) => {
  if (error) {
    console.error('Échec de connexion au service mail :', error.message);
  } else {
    console.log('Service mail prêt à envoyer des emails');
  }
});

async function sendInvitationEmail(toEmail, invitationLink) {
  await transporter.sendMail({
    from: `"RH Université de Mahajanga" <${process.env.GMAIL_USER}>`,
    to: toEmail,
    subject: 'Invitation à créer votre compte - Espace RH',
    html: `
      <p>Bonjour,</p>
      <p>L'administration des ressources humaines de l'Université de Mahajanga vous invite à créer votre compte sur sa plateforme de gestion RH.</p>
      <p><a href="${invitationLink}">Cliquez ici pour créer votre compte</a></p>
      <p>Ce lien expire dans 7 jours.</p>
    `,
  });
}

async function sendAccountConfirmedEmail(toEmail) {
  await transporter.sendMail({
    from: `"RH Université de Mahajanga" <${process.env.GMAIL_USER}>`,
    to: toEmail,
    subject: 'Votre compte a été confirmé',
    html: `
      <p>Bonjour,</p>
      <p>Votre compte sur la plateforme de gestion RH de l'Université de Mahajanga a été confirmé par l'administration.</p>
      <p>Vous pouvez maintenant vous connecter : <a href="${frontendUrl()}/login">${frontendUrl()}/login</a></p>
    `,
  });
}

async function sendAccountRestoredEmail(toEmail) {
  await transporter.sendMail({
    from: `"RH Université de Mahajanga" <${process.env.GMAIL_USER}>`,
    to: toEmail,
    subject: 'Votre compte a été restauré',
    html: `
      <p>Bonjour,</p>
      <p>Votre compte sur la plateforme de gestion RH de l'Université de Mahajanga, précédemment supprimé, vient d'être restauré par l'administration.</p>
      <p>Vous pouvez à nouveau vous connecter : <a href="${frontendUrl()}/login">${frontendUrl()}/login</a></p>
      <p>Si vous ne vous attendiez pas à ce message, contactez l'administration RH.</p>
    `,
  });
}

async function sendOtpEmail(toEmail, code) {
  await transporter.sendMail({
    from: `"RH Université de Mahajanga" <${process.env.GMAIL_USER}>`,
    to: toEmail,
    subject: 'Votre code de vérification',
    html: `
      <p>Bonjour,</p>
      <p>Voici votre code de vérification pour créer votre compte :</p>
      <h2 style="letter-spacing: 4px;">${code}</h2>
      <p>Ce code expire dans 10 minutes.</p>
    `,
  });
}

async function sendRegistrationLinkEmail(toEmail, registerLink) {
  await transporter.sendMail({
    from: `"RH Université de Mahajanga" <${process.env.GMAIL_USER}>`,
    to: toEmail,
    subject: 'Créez votre compte - Espace RH',
    html: `
      <p>Bonjour,</p>
      <p>Vous pouvez maintenant créer votre compte sur la plateforme RH de l'Université de Mahajanga.</p>
      <p><a href="${registerLink}">Cliquez ici pour créer votre compte</a></p>
      <p>Vous aurez besoin de votre matricule pour finaliser l'inscription.</p>
    `,
  });
}

async function sendPasswordResetEmail(toEmail, resetLink) {
  await transporter.sendMail({
    from: `"RH Université de Mahajanga" <${process.env.GMAIL_USER}>`,
    to: toEmail,
    subject: 'Réinitialisation de votre mot de passe',
    html: `
      <p>Bonjour,</p>
      <p>Une demande de réinitialisation de mot de passe a été effectuée pour votre compte.</p>
      <p><a href="${resetLink}">Cliquez ici pour choisir un nouveau mot de passe</a></p>
      <p>Ce lien expire dans 30 minutes. Si vous n'êtes pas à l'origine de cette demande, ignorez cet email.</p>
    `,
  });
}

function formatDateFr(d) {
  if (!d) return '';
  const date = d instanceof Date ? d : new Date(d);
  return date.toLocaleDateString('fr-FR');
}

// Décision finale de la RH sur une demande de congé : approbation ou refus, avec le
// motif éventuellement saisi par l'admin au moment de la décision.
async function sendCongeDecisionEmail(toEmail, { typeConge, dateDebut, dateFin, decision, motif }) {
  const approuvee = decision === 'approuvee';
  await transporter.sendMail({
    from: `"RH Université de Mahajanga" <${process.env.GMAIL_USER}>`,
    to: toEmail,
    subject: approuvee ? 'Votre demande de congé a été approuvée' : 'Votre demande de congé a été refusée',
    html: `
      <p>Bonjour,</p>
      <p>Votre demande de "${typeConge}" du ${formatDateFr(dateDebut)} au ${formatDateFr(dateFin)} a été <strong>${approuvee ? 'approuvée' : 'refusée'}</strong> par les Ressources Humaines.</p>
      ${motif ? `<p>Motif communiqué par les Ressources Humaines : ${motif}</p>` : ''}
      <p>Vous pouvez consulter le détail sur votre espace : <a href="${frontendUrl()}/conges">${frontendUrl()}/conges</a></p>
    `,
  });
}

// Message libre envoyé par un Superadmin à une personne précise (ex. avant de
// supprimer son compte, ou pour l'avertir que son compte vient d'être créé/validé) —
// sujet et corps saisis dans l'interface, pas un modèle figé comme les autres emails.
async function sendCustomMessage(toEmail, subject, message) {
  await transporter.sendMail({
    from: `"RH Université de Mahajanga" <${process.env.GMAIL_USER}>`,
    to: toEmail,
    subject,
    html: `<p>${String(message).replace(/\n/g, '<br>')}</p>`,
  });
}

module.exports = {
  sendInvitationEmail, sendAccountConfirmedEmail, sendOtpEmail, sendRegistrationLinkEmail, sendPasswordResetEmail,
  sendCustomMessage, sendAccountRestoredEmail, sendCongeDecisionEmail,
};