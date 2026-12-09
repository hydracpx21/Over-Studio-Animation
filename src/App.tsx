import { useEffect, useState } from 'react';
import { ProjectManager } from './components/ProjectManager';
import { Studio } from './components/studio/Studio';
import { MobileStudio } from './components/studio/MobileStudio';
import { useStudio } from './store/studioStore';
import { detectUiMode, type UiMode } from './lib/uiMode';

export default function App() {
  const project = useStudio((s) => s.project);
  const [mode, setMode] = useState<UiMode>(detectUiMode);

  useEffect(() => {
    const coarse = window.matchMedia('(pointer: coarse)');
    const onChange = () => setMode(detectUiMode());
    coarse.addEventListener('change', onChange);
    window.addEventListener('resize', onChange);
    return () => {
      coarse.removeEventListener('change', onChange);
      window.removeEventListener('resize', onChange);
    };
  }, []);

  if (!project) return <ProjectManager />;
  return mode === 'mobile' ? <MobileStudio /> : <Studio />;
}
