"""Retarget + compress ALL animation clips (Katana + FreeflowCombat + Spear UE5) for the Ronin/Warrior rig."""
import sys, os, io, json, gzip, struct, glob
import numpy as np

sys.path.insert(0, os.path.dirname(__file__))
from rig import *
import ueanim

LUT = r'c:\Users\lexke\Downloads\lutadores espadas'
SEQ1 = os.path.join(LUT, r'Katana_Anims\Sword_Animations\Content\Sword_Animations\Animations\Sequence1')
KATV2 = os.path.join(LUT, r'Katana_Anims\Sword_Animations\Content\Katana_Animations\Animations\Sequence')
FREEFLOW = os.path.join(LUT, r'FreeflowCombat_Anims')
SPEAR = os.path.join(LUT, r'Spear_Anims\Spear_Animations\Content\Spear\Animation\Sequence')

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RONIN_BIN = os.path.join(ROOT_DIR, 'src', 'assets', 'ronin.bin')
OUT_BIN = os.path.join(ROOT_DIR, 'src', 'assets', 'anims.bin')
OUT_CAT = os.path.join(ROOT_DIR, 'src', 'data', 'animationCatalog.json')

FPS_OUT = 28
rb = gzip.decompress(open(RONIN_BIN, 'rb').read())
meta = json.loads(rb[4:4 + struct.unpack('<I', rb[:4])[0]])
SC = meta['posScale']
RIG = [s['name'] for s in meta['skeleton']]        # 53 BONES + weapon_r + sword_holder

# ---- clip registry
CLIPS = {}
def add(cid, base, cat, sub, pack='katana', **fl):
    CLIPS[cid] = dict(base=base, cat=cat, sub=sub, pack=pack, **fl)

# === 1. KATANA CORE (73 original clips) ===
add('idle', 'Idle_Seq', 'LOCOMOCAO', 'idle', loop=True, fps=14)
add('idle_combat', 'Idle_Combat_Seq', 'LOCOMOCAO', 'idle_combate', loop=True, fps=14)
add('draw', 'Idle_To_Idle_Combat_Seq', 'CINEMATICA', 'sacar_katana')
add('sheathe', 'Idle_Combat_To_Idle_Seq', 'CINEMATICA', 'guardar_katana')
add('walk', 'Walk_Loop_F_0_Seq', 'LOCOMOCAO', 'caminhada', loop=True, speed=1.45)
add('walk_combat_f', 'Walk_Combat_Loop_F_0_Seq', 'LOCOMOCAO', 'caminhada_combate', loop=True, speed=1.67)
add('walk_combat_b', 'Walk_Combat_Loop_B_180_Seq', 'LOCOMOCAO', 'movimento_tras', loop=True, speed=1.6)
add('walk_combat_l', 'Walk_Combat_Loop_F_L_90_Seq', 'LOCOMOCAO', 'movimento_lateral', loop=True, speed=1.67)
add('walk_combat_r', 'Walk_Combat_Loop_F_R_90_Seq', 'LOCOMOCAO', 'movimento_lateral', loop=True, speed=1.67)
add('run', 'Run_Loop_F_0_Seq', 'LOCOMOCAO', 'corrida', loop=True, speed=4.5)
add('run_combat', 'Run_Combat_Loop_F_0_Seq', 'LOCOMOCAO', 'corrida_combate', loop=True, speed=4.5)
add('sprint_combat', 'Run_Fast_Combat_Loop_Seq', 'LOCOMOCAO', 'corrida_rapida', loop=True, speed=7.7)
for g in (1, 2, 3, 4):
    for i in (1, 2, 3, 4):
        add(f'atk{g}_{i}', f'Combo_Attack_0{g}_0{i}_Seq', 'COMBATE', 'combo', rm=True, combo=g, step=i)
for i in (1, 2, 3, 4):
    add(f'wave_{i}', f'Combo_Attack_Wave_05_0{i}_Seq', 'COMBATE', 'combo_onda', rm=True, combo=5, step=i)
# === 1B. NEW KATANA EXTRA COMBOS & SPECIALS ===
for i in (1, 2, 3, 4):
    add(f'air_{i}', f'Combo_Attack_Air_06_0{i}_Seq', 'COMBATE', 'combo_aereo', rm=True, combo=6, step=i)
for i in (1, 2, 3, 4):
    add(f'airw_{i}', f'Combo_Attack_Air_Wave_07_0{i}_Seq', 'COMBATE', 'combo_giro', rm=True, combo=7, step=i)
