import { useEffect, useMemo, useRef, useState } from 'react';
import { loadAssets, CATALOG, QA } from './game/assets';
import { Game, Hud } from './game/engine';
import { XrayEvent } from './game/gore';
import audit from './data/auditSummary.json';

const CATS = ['LOCOMOCAO', 'COMBATE', 'DEFESA', 'REACOES', 'CINEMATICA'] as const;
const CAT_LABEL: Record<string, string> = {
  LOCOMOCAO: 'Locomoção', COMBATE: 'Combate', DEFESA: 'Defesa',
  REACOES: 'Reações', CINEMATICA: 'Cinemática', OUTROS: 'Outros',
};

function Bar({ v, color, h = 'h-2.5' }: { v: number; color: string; h?: string }) {
  return (
    <div className={`w-full ${h} overflow-hidden rounded-sm bg-black/65 ring-1 ring-white/10`}>
      <div className="h-full transition-[width] duration-75" style={{ width: `${Math.max(0, Math.min(1, v)) * 100}%`, background: color }} />
    </div>
  );
}

/** Pure 3D X-Ray Minimalist Title (ZERO 2D radiograph images — full 3D skeleton & organs render live inside the opponent!) */
function XrayOverlay({ ev }: { ev: XrayEvent }) {
  const prog = 1 - Math.max(0, ev.timer / ev.duration);
  const opacity = prog < 0.08 ? prog / 0.08 : (prog > 0.78 ? (1 - prog) / 0.22 : 1);
  return (
    <div className="pointer-events-none fixed inset-0 z-20 overflow-hidden" style={{ opacity }}>
      <div className="absolute bottom-16 right-8 md:right-14 text-right drop-shadow-[0_2px_14px_rgba(0,0,0,0.95)]">
        <div className="flex items-center justify-end gap-2">
          {ev.dismembered && (
            <span className="rounded-sm bg-red-700/90 px-2 py-0.5 text-[10px] font-black tracking-[0.22em] text-white shadow-[0_0_16px_rgba(220,20,40,0.85)]">
              DESMEMBRADO
            </span>
          )}
          <span className="text-[10px] font-bold tracking-[0.28em] text-cyan-300/90">RAIO-X 3D</span>
        </div>
        <div className="mt-1 text-lg md:text-xl font-black tracking-[0.14em] text-red-100">{ev.title}</div>
        <div className="text-xs tracking-wide text-cyan-100/80">{ev.subtitle}</div>
      </div>
    </div>
  );
}

