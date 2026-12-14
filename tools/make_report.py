import json, re, collections, os, sys
sys.path.insert(0, os.path.dirname(__file__))
from rig import BONES
A = json.load(open('/tmp/audit.json')); rows = A['rows']
cat_path = json.load(open('/tmp/work/catalog_partial.json'))
os.makedirs('docs', exist_ok=True); os.makedirs('src/data', exist_ok=True)

def pack(r):
    f = r['file']
    if f.startswith('FreeflowCombat'): return 'Freeflow (desarmado)'
    if 'Spear' in f.split('/')[0]: return 'Lança (Spear_Anims)'
    if 'Mannequins' in f: return 'Poses corretivas Manny/Quinn'
    if '/Sword_Animations/Animations/Sequence1' in f: return 'Katana Sword_Animations/Sequence1'
    if '/Sword_Animations/Animations/Sequence2' in f: return 'Katana Sword_Animations/Sequence2'
    if '/Katana_Animations/Animations/Sequence2' in f: return 'Katana_Animations/Sequence2'
    if '/Katana_Animations/Animations/Sequence/' in f: return 'Katana_Animations/Sequence'
    return 'Outros'
def classify(r):
    n = r['file'].lower()
    rules = [('REACOES', 'morte', r'death|dead'), ('REACOES', 'levantar', r'get_?up|standup'), ('REACOES', 'cair', r'knock|falling|air_large_to_floor|to_floor_(loop|end)'),
             ('CINEMATICA', 'execucao', r'execution|finisher|takedown|target_0'), ('CINEMATICA', 'sacar_guardar', r'idle_to_idle|idle_combat_to|idle_combat_to_idle|draw|sheath'),
             ('REACOES', 'receber_golpe', r'/hit|hitreact|reaction'), ('DEFESA', 'contra_ataque', r'counter'), ('DEFESA', 'bloqueio_parry', r'parry|block'),
             ('DEFESA', 'esquiva', r'dodge|roll'), ('COMBATE', 'ataque_pesado', r'power|ultimate|heavy|skill|buff'), ('COMBATE', 'combo', r'combo'),
             ('COMBATE', 'ataque', r'attack|strike|lunge|punch'), ('LOCOMOCAO', 'parada/arranque', r'_(start|stop)_'), ('LOCOMOCAO', 'mudanca_direcao', r'turn'),
             ('LOCOMOCAO', 'corrida', r'/run|run_'), ('LOCOMOCAO', 'caminhada', r'walk'), ('LOCOMOCAO', 'idle', r'idle'), ('LOCOMOCAO', 'salto', r'jump'),
             ('LOCOMOCAO', 'pose', r'poses|mannequins'), ('OUTROS', 'utilitario', r'drink|potion|throw')]
    for c, s, rx in rules:
        if re.search(rx, n): return c, s
    return 'OUTROS', 'nao_classificado'
core = set(BONES)
skels = {s['sig']: s for s in A['skeletons']}
for r in rows:
    r['pack'] = pack(r); r['cat'], r['sub'] = classify(r)
    b = set(skels[r['bonesig']]['bones']); r['coreCompat'] = core <= b
    r['ue5rig'] = 'spine_04' in b or 'spine_05' in b
    r['isRM'] = bool(re.search(r'_rm_|_rm\.|/\d+_.*_rm/', r['file'].lower())) or r['file'].lower().endswith('_rm_seq.ueanim')
bypack = collections.defaultdict(lambda: collections.Counter())
for r in rows: bypack[r['pack']]['clips'] += 1
cats = collections.Counter(r['cat'] for r in rows); subs = collections.Counter((r['cat'], r['sub']) for r in rows)
rigs = []
for sig, s in skels.items():
    cnt = s['count']; b = set(s['bones']); fam = 'UE5 Manny/Quinn (165 ossos)' if ('spine_05' in b) else 'UE4 Mannequin'
    extra = sorted(x for x in b if x.lower().startswith(('weapon', 'sword', 'katana_', 'interaction')))
    rigs.append(dict(id=sig, bones=s['nbones'], clips=cnt, family=fam, example=s['example'], weaponBones=extra, coreCompatible=core <= b, needsSpineFold=('spine_05' in b)))