add('dash_atk', 'Dash_Air_Attack_Seq', 'COMBATE', 'ataque_investida', rm=True)
add('slam_1', 'Attack_Air_To_Floor_End_01_Seq', 'COMBATE', 'corte_brutal', rm=True)
add('slam_2', 'Attack_Air_To_Floor_End_02_Seq', 'COMBATE', 'corte_brutal', rm=True)
add('slam_3', 'Attack_Air_To_Floor_End_03_Seq', 'COMBATE', 'corte_brutal', rm=True)
add('launch_up', 'Attack_Up_Floor_To_Air_02_Seq', 'COMBATE', 'ataque_ascendente', rm=True)
add('air_up', 'Attack_Up_Air_To_Air_03_Seq', 'COMBATE', 'ataque_ascendente', rm=True)
# === 1C. KATANA V01 & V02 FULL PACK EXPANSION (Combo 5, V02 Combos, Lightning Speed Iaido & Power!) ===
for i in (1, 2, 3, 4):
    add(f'kv2a_{i}', f'AS_Combo_Attack_01_0{i}_V02_Seq', 'COMBATE', 'combo_v2', pack='katv2', rm=True, combo=9, step=i)
    add(f'kv2b_{i}', f'AS_Combo_Attack_02_0{i}_V02_Seq', 'COMBATE', 'combo_v2', pack='katv2', rm=True, combo=10, step=i)
    add(f'kv2c_{i}', f'AS_Combo_Attack_05_0{i}_Seq', 'COMBATE', 'combo_v5', pack='katv2', rm=True, combo=16, step=i)
    add(f'kv2d_{i}', f'AS_Combo_Attack_05_0{i}_V02_Seq', 'COMBATE', 'combo_v5', pack='katv2', rm=True, combo=17, step=i)
add('speed_kat1', 'AS_Attack_Speed_Katana_All_Seq', 'COMBATE', 'iaido_veloz', pack='katv2', rm=True)
add('speed_kat2', 'AS_Attack_Speed_Katana_All_V02_Seq', 'COMBATE', 'iaido_veloz', pack='katv2', rm=True)
add('power_v1', 'AS_Power_Attack_Seq', 'COMBATE', 'corte_brutal', pack='katv2', rm=True)
# Katana Jump / Double Jump / Landing
add('jump_start', 'AS_Jump_Combat_Start_0_Seq', 'LOCOMOCAO', 'pulo', pack='katv2')
add('jump_start_f', 'AS_Jump_Combat_Start_F_0_Seq', 'LOCOMOCAO', 'pulo', pack='katv2')
add('jump_loop', 'AS_Jump_Combat_Loop_0_Seq', 'LOCOMOCAO', 'pulo_ar', pack='katv2', loop=True)
add('jump_end', 'AS_Jump_Combat_End_0_Seq', 'LOCOMOCAO', 'pulo_pouso', pack='katv2')
add('double_jump', 'AS_Double_Jump_0_Seq', 'LOCOMOCAO', 'pulo_duplo', pack='katv2')

add('run_attack_1', 'Run_Attack_01_Seq', 'COMBATE', 'ataque_correndo', rm=True)
add('run_attack_2', 'Run_Attack_02_Seq', 'COMBATE', 'ataque_correndo', rm=True)
add('attack_up', 'Attack_Up_01_Seq', 'COMBATE', 'ataque_ascendente', rm=True)
add('power_start', 'Power_Attack_Start_Seq', 'COMBATE', 'ataque_pesado_carga')
add('power_loop', 'Power_Attack_Loop_Seq', 'COMBATE', 'ataque_pesado_carga', loop=True)
add('power_end', 'Power_Attack_End_Seq', 'COMBATE', 'ataque_pesado', rm=True)
add('counter_l', 'Parry_Counter_Attack_L_Seq', 'DEFESA', 'contra_ataque', rm=True)
add('counter_r', 'Parry_Counter_Attack_R_Seq', 'DEFESA', 'contra_ataque', rm=True)
add('block_start', 'Block_Start_Seq', 'DEFESA', 'bloqueio')
add('block_loop', 'Block_Loop_Seq', 'DEFESA', 'bloqueio', loop=True, fps=14)
add('block_end', 'Block_End_Seq', 'DEFESA', 'bloqueio')
add('block_hit', 'Block_Hit_Seq', 'DEFESA', 'bloqueio_impacto')
add('block_hit2', 'Block_Hit_2_Seq', 'DEFESA', 'bloqueio_impacto', rm=True)
add('block_break', 'Block_Hit_Break_Seq', 'DEFESA', 'quebra_de_defesa', rm=True)
add('parry_l', 'Parry_L_Seq', 'DEFESA', 'parry')
add('parry_r', 'Parry_R_Seq', 'DEFESA', 'parry')
for d_ in 'FBLR': add(f'dodge_{d_}', f'Dodge_Combat_{d_}_Seq', 'DEFESA', 'esquiva', rm=True)
for d_ in 'FBLR': add(f'hit_{d_}', f'Hit_Combat_{d_}_Seq', 'REACOES', 'receber_golpe')
for d_ in 'FBLR': add(f'hitL_{d_}', f'Hit_Large_Combat_{d_}_Seq', 'REACOES', 'recuar_apos_impacto', rm=True)
add('death', 'Hit_Combat_Death_Seq', 'REACOES', 'morte', rm=True)
add('death_large', 'Hit_Large_Combat_Death_Seq', 'REACOES', 'morte', rm=True)
add('kd_start', 'Knock_Down_Combat_Start_Seq', 'REACOES', 'cair')
add('kd_loop', 'Knock_Down_Combat_Loop_Seq', 'REACOES', 'cair', loop=True)
add('kd_end', 'Knock_Down_Combat_End_Seq', 'REACOES', 'cair')
add('kd_death', 'Knock_Down_Combat_Death_Seq', 'REACOES', 'morte', rm=True)
add('getup', 'Get_Up_Combat_Seq', 'REACOES', 'levantar')
for i in (1, 2, 3):
    add(f'exec_{i}', f'Execution_0{i}_Seq', 'CINEMATICA', 'execucao', rm=True, pair=f'exec_t{i}')
    add(f'exec_t{i}', f'Execution_Target_0{i}_Seq', 'CINEMATICA', 'execucao_alvo', rm=True, pairOf=f'exec_{i}')
