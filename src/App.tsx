import { InspectorSidebar } from './ui/InspectorSidebar';
import { MapCanvas } from './ui/MapCanvas';

export default function App() {
  return (
    <div className="app">
      <MapCanvas />
      <InspectorSidebar />
    </div>
  );
}
