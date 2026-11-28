import { HabitatsPage } from './ui/HabitatsPage';
import { InspectorSidebar } from './ui/InspectorSidebar';
import { MapCanvas } from './ui/MapCanvas';
import { StatisticsPage } from './ui/StatisticsPage';
import { useAppStore, type AppView } from './ui/store';

const VIEWS: { key: AppView; label: string }[] = [
  { key: 'map', label: 'Map' },
  { key: 'statistics', label: 'Statistics' },
  { key: 'habitats', label: 'Habitats' },
];

/**
 * The map stays mounted while another page is showing, hidden behind it rather than
 * unmounted — tearing down MapScene would drop the decoded 1.5M-object buffers and the whole
 * dataset would have to be re-fetched and re-decoded on the way back.
 */
export default function App() {
  const view = useAppStore((state) => state.view);
  const setView = useAppStore((state) => state.setView);

  return (
    <div className="app-shell">
      <nav className="app-nav" aria-label="Views">
        <span className="app-nav__title">space_civ</span>
        {VIEWS.map(({ key, label }) => (
          <button
            key={key}
            type="button"
            className="app-nav__tab"
            aria-current={view === key ? 'page' : undefined}
            onClick={() => setView(key)}
          >
            {label}
          </button>
        ))}
      </nav>
      <div className="app-shell__body">
        <div className="app" aria-hidden={view !== 'map'} inert={view !== 'map'}>
          <MapCanvas />
          <InspectorSidebar />
        </div>
        {view === 'statistics' && <StatisticsPage />}
        {view === 'habitats' && <HabitatsPage />}
      </div>
    </div>
  );
}