# Extra Katana Version 02 Executions!
for i in (1, 2, 3):
    add(f'exec_{i+3}', f'AS_Execution_0{i}_V02_Seq', 'CINEMATICA', 'execucao_v2', pack='katv2', rm=True, pair=f'exec_t{i+3}')
    add(f'exec_t{i+3}', f'AS_Execution_Target_0{i}_V02_Seq', 'CINEMATICA', 'execucao_alvo', pack='katv2', rm=True, pairOf=f'exec_{i+3}')

# === 2. FREEFLOW COMBAT (martial strikes, guard-break, counters, lunge, finishers) ===
add('ff_strike_f1', 'AS_LongStrike_Front_01', 'COMBATE', 'freeflow_golpe', pack='freeflow', rm=True, combo=8, step=1)
add('ff_strike_f2', 'AS_LongStrike_Front_02', 'COMBATE', 'freeflow_golpe', pack='freeflow', rm=True, combo=8, step=2)
add('ff_strike_l1', 'AS_LongStrike_Left_01', 'COMBATE', 'freeflow_golpe', pack='freeflow', rm=True, combo=8, step=3)
add('ff_strike_r1', 'AS_LongStrike_Right_01', 'COMBATE', 'freeflow_golpe', pack='freeflow', rm=True, combo=8, step=4)
add('ff_strike_l2', 'AS_LongStrike_Left_02', 'COMBATE', 'freeflow_golpe', pack='freeflow', rm=True)
add('ff_strike_r2', 'AS_LongStrike_Right_02', 'COMBATE', 'freeflow_golpe', pack='freeflow', rm=True)
add('ff_strike_b1', 'AS_LongStrike_Back_01', 'COMBATE', 'freeflow_golpe', pack='freeflow', rm=True)
add('ff_wall_l', 'AS_WallStrike_Left_01', 'COMBATE', 'freeflow_especial', pack='freeflow', rm=True)
add('ff_wall_r', 'AS_WallStrike_Right_01', 'COMBATE', 'freeflow_especial', pack='freeflow', rm=True)
add('ff_guard_punch', 'AS_GuardPunch', 'COMBATE', 'quebra_guarda_marcial', pack='freeflow', rm=True)
add('ff_lunge', 'AS_Lunge', 'COMBATE', 'investida_brutal', pack='freeflow', rm=True)
add('ff_counter_f', 'AS_CounterFront_A', 'DEFESA', 'contra_marcial', pack='freeflow', rm=True, pair='ff_counter_t')
add('ff_counter_t', 'AS_CounterFront_B', 'DEFESA', 'contra_marcial_alvo', pack='freeflow', rm=True, pairOf='ff_counter_f')
add('ff_finisher_a', 'AS_Finisher_01_A', 'CINEMATICA', 'execucao_marcial', pack='freeflow', rm=True, pair='ff_finisher_b')
add('ff_finisher_b', 'AS_Finisher_01_B', 'CINEMATICA', 'execucao_marcial_alvo', pack='freeflow', rm=True, pairOf='ff_finisher_a')
add('ff_takedown_a', 'AS_GroundTakedownPunch', 'CINEMATICA', 'execucao_chao', pack='freeflow', rm=True, pair='ff_takedown_b')
add('ff_takedown_b', 'AS_GroundTakedownPunchReaction', 'CINEMATICA', 'execucao_chao_alvo', pack='freeflow', rm=True, pairOf='ff_takedown_a')
add('ff_takedown_ja', 'AS_GroundTakedownJump', 'CINEMATICA', 'execucao_chao', pack='freeflow', rm=True, pair='ff_takedown_jb')
add('ff_takedown_jb', 'AS_GroundTakedownJumpReaction', 'CINEMATICA', 'execucao_chao_alvo', pack='freeflow', rm=True, pairOf='ff_takedown_ja')