function AuditPanel({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<'resumo' | 'catalogo' | 'rigs' | 'pendencias'>('resumo');
  const a: any = audit;
  const clips = useMemo(() => Object.values(CATALOG) as any[], []);
  const byCat = useMemo(() => {
    const m: Record<string, any[]> = {};
    clips.forEach((c) => (m[c.cat] ??= []).push(c));
    return m;
  }, [clips]);
  const stat = (k: string, v: string | number, sub?: string) => (
    <div className="rounded-lg border border-white/10 bg-white/5 p-3">
      <div className="text-[11px] uppercase tracking-wider text-white/50">{k}</div>
      <div className="text-2xl font-semibold text-amber-200">{v}</div>
      {sub && <div className="text-[11px] text-white/45">{sub}</div>}
    </div>
  );
  return (
    <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm" onMouseDown={(e) => e.stopPropagation()}>
      <div className="flex h-[86vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-amber-200/20 bg-[#0b0e16]/95 text-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-3">
          <div>
            <div className="text-lg font-semibold tracking-wide text-amber-200">Catálogo & Auditoria — Ronin Sombrio</div>
            <div className="text-xs text-white/50">Katana (1.23m) · Lança Yari 3D · FreeflowCombat · Guerreiro FBX · Gore/Raio-X</div>
          </div>
          <button onClick={onClose} className="rounded-md border border-white/15 px-3 py-1 text-sm hover:bg-white/10">Fechar (F1)</button>
        </div>
        <div className="flex gap-1 border-b border-white/10 px-4 pt-2 text-sm">
          {(['resumo', 'catalogo', 'rigs', 'pendencias'] as const).map((t) => (
            <button key={t} onClick={() => setTab(t)} className={`rounded-t-md px-4 py-2 capitalize ${tab === t ? 'bg-white/10 text-amber-200' : 'text-white/60 hover:text-white'}`}>
              {t === 'catalogo' ? `Catálogo integrado (${clips.length})` : t === 'pendencias' ? 'Notas técnicas' : t}
            </button>
          ))}
        </div>
        <div className="flex-1 overflow-auto p-5 text-sm">
          {tab === 'resumo' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                {stat('Clips integrados', clips.length, 'Katana + Freeflow + Lança UE5')}
                {stat('Personagens 3D', 2, 'Ronin + Guerreiro FBX otimizado')}
                {stat('Armas 3D', 2, 'Katana 1.23m + Lança Yari 2.31m')}
                {stat('Raio-X Anatômico', 5, 'Crânio, Tronco/Órgãos, Braço, Perna, Pé')}
              </div>
              <div className="rounded-lg border border-emerald-400/20 bg-emerald-400/5 p-3 text-xs text-emerald-100/80">
                <div className="mb-1 font-semibold text-emerald-200">Upgrades integrados</div>
                Katana realinhada na palma da mão direita com fio cortante voltado à direção real do golpe e escala ampliada (1,23 m); Lança Yari otimizada (3.232 tris, 25 KB) com retarget UE5→núcleo (dobra spine_04/05 e neck_02); Guerreiro FBX otimizado (44k tris); terreno de lama fluida com texturas PBR reais e chuva dinâmica; floresta com 56 árvores únicas, grama animada e tochas nos troncos; física de roupas no vertex shader; desmembramento 3D real com órgãos internos pulsantes e camadas de carne.
              </div>
            </div>
          )}
          {tab === 'catalogo' && (
            <div className="space-y-5">
              {[...CATS].map((cat) => (
                <div key={cat}>
                  <div className="mb-1 font-semibold text-amber-200">
                    {CAT_LABEL[cat]} <span className="text-white/40">({byCat[cat]?.length ?? 0})</span>
                  </div>
                  <div className="grid grid-cols-1 gap-1 md:grid-cols-2">
                    {(byCat[cat] ?? []).map((c: any) => (
                      <div key={c.id} className="flex items-center justify-between rounded border border-white/5 bg-white/[0.04] px-2 py-1 text-xs">
                        <span className="truncate pr-2">
                          <b className="text-white/90">{c.id}</b> <span className="text-white/40">{c.sub} · {c.pack ?? 'katana'}</span>
                        </span>
                        <span className="shrink-0 text-white/55">
                          {c.dur}s · {c.n}f{c.rm ? ` · RM ${c.rmDist?.toFixed(1) ?? ''}m` : ''}{c.swings?.length ? ` · ⚔${c.swings.length}` : ''}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
          {tab === 'rigs' && (
            <div className="space-y-2 text-xs text-white/75">
              {a.rigs.map((r: any) => (
                <div key={r.id} className="rounded border border-white/10 bg-white/5 p-3">
                  <div className="text-sm text-amber-200">{r.family} · {r.bones} ossos · {r.clips} clips</div>
                  <div className="text-white/50">armas: {r.weaponBones.join(', ') || '—'} · dobra de coluna UE5: {String(r.needsSpineFold)}</div>
                </div>
              ))}
            </div>
          )}
          {tab === 'pendencias' && (
            <div className="space-y-3 text-xs text-white/75">
              <div className="rounded border border-white/10 bg-white/5 p-3">
                <b className="text-amber-200">Texturas PBR do Cenário:</b> Lama molhada (`muddy_tracks`), casca de árvore (`tree_bark_03`) e céu noturno enluarado (`rogland_moonlit_night` 8K→2K) obtidos sob licença CC0 (Poly Haven) para reflexo real do luar na lama e aço. Ground offset = {(-(QA.groundAnkleY - 0.1504)).toFixed(3)} m.
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function App() {
  const host = useRef<HTMLDivElement>(null);
  const [hud, setHud] = useState<Hud | null>(null);
  const [load, setLoad] = useState({ p: 0, m: 'Iniciando…' });
  const [err, setErr] = useState('');
  const [panel, setPanel] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [showPerf, setShowPerf] = useState(false);
  const gameRef = useRef<Game | null>(null);

  useEffect(() => {
    let game: Game | null = null;
    let dead = false;
    loadAssets((p, m) => setLoad({ p, m }))
      .then((A) => {
        if (dead || !host.current) return;
        game = new Game(host.current, A);
        game.onHud = setHud;
        gameRef.current = game;
        (window as any).__game = game;
        setLoad({ p: 1, m: 'Pronto' });
      })
      .catch((e) => {
        console.error(e);
        setErr(String(e?.message ?? e));
      });
    const k = (e: KeyboardEvent) => {
      if (e.key === 'F1') {
        e.preventDefault();
        setPanel((v) => {
          if (!v && document.pointerLockElement) document.exitPointerLock();
          return !v;
        });
      }
      if (e.key === 'F3') { e.preventDefault(); setShowPerf((v) => !v); }
      if (e.key.toLowerCase() === 'h' && !e.repeat) setShowHelp((v) => !v);
    };
    window.addEventListener('keydown', k);
    return () => { dead = true; window.removeEventListener('keydown', k); game?.dispose(); };
  }, []);

  const ready = !!hud;
  return (
    <div className="relative h-screen w-screen select-none overflow-hidden bg-[#050810] font-sans text-white">
      <div ref={host} className="absolute inset-0" />

      {!ready && (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-4 bg-[#050810]">
          <div className="text-3xl font-semibold tracking-[0.35em] text-amber-200">RONIN SOMBRIO</div>
          <div className="text-xs uppercase tracking-[0.25em] text-red-400/80">Edição Cinematográfica · Gore & Raio-X</div>
          <div className="text-sm text-white/55">{err ? 'Erro: ' + err : load.m}</div>
          <div className="w-80"><Bar v={load.p} color="linear-gradient(90deg,#991b1b,#f59e0b)" /></div>
        </div>
      )}

      {hud && (
        <>
          {/* Permanent sleek Cinema Black Letterbox Borders (bordas pretas) — deepens dramatically on Cutscenes & X-Ray! */}
          <div className="pointer-events-none fixed inset-0 z-10">
            <div
              className="absolute inset-x-0 top-0 bg-black transition-[height] duration-300 ease-out"
              style={{ height: hud.inCutscene ? '54px' : '22px', boxShadow: '0 8px 24px rgba(0,0,0,0.85)' }}
            />
            <div
              className="absolute inset-x-0 bottom-0 bg-black transition-[height] duration-300 ease-out"
              style={{ height: hud.inCutscene ? '58px' : '24px', boxShadow: '0 -8px 24px rgba(0,0,0,0.85)' }}
            />
          </div>

          {/* Anatomical X-Ray Overlay on Brutal Critical / Dismemberment */}
          {hud.xray && <XrayOverlay ev={hud.xray} />}

          {/* 3D-Tracked Samurai Vital-Point Lock-On Reticle (E cravar mira · Scroll / Z trocar ponto vital!) */}
          {hud.lockMarker && !hud.inCutscene && (
            <div
              className="pointer-events-none fixed z-20 -translate-x-1/2 -translate-y-1/2 transition-[left,top] duration-75"
              style={{ left: `${hud.lockMarker.x}%`, top: `${hud.lockMarker.y}%` }}
            >
              <div className="relative flex items-center justify-center">
                <div className="h-7 w-7 rotate-45 rounded-[2px] border-2 border-red-500/95 shadow-[0_0_16px_rgba(239,68,68,0.95)] animate-pulse" />
                <div className="absolute h-2 w-2 rotate-45 bg-amber-300 shadow-[0_0_8px_rgba(252,211,77,1)]" />
                <div className="absolute left-6 top-1/2 -translate-y-1/2 whitespace-nowrap rounded border border-red-500/45 bg-black/75 px-2 py-0.5 backdrop-blur-sm">
                  <div className="text-[10px] font-black tracking-[0.14em] text-red-200">
                    ◆ {hud.lockMarker.label}
                  </div>
                  <div className="text-[8px] tracking-wider text-amber-200/70">
                    Scroll / Z ponto vital · E soltar
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Minimalist AAA Top-Left HUD: clean HP/Posture + compact 1/2/3/4 selector */}
          <div className="pointer-events-none absolute left-4 top-7 z-20 w-56 md:w-64 space-y-1">
            <div className="flex items-baseline justify-between text-[11px]">
              <span className="font-bold tracking-[0.18em] text-amber-200/95">
                {hud.modelType === 'mannequin' ? 'MANEQUIM' : (hud.modelType === 'warrior' ? 'GUERREIRO' : 'RONIN')}
              </span>
              <span className="text-[10px] text-white/55">
                Onda <b className="text-white/85">{hud.wave}</b> · <b className="text-red-300">{hud.kills}</b>
                {hud.forceCrit && <span className="ml-1.5 rounded bg-red-600/85 px-1 py-0.5 text-[9px] font-bold text-white">X</span>}
              </span>
            </div>
            <Bar v={hud.hp} color="linear-gradient(90deg,#7f1d1d,#dc2626)" h="h-2" />
            <Bar v={hud.posture} color="linear-gradient(90deg,#0e7490,#67e8f9)" h="h-1" />
            {!hud.inCutscene && (
              <div className="pointer-events-auto flex flex-wrap gap-1 pt-1" onMouseDown={(e) => e.stopPropagation()}>
                <button
                  onClick={() => gameRef.current?.equipLoadout('ronin_katana')}
                  className={`rounded border px-1.5 py-0.5 text-[9px] font-semibold transition ${hud.modelType === 'ronin' && hud.bladeId === 'custom' ? 'border-amber-300/70 bg-amber-500/25 text-amber-100' : 'border-white/10 bg-black/45 text-white/55 hover:bg-black/75'}`}
                >
                  1 Katana
                </button>
                <button
                  onClick={() => gameRef.current?.equipLoadout('ronin_enten')}
                  className={`rounded border px-1.5 py-0.5 text-[9px] font-semibold transition ${hud.modelType === 'ronin' && hud.bladeId !== 'custom' ? 'border-amber-300/70 bg-amber-500/25 text-amber-100' : 'border-white/10 bg-black/45 text-white/55 hover:bg-black/75'}`}
                >
                  2 {hud.bladeId !== 'custom' ? hud.bladeLabel : 'Enten'}
                </button>
                <button
                  onClick={() => gameRef.current?.equipLoadout('warrior_katana')}
                  className={`rounded border px-1.5 py-0.5 text-[9px] font-semibold transition ${hud.modelType === 'warrior' ? 'border-red-400/70 bg-red-600/25 text-red-100' : 'border-white/10 bg-black/45 text-white/55 hover:bg-black/75'}`}
                >
                  3 Guerreiro
                </button>
                <button
                  onClick={() => gameRef.current?.equipLoadout('mannequin_katana')}
                  className={`rounded border px-1.5 py-0.5 text-[9px] font-semibold transition ${hud.modelType === 'mannequin' ? 'border-cyan-300/80 bg-cyan-500/25 text-cyan-100' : 'border-white/10 bg-black/45 text-white/55 hover:bg-black/75'}`}
                >
                  4 Manequim
                </button>
              </div>
            )}
          </div>

          {/* Minimalist Top-Right Enemy Bars (no text clutter!) */}
          {!hud.inCutscene && (
            <div className="pointer-events-none absolute right-4 top-7 z-20 w-48 space-y-1.5">
              {hud.enemies.map((e, i) => (
                <div key={i} className="space-y-0.5">
                  <div className="flex justify-between text-[10px] text-white/75 drop-shadow">
                    <span className="truncate">{e.name}</span>
                    {e.bleeding && <span className="text-red-400">●</span>}
                  </div>
                  <Bar v={e.hp} color="linear-gradient(90deg,#7f1d1d,#ef4444)" h="h-1.5" />
                  <Bar v={e.posture} color="linear-gradient(90deg,#155e75,#a5f3fc)" h="h-[3px]" />
                </div>
              ))}
            </div>
          )}

          {/* Contextual Action Prompt ONLY when needed */}
          {hud.prompt && !hud.inCutscene && (
            <div className="pointer-events-none absolute bottom-12 left-1/2 z-20 -translate-x-1/2 whitespace-nowrap rounded-full border border-amber-200/30 bg-black/65 px-4 py-1 text-[11px] font-medium tracking-wider text-amber-100 backdrop-blur-sm">
              {hud.prompt}
            </div>
          )}

          {/* Ultra-minimal Controls Toggle Pill Bottom-Right (clean HUD by default -> click or press H!) */}
          {!hud.inCutscene && (
            <div className="absolute bottom-8 right-4 z-20 flex flex-col items-end gap-1.5" onMouseDown={(e) => e.stopPropagation()}>
              {showHelp && (
                <div className="pointer-events-none max-w-xs rounded-lg border border-white/10 bg-black/75 p-2.5 text-[10px] leading-relaxed text-white/75 backdrop-blur-md">
                  <b className="text-amber-200">Clique</b> 360° · <b className="text-amber-200">WASD</b> mover · <b className="text-amber-200">2x W</b> correr · <b className="text-amber-200">Espaço</b> pular · <b className="text-amber-200">Shift</b> dash<br />
                  <b className="text-amber-200">J/Esq</b> combos · <b className="text-amber-200">K</b> pesado · <b className="text-amber-200">L/Dir</b> parry · <b className="text-amber-200">E</b> cravar mira / executar · <b className="text-amber-200">Scroll/Z</b> ponto vital<br />
                  <b className="text-amber-200">1-4</b> personagem · <b className="text-amber-200">Q</b> trocar lâmina · <b className="text-amber-200">T</b> Sol/Chuva · <b className="text-red-300">X</b> Raio-X · <b className="text-amber-200">F1</b> catálogo · <b className="text-amber-200">F3</b> FPS
                </div>
              )}
              <button
                onClick={() => setShowHelp((x) => !x)}
                className="rounded border border-white/15 bg-black/45 px-2 py-0.5 text-[10px] text-white/55 hover:bg-black/75 hover:text-white/90"
              >
                {showHelp ? 'Fechar [H]' : '? [H]'}
              </button>
            </div>
          )}

          {/* Performance Telemetry ONLY when toggled with F3 (clean screen by default!) */}
          {showPerf && (
            <div className="pointer-events-none absolute left-1/2 top-7 z-20 -translate-x-1/2 rounded bg-black/65 px-2.5 py-0.5 text-[10px] text-white/75">
              {hud.fps.toFixed(0)} fps · {(hud.tris / 1000).toFixed(0)}k tris · {hud.calls} calls · {hud.clip}
            </div>
          )}

          {hud.dead && (
            <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/60 backdrop-blur-[2px]">
              <div className="text-center">
                <div className="text-5xl font-bold tracking-[0.25em] text-red-400">DERROTADO</div>
                <div className="mt-2 text-sm text-white/70">Pressione R para recomeçar na floresta</div>
              </div>
            </div>
          )}
        </>
      )}

      {panel && <AuditPanel onClose={() => setPanel(false)} />}
    </div>
  );
}
