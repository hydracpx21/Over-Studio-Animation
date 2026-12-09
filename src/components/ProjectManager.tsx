import { useEffect, useRef, useState } from 'react';
import {
  Copy, Download, FolderOpen, HardDrive, Pencil, Plus, Search, Trash2, Upload, X,
  AlertTriangle, Film, Box, Check, Layers,
} from 'lucide-react';
import type { ProjectMeta, RenderSettings } from '../types';
import { createEmptyProject, formatTime } from '../lib/utils';
import {
  chooseStorageFolder, deleteProject, duplicateProject, exportProjectFile, getStorageFolderName,
  importProjectFile, listProjects, loadProject, placeholderThumbnail, saveProject, supportsFolderPicker,
  syncFolderProjects,
} from '../storage/projectStorage';
import { useStudio } from '../store/studioStore';
import { Brand } from './ui/Brand';
import { Modal, TextField, Toast, useToast } from './ui/controls';

const PRESETS = [
  { label: 'Full HD', width: 1920, height: 1080 },
  { label: 'HD', width: 1280, height: 720 },
  { label: 'Vertical', width: 1080, height: 1920 },
  { label: 'Quadrada', width: 1080, height: 1080 },
];

export function ProjectManager() {
  const openProject = useStudio((s) => s.openProject);
  const [projects, setProjects] = useState<ProjectMeta[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<'recent' | 'name'>('recent');
  const [showNew, setShowNew] = useState(false);
  const [confirmDel, setConfirmDel] = useState<ProjectMeta | null>(null);
  const [renaming, setRenaming] = useState<ProjectMeta | null>(null);
  const [renameText, setRenameText] = useState('');
  const [folder, setFolder] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [preset, setPreset] = useState(0);
  const [fps, setFps] = useState(30);
  const [frameEnd, setFrameEnd] = useState(120);
  const fileRef = useRef<HTMLInputElement>(null);
  const { message, show } = useToast();

  const refresh = async () => {
    const list = await listProjects();
    setProjects(list);
    setLoading(false);
  };

  useEffect(() => {
    (async () => {
      await refresh();
      const f = await getStorageFolderName();
      setFolder(f);
      if (f) {
        try { await syncFolderProjects(); await refresh(); } catch { /* ignore */ }
      }
    })();
  }, []);

  useEffect(() => {
    if (showNew) {
      setName(`Projeto ${String(projects.length + 1).padStart(2, '0')}`);
      setPreset(0);
      setFps(30);
      setFrameEnd(120);
    }
  }, [showNew, projects.length]);

  const open = async (id: string) => {
    setBusy(id);
    const project = await loadProject(id);
    setBusy(null);
    if (project) openProject(project);
    else show('Não foi possível abrir o projeto.');
  };

  const create = async () => {
    const settings: Partial<RenderSettings> = {
      width: PRESETS[preset].width,
      height: PRESETS[preset].height,
      fps,
      frameStart: 0,
      frameEnd,
    };
    const project = createEmptyProject(name.trim() || 'Projeto sem nome', settings);
    await saveProject(project, placeholderThumbnail(project.name));
    setShowNew(false);
    openProject(project);
  };

  const chooseFolder = async () => {
    try {
      const f = await chooseStorageFolder();
      setFolder(f);
      await syncFolderProjects();
      await refresh();
      show(`Pasta de armazenamento: ${f}`);
    } catch (e: any) {
      show(e?.message ?? 'Não foi possível selecionar a pasta.');
    }
  };

  const remove = async () => {
    if (!confirmDel) return;
    await deleteProject(confirmDel.id);
    setConfirmDel(null);
    await refresh();
    show('Projeto excluído.');
  };

  const duplicate = async (meta: ProjectMeta) => {
    setBusy(meta.id);
    await duplicateProject(meta.id);
    await refresh();
    setBusy(null);
    show('Projeto duplicado.');
  };

  const doExport = async (meta: ProjectMeta) => {
    const p = await loadProject(meta.id);
    if (p) exportProjectFile(p);
  };

  const doRename = async () => {
    if (!renaming) return;
    const p = await loadProject(renaming.id);
    if (p) {
      p.name = renameText.trim() || p.name;
      await saveProject(p, renaming.thumbnail);
      await refresh();
    }
    setRenaming(null);
  };

  const onImport = async (file: File | null) => {
    if (!file) return;
    try {
      await importProjectFile(file);
      await refresh();
      show('Projeto importado.');
    } catch {
      show('Arquivo inválido.');
    }
    if (fileRef.current) fileRef.current.value = '';
  };

  const visible = projects
    .filter((p) => p.name.toLowerCase().includes(search.toLowerCase()))
    .sort((a, b) => (sort === 'name' ? a.name.localeCompare(b.name) : b.updatedAt - a.updatedAt));

  return (
    <div className="pm">
      <div className="pm-top">
        <Brand />
        <span className="badge" style={{ marginLeft: 4 }}>Project Manager</span>
        <span className="spacer" style={{ flex: 1 }} />
        <div className="pm-storage">
          <HardDrive size={13} />
          {folder ? <span>Pasta: <b>{folder}</b></span> : <span>Armazenamento: <b>navegador</b></span>}
          <button className="btn tiny" onClick={chooseFolder} disabled={!supportsFolderPicker()}>
            {folder ? 'Alterar' : 'Selecionar pasta'}
          </button>
        </div>
        <input ref={fileRef} type="file" accept=".json,.over.json,application/json" hidden
          onChange={(e) => onImport(e.target.files?.[0] ?? null)} />
        <button className="btn" onClick={() => fileRef.current?.click()}><Upload size={14} /> Importar</button>
        <button className="btn primary" onClick={() => setShowNew(true)}><Plus size={14} /> Novo projeto</button>
      </div>

      <div className="pm-body">
        <div className="pm-hero">
          <div>
            <h1>Projetos</h1>
            <p>
              Criação, edição e animação 3D profissional. Cada projeto começa vazio e é armazenado
              como arquivo real quando uma pasta é selecionada.
            </p>
          </div>
          <div className="pm-actions">
            <div className="pm-search" style={{ position: 'relative' }}>
              <Search size={13} style={{ position: 'absolute', left: 9, top: 9, color: 'var(--dim)' }} />
              <input className="input" style={{ paddingLeft: 28 }} placeholder="Buscar projeto…"
                value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <select className="select" style={{ width: 130 }} value={sort} onChange={(e) => setSort(e.target.value as any)}>
              <option value="recent">Recentes</option>
              <option value="name">Nome</option>
            </select>
          </div>
        </div>

        {loading ? (
          <div className="pm-empty"><div className="loading-bar" style={{ maxWidth: 260, margin: '0 auto' }} /></div>
        ) : (
          <div className="pm-grid">
            {visible.map((p) => (
              <div className="pm-card" key={p.id} onClick={() => open(p.id)}>
                <div className="pm-thumb">
                  <img src={p.thumbnail || placeholderThumbnail(p.name)} alt="" />
                  <div className="overlay" onClick={(e) => e.stopPropagation()}>
                    <button className="btn small primary" onClick={() => open(p.id)}>
                      {busy === p.id ? 'Abrindo…' : 'Abrir'}
                    </button>
                    <button className="btn small icon" title="Duplicar" onClick={() => duplicate(p)}><Copy size={13} /></button>
                    <button className="btn small icon" title="Exportar .over.json" onClick={() => doExport(p)}><Download size={13} /></button>
                    <button className="btn small icon" title="Renomear" onClick={() => { setRenaming(p); setRenameText(p.name); }}><Pencil size={13} /></button>
                    <button className="btn small icon danger" title="Excluir" onClick={() => setConfirmDel(p)}><Trash2 size={13} /></button>
                  </div>
                </div>
                <div className="pm-info">
                  <div className="name">{p.name}</div>
                  <div className="meta">
                    <span><Box size={10} /> {p.objectCount} obj</span>
                    <span>{formatTime(p.updatedAt)}</span>
                  </div>
                  <div style={{ marginTop: 7, display: 'flex', gap: 5 }}>
                    <span className={`badge${p.storage === 'folder' ? ' accent' : ''}`}>
                      {p.storage === 'folder' ? <><HardDrive size={9} /> arquivo</> : <><Layers size={9} /> local</>}
                    </span>
                  </div>
                </div>
              </div>
            ))}
            <button className="pm-new" onClick={() => setShowNew(true)}>
              <div className="plus"><Plus size={18} /></div>
              <b style={{ fontSize: 12, fontWeight: 600 }}>Novo projeto</b>
              <span style={{ fontSize: 10.5 }}>Cena 3D vazia</span>
            </button>
          </div>
        )}

        {!loading && projects.length === 0 && (
          <div className="pm-empty">
            <h3>Nenhum projeto encontrado</h3>
            <p>Crie um projeto vazio para começar a modelar, animar e renderizar.</p>
          </div>
        )}
      </div>

      {showNew && (
        <Modal
          title="Novo projeto"
          onClose={() => setShowNew(false)}
          footer={<>
            <button className="btn ghost" onClick={() => setShowNew(false)}>Cancelar</button>
            <button className="btn primary" onClick={create} disabled={!name.trim()}>Criar projeto</button>
          </>}
        >
          <label className="field"><span>Nome do projeto</span>
            <TextField value={name} onChange={setName} autoFocus onEnter={create} />
          </label>
          <div className="field col">
            <span className="muted">Resolução de renderização</span>
            <div className="option-cards">
              {PRESETS.map((p, i) => (
                <button key={p.label} className={`option-card${preset === i ? ' active' : ''}`} onClick={() => setPreset(i)}>
                  <b>{p.label}</b><span>{p.width} × {p.height}</span>
                </button>
              ))}
            </div>
          </div>
          <div className="form-grid">
            <label className="field col"><span className="muted">Taxa de quadros</span>
              <select className="select" value={fps} onChange={(e) => setFps(Number(e.target.value))}>
                <option value={24}>24 fps · cinema</option>
                <option value={25}>25 fps · PAL</option>
                <option value={30}>30 fps</option>
                <option value={60}>60 fps</option>
              </select>
            </label>
            <label className="field col"><span className="muted">Fim da animação</span>
              <input className="num" type="number" min={1} max={10000} value={frameEnd}
                onChange={(e) => setFrameEnd(Math.max(1, Number(e.target.value)))} />
            </label>
          </div>
          <div className="pm-storage" style={{ background: '#0b0f16' }}>
            <FolderOpen size={13} />
            <span>Destino: <b>{folder ?? 'armazenamento do navegador'}</b></span>
            {!folder && supportsFolderPicker() && (
              <button className="btn tiny" onClick={chooseFolder}>Selecionar pasta</button>
            )}
          </div>
          <div className="muted" style={{ display: 'flex', gap: 7, alignItems: 'flex-start', lineHeight: 1.5 }}>
            <Film size={14} style={{ flex: 'none', marginTop: 1 }} />
            O projeto será criado sem objetos, personagens ou cenários. Todas as ferramentas
            de modelagem, animação, materiais e renderização ficam disponíveis no estúdio.
          </div>
        </Modal>
      )}

      {confirmDel && (
        <Modal
          title="Excluir projeto"
          onClose={() => setConfirmDel(null)}
          footer={<>
            <button className="btn ghost" onClick={() => setConfirmDel(null)}>Cancelar</button>
            <button className="btn danger" onClick={remove}><Trash2 size={14} /> Excluir definitivamente</button>
          </>}
        >
          <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
            <AlertTriangle size={18} color="var(--warn)" style={{ flex: 'none', marginTop: 1 }} />
            <div>
              <b>{confirmDel.name}</b>
              <p className="muted" style={{ lineHeight: 1.6 }}>
                O projeto será removido do armazenamento e o arquivo correspondente na pasta
                selecionada também será apagado. Esta ação não pode ser desfeita.
              </p>
            </div>
          </div>
        </Modal>
      )}

      {renaming && (
        <Modal
          title="Renomear projeto"
          onClose={() => setRenaming(null)}
          footer={<>
            <button className="btn ghost" onClick={() => setRenaming(null)}>Cancelar</button>
            <button className="btn primary" onClick={doRename}><Check size={14} /> Salvar</button>
          </>}
        >
          <label className="field"><span>Nome</span>
            <TextField value={renameText} onChange={setRenameText} autoFocus onEnter={doRename} />
          </label>
        </Modal>
      )}
      <Toast message={message} />
    </div>
  );
}