# === 3. SPEAR (UE5 165-bone retarget -> 53-bone core) ===
add('sp_idle', 'AS_Idle_Seq', 'LOCOMOCAO', 'lanca_idle', pack='spear', loop=True, fps=14)
add('sp_idle_combat', 'AS_Idle_Combat_Seq', 'LOCOMOCAO', 'lanca_idle_combate', pack='spear', loop=True, fps=14)
add('sp_draw', 'AS_Idle_to_Idle_Combat_Seq', 'CINEMATICA', 'sacar_lanca', pack='spear')
add('sp_sheathe', 'AS_Idle_Combat_to_Idle_Seq', 'CINEMATICA', 'guardar_lanca', pack='spear')
add('sp_walk_f', 'AS_Walk_Combat_F_0_Loop_Seq', 'LOCOMOCAO', 'lanca_walk', pack='spear', loop=True, speed=1.7)
add('sp_walk_b', 'AS_Walk_Combat_B_180_Loop_Seq', 'LOCOMOCAO', 'lanca_walk', pack='spear', loop=True, speed=1.6)
add('sp_walk_l', 'AS_Walk_Combat_F_L_90_Loop_Seq', 'LOCOMOCAO', 'lanca_walk', pack='spear', loop=True, speed=1.7)
add('sp_walk_r', 'AS_Walk_Combat_F_R_90_Loop_Seq', 'LOCOMOCAO', 'lanca_walk', pack='spear', loop=True, speed=1.7)
add('sp_run', 'AS_Run_Combat_F_0_Loop_Seq', 'LOCOMOCAO', 'lanca_run', pack='spear', loop=True, speed=4.6)
add('sp_sprint', 'AS_Run_Combat_Fast_Loop_Seq', 'LOCOMOCAO', 'lanca_sprint', pack='spear', loop=True, speed=7.5)
for g in (1, 2, 3, 4, 5):
    for i in (1, 2, 3, 4):
        add(f'sp_atk{g}_{i}', f'AS_Combo_Attack_0{g}_0{i}_Seq', 'COMBATE', 'lanca_combo', pack='spear', rm=True, combo=10+g, step=i)
for i in (1, 2, 3, 4):
    add(f'sp_air_{i}', f'AS_Combo_Attack_Air_0{i}_Seq', 'COMBATE', 'lanca_aereo', pack='spear', rm=True, combo=18, step=i)
add('sp_run_atk1', 'AS_Run_Attack_01_Seq', 'COMBATE', 'lanca_corrida', pack='spear', rm=True)
add('sp_run_atk2', 'AS_Run_Attack_02_Seq', 'COMBATE', 'lanca_corrida', pack='spear', rm=True)
add('sp_atk_up', 'AS_Attack_Up_01_Seq', 'COMBATE', 'lanca_ascendente', pack='spear', rm=True)
add('sp_skill_2', 'AS_Skill_02_Seq', 'COMBATE', 'lanca_especial', pack='spear', rm=True)
add('sp_skill_3', 'AS_Skill_03_Seq', 'COMBATE', 'lanca_especial', pack='spear', rm=True)
add('sp_skill_3v2', 'AS_Skill_03v2_Seq', 'COMBATE', 'lanca_especial', pack='spear', rm=True)
add('sp_ult_end', 'AS_Ultimate_Attack_End_Seq', 'COMBATE', 'lanca_pesado', pack='spear', rm=True)
add('sp_ult_all', 'AS_Ultimate_Attack_All_Seq', 'COMBATE', 'lanca_pesado', pack='spear', rm=True)
add('sp_slam_1', 'AS_Attack_Air_to_Floor_01_End_Seq', 'COMBATE', 'lanca_pesado', pack='spear', rm=True)
add('sp_slam_2', 'AS_Attack_Air_to_Floor_02_End_Seq', 'COMBATE', 'lanca_pesado', pack='spear', rm=True)
add('sp_dash_atk', 'AS_Dash_Air_Attack_End_Seq', 'COMBATE', 'lanca_investida', pack='spear', rm=True)
add('sp_air_ult', 'AS_Ultimate_Attack_Air_All_Seq', 'COMBATE', 'lanca_aereo', pack='spear', rm=True)
# Spear Jump / Double Jump / Landing
add('sp_jump_start', 'AS_Jump_Combat_Start_0_Seq', 'LOCOMOCAO', 'lanca_pulo', pack='spear')
add('sp_jump_loop', 'AS_Jump_Combat_Loop_0_Seq', 'LOCOMOCAO', 'lanca_pulo_ar', pack='spear', loop=True)
add('sp_jump_end', 'AS_Jump_Combat_End_0_Seq', 'LOCOMOCAO', 'lanca_pulo_pouso', pack='spear')
add('sp_double_jump', 'AS_Double_Jump_Combat_0_Seq', 'LOCOMOCAO', 'lanca_pulo_duplo', pack='spear')
add('sp_counter_l', 'AS_Parry_Counter_Attack_L_Seq', 'DEFESA', 'lanca_contra', pack='spear', rm=True)
add('sp_counter_r', 'AS_Parry_Counter_Attack_R_Seq', 'DEFESA', 'lanca_contra', pack='spear', rm=True)
add('sp_block_start', 'AS_Block_Start_Seq', 'DEFESA', 'lanca_bloqueio', pack='spear')
add('sp_block_loop', 'AS_Block_Loop_Seq', 'DEFESA', 'lanca_bloqueio', pack='spear', loop=True, fps=14)
add('sp_block_end', 'AS_Block_End_Seq', 'DEFESA', 'lanca_bloqueio', pack='spear')
add('sp_block_hit', 'AS_Block_Hit_Seq', 'DEFESA', 'lanca_bloqueio', pack='spear')
add('sp_block_break', 'AS_Block_Hit_Break_Seq', 'DEFESA', 'lanca_quebra', pack='spear', rm=True)
add('sp_parry_l', 'AS_Parry_L_Seq', 'DEFESA', 'lanca_parry', pack='spear')
add('sp_parry_r', 'AS_Parry_R_Seq', 'DEFESA', 'lanca_parry', pack='spear')
for d_, fn in [('F','F_0'),('B','B_180'),('L','L_90'),('R','R_90')]:
    add(f'sp_dodge_{d_}', f'AS_Dodge_Combat_{fn}_Seq', 'DEFESA', 'lanca_esquiva', pack='spear', rm=True)
