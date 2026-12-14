"""Export optimized Warrior 3D model (from A9UUDOQ2reX32mz_e009z.fbx: 81MB / 747k verts -> ~26k verts / ~50k tris)
ready for Adobe Mixamo Auto-Rigger (T-pose, facing +Z, centered X=0, feet at Y=0, preserving real UVs + baked PBR albedo/normal).
Outputs in export_mixamo/:
  - Guerreiro_Lanca_Mixamo.zip  (OBJ + MTL + albedo JPG -> drag & drop straight into Mixamo!)
  - Guerreiro_Lanca_Mixamo.fbx  (clean ASCII FBX 7.4 in cm, 185cm tall)
  - Guerreiro_Lanca_Otimizado.glb (glTF 2.0 binary with PBR textures embedded)
"""
import os, sys, io, struct, json, zipfile
import numpy as np
from PIL import Image, ImageDraw

sys.path.insert(0, os.path.dirname(__file__))
import fbxinfo

SRC_FBX = r'c:\Users\lexke\Downloads\A9UUDOQ2reX32mz_e009z.fbx'
OUT_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'export_mixamo')
os.makedirs(OUT_DIR, exist_ok=True)

def build_optimized_mesh():
    ver, nodes = fbxinfo.read_fbx(SRC_FBX)
    top = {n[0]: n for n in nodes}
    objs = top['Objects'][2]; conns = top['Connections'][2]
    geoms = {k[1][0]: k for k in objs if k[0] == 'Geometry'}
    models = {k[1][0]: k for k in objs if k[0] == 'Model'}
    m2g = {c[1][2]: c[1][1] for c in conns if c[1][0] == 'OO' and c[1][1] in geoms and c[1][2] in models}

    # Extract embedded normal / roughness / metallic textures
    texs = {}
    for k in objs:
        if k[0] == 'Video':
            nm = k[1][1].split('\x00')[0].replace(' ', '_')
            for s in k[2]:
                if s[0] == 'Content' and s[1] and isinstance(s[1][0], (bytes, bytearray)):
                    texs[nm] = s[1][0]

    nor_path = os.path.join(OUT_DIR, 'guerreiro_normal.jpg')
    if 'Image_2' in texs:
        Image.open(io.BytesIO(texs['Image_2'])).convert('RGB').resize((1024, 1024), Image.LANCZOS).save(nor_path, quality=86)

    # Paint a clean 1024x1024 PBR albedo texture mapped directly onto the original UV layout of each part!
    TEX_SZ = 1024
    albedo_img = Image.new('RGB', (TEX_SZ, TEX_SZ), (32, 30, 34))
    draw = ImageDraw.Draw(albedo_img)

    PALETTE = {
        'head':   (138, 104, 84),
        'hair':   (24, 24, 28),
        'mask':   (46, 18, 18),
        'hand':   (142, 106, 84),
        'armor':  (82, 24, 22),
        'plate':  (56, 58, 66),
        'belt':   (138, 34, 24),
        'robe':   (36, 36, 44),
        'robe2':  (48, 38, 36),
        'wrap':   (108, 98, 86),
        'sandal': (52, 36, 26),
    }

    allV = []; allUV = []; allF = []; vo = 0
    pidx = 0
    for mid, gid in m2g.items():
        g = geoms[gid]
        d = {s[0]: s for s in g[2]}
        Vraw = np.array(fbxinfo.arr(d['Vertices'][1][0]), np.float32).reshape(-1, 3) * 100.0
        # Apply FBX -90 X rotation: (x, y, z) -> (x, z, -y) so Y is UP and +Z is FRONT!
        V3 = np.stack([Vraw[:, 0], Vraw[:, 2], -Vraw[:, 1]], 1)
        PI = np.array(fbxinfo.arr(d['PolygonVertexIndex'][1][0]), np.int32)
        vidx = np.where(PI < 0, -PI - 1, PI)
        ends = np.where(PI < 0)[0]
        starts = np.empty_like(ends); starts[0] = 0; starts[1:] = ends[:-1] + 1
        lens = ends - starts + 1

        # Read UVs mapped to vertices (average per vertex for clean welded UV decimation)
        UV_vert = np.zeros((len(V3), 2), np.float32)
        for ls in g[2]:
            if ls[0] == 'LayerElementUV':
                ud = {s[0]: s for s in ls[2]}
                uu = np.array(fbxinfo.arr(ud['UV'][1][0]), np.float32).reshape(-1, 2)
                if 'UVIndex' in ud:
                    ui = np.array(fbxinfo.arr(ud['UVIndex'][1][0]), np.int32)
                    pv_uv = uu[np.clip(ui, 0, len(uu) - 1)]
                else:
                    pv_uv = uu
                if len(pv_uv) == len(vidx):
                    UV_vert[vidx] = pv_uv
                elif len(pv_uv) == len(V3):
                    UV_vert = pv_uv
                break

        t_list = []
        m3 = lens == 3; m4 = lens == 4
        if m3.any(): s3 = starts[m3]; t_list.append(np.stack([vidx[s3], vidx[s3+1], vidx[s3+2]], 1))
        if m4.any():
            s4 = starts[m4]
            t_list.append(np.stack([vidx[s4], vidx[s4+1], vidx[s4+2]], 1))
            t_list.append(np.stack([vidx[s4], vidx[s4+2], vidx[s4+3]], 1))
        if not t_list: continue
        tris = np.concatenate(t_list, 0)

        ymin, ymax = float(V3[:, 1].min()), float(V3[:, 1].max())
        xmin, xmax = float(V3[:, 0].min()), float(V3[:, 0].max())
        xm = float(V3[:, 0].mean())
        if ymin > 91 and ymax > 106: pmat = 'head'
        elif ymin > 94 and ymax < 103: pmat = 'hair'
        elif ymin > 85 and ymax < 105 and (xmax - xmin) < 16: pmat = 'mask'
        elif ymin > 78 and ymax < 90 and abs(xm) > 35: pmat = 'hand'
        elif ymax < 15 and (xmax - xmin) < 13: pmat = 'sandal'
        elif ymax < 17: pmat = 'wrap'
        elif ymin > 68 and ymax < 77: pmat = 'belt'
        elif ymin > 75 and (xmax - xmin) < 25: pmat = 'plate'
        elif ymin > 40 and ymax < 73 and (xmax - xmin) < 30: pmat = 'armor'
        else: pmat = 'robe' if pidx % 2 == 0 else 'robe2'

        # Mixamo sweet spot: crisp head/hands/shoulders, ~24k-28k verts / ~46k-54k tris total!
        cell = 0.58 if pmat in ('head', 'hair', 'mask', 'hand') else (1.42 if len(V3) > 100000 else 1.08)
        q = np.floor(V3 / cell).astype(np.int32)
        q0 = q - q.min(0)
        key = q0[:, 0].astype(np.int64)*1000000 + q0[:, 1].astype(np.int64)*1000 + q0[:, 2].astype(np.int64)
        uk, inv = np.unique(key, return_inverse=True)
        nv = len(uk)
        Vn = np.zeros((nv, 3), np.float64)
        UVn = np.zeros((nv, 2), np.float64)
        cnt = np.bincount(inv).astype(np.float64)
        for ax in range(3): Vn[:, ax] = np.bincount(inv, weights=V3[:, ax]) / cnt
        for ax in range(2): UVn[:, ax] = np.bincount(inv, weights=UV_vert[:, ax]) / cnt
        Fn = inv[tris]
        Fn = Fn[(Fn[:, 0] != Fn[:, 1]) & (Fn[:, 1] != Fn[:, 2]) & (Fn[:, 0] != Fn[:, 2])]
        if len(Fn) == 0: continue
        fsort = np.sort(Fn, axis=1)
        fkey = fsort[:, 0].astype(np.int64)*10000000000 + fsort[:, 1].astype(np.int64)*100000 + fsort[:, 2].astype(np.int64)
        _, uidx = np.unique(fkey, return_index=True)
        Fn = Fn[uidx]

        # Paint triangles onto albedo texture at their UV positions!
        base_col = PALETTE[pmat]
        u_px = np.clip(UVn[:, 0], 0, 1) * (TEX_SZ - 1)
        v_px = (1.0 - np.clip(UVn[:, 1], 0, 1)) * (TEX_SZ - 1)
        for t in Fn:
            c = base_col
            if pmat == 'head':
                ym = (Vn[t[0], 1] + Vn[t[1], 1] + Vn[t[2], 1]) / 3.0
                zm = (Vn[t[0], 2] + Vn[t[1], 2] + Vn[t[2], 2]) / 3.0
                if ym > 102.5 or zm < -0.5: c = PALETTE['hair']
                elif ym < 97.5 and zm > 0.8: c = PALETTE['mask']
            pts = [(float(u_px[t[0]]), float(v_px[t[0]])), (float(u_px[t[1]]), float(v_px[t[1]])), (float(u_px[t[2]]), float(v_px[t[2]]))]
            draw.polygon(pts, fill=c, outline=c)

        allV.append(Vn); allUV.append(UVn); allF.append(Fn + vo); vo += nv
        pidx += 1

    V = np.concatenate(allV)
    UV = np.concatenate(allUV).astype(np.float32)
    F = np.concatenate(allF).astype(np.int32)

    # Normalize perfectly for Mixamo:
    # - Feet resting at Y = 0.000
    # - Centered X = 0.000 (clean symmetry for Mixamo!)
    # - Height = 1.85 m (185 cm)
    V[:, 0] -= 0.5 * (V[:, 0].min() + V[:, 0].max())
    V[:, 1] -= V[:, 1].min()
    V[:, 2] -= 0.5 * (V[:, 2].min() + V[:, 2].max())
    scale_m = 1.85 / (V[:, 1].max() + 1e-9)
    Vm = (V * scale_m).astype(np.float32)

    # Smooth vertex normals
    N = np.zeros_like(Vm, dtype=np.float64)
    e1 = Vm[F[:, 1]] - Vm[F[:, 0]]; e2 = Vm[F[:, 2]] - Vm[F[:, 0]]; fn = np.cross(e1, e2)
    for j in range(3): np.add.at(N, F[:, j], fn)
    N /= (np.linalg.norm(N, axis=1, keepdims=True) + 1e-12)
    N = N.astype(np.float32)

    # Add subtle organic fabric grain to albedo texture
    arr_a = np.array(albedo_img, dtype=np.float32)
    rng = np.random.default_rng(7)
    noise = rng.normal(0, 6.5, arr_a.shape)
    albedo_img = Image.fromarray(np.clip(arr_a + noise, 0, 255).astype(np.uint8))
    alb_path = os.path.join(OUT_DIR, 'guerreiro_albedo.jpg')
    albedo_img.save(alb_path, quality=88, optimize=True)

    print(f'OPTIMIZED WARRIOR: verts={len(Vm)} tris={len(F)} bbox_m=({Vm.min(0).round(3)} .. {Vm.max(0).round(3)})')
    return Vm, N, UV, F, alb_path, nor_path

