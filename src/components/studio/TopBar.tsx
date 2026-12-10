import { useEffect, useRef, useState } from 'react';
import {
  Box, Bone, Brush, Camera, Clapperboard, Copy, FolderOpen, LayoutDashboard, Network,
  Palette, Pause, Play, Redo2, Save, SkipBack, SkipForward, Undo2, Wind, Workflow,
  ChevronLeft, ChevronRight, Trash2, UserRound, Sun, Circle, Grid2x2, Scissors, ArrowUpFromLine,
  SquareDashed, Component, FlipHorizontal2, PaintBucket, MousePointer2, Move3d, Rotate3d, Scaling,
  Plus, Image as ImageIcon, Video, Download, Upload, Layers, Check,
} from 'lucide-react';
import { useStudio, activeAction } from '../../store/studioStore';
import { useClock } from '../../store/useClock';
import { clock } from '../../store/clock';
import { Brand } from '../ui/Brand';
import type { ToolId, Workspace } from '../../types';

const WORKSPACES: Array<{ id: Workspace; label: string; icon: any }> = [
  { id: 'layout', label: 'Layout', icon: LayoutDashboard },
  { id: 'model', label: 'Modelagem', icon: Box },
  { id: 'sculpt', label: 'Escultura', icon: Brush },
  { id: 'animate', label: 'Animação', icon: Clapperboard },
  { id: 'rig', label: 'Rigging', icon: Bone },
  { id: 'shading', label: 'Materiais', icon: Palette },
  { id: 'nodes', label: 'Nós', icon: Workflow },
  { id: 'fx', label: 'Física', icon: Wind },
  { id: 'render', label: 'Render', icon: Camera },
];

interface Props {
  onSave: () => void;
  onBack: () => void;
  onImportModel: () => void;
  onExport: (fmt: 'glb' | 'obj') => void;
  onRenderImage: () => void;
  onRenderVideo: () => void;
  onRenderSettings: () => void;
  onExportProject: () => void;
}