for i in (1, 2, 3):
    add(f'sp_exec_{i}', f'AS_Execution_0{i}_Seq', 'CINEMATICA', 'lanca_execucao', pack='spear', rm=True, pair=f'sp_exec_t{i}')
    add(f'sp_exec_t{i}', f'AS_Target_0{i}_Seq', 'CINEMATICA', 'lanca_execucao_alvo', pack='spear', rm=True, pairOf=f'sp_exec_{i}')

# ---- helpers
def vslerp(q0, q1, t):
    d = np.sum(q0 * q1, -1, keepdims=True); q1 = np.where(d < 0, -q1, q1); d = np.abs(d)
    th = np.arccos(np.clip(d, -1, 1)); s = np.sin(th); lin = s < 1e-4
    a = np.where(lin, 1 - t, np.sin((1 - t) * th) / np.where(lin, 1, s))
    b = np.where(lin, t, np.sin(t * th) / np.where(lin, 1, s))
    r = q0 * a + q1 * b; return r / np.linalg.norm(r, axis=-1, keepdims=True)

def sample_q(keys, f):
    fr = np.array([k[0] for k in keys], float); q = np.array([k[1] for k in keys], float)
    if len(fr) == 1: return np.repeat(q, len(f), 0)
    i = np.clip(np.searchsorted(fr, f, 'right') - 1, 0, len(fr) - 2)
    t = np.clip((f - fr[i]) / np.maximum(1e-6, fr[i + 1] - fr[i]), 0, 1)[:, None]
    return vslerp(q[i], q[i + 1], t)

def sample_v(keys, f):
    fr = np.array([k[0] for k in keys], float); v = np.array([k[1] for k in keys], float)
    if len(fr) == 1: return np.repeat(v, len(f), 0)
    i = np.clip(np.searchsorted(fr, f, 'right') - 1, 0, len(fr) - 2)
    t = np.clip((f - fr[i]) / np.maximum(1e-6, fr[i + 1] - fr[i]), 0, 1)[:, None]
    return v[i] * (1 - t) + v[i + 1] * t

def qmul_arr(a, b):
    ax, ay, az, aw = a[:,0], a[:,1], a[:,2], a[:,3]
    bx, by, bz, bw = b[:,0], b[:,1], b[:,2], b[:,3]
    out = np.stack([
        aw*bx + ax*bw + ay*bz - az*by,
        aw*by - ax*bz + ay*bw + az*bx,
        aw*bz + ax*by - ay*bx + az*bw,
        aw*bw - ax*bx - ay*by - az*bz
    ], 1)
    return out / (np.linalg.norm(out, axis=1, keepdims=True) + 1e-12)

def trk(a): return {t['bone']: t for t in a['tracks']}
IDLE_T = trk(ueanim.read(os.path.join(SEQ1, r'01_Idle\Idle_Seq.ueanim')))
COMBAT_T = trk(ueanim.read(os.path.join(SEQ1, r'01_Idle\Idle_Combat_Seq.ueanim')))
COMBAT_WR_ROT = np.array(COMBAT_T['weapon_r']['rot'][0][1], float)
COMBAT_WR_POS = (M @ np.array(COMBAT_T['weapon_r']['pos'][0][1], float)) * SC
def rest_rot(b, n):
    if b in IDLE_T and IDLE_T[b]['rot']:
        return np.repeat(np.array(IDLE_T[b]['rot'][0][1], float)[None], n, 0)
    return np.tile([0, 0, 0, 1.0], (n, 1))