def export_obj_and_zip(Vm, N, UV, F, alb_path):
    obj_name = 'Guerreiro_Lanca_Mixamo.obj'
    mtl_name = 'Guerreiro_Lanca_Mixamo.mtl'
    obj_path = os.path.join(OUT_DIR, obj_name)
    mtl_path = os.path.join(OUT_DIR, mtl_name)

    with open(mtl_path, 'w', encoding='utf-8') as f:
        f.write('newmtl Guerreiro_Mat\n')
        f.write('Ka 0.15 0.15 0.15\nKd 1.0 1.0 1.0\nKs 0.15 0.15 0.15\nNs 32.0\nd 1.0\nillum 2\n')
        f.write('map_Kd guerreiro_albedo.jpg\n')

    # Write in centimeters (185cm tall) — standard scale expected by Mixamo!
    Vcm = Vm * 100.0
    lines = [f'mtllib {mtl_name}\n', 'o Guerreiro_Lanca\n']
    lines.extend(f'v {v[0]:.4f} {v[1]:.4f} {v[2]:.4f}\n' for v in Vcm)
    lines.extend(f'vt {u[0]:.5f} {u[1]:.5f}\n' for u in UV)
    lines.extend(f'vn {n[0]:.4f} {n[1]:.4f} {n[2]:.4f}\n' for n in N)
    lines.append('usemtl Guerreiro_Mat\ns 1\n')
    lines.extend(f'f {t[0]+1}/{t[0]+1}/{t[0]+1} {t[1]+1}/{t[1]+1}/{t[1]+1} {t[2]+1}/{t[2]+1}/{t[2]+1}\n' for t in F)
    with open(obj_path, 'w', encoding='utf-8') as f:
        f.writelines(lines)

    zip_path = os.path.join(OUT_DIR, 'Guerreiro_Lanca_Mixamo.zip')
    with zipfile.ZipFile(zip_path, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        zf.write(obj_path, obj_name)
        zf.write(mtl_path, mtl_name)
        zf.write(alb_path, 'guerreiro_albedo.jpg')
    print(f'Saved OBJ: {os.path.getsize(obj_path)//1024}KB | ZIP (pronto Mixamo): {os.path.getsize(zip_path)//1024}KB')

def export_fbx_ascii(Vm, N, UV, F):
    """Export clean ASCII FBX 7.4 (in cm, 185cm tall) directly accepted by Mixamo, Blender, Maya & UE5."""
    fbx_path = os.path.join(OUT_DIR, 'Guerreiro_Lanca_Mixamo.fbx')
    Vcm = (Vm * 100.0).reshape(-1)
    # PolygonVertexIndex: last vertex of each triangle is bitwise-negated (-idx - 1)
    F_enc = F.copy()
    F_enc[:, 2] = -F_enc[:, 2] - 1
    pvi = F_enc.reshape(-1)
    N_flat = N.reshape(-1)
    UV_flat = UV.reshape(-1)

    v_str = ','.join(f'{x:.4f}' for x in Vcm)
    p_str = ','.join(str(int(x)) for x in pvi)
    n_str = ','.join(f'{x:.4f}' for x in N_flat)
    u_str = ','.join(f'{x:.5f}' for x in UV_flat)

    fbx = f"""; FBX 7.4.0 project file
FBXHeaderExtension:  {{
    FBXHeaderVersion: 1003
    FBXVersion: 7400
}}
GlobalSettings:  {{
    Version: 1000
    Properties70:  {{
        P: "UpAxis", "int", "Integer", "",1
        P: "UpAxisSign", "int", "Integer", "",1
        P: "FrontAxis", "int", "Integer", "",2
        P: "FrontAxisSign", "int", "Integer", "",1
        P: "CoordAxis", "int", "Integer", "",0
        P: "CoordAxisSign", "int", "Integer", "",1
        P: "UnitScaleFactor", "double", "Number", "",1
    }}
}}
Definitions:  {{
    Version: 100
    Count: 3
    ObjectType: "Model" {{ Count: 1 }}
    ObjectType: "Geometry" {{ Count: 1 }}
    ObjectType: "Material" {{ Count: 1 }}
}}
Objects:  {{
    Geometry: 1001, "Geometry::Guerreiro_Lanca", "Mesh" {{
        Vertices: *{len(Vcm)} {{
            a: {v_str}
        }}
        PolygonVertexIndex: *{len(pvi)} {{
            a: {p_str}
        }}
        GeometryVersion: 124
        LayerElementNormal: 0 {{
            Version: 101
            Name: ""
            MappingInformationType: "ByVertice"
            ReferenceInformationType: "Direct"
            Normals: *{len(N_flat)} {{
                a: {n_str}
            }}
        }}
        LayerElementUV: 0 {{
            Version: 101
            Name: "UVMap"
            MappingInformationType: "ByVertice"
            ReferenceInformationType: "Direct"
            UV: *{len(UV_flat)} {{
                a: {u_str}
            }}
        }}
        Layer: 0 {{
            Version: 100
            LayerElement:  {{ Type: "LayerElementNormal", TypedIndex: 0 }}
            LayerElement:  {{ Type: "LayerElementUV", TypedIndex: 0 }}
        }}
    }}
    Model: 2001, "Model::Guerreiro_Lanca", "Mesh" {{
        Version: 232
        Properties70:  {{
            P: "Lcl Translation", "Lcl Translation", "", "A",0,0,0
            P: "Lcl Rotation", "Lcl Rotation", "", "A",0,0,0
            P: "Lcl Scaling", "Lcl Scaling", "", "A",1,1,1
        }}
        Shading: T
        Culling: "CullingOff"
    }}
    Material: 3001, "Material::Guerreiro_Mat", "" {{
        Version: 102
        ShadingModel: "phong"
        Properties70:  {{
            P: "DiffuseColor", "Color", "", "A",0.35,0.32,0.32
        }}
    }}
}}
Connections:  {{
    C: "OO",2001,0
    C: "OO",1001,2001
    C: "OO",3001,2001
}}
"""
    open(fbx_path, 'w', encoding='utf-8').write(fbx)
    print(f'Saved FBX ASCII 7.4: {os.path.getsize(fbx_path)//1024}KB')

def export_glb(Vm, N, UV, F, alb_path, nor_path):
    """Export standalone GLB 2.0 (meters, 1.85m tall) with embedded albedo + normal textures."""
    glb_path = os.path.join(OUT_DIR, 'Guerreiro_Lanca_Otimizado.glb')
    UV_gl = UV.copy(); UV_gl[:, 1] = 1.0 - UV_gl[:, 1] # glTF UV origin is top-left
    idx_u32 = F.astype(np.uint32).reshape(-1)
    alb_bytes = open(alb_path, 'rb').read()
    nor_bytes = open(nor_path, 'rb').read() if os.path.exists(nor_path) else None

    buf = io.BytesIO()
    def add_bv(data, target=None):
        pad = (4 - (buf.tell() % 4)) % 4
        if pad: buf.write(b'\x00' * pad)
        off = buf.tell(); buf.write(data)
        bv = {'buffer': 0, 'byteOffset': off, 'byteLength': len(data)}
        if target: bv['target'] = target
        return bv

    bvs = []
    bvs.append(add_bv(Vm.astype(np.float32).tobytes(), 34962))  # 0 pos
    bvs.append(add_bv(N.astype(np.float32).tobytes(), 34962))   # 1 nor
    bvs.append(add_bv(UV_gl.astype(np.float32).tobytes(), 34962)) # 2 uv
    bvs.append(add_bv(idx_u32.tobytes(), 34963))                # 3 idx
    bvs.append(add_bv(alb_bytes))                               # 4 alb img
    images = [{'bufferView': 4, 'mimeType': 'image/jpeg'}]
    textures = [{'source': 0}]
    mat = {
        'name': 'Guerreiro_PBR',
        'pbrMetallicRoughness': {
            'baseColorTexture': {'index': 0},
            'metallicFactor': 0.15,
            'roughnessFactor': 0.82,
        },
        'doubleSided': True,
    }
    if nor_bytes:
        bvs.append(add_bv(nor_bytes))                           # 5 nor img
        images.append({'bufferView': 5, 'mimeType': 'image/jpeg'})
        textures.append({'source': 1})
        mat['normalTexture'] = {'index': 1}

    pad = (4 - (buf.tell() % 4)) % 4
    if pad: buf.write(b'\x00' * pad)
    bin_bytes = buf.getvalue()

    gltf = {
        'asset': {'version': '2.0', 'generator': 'SamuraiMixamoExporter'},
        'scene': 0,
        'scenes': [{'nodes': [0]}],
        'nodes': [{'mesh': 0, 'name': 'Guerreiro_Lanca'}],
        'meshes': [{
            'name': 'Guerreiro_Lanca',
            'primitives': [{
                'attributes': {'POSITION': 0, 'NORMAL': 1, 'TEXCOORD_0': 2},
                'indices': 3,
                'material': 0,
            }],
        }],
        'materials': [mat],
        'images': images,
        'textures': textures,
        'buffers': [{'byteLength': len(bin_bytes)}],
        'bufferViews': bvs,
        'accessors': [
            {'bufferView': 0, 'componentType': 5126, 'count': len(Vm), 'type': 'VEC3', 'min': [float(x) for x in Vm.min(0)], 'max': [float(x) for x in Vm.max(0)]},
            {'bufferView': 1, 'componentType': 5126, 'count': len(N), 'type': 'VEC3'},
            {'bufferView': 2, 'componentType': 5126, 'count': len(UV_gl), 'type': 'VEC2'},
            {'bufferView': 3, 'componentType': 5125, 'count': len(idx_u32), 'type': 'SCALAR'},
        ],
    }
    js = json.dumps(gltf, separators=(',', ':')).encode('utf-8')
    jpad = (4 - (len(js) % 4)) % 4
    js += b' ' * jpad
    total = 12 + 8 + len(js) + 8 + len(bin_bytes)
    with open(glb_path, 'wb') as f:
        f.write(struct.pack('<III', 0x46546C67, 2, total))
        f.write(struct.pack('<II', len(js), 0x4E4F534A)); f.write(js)
        f.write(struct.pack('<II', len(bin_bytes), 0x004E4942)); f.write(bin_bytes)
    print(f'Saved GLB: {os.path.getsize(glb_path)//1024}KB')

if __name__ == '__main__':
    Vm, N, UV, F, alb_path, nor_path = build_optimized_mesh()
    export_obj_and_zip(Vm, N, UV, F, alb_path)
    export_fbx_ascii(Vm, N, UV, F)
    export_glb(Vm, N, UV, F, alb_path, nor_path)