integrated = set(e['file'] for e in cat_path.values())
for r in rows: r['integrated'] = r['name'] + '_Seq' in integrated or r['name'] in integrated or (r['name'] + '.ueanim') in integrated
# note: Sequence1 names carry the _Seq suffix as file name, ueanim 'name' has it too
S = dict(
    filesTotal=2870, ueanimFiles=len(rows), parseErrors=len(A['errors']), fbxFiles=2, texturePng=15, referenceImages=3,
    modelsFound=3, modelNotes=[
        'ESPADASHIM.fbx: 19 malhas estaticas (986.142 triangulos), SEM esqueleto, SEM skin, SEM animacao -> auto-rig necessario',
        'Katana.fbx: 2 malhas (katana 880 tris + bainha 192 tris), estaticas, 8 texturas PBR',
    ],
    rigsDistinctTrackSets=len(skels), rigFamilies=2, rigs=rigs,
    clipsTotal=len(rows), clipsWithRootMotionInPlace=sum(1 for r in rows if r['isRM']), clipsAdditive=sum(1 for r in rows if r['additive']),
    clipsWithFingers=sum(1 for r in rows if r['fingers'] > 0), clipsWithWeaponBone=sum(1 for r in rows if r['weapon_bones']),
    clipsWithRootMotionData=sum(1 for r in rows if r['rootmotion'] and r['rootmotion']['dist'] > 5),
    keyframesTotal=sum(r['keys'] for r in rows), totalSeconds=round(sum(r['duration'] for r in rows), 1),
    compatibleCoreRig=sum(1 for r in rows if r['coreCompat']), compatibleUE4=sum(1 for r in rows if r['coreCompat'] and not r['ue5rig']),
    needRetargetSpineFold=sum(1 for r in rows if r['coreCompat'] and r['ue5rig']),
    incompatible=[dict(pack='Poses corretivas Manny/Quinn', clips=sum(1 for r in rows if r['pack'].startswith('Poses')), reason='Sao pose-assets corretivos (3-16 frames) para o rig Manny/Quinn; usados apenas como referencia de pose de repouso/torcao no retarget.')],
    byPack={k: dict(v) for k, v in bypack.items()}, byCategory=dict(cats), bySub={f'{a}/{b}': c for (a, b), c in subs.items()},
    integratedClips=len(cat_path), retargeted=len(cat_path),
)
# rows not integrated: reasons by pack
reasons = {
    'Freeflow (desarmado)': 'Combate desarmado (socos/contra-golpes/finalizacoes) - incompatível com o arquétipo katana; mantido catalogado. Rig UE4 de 68 ossos compativel (retarget direto, pendente de integracao).',
    'Lança (Spear_Anims)': 'Rig UE5 de 165 ossos: retarget requer dobrar spine_04/05 e neck_02 (mapeamento ja especificado). Falta modelo 3D de lança (nao existe no repositorio) -> pendente.',
    'Katana_Animations/Sequence': 'Variante em rig com ossos Katana_weapon/sheath e reescalonada; duplica o conteudo funcional do Sequence1 (ja integrado) - nao duplicado.',
    'Katana Sword_Animations/Sequence2': 'Rig UE5 (163 ossos) com variacao do mesmo conjunto de combos; retarget requer dobra de coluna (spine_04/05). Duplica o conteudo ja integrado do Sequence1 - reservado para variacoes.',
    'Katana_Animations/Sequence2': 'Rig UE5 (163 ossos). Duplica Sequence1 com variacao de estilo; retarget requer dobra de coluna. Reservado para variacoes futuras.',
    'Katana Sword_Animations/Sequence1': 'Clips nao usados: variantes RM duplicadas, aereos/salto, giro, rolamento, stop/start direcionais (48 direcoes). Compativeis, nao integrados por escopo.',
    'Poses corretivas Manny/Quinn': 'Pose-assets de correcao (nao sao clipes de movimento).',
}
S['notIntegratedReasons'] = reasons
S['integratedByCategory'] = dict(collections.Counter(e['cat'] for e in cat_path.values()))
json.dump(S, open('src/data/auditSummary.json', 'w'), indent=1, ensure_ascii=False)
json.dump([{k: r[k] for k in ('file', 'pack', 'cat', 'sub', 'frames', 'fps', 'duration', 'tracks', 'keys', 'additive', 'fingers', 'coreCompat', 'ue5rig', 'integrated')} | {'rootMotionDist': (r['rootmotion'] or {}).get('dist', 0)} for r in rows], open('docs/animation_inventory.json', 'w'))
# catalog (centralised config) -- events etc.
catalog = {}
for cid, e in cat_path.items():
    catalog[cid] = {k: v for k, v in e.items() if k not in ('bones', 'pel', 'wp', 'rmP', 'rmQ')}