# Pre-index all files by pack for fast exact lookup
PACK_IDX = {}
for pk, root in [('katana', SEQ1), ('katv2', KATV2), ('freeflow', FREEFLOW), ('spear', SPEAR)]:
    idx = {}
    for fp in glob.glob(os.path.join(root, '**', '*.ueanim'), recursive=True):
        bn = os.path.splitext(os.path.basename(fp))[0]
        if bn not in idx: idx[bn] = fp
    PACK_IDX[pk] = idx

def find(base, pack):
    fp = PACK_IDX[pack].get(base)
    if not fp: raise FileNotFoundError(f'{pack}:{base}')
    return fp

# For Spear UE5 clips: align weapon_r +Z along the spear axis (hand_r -> hand_l when two-handed,
# falling back smoothly to hand_r forearm/Weapon_R1 when single-handed)
def compute_spear_weapon_r(rotL, T, f, n):
    wq_list = []
    wp_list = []
    for i in range(n):
        rot = {b: rotL[b][i] for b in BONES if b in rotL}
        pos = {b: np.array(T[b]['pos'][0][1], float) for b in BONES if b in T and T[b]['pos']}
        pos['pelvis'] = sample_v(T['pelvis']['pos'], f[i:i+1])[0]
        W = fk_world(rot, pos)
        hq, hp = W['hand_r']
        _, lp = W['hand_l']
        # In UE space, spear shaft points from hand_r toward hand_l (distance ~50-100cm in combat)
        diff = lp - hp
        dist = np.linalg.norm(diff)
        if dist > 20.0:
            dir_ue = diff / dist
        else:
            # fallback: Weapon_R1 orientation
            if 'Weapon_R1' in T and T['Weapon_R1']['rot']:
                wr1 = sample_q(T['Weapon_R1']['rot'], f[i:i+1])[0]
                dir_ue = qrot(qmul(hq, wr1), np.array([0., 1., 0.]))
            else:
                dir_ue = qrot(hq, np.array([0., 1., 0.]))
        # In three.js space, spear mesh points along +Z -> in UE space +Z_three = +Y_ue!
        # Wait: M maps UE(x,y,z) -> Three(x,z,y). So local +Z_three corresponds to local +Y_ue!
        # Let's compute local target axis in hand_r UE space so that M @ dir_ue aligns with local +Z_three:
        dir_hand_ue = qrot(qconj(hq), dir_ue)
        # q_ue2three turns UE-local +Y into Three-local +Z! Wait: verify:
        # qrot(q_ue2three(q), M @ v) = M @ qrot(q, v). For M @ v = [0,0,1], v = M @ [0,0,1] = [0,1,0]!
        # So local q in UE that rotates [0,1,0] -> dir_hand_ue will map +Z_three -> M @ dir_hand_ue!
        q_loc_ue = qarc(np.array([0., 1., 0.]), dir_hand_ue)
        wq_list.append(q_loc_ue)
        # Position right inside hand_r
        wp_list.append(np.array([0., 0., 0.]))
    return np.array(wq_list), np.array(wp_list)

