import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import Modal from './ui/Modal';
import ViewToggle from './ui/ViewToggle';
import useVueListe, { classeConteneur } from '../hooks/useVueListe';
import { getCalendarDemandes } from '../services/congeApi';
import { traduire } from '../i18n';

const STATUT_LABELS = { approuvee: 'Approuvée', en_attente: 'En attente', refusee: 'Refusée' };

function formatDate(value) {
  return new Date(value).toLocaleDateString('fr-FR');
}

const now = new Date();

export default function MiniCalendar() {
  const [cursor, setCursor] = useState({ year: now.getFullYear(), month: now.getMonth() }); // month 0-indexé
  const [demandes, setDemandes] = useState([]);
  const [selectedDay, setSelectedDay] = useState(null);
  const [search, setSearch] = useState('');
  const [vue, setVue] = useVueListe('calendrier-jour', 'liste');

  useEffect(() => {
    let cancelled = false;
    getCalendarDemandes(cursor.year, cursor.month + 1)
      .then((data) => { if (!cancelled) setDemandes(data); })
      .catch(() => { if (!cancelled) setDemandes([]); });
    return () => { cancelled = true; };
  }, [cursor.year, cursor.month]);

  const { year, month } = cursor;
  const firstDay = new Date(year, month, 1);
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const startWeekday = (firstDay.getDay() + 6) % 7; // lundi = 0

  function demandesForDay(day) {
    const d = new Date(year, month, day);
    return demandes.filter((dm) => {
      const start = new Date(dm.date_debut);
      const end = new Date(dm.date_fin);
      const startClean = new Date(start.getFullYear(), start.getMonth(), start.getDate());
      const endClean = new Date(end.getFullYear(), end.getMonth(), end.getDate());
      return d >= startClean && d <= endClean;
    });
  }

  function goToPreviousMonth() {
    setSelectedDay(null);
    setCursor((c) => (c.month === 0 ? { year: c.year - 1, month: 11 } : { year: c.year, month: c.month - 1 }));
  }

  function goToNextMonth() {
    setSelectedDay(null);
    setCursor((c) => (c.month === 11 ? { year: c.year + 1, month: 0 } : { year: c.year, month: c.month + 1 }));
  }

  function goToToday() {
    setSelectedDay(null);
    setCursor({ year: now.getFullYear(), month: now.getMonth() });
  }

  const cells = [];
  for (let i = 0; i < startWeekday; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(d);

  const monthLabel = firstDay.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
  const isCurrentMonth = year === now.getFullYear() && month === now.getMonth();

  return (
    <div className="bg-white dark:bg-gray-800 rounded-lg shadow p-5">
      <div className="flex items-center justify-between mb-3">
        <button
          type="button"
          onClick={goToPreviousMonth}
          aria-label={traduire('Mois précédent')}
          className="p-1 rounded-md text-gray-400 hover:text-navy dark:hover:text-gold hover:bg-gray-100 dark:hover:bg-gray-700"
        >
          <ChevronLeft size={18} />
        </button>
        <button
          type="button"
          onClick={goToToday}
          title={traduire("Revenir au mois en cours")}
          className="font-semibold text-navy dark:text-gold capitalize hover:underline"
        >
          {monthLabel}
        </button>
        <button
          type="button"
          onClick={goToNextMonth}
          aria-label={traduire('Mois suivant')}
          className="p-1 rounded-md text-gray-400 hover:text-navy dark:hover:text-gold hover:bg-gray-100 dark:hover:bg-gray-700"
        >
          <ChevronRight size={18} />
        </button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-xs text-gray-400 dark:text-gray-500 mb-1">
        {['Lu', 'Ma', 'Me', 'Je', 'Ve', 'Sa', 'Di'].map((d) => <div key={d}>{d}</div>)}
      </div>
      <div className="grid grid-cols-7 gap-1">
        {cells.map((day, i) => {
          if (!day) return <div key={i} />;
          const dayDemandes = demandesForDay(day);
          const isToday = isCurrentMonth && day === now.getDate();
          const hasDemandes = dayDemandes.length > 0;
          return (
            <button
              key={i}
              type="button"
              onClick={() => {
                if (!hasDemandes) return;
                setSearch('');
                setSelectedDay(day);
              }}
              disabled={!hasDemandes}
              title={dayDemandes.map((dm) => [dm.prenom, dm.nom].filter(Boolean).join(' ')).join(', ')}
              className={`relative text-xs text-center rounded-md py-1.5 ${hasDemandes ? 'cursor-pointer hover:ring-2 hover:ring-gold' : 'cursor-default'} ${
                isToday ? 'bg-navy dark:bg-gold text-white dark:text-navy font-bold' : 'text-gray-600 dark:text-gray-300'
              }`}>
              {day}
              {hasDemandes && (
                <span
                  className={`absolute bottom-0.5 left-1/2 -translate-x-1/2 w-1.5 h-1.5 rounded-full ${
                    dayDemandes.some((dm) => dm.status === 'approuvee')
                      ? 'bg-status-approved'
                      : 'bg-status-pending'
                  }`}
                />
              )}
            </button>
          );
        })}
      </div>
      <p className="text-xs text-gray-400 dark:text-gray-500 mt-3">
        🟢 congé approuvé · 🟠 demande en attente
      </p>

      {selectedDay && (() => {
        const jourDemandes = demandesForDay(selectedDay);
        const q = search.trim().toLowerCase();
        const filtered = q
          ? jourDemandes.filter((dm) => [dm.nom, dm.prenom, dm.matricule].filter(Boolean).some((v) => v.toLowerCase().includes(q)))
          : jourDemandes;
        return (
          <Modal
            open
            onClose={() => setSelectedDay(null)}
            title={traduire('Congés du') + ' ' + formatDate(new Date(year, month, selectedDay))}
            maxWidth="max-w-2xl"
          >
            <div className="flex items-center gap-2 mb-4">
              <div className="relative flex-1">
                <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                  type="text"
                  placeholder={traduire('Rechercher par nom ou matricule...')}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-full border border-gray-300 dark:border-gray-600 dark:bg-gray-700 dark:text-gray-100 rounded-md pl-9 pr-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-navy"
                />
              </div>
              <ViewToggle value={vue} onChange={setVue} />
            </div>

            {filtered.length === 0 && (
              <p className="text-sm text-gray-500 dark:text-gray-400 text-center py-6">
                {traduire('Aucun résultat pour cette recherche.')}
              </p>
            )}

            <div className={classeConteneur(vue, 3)}>
              {filtered.map((dm) => (
                <div key={dm.id} className="border border-gray-200 dark:border-gray-700 rounded-lg p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-medium text-navy dark:text-gray-100">
                      {[dm.prenom, dm.nom].filter(Boolean).join(' ')}
                      {dm.matricule && <span className="text-xs text-gray-400 dark:text-gray-500"> ({dm.matricule})</span>}
                    </p>
                    <span
                      className={`shrink-0 text-xs font-medium px-2 py-0.5 rounded-full ${
                        dm.status === 'approuvee'
                          ? 'bg-status-approved/15 text-status-approved'
                          : 'bg-status-pending/15 text-status-pending'
                      }`}
                    >
                      {STATUT_LABELS[dm.status] || dm.status}
                    </span>
                  </div>
                  <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                    {dm.type_conge} — du {formatDate(dm.date_debut)} au {formatDate(dm.date_fin)}
                    {dm.nombre_jours ? ` (${dm.nombre_jours} jour${dm.nombre_jours > 1 ? 's' : ''})` : ''}
                  </p>
                </div>
              ))}
            </div>
          </Modal>
        );
      })()}
    </div>
  );
}