export function TopBar({ onSave, onBack, onImportModel, onExport, onRenderImage, onRenderVideo, onRenderSettings, onExportProject }: Props) {
  const project = useStudio((s) => s.project);
  const workspace = useStudio((s) => s.workspace);
  const setWorkspace = useStudio((s) => s.setWorkspace);
  const undo = useStudio((s) => s.undo);
  const redo = useStudio((s) => s.redo);
  const past = useStudio((s) => s.past.length);
  const future = useStudio((s) => s.future.length);
  const autoKey = useStudio((s) => s.autoKey);
  const setAutoKey = useStudio((s) => s.setAutoKey);
  const addPrimitive = useStudio((s) => s.addPrimitive);
  const addLight = useStudio((s) => s.addLight);
  const addCamera = useStudio((s) => s.addCamera);
  const addArmature = useStudio((s) => s.addArmature);
  const addCharacter = useStudio((s) => s.addCharacter);
  const addParticles = useStudio((s) => s.addParticles);
  const addCloth = useStudio((s) => s.addCloth);
  const addHair = useStudio((s) => s.addHair);
  const addEmpty = useStudio((s) => s.addEmpty);
  const duplicateSelected = useStudio((s) => s.duplicateSelected);
  const deleteSelected = useStudio((s) => s.deleteSelected);
  const setSelection = useStudio((s) => s.setSelection);
  const keyframeObject = useStudio((s) => s.keyframeObject);
  const deleteKeysAtFrame = useStudio((s) => s.deleteKeysAtFrame);
  const addAction = useStudio((s) => s.addAction);
  const selection = useStudio((s) => s.selection);
  const setMode = useStudio((s) => s.setMode);
  const mode = useStudio((s) => s.mode);
  const applyMeshTool = useStudio((s) => s.applyMeshTool);
  const setBottomTab = useStudio((s) => s.setBottomTab);
  const { frame, playing, fps } = useClock();
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const barRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (!barRef.current?.contains(e.target as Node)) setOpenMenu(null);
    };
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, []);

  const action = activeAction(project);
  const frameStart = action?.frameStart ?? 0;
  const frameEnd = action?.frameEnd ?? 120;
  const allFrames = (action?.tracks ?? []).flatMap((t) => t.keys.map((k) => k.frame));
  const unique = [...new Set(allFrames)].sort((a, b) => a - b);

  const stepKey = (dir: 1 | -1) => {
    const cur = Math.round(clock.frame);
    const candidates = dir > 0 ? unique.filter((f) => f > cur) : unique.filter((f) => f < cur).reverse();
    if (candidates.length) clock.setFrame(candidates[0]);
    else clock.setFrame(dir > 0 ? frameEnd : frameStart);
  };

  const run = (fn: () => void) => { setOpenMenu(null); fn(); };
  const runMesh = (tool: ToolId) => {
    const st = useStudio.getState();
    if (!st.project) return;
    if (!st.selection.objectIds.length) {
      const first = st.project.objects.find((o) => o.kind === 'mesh');
      if (first) st.setSelection([first.id]);
    }
    if (mode !== 'edit') setMode('edit');
    applyMeshTool(tool);
  };
  const keySelected = (paths: string[]) => {
    for (const id of selection.objectIds) keyframeObject(id, paths);
  };

  const Menu = ({ id, label, children }: { id: string; label: string; children: React.ReactNode }) => (
    <div className="menu-item">
      <button className={`menu-trigger${openMenu === id ? ' open' : ''}`} onClick={() => setOpenMenu(openMenu === id ? null : id)}>
        {label}
      </button>
      {openMenu === id && <div className="menu-pop">{children}</div>}
    </div>
  );

  const Row = ({ label, onClick, kbd, icon: Icon, danger }: any) => (
    <button className="menu-row" onClick={onClick} style={danger ? { color: 'var(--danger)' } : undefined}>
      {Icon ? <Icon size={13} /> : <span style={{ width: 13 }} />}
      <span>{label}</span>
      {kbd && <span className="kbd">{kbd}</span>}
    </button>
  );

  return (
    <div className="topbar" ref={barRef}>
      <Brand />
      <div className="menubar">
        <Menu id="file" label="Arquivo">
          <Row label="Salvar projeto" kbd="Ctrl+S" icon={Save} onClick={() => run(onSave)} />
          <Row label="Exportar projeto (.over.json)" icon={Download} onClick={() => run(onExportProject)} />
          <div className="menu-sep" />
          <Row label="Importar modelo 3D (GLB/OBJ)" icon={Upload} onClick={() => run(onImportModel)} />
          <Row label="Exportar cena GLB" icon={Download} onClick={() => run(() => onExport('glb'))} />
          <Row label="Exportar cena OBJ" icon={Download} onClick={() => run(() => onExport('obj'))} />
          <div className="menu-sep" />
          <Row label="Voltar aos projetos" icon={FolderOpen} onClick={() => run(onBack)} />
        </Menu>
        <Menu id="edit" label="Editar">
          <Row label="Desfazer" kbd="Ctrl+Z" icon={Undo2} onClick={() => run(undo)} />
          <Row label="Refazer" kbd="Ctrl+Shift+Z" icon={Redo2} onClick={() => run(redo)} />
          <div className="menu-sep" />
          <Row label="Duplicar seleção" kbd="Shift+D" icon={Copy} onClick={() => run(duplicateSelected)} />
          <Row label="Excluir seleção" kbd="Del" icon={Trash2} onClick={() => run(deleteSelected)} danger />
          <Row label="Selecionar todos os objetos" kbd="A" icon={MousePointer2} onClick={() => run(() => setSelection(project?.objects.map((o) => o.id) ?? []))} />
          <div className="menu-sep" />
          <Row label={`Auto-key: ${autoKey ? 'ligado' : 'desligado'}`} icon={autoKey ? Check : Circle} onClick={() => run(() => setAutoKey(!autoKey))} />
        </Menu>
        <Menu id="object" label="Objeto">
          <div className="menu-title">Malhas</div>
          <Row label="Cubo" icon={Box} onClick={() => run(() => addPrimitive('cube'))} />
          <Row label="Esfera" icon={Circle} onClick={() => run(() => addPrimitive('sphere'))} />
          <Row label="Cilindro" icon={Circle} onClick={() => run(() => addPrimitive('cylinder'))} />
          <Row label="Plano" icon={Grid2x2} onClick={() => run(() => addPrimitive('plane'))} />
          <Row label="Toro" icon={Circle} onClick={() => run(() => addPrimitive('torus'))} />
          <div className="menu-sep" />
          <div className="menu-title">Cena</div>
          <Row label="Luz pontual" icon={Sun} onClick={() => run(() => addLight('point'))} />
          <Row label="Luz direcional" icon={Sun} onClick={() => run(() => addLight('directional'))} />
          <Row label="Câmera" icon={Camera} onClick={() => run(addCamera)} />
          <Row label="Vazio" icon={Plus} onClick={() => run(addEmpty)} />
          <div className="menu-sep" />
          <div className="menu-title">Personagem e efeitos</div>
          <Row label="Esqueleto humanoide" icon={Bone} onClick={() => run(addArmature)} />
          <Row label="Personagem base" icon={UserRound} onClick={() => run(addCharacter)} />
          <Row label="Partículas" icon={Wind} onClick={() => run(addParticles)} />
          <Row label="Tecido" icon={Layers} onClick={() => run(addCloth)} />
          <Row label="Cabelo" icon={Wind} onClick={() => run(addHair)} />
        </Menu>
        <Menu id="mesh" label="Malha">
          <Row label="Modo objeto" kbd="Tab" onClick={() => run(() => setMode('object'))} />
          <Row label="Modo edição" kbd="Tab" onClick={() => run(() => setMode('edit'))} />
          <Row label="Escultura" onClick={() => run(() => setWorkspace('sculpt'))} />
          <div className="menu-sep" />
          <Row label="Extrudar" kbd="E" icon={ArrowUpFromLine} onClick={() => run(() => runMesh('extrude'))} />
          <Row label="Inserir face" kbd="I" icon={SquareDashed} onClick={() => run(() => runMesh('inset'))} />
          <Row label="Subdividir" icon={Grid2x2} onClick={() => run(() => runMesh('subdivide'))} />
          <Row label="Cortar laço" icon={Scissors} onClick={() => run(() => runMesh('loopcut'))} />
          <Row label="Mesclar" icon={Component} onClick={() => run(() => runMesh('merge'))} />
          <Row label="Inverter normais" icon={FlipHorizontal2} onClick={() => run(() => runMesh('flip'))} />
          <Row label="Preencher furo" icon={PaintBucket} onClick={() => run(() => runMesh('fill'))} />
        </Menu>
        <Menu id="anim" label="Animação">
          <Row label={playing ? 'Pausar' : 'Reproduzir'} kbd="Espaço" icon={playing ? Pause : Play} onClick={() => run(() => clock.toggle())} />
          <Row label="Inserir keyframe" kbd="K" icon={Plus} onClick={() => run(() => keySelected(['position', 'rotation', 'scale']))} />
          <Row label="Excluir keyframes no frame" icon={Trash2} onClick={() => run(() => { for (const id of selection.objectIds) deleteKeysAtFrame(id); })} />
          <div className="menu-sep" />
          <Row label="Nova ação" icon={Clapperboard} onClick={() => run(addAction)} />
          <Row label="Dope Sheet" icon={Layers} onClick={() => run(() => setBottomTab('dope'))} />
          <Row label="Graph Editor" icon={Workflow} onClick={() => run(() => setBottomTab('graph'))} />
        </Menu>
        <Menu id="render" label="Render">
          <Row label="Renderizar imagem (PNG)" icon={ImageIcon} onClick={() => run(onRenderImage)} />
          <Row label="Renderizar animação (WebM)" icon={Video} onClick={() => run(onRenderVideo)} />
          <div className="menu-sep" />
          <Row label="Configurações de renderização" icon={Camera} onClick={() => run(onRenderSettings)} />
        </Menu>
      </div>

      <div className="workspace-tabs">
        {WORKSPACES.map((w) => (
          <button key={w.id} className={`ws-tab${workspace === w.id ? ' active' : ''}`} onClick={() => setWorkspace(w.id)} title={w.label}>
            <w.icon size={14} />
            <span>{w.label}</span>
          </button>
        ))}
      </div>

      <div className="topbar-right">
        <div className="transport">
          <button className="iconbtn" title="Início" onClick={() => clock.setFrame(frameStart)}><SkipBack size={14} /></button>
          <button className="iconbtn" title="Keyframe anterior" onClick={() => stepKey(-1)}><ChevronLeft size={15} /></button>
          <button className="iconbtn" title={playing ? 'Pausar (Espaço)' : 'Reproduzir (Espaço)'} onClick={() => clock.toggle()} style={{ color: playing ? 'var(--accent)' : undefined }}>
            {playing ? <Pause size={15} /> : <Play size={15} />}
          </button>
          <button className="iconbtn" title="Próximo keyframe" onClick={() => stepKey(1)}><ChevronRight size={15} /></button>
          <button className="iconbtn" title="Fim" onClick={() => clock.setFrame(frameEnd)}><SkipForward size={14} /></button>
          <div className="frame-box">
            <input className="num" value={Math.round(frame)} onFocus={(e) => e.currentTarget.select()} onChange={(e) => clock.setFrame(Number(e.target.value) || 0)} />
            <span className="sep">/</span>
            <span className="end">{frameEnd}</span>
          </div>
          <span className="badge fps-badge" title="Quadros por segundo">{fps} fps</span>
        </div>
        <button className={`iconbtn auto-key-btn${autoKey ? ' active' : ''}`} title="Auto-key: grava keyframes ao transformar" onClick={() => setAutoKey(!autoKey)}>
          <span style={{ fontSize: 8.5, fontWeight: 800, letterSpacing: '0.05em' }}>AUTO</span>
        </button>
        <button className="iconbtn undo-btn" title="Desfazer (Ctrl+Z)" disabled={!past} onClick={undo}><Undo2 size={15} /></button>
        <button className="iconbtn redo-btn" title="Refazer (Ctrl+Shift+Z)" disabled={!future} onClick={redo}><Redo2 size={15} /></button>
        <button className="btn" title="Voltar aos projetos" onClick={onBack}><FolderOpen size={14} /></button>
        <button className="btn primary" onClick={onSave}><Save size={14} /> Salvar</button>
      </div>
    </div>
  );
}