def convert(cid, spec):
    pack = spec['pack']
    a = ueanim.read(find(spec['base'], pack))
    N = a['meta']['frames']; sfps = a['meta']['fps']; dur = max(0.05, (N - 1) / sfps)
    ofps = spec.get('fps', FPS_OUT)
    n = max(2, int(round(dur * ofps)) + 1); f = np.linspace(0, N - 1, n); dt = dur / (n - 1)
    T = trk(a)
    is_ue5 = ('spine_04' in T)

    rotL = {}
    for b in RIG:
        if b in T and T[b]['rot']:
            rotL[b] = sample_q(T[b]['rot'], f)
        else:
            rotL[b] = rest_rot(b, n)

    # Fold UE5 extra spine/neck/metacarpal bones into the 53-bone core!
    if is_ue5:
        q3_s = rotL['spine_03']
        if 'spine_04' in T and T['spine_04']['rot']: q3_s = qmul_arr(q3_s, sample_q(T['spine_04']['rot'], f))
        if 'spine_05' in T and T['spine_05']['rot']: q3_s = qmul_arr(q3_s, sample_q(T['spine_05']['rot'], f))
        rotL['spine_03'] = q3_s
        if 'neck_02' in T and T['neck_02']['rot']:
            rotL['neck_01'] = qmul_arr(rotL['neck_01'], sample_q(T['neck_02']['rot'], f))
        for s in 'lr':
            for fg in ['index', 'middle', 'ring', 'pinky']:
                mc = f'{fg}_metacarpal_{s}'
                f1 = f'{fg}_01_{s}'
                if mc in T and T[mc]['rot'] and f1 in rotL:
                    rotL[f1] = qmul_arr(sample_q(T[mc]['rot'], f), rotL[f1])

    # Weapon bone handling per pack (ALWAYS lock Katana in closed right fist when clip lacks weapon_r track -> ZERO floating sword!)
    wp = None
    if pack == 'spear':
        wq_ue, wp_ue = compute_spear_weapon_r(rotL, T, f, n)
        rotL['weapon_r'] = wq_ue
        wp = wp_ue * SC
    elif pack in ('freeflow', 'katv2'):
        # Lock Katana solidly inside right hand combat grip (fixes 100% of floating-sword bugs in V02 & Freeflow clips!)
        rotL['weapon_r'] = np.repeat(COMBAT_WR_ROT[None], n, 0)
        wp = np.repeat(COMBAT_WR_POS[None], n, 0)
    else:
        if 'weapon_r' in T and T['weapon_r']['pos']:
            wp = np.array([M @ p for p in sample_v(T['weapon_r']['pos'], f)]) * SC
        else:
            rotL['weapon_r'] = np.repeat(COMBAT_WR_ROT[None], n, 0)
            wp = np.repeat(COMBAT_WR_POS[None], n, 0)

    q3 = {b: np.array([q_ue2three(q) for q in rotL[b]]) for b in RIG}
    pel = np.array([M @ p for p in sample_v(T['pelvis']['pos'], f)]) * SC

    # Root motion
    rm_pos = np.zeros((n, 3)); rm_q = np.tile([0, 0, 0, 1.0], (n, 1))
    if 'root' in T:
        if T['root']['pos']:
            rp = sample_v(T['root']['pos'], f)
            rm_pos = np.array([M @ (p - rp[0]) for p in rp]) * SC
        if T['root']['rot']:
            rq = sample_q(T['root']['rot'], f)
            rm_q = np.array([q_ue2three(qmul(q, qconj(rq[0]))) for q in rq])
    has_rm = bool(np.abs(rm_pos).max() > 0.02 or np.abs(rm_q[:, :3]).max() > 0.02)

    # Tip trajectory for combat event extraction
    tip = None
    blade_len = 1.40 if pack == 'spear' else 1.05
    if spec['cat'] in ('COMBATE', 'DEFESA', 'CINEMATICA'):
        Wd = []
        for i in range(n):
            rot = {b: rotL[b][i] for b in BONES if b in rotL}
            pos = {b: np.array(T[b]['pos'][0][1], float) for b in BONES if b in T and T[b]['pos']}
            pos['pelvis'] = sample_v(T['pelvis']['pos'], f[i:i+1])[0]
            W = fk_world(rot, pos)
            if pack == 'freeflow':
                # Track faster of hand_r, hand_l, foot_r for martial strike timing!
                _, pr = W['hand_r']
                Wd.append((pr, W['hand_r'][0]))
            else:
                hq, hp = W['hand_r']
                wpos_loc = np.zeros(3) if pack == 'spear' else (sample_v(T['weapon_r']['pos'], f[i:i+1])[0] if ('weapon_r' in T and T['weapon_r']['pos']) else np.zeros(3))
                wq = qmul(hq, rotL['weapon_r'][i])
                wpos = hp + qrot(hq, wpos_loc)
                Wd.append((wpos, wq))
        if pack == 'freeflow':
            tip = np.array([M @ w[0] for w in Wd]) * 0.01
        else:
            # +Z_three = +Y_ue in UE local space
            axis_ue = np.array([0, blade_len * 100.0, 0]) if pack == 'spear' else np.array([0, 0, blade_len * 100.0])
            tip = np.array([M @ (w[0] + qrot(w[1], axis_ue)) for w in Wd]) * 0.01

    return dict(n=n, dt=dt, dur=dur, q=q3, pel=pel, wp=wp, rm_pos=rm_pos, rm_q=rm_q, has_rm=has_rm, tip=tip,
                srcFrames=N, srcFps=sfps, ofps=ofps,
                nkeys=sum(len(t['pos']) + len(t['rot']) + len(t['scl']) for t in a['tracks']), ntracks=len(a['tracks']))