json.dump(catalog, open('src/data/animationCatalog.json', 'w'), indent=1)
md = ['# Relatório Final de Auditoria de Animações', '', f"- Arquivos no repositório: **{S['filesTotal']}** (2852 `.ueanim`, 2 `.fbx`, 15 texturas PNG, 1 imagem de referência)", f"- Arquivos de animação analisados: **{S['ueanimFiles']}** (erros de leitura: {S['parseErrors']})",
      f"- Modelos 3D encontrados: **3 malhas FBX** em 2 arquivos (ronin + katana + bainha); **nenhum com esqueleto/animação embutida**",
      f"- Rigs identificados: **{S['rigsDistinctTrackSets']}** conjuntos de ossos distintos em 2 famílias (UE4 Mannequin e UE5 Manny/Quinn)",
      f"- Animation Clips: **{S['clipsTotal']}** ({S['keyframesTotal']:,} keyframes, {S['totalSeconds']} s de movimento); com dedos: {S['clipsWithFingers']}; com osso de arma: {S['clipsWithWeaponBone']}; com root motion: {S['clipsWithRootMotionData']}",
      f"- Compatíveis com o rig-núcleo (53 ossos): **{S['compatibleCoreRig']}** ({S['compatibleUE4']} direto + {S['needRetargetSpineFold']} com dobra de coluna)",
      f"- **Efetivamente integradas no gameplay: {S['integratedClips']}** (todas retargetadas via offset de bind em T)", '', '## Por pacote']
for k, v in bypack.items(): md.append(f'- {k}: {v["clips"]} clips — {reasons.get(k, "")}')
md += ['', '## Por categoria (classificação automática por nome/pasta/rig)']
for k, v in sorted(cats.items()): md.append(f'- {k}: {v}')
md += ['', '## Rigs']
for r in rigs: md.append(f"- {r['family']} — {r['bones']} ossos, {r['clips']} clips, ossos de arma: {', '.join(r['weaponBones']) or '-'}; exemplo: `{r['example'][:90]}`")
md += ['', '## Recursos a desenvolver', '- Modelo 3D de lança (inexistente no repositório) e retarget UE5->núcleo para os clips da lança.', '- Textura albedo real do ronin (o FBX só traz normal/roughness/metallic e cor de vértice = ID de parte); aplicado albedo PBR por parte.', '- Pesos de skin pintados à mão (usado auto-skin por distância de cápsula) e ossos de twist/corretivos.', '- Bake de IK de pés para eliminar escorregamento residual em movimentos com root motion.']
open('docs/RELATORIO_AUDITORIA_ANIMACOES.md', 'w').write('\n'.join(md))
print(json.dumps({k: S[k] for k in S if k not in ('rigs', 'bySub', 'notIntegratedReasons', 'incompatible')}, ensure_ascii=False, indent=0)[:2500])
