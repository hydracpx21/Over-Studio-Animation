import { useMemo, useState } from 'react';
import {
  Bone, Box, Camera, Circle, Copy, Eye, EyeOff, FolderPlus, Layers, Lock, Plus, Search,
  Shirt, Sparkles, Sun, Trash2, Unlock, Wind, Boxes,
} from 'lucide-react';
import type { ObjectKind, SceneObject } from '../../types';
import { useStudio, PRIMITIVE_LABELS } from '../../store/studioStore';
import { Modal } from '../ui/controls';

function KindIcon({ kind }: { kind: ObjectKind }) {
  switch (kind) {
    case 'mesh': return <Box size={13} />;
    case 'light': return <Sun size={13} />;
    case 'camera': return <Camera size={13} />;
    case 'armature': return <Bone size={13} />;
    case 'particles': return <Sparkles size={13} />;
    case 'cloth': return <Shirt size={13} />;
    case 'hair': return <Wind size={13} />;
    case 'group': return <Layers size={13} />;
    default: return <Circle size={11} />;
  }
}

export function Outliner() {
  const project = useStudio((s) => s.project);
  const selection = useStudio((s) => s.selection);
  const setSelection = useStudio((s) => s.setSelection);
  const updateObject = useStudio((s) => s.updateObject);
  const toggleVisible = useStudio((s) => s.toggleVisible);
  const toggleLock = useStudio((s) => s.toggleLock);
  const duplicateSelected = useStudio((s) => s.duplicateSelected);
  const deleteSelected = useStudio((s) => s.deleteSelected);
  const setParent = useStudio((s) => s.setParent);
  const setCollection = useStudio((s) => s.setCollection);
  const toggleCollection = useStudio((s) => s.toggleCollection);
  const addCollection = useStudio((s) => s.addCollection);
  const addPrimitive = useStudio((s) => s.addPrimitive);
  const addLight = useStudio((s) => s.addLight);
  const addCamera = useStudio((s) => s.addCamera);
  const addArmature = useStudio((s) => s.addArmature);
  const addCharacter = useStudio((s) => s.addCharacter);
  const addParticles = useStudio((s) => s.addParticles);
  const addCloth = useStudio((s) => s.addCloth);
  const addHair = useStudio((s) => s.addHair);
  const addEmpty = useStudio((s) => s.addEmpty);
  const [search, setSearch] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const [dragOver, setDragOver] = useState<string | null>(null);

  const objects = project?.objects ?? [];
  const filtered = useMemo(
    () => (search ? objects.filter((o) => o.name.toLowerCase().includes(search.toLowerCase())) : objects),
    [objects, search],
  );

  if (!project) return null;

  const commitName = (id: string) => {
    if (editText.trim()) updateObject(id, { name: editText.trim() }, false);
    setEditing(null);
  };

  const onDrop = (target: SceneObject | null, collectionId?: string) => {
    const id = (window as any).__overDragId as string | undefined;
    if (!id) return;
    if (collectionId) setCollection(id, collectionId);
    else if (target && target.id !== id) setParent(id, target.id);
    setDragOver(null);
    (window as any).__overDragId = undefined;
  };

  const renderTree = (obj: SceneObject, depth: number): React.ReactNode => {
    const children = filtered.filter((o) => o.parentId === obj.id);
    const selected = selection.objectIds.includes(obj.id);
    const visible = obj.visible && (project.collections.find((c) => c.id === obj.collectionId)?.visible ?? true);
    return (
      <div key={obj.id}>
        <div
          className={`object-row${selected ? ' selected' : ''}${!visible ? ' hidden-obj' : ''}${dragOver === obj.id ? ' outliner-drop' : ''}`}
          style={{ paddingLeft: 8 + depth * 13 }}
          draggable
          onDragStart={(e) => { (window as any).__overDragId = obj.id; e.dataTransfer.effectAllowed = 'move'; }}
          onDragOver={(e) => { e.preventDefault(); setDragOver(obj.id); }}
          onDragLeave={() => setDragOver(null)}
          onDrop={(e) => { e.preventDefault(); onDrop(obj); }}
          onClick={(e) => setSelection([obj.id], e.shiftKey)}
          onDoubleClick={() => { setEditing(obj.id); setEditText(obj.name); }}
        >
          <span style={{ color: 'var(--muted)', display: 'flex' }}><KindIcon kind={obj.kind} /></span>
          {editing === obj.id ? (
            <input
              className="input" style={{ height: 20, padding: '0 4px' }} autoFocus value={editText}
              onChange={(e) => setEditText(e.target.value)}
              onBlur={() => commitName(obj.id)}
              onKeyDown={(e) => { if (e.key === 'Enter') commitName(obj.id); if (e.key === 'Escape') setEditing(null); }}
              onClick={(e) => e.stopPropagation()}
            />
          ) : (
            <span className="name">{obj.name}</span>
          )}
          {obj.kind === 'mesh' && obj.mesh && (
            <span className="kind" title="vértices">{Math.round(obj.mesh.positions.length / 3)}v</span>
          )}
          <div className="row-actions" onClick={(e) => e.stopPropagation()}>
            <button className="mini" title={obj.visible ? 'Ocultar' : 'Mostrar'} onClick={() => toggleVisible(obj.id)}>
              {obj.visible ? <Eye size={12} /> : <EyeOff size={12} />}
            </button>
            <button className="mini" title={obj.locked ? 'Desbloquear' : 'Bloquear'} onClick={() => toggleLock(obj.id)}>
              {obj.locked ? <Lock size={12} /> : <Unlock size={12} />}
            </button>
          </div>
        </div>
        {children.map((c) => renderTree(c, depth + 1))}
      </div>
    );
  };

  return (
    <div className="panel outliner">
      <div className="panel-head">
        <span>Hierarquia</span>
        <span className="spacer" />
        <span className="badge">{objects.length}</span>
      </div>
      <div className="outliner-search">
        <div style={{ position: 'relative' }}>
          <Search size={12} style={{ position: 'absolute', left: 8, top: 8, color: 'var(--dim)' }} />
          <input className="input" style={{ paddingLeft: 26, height: 26 }} placeholder="Filtrar objetos…"
            value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
      </div>
      <div className="panel-body">
        {search ? (
          filtered.length ? filtered.map((o) => renderTree(o, 0)) : <div className="empty-note">Nenhum objeto encontrado.</div>
        ) : (
          project.collections.map((col) => {
            const roots = objects.filter((o) => o.collectionId === col.id && !o.parentId);
            return (
              <div key={col.id}>
                <div
                  className={`collection-row${dragOver === col.id ? ' outliner-drop' : ''}`}
                  onDragOver={(e) => { e.preventDefault(); setDragOver(col.id); }}
                  onDragLeave={() => setDragOver(null)}
                  onDrop={(e) => { e.preventDefault(); onDrop(null, col.id); }}
                  title="Solte objetos aqui para mover à coleção"
                >
                  <button className="mini" onClick={() => toggleCollection(col.id)} title="Visibilidade da coleção">
                    {col.visible ? <Eye size={11} /> : <EyeOff size={11} />}
                  </button>
                  <span style={{ width: 7, height: 7, borderRadius: 2, background: col.color, opacity: col.visible ? 1 : 0.4 }} />
                  <span style={{ flex: 1 }}>{col.name}</span>
                  <span className="dim mono" style={{ fontSize: 9 }}>{roots.length}</span>
                </div>
                {roots.map((o) => renderTree(o, 1))}
              </div>
            );
          })
        )}
        {!objects.length && !search && (
          <div className="empty-note">
            Cena vazia.<br />Adicione um objeto para começar a modelar.
          </div>
        )}
      </div>
      <div className="outliner-footer">
        <button className="btn small" data-add-object onClick={() => setShowAdd(true)}><Plus size={13} /> Adicionar</button>
        <button className="btn small icon" title="Duplicar" onClick={duplicateSelected} disabled={!selection.objectIds.length}><Copy size={13} /></button>
        <button className="btn small icon" title="Excluir" onClick={deleteSelected} disabled={!selection.objectIds.length}><Trash2 size={13} /></button>
        <button className="btn small icon" title="Nova coleção" onClick={() => addCollection()}><FolderPlus size={13} /></button>
      </div>

      {showAdd && (
        <Modal title="Adicionar ao projeto" onClose={() => setShowAdd(false)} wide>
          <div className="muted" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Boxes size={14} /> Objetos são adicionados na coleção ativa e começam sem transformações.
          </div>
          <div>
            <div className="muted" style={{ fontSize: 10, letterSpacing: '0.1em', textTransform: 'uppercase', marginBottom: 7 }}>Malhas paramétricas</div>
            <div className="option-cards" style={{ gridTemplateColumns: 'repeat(5, 1fr)' }}>
              {Object.keys(PRIMITIVE_LABELS).map((kind) => (
                <button key={kind} className="option-card" onClick={() => { addPrimitive(kind); setShowAdd(false); }}>
                  <b>{PRIMITIVE_LABELS[kind]}</b><span>malha</span>
                </button>
              ))}
            </div>
          </div>
          <div>
            <div className="muted" style={{ fontSize: 10, letterSpacing: '0.1em', textTransform: 'uppercase', marginBottom: 7 }}>Cena e personagem</div>
            <div className="option-cards" style={{ gridTemplateColumns: 'repeat(4, 1fr)' }}>
              <button className="option-card" onClick={() => { addLight('point'); setShowAdd(false); }}><b>Luz pontual</b><span>iluminação</span></button>
              <button className="option-card" onClick={() => { addLight('directional'); setShowAdd(false); }}><b>Luz direcional</b><span>sol</span></button>
              <button className="option-card" onClick={() => { addLight('spot'); setShowAdd(false); }}><b>Spot</b><span>foco</span></button>
              <button className="option-card" onClick={() => { addCamera(); setShowAdd(false); }}><b>Câmera</b><span>cinematográfica</span></button>
              <button className="option-card" onClick={() => { addArmature(); setShowAdd(false); }}><b>Esqueleto</b><span>52 ossos</span></button>
              <button className="option-card" onClick={() => { addCharacter(); setShowAdd(false); }}><b>Personagem base</b><span>malha + rig</span></button>
              <button className="option-card" onClick={() => { addEmpty(); setShowAdd(false); }}><b>Vazio</b><span>controle</span></button>
              <button className="option-card" onClick={() => { addParticles(); setShowAdd(false); }}><b>Partículas</b><span>simulação</span></button>
              <button className="option-card" onClick={() => { addCloth(); setShowAdd(false); }}><b>Tecido</b><span>verlet</span></button>
              <button className="option-card" onClick={() => { addHair(); setShowAdd(false); }}><b>Cabelo</b><span>fios</span></button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