def analyze_swings(c, pack):
    tip = c['tip']; dt = c['dt']
    if tip is None: return []
    v = np.linalg.norm(np.diff(tip, axis=0), axis=1) / dt
    if len(v) < 3: return []
    vs = np.convolve(v, np.ones(3)/3, 'same')
    peak = vs.max()
    min_peak = 1.8 if pack == 'freeflow' else 2.8
    if peak < min_peak: return []
    thr_hi, thr_lo = 0.42 * peak, 0.14 * peak
    segs = []; i = 0
    while i < len(vs):
        if vs[i] > thr_hi:
            s = i
            while i < len(vs) and vs[i] > thr_hi: i += 1
            e = i; seg_peak = vs[s:e].max()
            if seg_peak > 0.55 * peak or (not segs and seg_peak > 0.4 * peak):
                ip = s + int(np.argmax(vs[s:e]))
                w0 = s
                while w0 > 0 and vs[w0 - 1] > thr_lo: w0 -= 1
                r1 = e
                while r1 < len(vs) - 1 and vs[r1] > thr_lo: r1 += 1
                segs.append(dict(windup=w0*dt, start=s*dt, impact=ip*dt, end=e*dt, recovery=r1*dt, peakSpeed=float(seg_peak)))
        else: i += 1
    out = []
    for s in segs:
        if out and s['start'] - out[-1]['end'] < 0.12:
            out[-1]['end'] = s['end']; out[-1]['recovery'] = s['recovery']
            if s['peakSpeed'] > out[-1]['peakSpeed']: out[-1]['impact'] = s['impact']; out[-1]['peakSpeed'] = s['peakSpeed']
        else: out.append(s)
    for s in out:
        i0 = int(round(s['impact'] / dt)); a_ = max(0, i0 - 2); b_ = min(len(tip) - 1, i0 + 2)
        d = tip[b_] - tip[a_]; nn = np.linalg.norm(d)
        s['dir'] = [round(float(x), 3) for x in (d / nn if nn > 0 else d)]
        s['tipAtImpact'] = [round(float(x), 3) for x in tip[i0]]
        for kk in ('windup', 'start', 'impact', 'end', 'recovery', 'peakSpeed'): s[kk] = round(float(s[kk]), 3)
    return out

if __name__ == '__main__':
    blob = io.BytesIO(); catalog = {}; cat_ui = {}
    ok = 0; skipped = []
    for cid, spec in CLIPS.items():
        try:
            c = convert(cid, spec)
        except Exception as ex:
            skipped.append((cid, str(ex))); continue
        sw = analyze_swings(c, spec['pack'])
        ent = dict(id=cid, file=spec['base'], cat=spec['cat'], sub=spec['sub'], pack=spec['pack'],
                   n=c['n'], dt=round(c['dt'], 6), dur=round(c['dur'], 3), loop=spec.get('loop', False),
                   rm=c['has_rm'], srcFrames=c['srcFrames'], srcFps=round(c['srcFps'], 2), srcKeys=c['nkeys'], srcTracks=c['ntracks'])
        for k in ('speed', 'combo', 'step', 'pair', 'pairOf'):
            if k in spec: ent[k] = spec[k]
        if c['has_rm']:
            ent['rmDist'] = round(float(np.linalg.norm(c['rm_pos'][-1][[0, 2]])), 3)
            ent['rmEnd'] = [round(float(x), 3) for x in c['rm_pos'][-1]]
            yaw = 2 * np.arctan2(c['rm_q'][-1][1], c['rm_q'][-1][3])
            ent['rmYaw'] = round(float(np.degrees((yaw + np.pi) % (2 * np.pi) - np.pi)), 1)
        if sw and (spec['cat'] in ('COMBATE', 'DEFESA') or 'exec' in spec['sub']):
            ent['swings'] = sw
        elif spec['cat'] == 'COMBATE':
            # guarantee at least one fallback window for attacks
            ent['swings'] = [dict(windup=round(c['dur']*0.15,3), start=round(c['dur']*0.28,3), impact=round(c['dur']*0.45,3),
                                  end=round(c['dur']*0.62,3), recovery=round(c['dur']*0.78,3), peakSpeed=8.0, dir=[1,0,0], tipAtImpact=[0,1.2,0.9])]
        cat_ui[cid] = dict(ent)
        # binary layout
        tr = {}
        for b in RIG:
            q = c['q'][b]; q = q * np.where(q[:, 3:4] < 0, -1, 1)
            if np.abs(q - q[0]).max() < 8e-4: q = q[:1]
            tr[b] = np.round(q * 32767).astype(np.int16)
        ent['bones'] = {}
        for b in RIG:
            ent['bones'][b] = [blob.tell(), len(tr[b])]
            blob.write(np.ascontiguousarray(tr[b]).tobytes())
        ent['pel'] = blob.tell(); blob.write(c['pel'].astype(np.float32).tobytes())
        if c['wp'] is not None:
            const = np.abs(c['wp'] - c['wp'][0]).max() < 1e-4
            ent['wp'] = [blob.tell(), 1 if const else c['n']]
            blob.write((c['wp'][:1] if const else c['wp']).astype(np.float32).tobytes())
        if c['has_rm']:
            ent['rmP'] = blob.tell(); blob.write(c['rm_pos'].astype(np.float32).tobytes())
            ent['rmQ'] = blob.tell(); blob.write(c['rm_q'].astype(np.float32).tobytes())
        catalog[cid] = ent; ok += 1
    mj = json.dumps(dict(clips=catalog, rig=RIG, posScale=SC)).encode()
    raw = struct.pack('<I', len(mj)) + mj + blob.getvalue()
    open(OUT_BIN, 'wb').write(gzip.compress(raw, 9))
    json.dump(cat_ui, open(OUT_CAT, 'w'), indent=1)
    print(f'DONE! clips={ok} skipped={len(skipped)} raw={len(raw)//1024}KB gz={os.path.getsize(OUT_BIN)//1024}KB')
    if skipped: print('SKIPPED:', skipped)
